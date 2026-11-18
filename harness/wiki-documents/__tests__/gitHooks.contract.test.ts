// git 훅 배선 — 커밋·푸시 직전에 어떤 검사가 어떤 순서로 돌고, 실패하면 무엇이 멈추는가.
//
//   · pre-commit: 문서 id 검사 뒤 lint-staged 가 스테이징 파일에만 비타입 ESLint 자동 수정 → Prettier →
//     비타입 ESLint 재검사를 돌고, 마지막에 모든 스테이징 파일을 secretlint 로 검사한다. 작업은
//     `pnpm run <script>` 만 부른다. lint-staged 가 작업이 고친 추적 파일을 모두 다시 스테이징하므로,
//     작업이 `.`·디렉터리를 받아 넘겨받지 않은 파일까지 고치면 그 파일이 커밋에 섞인다.
//     lint-staged 가 고친 최종 스테이징 내용을 두고 억제 승인 검사와 secretlint 억제 금지 검사가 차례로
//     돈다. 새 승인은 승인 시각부터 정해진 시간 안에만 들어올 수 있으므로 훅이 지금 시각(UTC)을 한 번
//     계산해 두 검사에 같은 값을 넘긴다. 저장소 전체를 보는 검사라 lint-staged 가 아니라 훅에 직접 둔다.
//   · pre-push: 현재 저장소의 Git 환경 변수를 지운 뒤 필수 게이트(typecheck·lint:strict·format:check·
//     knip·jscpd·secretlint·test:coverage)를 각각 한 번 돌고, 실패한 게이트에서 멈춰 push 를 막는다.
//     정적 검사는 모두 test:coverage 보다 먼저 돌아 빠른 검사가 먼저 실패를 알린다. 저장소가 WSL 9p 로
//     연결된 Windows 드라이브(파일시스템 종류 `v9fs`) 위면 파일 I/O 가 수십 배 느려 테스트가 시간 초과로
//     실패하므로, 같은 검사를 Linux 임시 클론에서 도는
//     `node scripts/prePushSandbox.ts` 에 맡기고 제자리 게이트는 돌지 않는다. 종류를 판단하지 못하면
//     제자리 게이트로 간다.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { describe, expect, it } from 'vitest'

