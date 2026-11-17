// git 훅 배선 — 커밋·푸시 직전에 어떤 검사가 어떤 순서로 돌고, 실패하면 무엇이 멈추는가.
//
//   · pre-commit: 문서 id 검사 뒤 lint-staged 가 스테이징 파일에만 비타입 ESLint 자동 수정 → Prettier →
//     비타입 ESLint 재검사를 돌고, 마지막에 모든 스테이징 파일을 secretlint 로 검사한다. 작업은
//     `pnpm run <script>` 만 부른다. lint-staged 17.6.0 은 작업이 고친 tracked 파일을 모두 다시 stage
//     하므로, 작업이 `.`·디렉터리를 받아 넘겨받지 않은 파일까지 고치면 그 파일이 커밋에 섞인다.
//   · pre-push: 현재 저장소의 Git 환경 변수를 지운 뒤 typecheck → lint → format:check → test 를 잇고,
//     첫 실패에서 멈춘다. 저장소가 WSL 9p 로 연결된 Windows 드라이브(파일시스템 종류 `v9fs`) 위면
//     파일 I/O 가 수십 배 느려 test 가 시간 초과로 실패하므로, 같은 검사를 Linux 임시 클론에서 도는
//     `node scripts/prePushSandbox.ts` 에 맡기고 제자리 게이트는 돌지 않는다. 종류를 판단하지 못하면
//     제자리 게이트로 간다.
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { repoRoot } from '#harness/test-utils/vitestProbe'
import {
  assertObjectRecord,
  assertStringArray,
  parseObjectJson,
} from '#scripts/test-utils/payloadBuilders'

