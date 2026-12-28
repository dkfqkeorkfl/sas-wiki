// git 훅 배선 — 커밋·푸시 직전에 어떤 검사가 어떤 순서로 돌고, 실패하면 무엇이 멈추는가.
// 훅은 Lefthook 이 `lefthook.yml` 과 `.lefthook/` 로 정의한다. 실행 시험은 임시 저장소에 실제 설정을 복사하고
// 실제 `lefthook install`·`lefthook run` 을 돌며, PATH 앞의 가짜 `pnpm`·`node` 가 호출을 기록한다.
//
//   · pre-commit(piped): 문서 id 검사 → ESLint 자동 수정 → Prettier → ESLint 재검사 → 그 밖의 파일 Prettier
//     → 모든 스테이징 파일의 secretlint 순서로 돌고, 앞 작업이 실패하면 뒤 작업을 부르지 않는다. 작업은
//     `pnpm run <script>` 만 부른다. stage_fixed 가 작업이 고친 파일을 다시 스테이징하므로, 작업이 `.`·디렉터리를
//     받아 넘겨받지 않은 파일까지 고치면 그 파일이 커밋에 섞인다.
//   · commit-msg: 포매터의 수정이 인덱스에 반영된 뒤 최종 스테이징 내용의 secretlint 억제 표지를 검사한다.
//     억제 승인과 작업 트리 전체의 secretlint 억제 표지 금지는 push 게이트의 집행 테스트에서 검사한다.
//   · pre-push: 현재 저장소의 Git 환경 변수를 지운 뒤 필수 게이트(typecheck·lint:strict·format:check·
//     knip·dup:report·secretlint·test:strict)를 각각 한 번 돌고, 실패한 게이트에서 멈춰 push 를 막는다.
//     정적 검사는 모두 test:strict 보다 먼저 돌아 빠른 검사가 먼저 실패를 알린다. 작업 트리에서 게이트를
//     제자리로 돌고 다른 곳에 검사를 맡기지 않는다. 커밋 단위의 정확성은 CI 가 본다.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  cpSync,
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
import { parse } from 'yaml'

import { repoRoot } from '#harness/test-utils/vitestProbe'
import { findLefthook } from '#scripts/test-utils/lefthookBin'
import {
  assertObjectArray,
  assertObjectRecord,
  assertString,
  parseObjectJson,
} from '#scripts/test-utils/payloadBuilders'