import { repoRoot } from '#harness/test-utils/vitestProbe'
import {
  assertObjectRecord,
  assertString,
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

/** push 를 막는 정적 검사. 모두 테스트 게이트보다 먼저 돈다. 적은 순서는 단언하지 않는다. */
const STATIC_GATES = [
  'pnpm run typecheck',
  'pnpm run lint:strict',
  'pnpm run format:check',
  'pnpm run knip',
  'pnpm run jscpd',
  'pnpm run secretlint',
]
const TEST_GATE = 'pnpm run test:coverage'
const REQUIRED_GATES = [...STATIC_GATES, TEST_GATE]
/** 필수 게이트마다 호출 기록에 몇 번 나왔는지 센다. */
const gateCounts = (trace: readonly string[]) =>
  Object.fromEntries(
    REQUIRED_GATES.map((gate) => [gate, trace.filter((call) => call === gate).length]),
  )
const EACH_GATE_ONCE = Object.fromEntries(REQUIRED_GATES.map((gate) => [gate, 1]))
const SANDBOX = 'node scripts/prePushSandbox.ts'
const PRE_COMMIT_BASE = ['node scripts/checkDocIds.ts', 'pnpm exec lint-staged --concurrent false']
const SUPPRESSION_CALLS = ['pnpm run suppression:grants', 'pnpm run suppression:secretlint']
const UTC_SECOND = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u

describe('git 훅 연결', () => {
  it('prepare 가 부르는 설치 도구는 저장소의 개발 의존성이다', () => {
    const { prepare } = scripts
    assertString(prepare)
    const [installer = ''] = prepare.trim().split(/\s+/u, 1)

    expect(pkg.devDependencies).toHaveProperty(installer)
  })

  it('prepare 를 실행한 저장소에서는 커밋할 때 .husky 의 훅이 돈다', () => {
    const { prepare } = scripts
    assertString(prepare)
    const run = runPrepareAndCommit(prepare)

    expect(run.prepareStatus, run.output).toBe(0)
    expect(run.commitStatus, run.output).toBe(0)
    expect(run.hookRan, run.output).toBe(true)
  })

  it('두 억제 검사는 pre-commit 모드로 같은 시각 변수를 받고, 그 스크립트가 package.json 에 있다', () => {
    const calls = invocationsOf('pre-commit').filter((call) =>
      call.startsWith('pnpm run suppression:'),
    )
    const nowArguments = calls.map((call) => /--now\s+"\$(\w+)"/u.exec(call)?.[1])

    expect(calls).toHaveLength(2)
    for (const call of calls) {
      expect(call).toMatch(/--mode\s+pre-commit(?:\s|$)/u)
      const name = call.slice('pnpm run '.length).split(/\s+/u, 1)[0] ?? ''
      expect(typeof scripts[name], name).toBe('string')
    }
    expect(nowArguments[0]).toBeDefined()
    expect(nowArguments[1]).toBe(nowArguments[0])
  })

  // temporary(condition): 공용 suppression-invocations 가드가 게이트 스크립트의 인자 약화를 검사하면 제거한다.
  it(
    '게이트 스크립트는 타입 검사·타입 인식 린트·비타입 스테이징 린트·스테이징 포맷·시크릿 검사를 정확히 정의한다',
    changeDetectorTest({
      reason:
        '게이트의 --max-warnings=0·--noEmit 등 필수 인자가 약화되면 검사가 우회된다. 공용 suppression-invocations 가드가 게이트 스크립트의 인자 약화를 검사할 때까지 유지한다.',
    }),
    () => {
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
    },
  )

  it(
    'lint-staged 는 파일 변경을 마친 뒤 모든 스테이징 파일을 secretlint 로 검사한다',
    changeDetectorTest({
      reason:
        '커밋 내용 전체에 시크릿 검사가 적용돼야 자격증명 유출을 막을 수 있다. 훅 실행 시험의 가짜 lint-staged 는 파일 매칭과 작업 순서를 실행하지 않는다.',
    }),
    () => {
      const config = pkg['lint-staged']
      assertObjectRecord(config)

      // 순차 실행에서는 앞선 글롭의 수정·포맷이 끝난 뒤 마지막 글롭의 작업이 돈다.
      expect(Object.keys(config).at(-1)).toBe('*')
      const allFiles = config['*']
      assertStringArray(allFiles)
      expect(allFiles.at(-1)).toBe('pnpm run secretlint:staged')
    },
  )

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

  it('uuid는 훅 전용 개발 의존성이다', () => {
    expect(pkg.devDependencies).toHaveProperty('uuid')
    expect(pkg.dependencies).not.toHaveProperty('uuid')
  })
})

interface PrePushCase {
  /** 이 인자로 불린 가짜 pnpm 이 1 로 끝난다(예: `run lint:strict`). */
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
  it('Git 저장소 환경을 격리하고 필수 게이트를 각각 한 번씩 모두 통과하면 push 를 허용한다', () => {
    const run = runPrePush()

    expect(run.error).toBeUndefined()
    expect(run.status, run.stderr).toBe(0)
    expect(gateCounts(run.trace)).toEqual(EACH_GATE_ONCE)
    expect(run.gitDirs).toEqual(run.trace.map(() => run.foreign))
    expect(run.configUnchanged).toBe(true)
    expect(run.stderr).not.toContain('[wiki] pre-push:')
  })

  it('정적 검사는 모두 test:coverage 보다 먼저 돈다', () => {
    const run = runPrePush()
    const testAt = run.trace.indexOf(TEST_GATE)

    expect(run.status, run.stderr).toBe(0)
    expect(testAt).toBeGreaterThanOrEqual(0)
    expect(STATIC_GATES.filter((gate) => !run.trace.slice(0, testAt).includes(gate))).toEqual([])
  })

  it.each(REQUIRED_GATES)('%s 가 실패하면 뒤 게이트를 부르지 않고 push 를 멈춘다', (gate) => {
    const run = runPrePush({ failGate: gate.slice('pnpm '.length) })

    expect(run.error).toBeUndefined()
    expect(run.status).not.toBe(0)
    expect(run.trace.at(-1)).toBe(gate)
    expect(run.trace.filter((call) => call === gate)).toHaveLength(1)
    expect(run.configUnchanged).toBe(true)
    expect(run.stderr).toContain('[wiki] pre-push:')
    expect(run.stderr).toContain('push를 멈췄습니다')
  })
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
  ])('$label 이면 제자리에서 필수 게이트를 돈다', ({ fsType, statExit }) => {
    const run = runPrePush({ fsType, statExit, input: pushLine })

    expect(run.error).toBeUndefined()
    expect(run.status, run.stderr).toBe(0)
    expect(run.trace).not.toContain(SANDBOX)
    expect(gateCounts(run.trace)).toEqual(EACH_GATE_ONCE)
  })
})

/** husky 는 HUSKY=0 이면 설치와 훅 실행을 건너뛴다. 실제 동작을 보려고 그 값을 물려받지 않는다. */
const hookEnvironment = () =>
  Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'HUSKY'))

/**
 * 빈 임시 저장소에서 실제 `prepare` 스크립트를 저장소의 설치 도구로 돌린 뒤 커밋한다. 임시 저장소의
 * `.husky/pre-commit` 은 표지 파일만 만든다. 표지가 생기면 git 이 설치된 훅으로 .husky 를 부른 것이다.
 */