const pkg = parseObjectJson(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
const scripts = pkg.scripts
assertObjectRecord(scripts)
const commandsOf = (hook: string) =>
  readFileSync(path.join(repoRoot, '.husky', hook), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
/** 훅 본문(주석 제외)의 pnpm·node 호출을 적힌 순서대로 뽑는다. 줄 잇기·`&&`·`||`·블록 기호는 뺀다. */
const invocationsOf = (hook: string) =>
  (
    commandsOf(hook)
      .join('\n')
      .match(/\b(?:pnpm|node) [^\n\\|&;{}]*/gu) ?? []
  ).map((call) => call.trim())

const GATES = ['pnpm run typecheck', 'pnpm run lint', 'pnpm run format:check', 'pnpm run test']
const SANDBOX = 'node scripts/prePushSandbox.ts'

describe('git 훅 연결', () => {
  it('prepare가 husky를 설치한다', () => {
    expect(scripts.prepare).toBe('husky')
    expect(pkg.devDependencies).toHaveProperty('husky')
  })

  it('pre-commit은 문서 ID 검사 뒤 lint-staged 를 순차 모드로 실행한다', () => {
    expect(commandsOf('pre-commit')).toEqual([
      'node scripts/checkDocIds.ts',
      'pnpm exec lint-staged --concurrent false',
    ])
  })

  it('게이트 스크립트는 타입 검사·타입 인식 린트·비타입 스테이징 린트·스테이징 포맷·시크릿 검사를 정확히 정의한다', () => {
    // 스테이징 검사는 `.gitignore` 를 끈다. 스테이징된 파일은 곧 커밋될 내용이라, `git add -f` 로 넣은
    //   무시 대상 파일도 검사해야 한다(secretlint 는 `--no-glob` 으로 넘긴 파일에도 `.gitignore` 를 적용한다).
    const expected = {
      typecheck: 'tsc --noEmit -p tsconfig.json',
      lint: 'eslint . --max-warnings=0',
      'lint:fix': 'eslint . --fix --max-warnings=0',
      'lint:staged':
        'eslint --config eslint.untyped.config.ts --fix --max-warnings=0 --no-warn-ignored',
      'lint:staged:check':
        'eslint --config eslint.untyped.config.ts --max-warnings=0 --no-warn-ignored',
      'format:staged': 'prettier --write --ignore-unknown',
      secretlint: 'secretlint --maskSecrets "**/*"',
      'secretlint:staged': 'secretlint --maskSecrets --no-glob --no-gitignore',
    }
    const actual = Object.fromEntries(Object.keys(expected).map((name) => [name, scripts[name]]))

    expect(actual).toEqual(expected)
  })

  it('lint-staged 는 코드 파일에 수정 → 포맷 → 재검사를, 나머지에 포맷만 걸고, 마지막에 모든 파일의 시크릿을 검사한다', () => {
    const config = pkg['lint-staged']
    assertObjectRecord(config)

    expect(config).toEqual({
      '*.{js,mjs,ts}': [
        'pnpm run lint:staged',
        'pnpm run format:staged',
        'pnpm run lint:staged:check',
      ],
      '!(*.{js,mjs,ts})': ['pnpm run format:staged'],
      '*': ['pnpm run secretlint:staged'],
    })
    // toEqual 은 키 순서를 보지 않는다. `--concurrent false` 는 적힌 순서대로 돌므로, 시크릿 검사가
    //   수정·포맷이 끝난 뒤의 커밋 내용을 보려면 `*` 가 마지막이어야 한다.
    expect(Object.keys(config)).toEqual(['*.{js,mjs,ts}', '!(*.{js,mjs,ts})', '*'])
  })

  it('lint-staged 작업은 스크립트 이름만 부르고, 그 스크립트는 `.`·디렉터리를 대상으로 받지 않는다', () => {
    const config = pkg['lint-staged']
    assertObjectRecord(config)
    const tasks = Object.values(config).flatMap((value) => {
      assertStringArray(value)
      return value
    })

    expect(tasks.length).toBeGreaterThan(0)
    for (const task of tasks) {
      expect(task).toMatch(/^pnpm run [\w:-]+$/u)
      const script = scripts[task.slice('pnpm run '.length)]
      expect(typeof script, task).toBe('string')
      const args = String(script).split(/\s+/u)
      expect(args, task).not.toContain('.')
      expect(
        args.filter((arg) => arg.endsWith('/')),
        task,
      ).toEqual([])
    }
  })

  it('pre-push 는 임시 클론 위임 하나와 네 게이트만 부른다', () => {
    expect(invocationsOf('pre-push')).toEqual([SANDBOX, ...GATES])
  })

  it('uuid는 훅 전용 개발 의존성이다', () => {
    expect(pkg.devDependencies).toHaveProperty('uuid')
    expect(pkg.dependencies).not.toHaveProperty('uuid')
  })
})

interface PrePushCase {
  /** 이 인자로 불린 가짜 pnpm 이 1 로 끝난다(예: `run lint`). */
  failGate?: string | undefined
  /** 가짜 `stat` 이 출력할 파일시스템 종류. */
  fsType?: string | undefined
  /** 가짜 `stat` 의 종료 코드. 0 이 아니면 아무것도 출력하지 않는다. */
  statExit?: number | undefined
  /** 가짜 `node` 의 종료 코드. */
  nodeExit?: number | undefined
  /** 훅 표준 입력(git 이 넘기는 push 대상 줄). */
  input?: string | undefined
}

const lines = (file: string) =>
  existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean) : []

function writeExecutable(file: string, source: string) {
  writeFileSync(file, source)
  chmodSync(file, 0o755)
}

/**
 * 실제 `.husky/pre-push` 를 husky 처럼 `sh -e` 로 돈다. PATH 앞의 가짜 `pnpm`·`node` 는 받은 인자를
 * 호출 기록에 남기고, 호출 때마다 새 bare 저장소의 git 디렉터리를 물어 현재 저장소 환경이 새지 않았는지
 * 남긴다. 가짜 `stat` 은 저장소가 놓인 파일시스템 종류를 흉내 낸다.
 */
function runPrePush({
  failGate = '',
  fsType = 'ext2/ext3',
  statExit = 0,
  nodeExit = 0,
  input = '',
}: PrePushCase = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'wiki-hook-order-'))
  try {
    const source = path.join(dir, 'source')
    const foreign = path.join(dir, 'foreign.git')
    const trace = path.join(dir, 'trace')
    const gitDirs = path.join(dir, 'git-dirs')
    const stdin = path.join(dir, 'stdin')
    execFileSync('git', ['init', '--quiet', source])
    const gitDir = path.join(source, '.git')
    const originalConfig = readFileSync(path.join(gitDir, 'config'), 'utf8')
    const probeGitDir =
      'git init --bare --quiet "$WIKI_HOOK_FOREIGN"\ngit -C "$WIKI_HOOK_FOREIGN" rev-parse --absolute-git-dir >> "$WIKI_HOOK_GIT_DIRS"\n'
    writeExecutable(
      path.join(dir, 'pnpm'),
      `#!/bin/sh\nset -eu\nprintf 'pnpm %s\\n' "$*" >> "$WIKI_HOOK_TRACE"\n${probeGitDir}[ "$*" != "$WIKI_FAIL_GATE" ] || exit 1\n`,
    )
    writeExecutable(
      path.join(dir, 'node'),
      `#!/bin/sh\nset -eu\nprintf 'node %s\\n' "$*" >> "$WIKI_HOOK_TRACE"\n${probeGitDir}cat >> "$WIKI_HOOK_STDIN"\nexit "$WIKI_NODE_EXIT"\n`,
    )
    writeExecutable(
      path.join(dir, 'stat'),
      '#!/bin/sh\n[ "$WIKI_STAT_EXIT" = 0 ] || exit "$WIKI_STAT_EXIT"\nprintf \'%s\\n\' "$WIKI_STAT_FS"\n',
    )
    const result = spawnSync('sh', ['-e', path.join(repoRoot, '.husky/pre-push')], {
      cwd: dir,
      encoding: 'utf8',
      input,
      timeout: 10_000,
      env: {
        ...process.env,
        PATH: dir + path.delimiter + String(process.env.PATH),
        GIT_COMMON_DIR: gitDir,
        GIT_DIR: gitDir,
        GIT_INDEX_FILE: path.join(gitDir, 'index'),
        GIT_WORK_TREE: source,
        WIKI_FAIL_GATE: failGate,
        WIKI_HOOK_FOREIGN: foreign,
        WIKI_HOOK_GIT_DIRS: gitDirs,
        WIKI_HOOK_STDIN: stdin,
        WIKI_HOOK_TRACE: trace,
        WIKI_NODE_EXIT: String(nodeExit),
        WIKI_STAT_EXIT: String(statExit),
        WIKI_STAT_FS: fsType,
      },
    })
    return {
      configUnchanged: readFileSync(path.join(gitDir, 'config'), 'utf8') === originalConfig,
      error: result.error,
      foreign,
      gitDirs: lines(gitDirs),
      status: result.status,
      stderr: result.stderr,
      stdin: existsSync(stdin) ? readFileSync(stdin, 'utf8') : '',
      trace: lines(trace),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('실제 pre-push 의 게이트 순서와 실패 차단', () => {
  it('Git 저장소 환경을 격리하고 타입 → 린트 → 포맷 → test 를 모두 통과하면 push 를 허용한다', () => {
    const run = runPrePush()

    expect(run.error).toBeUndefined()
    expect(run.status, run.stderr).toBe(0)
    expect(run.trace).toEqual(GATES)
    expect(run.gitDirs).toEqual(GATES.map(() => run.foreign))
    expect(run.configUnchanged).toBe(true)
    expect(run.stderr).not.toContain('[wiki] pre-push:')
  })

  it.each(GATES.map((gate, index) => [gate, GATES.slice(0, index + 1)] as const))(
    '%s 가 실패하면 뒤 게이트를 부르지 않고 push 를 멈춘다',
    (gate, called) => {
      const run = runPrePush({ failGate: gate.slice('pnpm '.length) })

      expect(run.error).toBeUndefined()
      expect(run.status).not.toBe(0)
      expect(run.trace).toEqual(called)
      expect(run.configUnchanged).toBe(true)
      expect(run.stderr).toContain('[wiki] pre-push:')
      expect(run.stderr).toContain('push를 멈췄습니다')
    },
  )
})

describe('v9fs 위 pre-push 의 임시 클론 위임', () => {
  const pushLine = `refs/heads/main ${'a'.repeat(40)} refs/heads/main ${'b'.repeat(40)}\n`

  it('v9fs 면 표준 입력을 임시 클론 검사에 넘기고 제자리 게이트는 부르지 않는다', () => {
    const run = runPrePush({ fsType: 'v9fs', input: pushLine })

    expect(run.error).toBeUndefined()
    expect(run.status, run.stderr).toBe(0)
    expect(run.trace).toEqual([SANDBOX])
    expect(run.stdin).toBe(pushLine)
    expect(run.gitDirs).toEqual([run.foreign])
    expect(run.configUnchanged).toBe(true)
  })

  it('v9fs 에서 임시 클론 검사가 실패하면 제자리 게이트 없이 push 를 멈춘다', () => {
    const run = runPrePush({ fsType: 'v9fs', input: pushLine, nodeExit: 1 })

    expect(run.error).toBeUndefined()
    expect(run.status).not.toBe(0)
    expect(run.trace).toEqual([SANDBOX])
    expect(run.stderr).toContain('[wiki] pre-push:')
    expect(run.stderr).toContain('임시 클론')
  })

  it.each([
    { label: 'overlayfs', fsType: 'overlayfs', statExit: 0 },
    { label: 'v9fs 를 포함한 다른 이름', fsType: 'v9fs2', statExit: 0 },
    { label: 'stat 실패', fsType: 'v9fs', statExit: 1 },
  ])('$label 이면 제자리에서 네 게이트를 돈다', ({ fsType, statExit }) => {
    const run = runPrePush({ fsType, statExit, input: pushLine })

    expect(run.error).toBeUndefined()
    expect(run.status, run.stderr).toBe(0)
    expect(run.trace).toEqual(GATES)
  })
})