const pkg = parseObjectJson(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
const scripts = pkg.scripts
assertObjectRecord(scripts)
const hookConfig = parse(readFileSync(path.join(repoRoot, 'lefthook.yml'), 'utf8')) as unknown
assertObjectRecord(hookConfig)

/** lefthook.yml 에서 훅 하나의 작업 목록을 꺼낸다. */
const jobsOf = (hook: string) => {
  const section = hookConfig[hook]
  assertObjectRecord(section)
  const { jobs } = section
  assertObjectArray(jobs)
  return jobs
}
const runOf = (job: Record<string, unknown>) => {
  const { run } = job
  assertString(run)
  return run
}
const nameOf = (job: Record<string, unknown>) => {
  const { name } = job
  assertString(name)
  return name
}

/** push 를 막는 정적 검사. 모두 테스트 게이트보다 먼저 돈다. 적은 순서는 단언하지 않는다. */
const STATIC_GATES = [
  'pnpm run typecheck',
  'pnpm run lint:strict',
  'pnpm run format:check',
  'pnpm run knip',
  'pnpm run dup:report',
  'pnpm run secretlint',
]
const TEST_GATE = 'pnpm run test:strict'
const REQUIRED_GATES = [...STATIC_GATES, TEST_GATE]
/** 필수 게이트마다 호출 기록에 몇 번 나왔는지 센다. */
const gateCounts = (trace: readonly string[]) =>
  Object.fromEntries(
    REQUIRED_GATES.map((gate) => [gate, trace.filter((call) => call === gate).length]),
  )
const EACH_GATE_ONCE = Object.fromEntries(REQUIRED_GATES.map((gate) => [gate, 1]))
/**
 * pre-push 스크립트 본문(주석 줄 제외)을 줄마다 셸 구분 기호(공백·`;`·`&`·`|`·괄호·중괄호·따옴표·`$`·`` ` ``·`\`)로
 * 잘라 낱말 목록으로 만든다. 셸 문법을 정규식으로 다 해석하면 따옴표·명령 치환 중첩에서 틀리기 쉬우므로
 * 명령 이름이 낱말로 나타나는지만 본다. 안내 문장 속 낱말도 세므로 판정은 막는 쪽으로 기운다.
 */
const prePushWordLines = () =>
  readFileSync(path.join(repoRoot, '.lefthook', 'pre-push', 'verify.sh'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split(/[\s;&|(){}"'`$\\]+/u).filter(Boolean))
/** 낱말 목록에서 `pnpm run <스크립트>` 호출을 적힌 순서대로 뽑는다. */
const pnpmRunCallsOf = (wordLines: readonly (readonly string[])[]) =>
  wordLines.flatMap((words) =>
    words
      .map((word, index) =>
        word === 'pnpm' && words[index + 1] === 'run' ? words[index + 2] : undefined,
      )
      .filter((script) => script !== undefined)
      .map((script) => `pnpm run ${script}`),
  )
/** 스테이징 파일이 있을 때 pre-commit 과 commit-msg 가 부르는 순서. */
const COMMIT_CALLS = [
  'node scripts/checkDocIds.ts',
  'pnpm run lint:staged',
  'pnpm run format:staged',
  'pnpm run lint:staged:check',
  'pnpm run format:staged',
  'pnpm run secretlint:staged',
  'pnpm run secretlint:inline-suppression:staged',
]
const REMOVED_SUPPRESSION_SCRIPTS = ['suppression:grants', 'suppression:secretlint']
const PNPM_JOB = /^pnpm run ([\w:-]+)(?: -- \{staged_files\})?$/u

describe('git 훅 연결', () => {
  it('Lefthook 은 저장소의 개발 의존성이다', () => {
    expect(pkg.devDependencies).toHaveProperty('lefthook')
  })

  it('lefthook install 을 실행한 저장소에서는 커밋할 때 lefthook.yml 의 훅이 돈다', () => {
    const run = runCommit()

    expect(run.installStatus, run.output).toBe(0)
    expect(run.commitStatus, run.output).toBe(0)
    expect(run.trace.length, run.output).toBeGreaterThan(0)
  })

  it(
    'lefthook.yml 과 package.json 에 삭제된 억제 검사 스크립트가 없다',
    changeDetectorTest({
      reason:
        '필수(파급력이 큰 값): 제거된 CLI 검사를 커밋 훅에서 부르면 커밋이 실패한다. 훅 실행 시험의 가짜 pnpm 은 스크립트의 존재를 검증하지 않으므로, 삭제된 두 이름이 훅 설정과 패키지 스크립트에 남지 않았는지 직접 확인한다.',
    }),
    () => {
      const hookText = readFileSync(path.join(repoRoot, 'lefthook.yml'), 'utf8')
      for (const script of REMOVED_SUPPRESSION_SCRIPTS) {
        expect(hookText).not.toContain(script)
        expect(scripts).not.toHaveProperty(script)
      }
    },
  )

  it(
    'pre-push 는 verify.sh 하나를 부르고, 그 본문은 필수 게이트만 각각 한 번 pnpm run 으로 부르며 node·stat 는 부르지 않는다',
    changeDetectorTest({
      reason:
        'push 검사는 작업 트리에서 게이트를 제자리로 돌아야 한다. 실행 시험의 가짜 pnpm 은 인자만 기록하므로, node 스크립트·다른 pnpm 스크립트로 검사를 맡기거나 stat 으로 갈리는 분기가 되살아나는 것은 본문의 호출 목록으로만 잡힌다. run 작업은 push 할 파일이 없으면 건너뛰므로 script 작업이어야 한다. 게이트를 더하거나 빼면 REQUIRED_GATES 도 함께 고친다.',
    }),
    () => {
      const jobs = jobsOf('pre-push')
      expect(jobs.map((job) => job.script)).toEqual(['verify.sh'])

      const wordLines = prePushWordLines()
      const runCalls = pnpmRunCallsOf(wordLines)

      expect(gateCounts(runCalls)).toEqual(EACH_GATE_ONCE)
      expect(runCalls).toHaveLength(REQUIRED_GATES.length)
      expect(wordLines.flat().filter((word) => word === 'node' || word === 'stat')).toEqual([])
    },
  )

  it(
    'pre-commit 은 piped 로 문서 id 검사를 먼저 돌고, 파일 변경을 마친 뒤 모든 스테이징 파일을 secretlint 로 검사한다',
    changeDetectorTest({
      reason:
        '커밋 내용 전체에 시크릿 검사가 적용돼야 자격증명 유출을 막을 수 있다. 훅 실행 시험은 스테이징 파일이 두 개뿐이라 glob·exclude 가 secretlint 대상을 줄이는지, 작업 순서가 piped 로 보장되는지를 가려내지 못한다.',
    }),
    () => {
      const section = hookConfig['pre-commit']
      assertObjectRecord(section)
      expect(section.piped).toBe(true)

      const jobs = jobsOf('pre-commit')
      const [first] = jobs
      const last = jobs.at(-1)
      assertObjectRecord(first)
      assertObjectRecord(last)

      expect(nameOf(first)).toBe('check-doc-ids')
      expect(nameOf(last)).toBe('secretlint')
      expect(runOf(last)).toContain('git diff --cached')
      expect(runOf(last)).toContain('pnpm run secretlint:staged')
      expect(last).not.toHaveProperty('glob')
      expect(last).not.toHaveProperty('exclude')
    },
  )

  it('pre-commit·commit-msg 작업은 스크립트 이름만 부르고, 그 스크립트는 `.`·디렉터리를 대상으로 받지 않는다', () => {
    const jobs = [...jobsOf('pre-commit'), ...jobsOf('commit-msg')]
    const pnpmJobs = jobs.filter((job) => PNPM_JOB.test(runOf(job)))

    // pnpm run 형태가 아닌 작업은 문서 id 검사(node)와 모든 스테이징 파일을 넘기는 secretlint(bash) 둘뿐이다.
    expect(jobs.filter((job) => !pnpmJobs.includes(job)).map((job) => job.name)).toEqual([
      'check-doc-ids',
      'secretlint',
    ])
    expect(pnpmJobs.length).toBeGreaterThan(0)
    for (const job of pnpmJobs) {
      const run = runOf(job)
      const script = scripts[PNPM_JOB.exec(run)?.[1] ?? '']
      expect(typeof script, run).toBe('string')
      const args = String(script).split(/\s+/u)
      expect(args, run).not.toContain('.')
      expect(
        args.filter((arg) => arg.endsWith('/')),
        run,
      ).toEqual([])
    }
  })

  it('uuid는 훅 전용 개발 의존성이다', () => {
    expect(pkg.devDependencies).toHaveProperty('uuid')
    expect(pkg.dependencies).not.toHaveProperty('uuid')
  })
})

const lines = (file: string) =>
  existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean) : []

function writeExecutable(file: string, source: string) {
  writeFileSync(file, source)
  chmodSync(file, 0o755)
}

/** 부모 프로세스의 Git 저장소 환경 변수를 물려받지 않게 한다. */
const withoutGitEnvironment = () =>
  Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))

const IDENTITY = ['-c', 'user.name=wiki', '-c', 'user.email=wiki@example.com']

/** 빈 커밋 하나가 있는 임시 저장소에 실제 훅 설정을 복사한다. */
function createHookRepository(dir: string) {
  const source = path.join(dir, 'source')
  mkdirSync(source)
  const env = {
    ...withoutGitEnvironment(),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
  }
  execFileSync('git', ['init', '--quiet', source], { env })
  execFileSync('git', [...IDENTITY, 'commit', '--quiet', '--allow-empty', '-m', 'init'], {
    cwd: source,
    env,
  })
  copyFileSync(path.join(repoRoot, 'lefthook.yml'), path.join(source, 'lefthook.yml'))
  cpSync(path.join(repoRoot, '.lefthook'), path.join(source, '.lefthook'), { recursive: true })
  return { source, env }
}

interface PrePushCase {
  /** 이 인자로 불린 가짜 pnpm 이 1 로 끝난다(예: `run lint:strict`). */
  failGate?: string | undefined
}

/**
 * 실제 `lefthook run pre-push` 를 돈다. PATH 앞의 가짜 `pnpm` 은 받은 인자를 호출 기록에 남기고,
 * 호출 때마다 새 bare 저장소의 git 디렉터리를 물어 현재 저장소 환경이 새지 않았는지 남긴다.
 */
function runPrePush({ failGate = '' }: PrePushCase = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'wiki-hook-order-'))
  try {
    const { source, env } = createHookRepository(dir)
    const foreign = path.join(dir, 'foreign.git')
    const trace = path.join(dir, 'trace')
    const gitDirs = path.join(dir, 'git-dirs')
    const gitDir = path.join(source, '.git')
    const originalConfig = readFileSync(path.join(gitDir, 'config'), 'utf8')
    const lefthook = findLefthook()
    const probeGitDir =
      'git init --bare --quiet "$WIKI_HOOK_FOREIGN"\ngit -C "$WIKI_HOOK_FOREIGN" rev-parse --absolute-git-dir >> "$WIKI_HOOK_GIT_DIRS"\n'
    writeExecutable(
      path.join(dir, 'pnpm'),
      `#!/bin/sh\nset -eu\nprintf 'pnpm %s\\n' "$*" >> "$WIKI_HOOK_TRACE"\n${probeGitDir}[ "$*" != "$WIKI_FAIL_GATE" ] || exit 1\n`,
    )
    const result = spawnSync(lefthook, ['run', 'pre-push'], {
      cwd: source,
      encoding: 'utf8',
      timeout: 30_000,
      env: {
        ...env,
        PATH: [dir, path.dirname(lefthook), process.env.PATH].join(path.delimiter),
        GIT_COMMON_DIR: gitDir,
        GIT_DIR: gitDir,
        GIT_INDEX_FILE: path.join(gitDir, 'index'),
        GIT_WORK_TREE: source,
        WIKI_FAIL_GATE: failGate,
        WIKI_HOOK_FOREIGN: foreign,
        WIKI_HOOK_GIT_DIRS: gitDirs,
        WIKI_HOOK_TRACE: trace,
      },
    })
    return {
      configUnchanged: readFileSync(path.join(gitDir, 'config'), 'utf8') === originalConfig,
      error: result.error,
      foreign,
      gitDirs: lines(gitDirs),
      output: `${result.stdout}${result.stderr}`,
      status: result.status,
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
    expect(run.status, run.output).toBe(0)
    expect(gateCounts(run.trace)).toEqual(EACH_GATE_ONCE)
    expect(run.gitDirs).toEqual(run.trace.map(() => run.foreign))
    expect(run.configUnchanged).toBe(true)
    expect(run.output).not.toContain('[wiki] pre-push:')
  })

  it('정적 검사는 모두 test:strict 보다 먼저 돈다', () => {
    const run = runPrePush()
    const testAt = run.trace.indexOf(TEST_GATE)

    expect(run.status, run.output).toBe(0)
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
    expect(run.output).toContain('[wiki] pre-push:')
    expect(run.output).toContain('push를 멈췄습니다')
  })
})