function runPrepareAndCommit(prepare: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'wiki-hook-install-'))
  try {
    const marker = path.join(dir, 'hook-ran')
    execFileSync('git', ['init', '--quiet', dir])
    mkdirSync(path.join(dir, '.husky'))
    writeFileSync(path.join(dir, '.husky', 'pre-commit'), 'touch "$WIKI_HOOK_MARK"\n')
    const env = hookEnvironment()
    const installed = spawnSync('sh', ['-c', prepare], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 10_000,
      env: {
        ...env,
        PATH: path.join(repoRoot, 'node_modules', '.bin') + path.delimiter + String(env.PATH),
      },
    })
    const identity = ['-c', 'user.name=wiki', '-c', 'user.email=wiki@example.com']
    const committed = spawnSync('git', [...identity, 'commit', '--allow-empty', '-m', 'hook'], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 10_000,
      env: { ...env, WIKI_HOOK_MARK: marker },
    })
    return {
      prepareStatus: installed.status,
      commitStatus: committed.status,
      hookRan: existsSync(marker),
      output: [installed.stdout, installed.stderr, committed.stdout, committed.stderr].join('\n'),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * 실제 `.husky/pre-commit` 을 husky 처럼 `sh -e` 로 돈다. PATH 앞의 가짜 `pnpm`·`node` 는 받은 인자를
 * 호출 기록에 남기고, 기록 줄이 `failCall` 로 시작하면 1 로 끝난다.
 */
function runPreCommit(failCall = '') {
  const dir = mkdtempSync(path.join(tmpdir(), 'wiki-pre-commit-'))
  try {
    const trace = path.join(dir, 'trace')
    const fake = [
      '#!/bin/sh',
      'call="$(basename "$0") $*"',
      `printf '%s\\n' "$call" >> "$WIKI_HOOK_TRACE"`,
      'if [ -n "$WIKI_FAIL_CALL" ]; then',
      '  case "$call" in "$WIKI_FAIL_CALL"*) exit 1 ;; esac',
      'fi',
      'exit 0',
      '',
    ].join('\n')
    writeExecutable(path.join(dir, 'pnpm'), fake)
    writeExecutable(path.join(dir, 'node'), fake)
    const result = spawnSync('sh', ['-e', path.join(repoRoot, '.husky/pre-commit')], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 10_000,
      env: {
        ...process.env,
        PATH: dir + path.delimiter + String(process.env.PATH),
        WIKI_FAIL_CALL: failCall,
        WIKI_HOOK_TRACE: trace,
      },
    })
    return {
      error: result.error,
      status: result.status,
      stderr: result.stderr,
      trace: lines(trace),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const commandOf = (call: string) => call.split(/\s+/u).slice(0, 3).join(' ')
const nowOf = (call: string) => /--now\s+(\S+)$/u.exec(call)?.[1]

describe('실제 pre-commit 의 억제 검사 순서와 실패 차단', () => {
  it('모두 통과하면 네 검사를 차례로 부르고 두 억제 검사에 같은 UTC 시각을 넘긴다', () => {
    const run = runPreCommit()
    const suppression = run.trace.slice(PRE_COMMIT_BASE.length)
    const [grantsNow, secretlintNow] = suppression.map((call) => nowOf(call))

    expect(run.error).toBeUndefined()
    expect(run.status, run.stderr).toBe(0)
    expect(run.trace.slice(0, PRE_COMMIT_BASE.length)).toEqual(PRE_COMMIT_BASE)
    expect(suppression.map((call) => commandOf(call))).toEqual(SUPPRESSION_CALLS)
    for (const call of suppression) expect(call).toMatch(/--mode pre-commit(?:\s|$)/u)
    expect(grantsNow).toMatch(UTC_SECOND)
    expect(secretlintNow).toBe(grantsNow)
  })

  it('억제 승인 검사가 실패하면 금지 검사를 부르지 않고 커밋을 멈춘다', () => {
    const [grants = ''] = SUPPRESSION_CALLS
    const run = runPreCommit(grants)

    expect(run.error).toBeUndefined()
    expect(run.status).not.toBe(0)
    expect(run.trace.slice(PRE_COMMIT_BASE.length).map((call) => commandOf(call))).toEqual([grants])
  })

  it('secretlint 억제 금지 검사가 실패하면 커밋을 멈춘다', () => {
    const secretlint = SUPPRESSION_CALLS.at(-1) ?? ''
    const run = runPreCommit(secretlint)

    expect(run.error).toBeUndefined()
    expect(run.status).not.toBe(0)
    expect(run.trace.map((call) => commandOf(call)).at(-1)).toBe(secretlint)
  })
})