/**
 * 빈 임시 저장소에 실제 훅 설정을 복사해 `lefthook install` 한 뒤 커밋한다. PATH 앞의 가짜 `pnpm`·`node` 는
 * 호출(`node <스크립트>` · `pnpm <인자1> <인자2>`)을 기록에 남기고, 기록이 `failCall` 과 같으면 1 로 끝난다.
 * 스테이징한 파일은 코드 파일(scripts/a.ts)과 그 밖의 파일(README.md) 하나씩이다.
 */
function runCommit(failCall = '') {
  const dir = mkdtempSync(path.join(tmpdir(), 'wiki-pre-commit-'))
  try {
    const { source, env } = createHookRepository(dir)
    const trace = path.join(dir, 'trace')
    const lefthook = findLefthook()
    const record = [
      `printf '%s\\n' "$call" >> "$WIKI_HOOK_TRACE"`,
      '[ "$call" != "$WIKI_FAIL_CALL" ] || exit 1',
      'exit 0',
      '',
    ]
    writeExecutable(
      path.join(dir, 'pnpm'),
      ['#!/bin/sh', 'call="pnpm $1 $2"', ...record].join('\n'),
    )
    // Lefthook 실행 파일도 node 스크립트이므로, 문서 id 검사 호출만 기록하고 나머지는 진짜 node 로 넘긴다.
    writeExecutable(
      path.join(dir, 'node'),
      [
        '#!/bin/sh',
        'case "$1" in',
        '  scripts/checkDocIds.ts) call="node $1" ;;',
        '  *) exec "$WIKI_REAL_NODE" "$@" ;;',
        'esac',
        ...record,
      ].join('\n'),
    )
    const hookEnv = {
      ...env,
      PATH: [dir, path.dirname(lefthook), process.env.PATH].join(path.delimiter),
      WIKI_FAIL_CALL: failCall,
      WIKI_REAL_NODE: process.execPath,
      WIKI_HOOK_TRACE: trace,
    }
    const installed = spawnSync(lefthook, ['install'], {
      cwd: source,
      encoding: 'utf8',
      timeout: 30_000,
      env: hookEnv,
    })
    mkdirSync(path.join(source, 'scripts'))
    writeFileSync(path.join(source, 'scripts', 'a.ts'), 'export const a = 1\n')
    writeFileSync(path.join(source, 'README.md'), '# fixture\n')
    execFileSync('git', ['add', 'scripts/a.ts', 'README.md'], { cwd: source, env })
    const committed = spawnSync('git', [...IDENTITY, 'commit', '-m', 'hook'], {
      cwd: source,
      encoding: 'utf8',
      timeout: 30_000,
      env: hookEnv,
    })
    return {
      installStatus: installed.status,
      commitStatus: committed.status,
      output: [installed.stdout, installed.stderr, committed.stdout, committed.stderr].join('\n'),
      trace: lines(trace),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('실제 pre-commit·commit-msg 의 검사 순서와 실패 차단', () => {
  it('문서 id 검사부터 억제 표지 검사까지 순서대로 모두 통과하면 커밋을 허용한다', () => {
    const run = runCommit()

    expect(run.commitStatus, run.output).toBe(0)
    expect(run.trace).toEqual(COMMIT_CALLS)
  })

  it('문서 id 검사가 실패하면 뒤 작업을 하나도 부르지 않고 커밋을 멈춘다', () => {
    const [documentIds = ''] = COMMIT_CALLS
    const run = runCommit(documentIds)

    expect(run.commitStatus, run.output).not.toBe(0)
    expect(run.trace).toEqual([documentIds])
  })

  it('포매터가 실패하면 그 작업에서 멈춰 secretlint 와 억제 표지 검사를 부르지 않는다', () => {
    const run = runCommit('pnpm run lint:staged:check')

    expect(run.commitStatus, run.output).not.toBe(0)
    expect(run.trace).toEqual(COMMIT_CALLS.slice(0, 4))
  })

  it('secretlint 가 실패하면 억제 표지 검사 없이 커밋을 멈춘다', () => {
    const run = runCommit('pnpm run secretlint:staged')

    expect(run.commitStatus, run.output).not.toBe(0)
    expect(run.trace).toEqual(COMMIT_CALLS.slice(0, 6))
  })

  it('앞 검사를 통과해도 억제 표지 검사가 실패하면 커밋을 멈춘다', () => {
    const run = runCommit('pnpm run secretlint:inline-suppression:staged')

    expect(run.commitStatus, run.output).not.toBe(0)
    expect(run.trace).toEqual(COMMIT_CALLS)
  })
})
