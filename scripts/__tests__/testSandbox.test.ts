// @vitest-environment node
//
// testSandbox — `pnpm test`·`pnpm run test:harness` 의 앞머리 래퍼. 저장소가 WSL 9p 로 연결된 Windows
// 드라이브(v9fs) 위면 파일 I/O 가 수십 배 느려 테스트가 시간 초과로 실패하므로, 작업 트리를 Linux 임시
// 사본에 한 번 맞춘 뒤 그 사본에서 명령을 돈다. 느린 마운트가 아니면 제자리에서 돈다.
//
// 계약:
//   · `main({ argv: [명령, ...인자] })` 는 동기로 명령의 종료 코드를 돌려준다. 인자는 셸을 거치지 않고
//     그대로 넘긴다.
//   · 느리지 않으면 원본 저장소를 cwd 로 명령을 돌리고 사본을 만들지 않는다. 판정 기본값은 원본
//     위치의 파일시스템 종류이고, 시험에서는 `slowMount` 로 주입한다.
//   · 느리면 사본 위치는 `<tmpRoot>/sas-wiki-test-<원본 절대 경로 슬러그>` 다. 사본의 HEAD 는
//     원본 HEAD 와 같고 커밋을 만들지 않는다. 원본의 스테이징·미스테이징·미추적·삭제 변경이 인덱스
//     상태까지 그대로 나타나고, gitignore 대상은 옮기지 않는다. `node_modules` 는 원본의 것을 가리키는
//     심볼릭 링크다. 같은 원본은 같은 사본을 재사용하되(`.git` 유지) 지난 실행의 잔여물은 지운다.
//   · 로그 줄은 모두 `[wiki] test: ` 로 시작한다(사본 위치 등).
//   · 이미 있는 사본 위치가 원본을 가리키는 링크이거나 원본과 git 디렉터리·공통 git 디렉터리(linked
//     worktree)를 공유하면, 원본과 그 경로를 건드리지 않고 실패한다.
//   · `env` 는 필수다. 원본 Git 은 그 환경으로 읽되, 원본을 가리키는 GIT_DIR 같은 저장소 지정 변수는
//     사본 작업과 자식 명령에 넘기지 않는다.
//   · 같은 사본은 한 번에 한 실행만 쓴다. 살아 있는 실행의 잠금이면 즉시 실패하고, 죽은 실행의 잠금은
//     회수한다. 명령이 실패하거나 예외가 나도 잠금을 푼다.
//   · 명령 이름이 의존성 패키지면 그 package.json bin 을 Node(process.execPath)로 직접 실행한다
//     (Windows 의 .cmd 셸 래퍼에 기대지 않는다). 선언했는데 없거나 bin 이 없으면 실패한다.
//   · 사본에 옮기는 패치는 사용자의 diff·apply 설정(접두어·외부 diff·textconv·서브모듈 형식·문맥 줄 수·
//     GIT_DIFF_OPTS·apply.whitespace)과 무관하다. 입력 env 객체는 바꾸지 않는다.
//   · 실행 실패(없는 명령)·신호 종료는 0 이 아닌 값과 이유를 알린다. 정상 종료 코드는 그대로다.
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { lockSandbox, sandboxPath } from '../lib/sandbox.ts'
import { main } from '../testSandbox.ts'
import { cleanup, commit, git, initVault } from '../test-utils/tmpGitVault.ts'

interface Source {
  repo: string
  tmpRoot: string
  trace: string
}

/** 커밋 하나와 원본 전용 `node_modules`·무시 파일을 가진 원본 저장소. */
function makeSource(): Source {
  const repo = initVault()
  const tmpRoot = mkdtempSync(path.join(tmpdir(), 'wiki-test-sandbox-root-'))
  writeFileSync(path.join(repo, '.gitignore'), 'node_modules\nignored.log\n')
  for (const name of ['staged', 'partial', 'unstaged', 'removed', 'deleted']) {
    writeFileSync(path.join(repo, `${name}.txt`), `${name} committed\n`)
  }
  commit(repo, 'chore: 원본')
  mkdirSync(path.join(repo, 'node_modules'))
  writeFileSync(path.join(repo, 'node_modules', 'marker'), 'original node_modules\n')
  writeFileSync(path.join(repo, 'ignored.log'), 'ignored\n')
  return { repo, tmpRoot, trace: path.join(tmpRoot, 'trace') }
}

/** 커밋하지 않은 변경을 종류별로 하나씩 만든다. */
function makeUncommittedChanges(repo: string) {
  const write = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
    writeFileSync(path.join(repo, file), text)
  }
  write('staged.txt', 'staged edit\n')
  write('partial.txt', 'partial staged\n')
  write('added.txt', 'added and staged\n')
  git(repo, ['add', 'staged.txt', 'partial.txt', 'added.txt'])
  git(repo, ['rm', '-q', 'removed.txt'])
  write('partial.txt', 'partial worktree\n')
  write('unstaged.txt', 'unstaged edit\n')
  rmSync(path.join(repo, 'deleted.txt'))
  write('nested/untracked.txt', 'untracked\n')
}

/** 인덱스·작업 트리·미추적 상태 전체(무시 파일 제외). */
const statusOf = (dir: string) =>
  git(dir, ['status', '--porcelain=v1', '--untracked-files=all']).split('\n').toSorted()
const staged = (dir: string, file: string) => git(dir, ['show', `:${file}`])
const worktree = (dir: string, file: string) => readFileSync(path.join(dir, file), 'utf8')

/** 실제 프로세스로 cwd 와 받은 인자를 trace 에 남기고 `code` 로 끝나는 명령. */
const recordingCommand = (trace: string, code: number, ...args: string[]) => [
  'sh',
  '-c',
  `pwd -P > '${trace}'\nfor arg in "$@"; do printf '%s\\n' "$arg" >> '${trace}'; done\nexit ${String(code)}`,
  'recorder',
  ...args,
]
const traceOf = (trace: string) => readFileSync(trace, 'utf8').trim().split('\n')

type WrapperOptions = Partial<
  Pick<Parameters<typeof main>[0], 'env' | 'isSlow' | 'run' | 'slowMount'>
>

function runWrapper(source: Source, argv: string[], options: WrapperOptions = {}) {
  const logs: string[] = []
  const exitCode = main({
    env: { ...process.env },
    repo: source.repo,
    argv,
    tmpRoot: source.tmpRoot,
    ...options,
    log: (line: string) => {
      logs.push(line)
    },
  })
  return { exitCode, logs }
}

const sandboxOf = (source: Source) => sandboxPath('sas-wiki-test', source.repo, source.tmpRoot)

describe('느린 마운트가 아닐 때 — 제자리 실행', () => {
  it('원본을 cwd 로 명령을 돌리고 인자와 종료 코드를 그대로 전달하며 사본을 만들지 않는다', () => {
    const source = makeSource()
    try {
      const argv = recordingCommand(source.trace, 7, 'a b', '--flag=x', '*')

      const { exitCode, logs } = runWrapper(source, argv)

      expect(exitCode).toBe(7)
      expect(traceOf(source.trace)).toEqual([realpathSync(source.repo), 'a b', '--flag=x', '*'])
      expect(existsSync(sandboxOf(source))).toBe(false)
      for (const line of logs) expect(line).toMatch(/^\[wiki\] test: /u)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 30_000)

  it('주입한 run 에 명령·인자·원본 cwd 를 넘기고 그 반환값을 종료 코드로 쓴다', () => {
    const source = makeSource()
    try {
      const calls: { command: string; args: readonly string[]; cwd: string }[] = []

      const { exitCode, logs } = runWrapper(
        source,
        ['vitest', 'run', '--project', 'harness-self'],
        {
          slowMount: false,
          run: (command: string, args: readonly string[], cwd: string) => {
            calls.push({ command, args, cwd })
            return 9
          },
        },
      )

      expect(exitCode).toBe(9)
      expect(calls).toEqual([
        {
          command: 'vitest',
          args: ['run', '--project', 'harness-self'],
          cwd: source.repo,
        },
      ])
      for (const line of logs) expect(line).toMatch(/^\[wiki\] test: /u)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  })
})

describe('느린 마운트일 때 — 임시 사본에서 실행', () => {
  it('사본 실행 환경에 원본 저장소의 절대 경로를 넘긴다', () => {
    const source = makeSource()
    try {
      const inheritedSource = path.join(source.tmpRoot, 'previous-source')
      const env = { ...process.env, SAS_WIKI_SOURCE_REPO: inheritedSource }
      const calls: { cwd: string; sourceRepo: string | undefined }[] = []

      const { exitCode } = runWrapper(source, ['vitest', 'run'], {
        slowMount: true,
        env,
        run: (_command, _args, cwd, commandEnv) => {
          calls.push({ cwd, sourceRepo: commandEnv?.SAS_WIKI_SOURCE_REPO })
          return 0
        },
      })

      expect(exitCode).toBe(0)
      expect(calls).toEqual([
        {
          cwd: sandboxOf(source),
          sourceRepo: path.resolve(source.repo),
        },
      ])
      expect(env.SAS_WIKI_SOURCE_REPO).toBe(inheritedSource)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it('사본 cwd 에서 명령을 돌리고 인자와 종료 코드를 그대로 전달한다', () => {
    const source = makeSource()
    try {
      const argv = recordingCommand(source.trace, 3, 'a b', '--flag=x', '*')

      const { exitCode, logs } = runWrapper(source, argv, { slowMount: true })

      expect(exitCode).toBe(3)
      expect(traceOf(source.trace)).toEqual([
        realpathSync(sandboxOf(source)),
        'a b',
        '--flag=x',
        '*',
      ])
      expect(logs.length).toBeGreaterThan(0)
      for (const line of logs) expect(line).toMatch(/^\[wiki\] test: /u)
      expect(logs.some((line) => line.includes(sandboxOf(source)))).toBe(true)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it('원본의 스테이징·미스테이징·미추적·삭제 변경이 인덱스 상태까지 그대로 나타나고 커밋은 없다', () => {
    const source = makeSource()
    try {
      makeUncommittedChanges(source.repo)
      const head = git(source.repo, ['rev-parse', 'HEAD'])
      const dir = sandboxOf(source)

      expect(runWrapper(source, ['true'], { slowMount: true }).exitCode).toBe(0)

      expect(git(dir, ['rev-parse', 'HEAD'])).toBe(head)
      expect(statusOf(dir)).toEqual(statusOf(source.repo))
      expect(staged(dir, 'partial.txt')).toBe('partial staged')
      expect(worktree(dir, 'partial.txt')).toBe('partial worktree\n')
      expect(staged(dir, 'staged.txt')).toBe('staged edit')
      expect(worktree(dir, 'unstaged.txt')).toBe('unstaged edit\n')
      expect(staged(dir, 'unstaged.txt')).toBe('unstaged committed')
      expect(worktree(dir, 'added.txt')).toBe('added and staged\n')
      expect(existsSync(path.join(dir, 'removed.txt'))).toBe(false)
      expect(existsSync(path.join(dir, 'deleted.txt'))).toBe(false)
      expect(worktree(dir, 'nested/untracked.txt')).toBe('untracked\n')
      expect(existsSync(path.join(dir, 'ignored.log'))).toBe(false)
      // 원본은 그대로다.
      expect(git(source.repo, ['rev-parse', 'HEAD'])).toBe(head)
      expect(worktree(source.repo, 'partial.txt')).toBe('partial worktree\n')
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it('사본의 node_modules 는 원본 node_modules 를 가리키는 심볼릭 링크다', () => {
    const source = makeSource()
    try {
      const link = path.join(sandboxOf(source), 'node_modules')

      expect(runWrapper(source, ['true'], { slowMount: true }).exitCode).toBe(0)

      expect(lstatSync(link).isSymbolicLink()).toBe(true)
      expect(realpathSync(link)).toBe(realpathSync(path.join(source.repo, 'node_modules')))
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it('두 번째부터는 같은 사본을 재사용하고 지난 실행의 잔여물을 지운 뒤 원본 상태에 맞춘다', () => {
    const source = makeSource()
    try {
      makeUncommittedChanges(source.repo)
      const dir = sandboxOf(source)
      expect(runWrapper(source, ['true'], { slowMount: true }).exitCode).toBe(0)
      // 다시 클론하면 사라지는 표식과, 지난 실행이 남긴 잔여물.
      writeFileSync(path.join(dir, '.git', 'sandbox-probe'), 'kept if reused\n')
      writeFileSync(path.join(dir, 'leftover.txt'), 'leftover\n')
      writeFileSync(path.join(dir, 'ignored.log'), 'written by last run\n')
      writeFileSync(path.join(dir, 'staged.txt'), 'edited inside sandbox\n')
      // 그사이 원본은 커밋하고 다른 미커밋 변경을 만든다.
      const head = commit(source.repo, 'chore: 변경 커밋')
      writeFileSync(path.join(source.repo, 'staged.txt'), 'second round\n')

      expect(runWrapper(source, ['true'], { slowMount: true }).exitCode).toBe(0)

      expect(existsSync(path.join(dir, '.git', 'sandbox-probe'))).toBe(true)
      expect(git(dir, ['rev-parse', 'HEAD'])).toBe(head)
      expect(statusOf(dir)).toEqual(statusOf(source.repo))
      expect(worktree(dir, 'staged.txt')).toBe('second round\n')
      expect(existsSync(path.join(dir, 'leftover.txt'))).toBe(false)
      expect(existsSync(path.join(dir, 'ignored.log'))).toBe(false)
      expect(lstatSync(path.join(dir, 'node_modules')).isSymbolicLink()).toBe(true)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)
})

/** 사본에서 띄운 자식 명령의 환경을 `NAME=value` 줄로 남기는 명령. */
const envRecordingCommand = (file: string) => ['sh', '-c', `env > '${file}'`]
const envNames = (file: string) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => line.split('=', 1)[0])

describe('원본 Git 환경 격리', () => {
  it('env 의 GIT_DIR·GIT_WORK_TREE·GIT_INDEX_FILE 이 원본을 가리켜도 원본은 그대로이고 자식에게 넘기지 않는다', () => {
    const source = makeSource()
    try {
      makeUncommittedChanges(source.repo)
      const head = git(source.repo, ['rev-parse', 'HEAD'])
      const before = statusOf(source.repo)
      const gitDir = path.join(source.repo, '.git')
      const envFile = path.join(source.tmpRoot, 'child-env')

      const { exitCode, logs } = runWrapper(source, envRecordingCommand(envFile), {
        slowMount: true,
        env: {
          ...process.env,
          GIT_DIR: gitDir,
          GIT_WORK_TREE: source.repo,
          GIT_INDEX_FILE: path.join(gitDir, 'index'),
          WIKI_PASS_THROUGH: 'kept',
        },
      })

      expect(exitCode, logs.join('\n')).toBe(0)
      expect(git(source.repo, ['rev-parse', 'HEAD'])).toBe(head)
      expect(statusOf(source.repo)).toEqual(before)
      expect(staged(source.repo, 'partial.txt')).toBe('partial staged')
      expect(worktree(source.repo, 'partial.txt')).toBe('partial worktree\n')
      expect(statusOf(sandboxOf(source))).toEqual(before)
      const names = envNames(envFile)
      expect(names).not.toContain('GIT_DIR')
      expect(names).not.toContain('GIT_WORK_TREE')
      expect(names).not.toContain('GIT_INDEX_FILE')
      expect(names).toContain('WIKI_PASS_THROUGH')
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)
})

describe('사본 잠금', () => {
  it('살아 있는 실행이 잠근 사본이면 명령을 돌리지 않고 "다른 실행" 으로 실패한다', () => {
    const source = makeSource()
    // 이 테스트 프로세스가 살아 있는 소유자다.
    const release = lockSandbox(sandboxOf(source))
    try {
      const { exitCode, logs } = runWrapper(source, recordingCommand(source.trace, 0, 'unused'), {
        slowMount: true,
      })

      expect(exitCode).not.toBe(0)
      expect(existsSync(source.trace)).toBe(false)
      expect(existsSync(sandboxOf(source))).toBe(false)
      for (const line of logs) expect(line).toMatch(/^\[wiki\] test: /u)
      expect(logs.some((line) => line.includes('다른 실행'))).toBe(true)
    } finally {
      release()
      cleanup(source.repo, source.tmpRoot)
    }
  }, 30_000)

  it('죽은 pid 가 든 잠금은 회수하고 진행한다', () => {
    const source = makeSource()
    try {
      // 끝난 자식의 pid — 잠금 파일(`<사본>.lock`, pid 한 줄) 형식을 그대로 흉내 낸다.
      const deadPid = spawnSync('true').pid
      const lock = `${sandboxOf(source)}.lock`
      writeFileSync(lock, `${String(deadPid)}\n`)

      const { exitCode, logs } = runWrapper(source, recordingCommand(source.trace, 0), {
        slowMount: true,
      })

      expect(exitCode, logs.join('\n')).toBe(0)
      expect(traceOf(source.trace)).toEqual([realpathSync(sandboxOf(source))])
      // 실행이 끝나면 회수해 잡았던 잠금도 풀려 있다.
      expect(existsSync(lock)).toBe(false)
      lockSandbox(sandboxOf(source))()
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it.each([
    ['명령이 실패해도', () => 5],
    [
      '명령 실행이 예외를 던져도',
      () => {
        throw new Error('run 실패')
      },
    ],
  ])(
    '%s 잠금이 풀린다',
    (_label, run) => {
      const source = makeSource()
      try {
        const { exitCode } = runWrapper(source, ['vitest', 'run'], {
          slowMount: true,
          run,
        })

        expect(exitCode).not.toBe(0)
        // 다시 잠글 수 있으면 앞 실행이 잠금을 풀었다.
        expect(() => {
          lockSandbox(sandboxOf(source))()
        }).not.toThrow()
      } finally {
        cleanup(source.repo, source.tmpRoot)
      }
    },
    60_000,
  )
})

/** `node_modules/<name>` 에 bin 이 인자·실행 파일·cwd 를 JSON 으로 남기고 4 로 끝나는 가짜 패키지를 만든다. */
function installFakePackage(repo: string, name: string, bin: unknown, entry: string) {
  const dir = path.join(repo, 'node_modules', ...name.split('/'))
  mkdirSync(path.dirname(path.join(dir, entry)), { recursive: true })
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: '0.0.0', bin }))
  writeFileSync(
    path.join(dir, entry),
    "const { writeFileSync } = require('node:fs')\nwriteFileSync(process.argv[2], JSON.stringify({ execPath: process.execPath, args: process.argv.slice(3), cwd: process.cwd() }))\nprocess.exit(4)\n",
  )
}

const binRecord = (file: string) => {
  const record: unknown = JSON.parse(readFileSync(file, 'utf8'))
  return record
}

describe('의존성 패키지 bin 해석', () => {
  it.each([
    { label: '문자열형 bin', name: 'fake-string-bin', bin: 'cli.cjs', entry: 'cli.cjs' },
    {
      label: '객체형 bin',
      name: 'fake-object-bin',
      bin: { other: 'other.cjs', 'fake-object-bin': 'bin/run.cjs' },
      entry: 'bin/run.cjs',
    },
    {
      label: '스코프 패키지의 객체형 bin',
      name: '@fake-scope/tool',
      bin: { tool: 'run.cjs' },
      entry: 'run.cjs',
    },
  ])(
    '$label 은 process.execPath 로 실행하고 인자와 종료 코드를 보존한다',
    ({ name, bin, entry }) => {
      const source = makeSource()
      try {
        installFakePackage(source.repo, name, bin, entry)
        const record = path.join(source.tmpRoot, 'bin-record')

        const { exitCode, logs } = runWrapper(source, [name, record, 'a b', '*', '--flag=x'], {
          slowMount: false,
        })

        expect(exitCode, logs.join('\n')).toBe(4)
        expect(binRecord(record)).toEqual({
          execPath: process.execPath,
          args: ['a b', '*', '--flag=x'],
          cwd: realpathSync(source.repo),
        })
      } finally {
        cleanup(source.repo, source.tmpRoot)
      }
    },
    30_000,
  )

  it('느린 마운트에서는 사본 cwd 에서 원본 node_modules 의 bin 을 실행한다', () => {
    const source = makeSource()
    try {
      installFakePackage(source.repo, 'fake-string-bin', 'cli.cjs', 'cli.cjs')
      const record = path.join(source.tmpRoot, 'bin-record')

      const { exitCode, logs } = runWrapper(source, ['fake-string-bin', record, 'a b'], {
        slowMount: true,
      })

      expect(exitCode, logs.join('\n')).toBe(4)
      expect(binRecord(record)).toEqual({
        execPath: process.execPath,
        args: ['a b'],
        cwd: realpathSync(sandboxOf(source)),
      })
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it('package.json 이 선언한 의존성이 node_modules 에 없으면 실패와 이유를 알린다', () => {
    const source = makeSource()
    try {
      writeFileSync(
        path.join(source.repo, 'package.json'),
        JSON.stringify({ devDependencies: { 'missing-tool': '1.0.0' } }),
      )

      const { exitCode, logs } = runWrapper(source, ['missing-tool', 'run'], { slowMount: false })

      expect(exitCode).not.toBe(0)
      for (const line of logs) expect(line).toMatch(/^\[wiki\] test: /u)
      expect(logs.some((line) => line.includes('missing-tool'))).toBe(true)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 30_000)

  it('패키지에 bin 진입점이 없으면 실패와 이유를 알린다', () => {
    const source = makeSource()
    try {
      const dir = path.join(source.repo, 'node_modules', 'no-bin-tool')
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'no-bin-tool' }))

      const { exitCode, logs } = runWrapper(source, ['no-bin-tool'], { slowMount: false })

      expect(exitCode).not.toBe(0)
      expect(logs.some((line) => line.includes('no-bin-tool') && line.includes('bin'))).toBe(true)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 30_000)
})

describe('사용자 diff 설정과 무관한 패치', () => {
  it('noprefix·mnemonicPrefix·외부 diff·textconv 를 켜도 바이너리를 포함한 사본 상태가 원본과 같다', () => {
    const source = makeSource()
    try {
      const binary = (seed: number) =>
        Buffer.from(Array.from({ length: 64 }, (_, index) => (index * seed) % 256))
      writeFileSync(path.join(source.repo, '.gitattributes'), '*.txt diff=shout\n')
      writeFileSync(path.join(source.repo, 'blob.bin'), binary(3))
      commit(source.repo, 'chore: 속성과 바이너리')
      const userDiffConfig = {
        'diff.noprefix': 'true',
        'diff.mnemonicPrefix': 'true',
        // 실행되면 diff 가 실패하는 외부 diff 와, 내용을 바꿔 보이는 textconv.
        'diff.external': 'false',
        'diff.shout.textconv': 'tr a-z A-Z <',
      }
      for (const [key, value] of Object.entries(userDiffConfig)) {
        git(source.repo, ['config', key, value])
      }
      writeFileSync(path.join(source.repo, 'blob.bin'), binary(7))
      writeFileSync(path.join(source.repo, 'added.bin'), binary(11))
      git(source.repo, ['add', 'added.bin'])
      writeFileSync(path.join(source.repo, 'staged.txt'), 'staged lower case\n')
      git(source.repo, ['add', 'staged.txt'])
      writeFileSync(path.join(source.repo, 'unstaged.txt'), 'unstaged lower case\n')
      const dir = sandboxOf(source)

      const { exitCode, logs } = runWrapper(source, ['true'], { slowMount: true })

      expect(exitCode, logs.join('\n')).toBe(0)
      expect(statusOf(dir)).toEqual(statusOf(source.repo))
      expect(readFileSync(path.join(dir, 'blob.bin')).equals(binary(7))).toBe(true)
      expect(readFileSync(path.join(dir, 'added.bin')).equals(binary(11))).toBe(true)
      expect(staged(dir, 'staged.txt')).toBe('staged lower case')
      expect(worktree(dir, 'unstaged.txt')).toBe('unstaged lower case\n')
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)
})

/** 커밋 셋을 가진 서브모듈용 저장소와 각 커밋 sha. */
function makeSubmoduleOrigin() {
  const origin = initVault()
  const commits = ['one', 'two', 'three'].map((name) => {
    writeFileSync(path.join(origin, 'sub.txt'), `${name}\n`)
    return commit(origin, `chore: ${name}`)
  })
  return { origin, commits }
}

/** 경로 하나를 뺀 status 줄. */
const statusWithout = (dir: string, file: string) =>
  statusOf(dir).filter((line) => !line.endsWith(` ${file}`))

describe('서브모듈 gitlink 와 diff.submodule 설정', () => {
  it('원본이 diff.submodule=log 여도 gitlink 의 커밋·스테이징 상태가 사본 인덱스에 그대로 나타난다', () => {
    const source = makeSource()
    const { origin, commits } = makeSubmoduleOrigin()
    try {
      const [first, second, third] = commits
      expect(third).toBeDefined()
      const module = 'modules/sub'
      const moduleDir = path.join(source.repo, module)
      git(source.repo, [
        '-c',
        'protocol.file.allow=always',
        'submodule',
        'add',
        '-q',
        origin,
        module,
      ])
      git(moduleDir, ['checkout', '-q', String(first)])
      commit(source.repo, 'chore: 서브모듈')
      // 스테이징한 gitlink 변경(first → second)과, 그 위의 스테이징하지 않은 변경(second → third).
      git(moduleDir, ['checkout', '-q', String(second)])
      git(source.repo, ['add', module])
      git(moduleDir, ['checkout', '-q', String(third)])
      // 서브모듈 변경과 함께 옮겨져야 하는 일반 파일 변경.
      writeFileSync(path.join(source.repo, 'staged.txt'), 'staged next to gitlink\n')
      git(source.repo, ['add', 'staged.txt'])
      writeFileSync(path.join(source.repo, 'unstaged.txt'), 'unstaged next to gitlink\n')
      git(source.repo, ['config', 'diff.submodule', 'log'])
      const dir = sandboxOf(source)

      const { exitCode, logs } = runWrapper(source, ['true'], { slowMount: true })

      expect(exitCode, logs.join('\n')).toBe(0)
      expect(git(dir, ['rev-parse', 'HEAD'])).toBe(git(source.repo, ['rev-parse', 'HEAD']))
      // 인덱스의 gitlink(모드 160000 과 sha)가 원본과 같고, 그 sha 는 스테이징한 second 다.
      const gitlink = git(source.repo, ['ls-files', '-s', module])
      expect(gitlink).toBe(`160000 ${String(second)} 0\t${module}`)
      expect(git(dir, ['ls-files', '-s', module])).toBe(gitlink)
      expect(git(dir, ['ls-tree', 'HEAD', module])).toBe(
        git(source.repo, ['ls-tree', 'HEAD', module]),
      )
      // 서브모듈 작업 트리는 채우지 않으므로 gitlink 의 작업 트리 쪽 변경은 비교하지 않는다. 나머지는 같다.
      expect(statusWithout(dir, module)).toEqual(statusWithout(source.repo, module))
      expect(staged(dir, 'staged.txt')).toBe('staged next to gitlink')
      expect(worktree(dir, 'unstaged.txt')).toBe('unstaged next to gitlink\n')
    } finally {
      cleanup(source.repo, source.tmpRoot, origin)
    }
  }, 60_000)
})

/** 원본의 HEAD·인덱스·미커밋·미추적·무시 파일·node_modules 상태. */
function snapshotSource(repo: string) {
  return {
    head: git(repo, ['rev-parse', 'HEAD']),
    index: git(repo, ['ls-files', '-s']),
    status: git(repo, ['status', '--porcelain=v1', '--untracked-files=all', '--ignored']),
    files: Object.fromEntries(
      [
        'partial.txt',
        'unstaged.txt',
        'nested/untracked.txt',
        'ignored.log',
        'node_modules/marker',
      ].map((file) => [file, readFileSync(path.join(repo, file), 'utf8')]),
    ),
  }
}

describe('재사용 전 임시 경로 확인', () => {
  it('사본 위치가 원본을 가리키는 심볼릭 링크면 원본과 링크를 건드리지 않고 실패한다', () => {
    const fixture = makeSource()
    try {
      makeUncommittedChanges(fixture.repo)
      const dir = sandboxOf(fixture)
      symlinkSync(fixture.repo, dir, 'dir')
      const before = snapshotSource(fixture.repo)

      const { exitCode, logs } = runWrapper(fixture, recordingCommand(fixture.trace, 0), {
        slowMount: true,
      })

      expect(exitCode).not.toBe(0)
      expect(existsSync(fixture.trace)).toBe(false)
      expect(logs.length).toBeGreaterThan(0)
      for (const line of logs) expect(line).toMatch(/^\[wiki\] test: /u)
      expect(snapshotSource(fixture.repo)).toEqual(before)
      expect(lstatSync(dir).isSymbolicLink()).toBe(true)
      expect(readlinkSync(dir)).toBe(fixture.repo)
    } finally {
      cleanup(fixture.repo, fixture.tmpRoot)
    }
  }, 60_000)

  it('사본 위치가 원본 .git 을 가리키는 gitfile 로 git 디렉터리를 공유하면 원본과 그 경로를 건드리지 않고 실패한다', () => {
    const fixture = makeSource()
    try {
      makeUncommittedChanges(fixture.repo)
      const dir = sandboxOf(fixture)
      mkdirSync(dir)
      const gitfile = `gitdir: ${path.join(fixture.repo, '.git')}\n`
      writeFileSync(path.join(dir, '.git'), gitfile)
      writeFileSync(path.join(dir, 'keep.txt'), 'keep\n')
      const before = snapshotSource(fixture.repo)

      const { exitCode, logs } = runWrapper(fixture, recordingCommand(fixture.trace, 0), {
        slowMount: true,
      })

      expect(exitCode).not.toBe(0)
      expect(existsSync(fixture.trace)).toBe(false)
      for (const line of logs) expect(line).toMatch(/^\[wiki\] test: /u)
      expect(logs.some((line) => line.includes('Git 디렉터리를 공유'))).toBe(true)
      expect(snapshotSource(fixture.repo)).toEqual(before)
      expect(readdirSync(dir).toSorted()).toEqual(['.git', 'keep.txt'])
      expect(readFileSync(path.join(dir, '.git'), 'utf8')).toBe(gitfile)
      expect(readFileSync(path.join(dir, 'keep.txt'), 'utf8')).toBe('keep\n')
    } finally {
      cleanup(fixture.repo, fixture.tmpRoot)
    }
  }, 60_000)

  it('사본 위치가 원본의 linked worktree 면 원본·그 브랜치·worktree 를 건드리지 않고 실패한다', () => {
    const fixture = makeSource()
    try {
      makeUncommittedChanges(fixture.repo)
      const dir = sandboxOf(fixture)
      git(fixture.repo, ['worktree', 'add', '-q', '-b', 'sandbox-branch', dir])
      writeFileSync(path.join(dir, 'staged.txt'), 'worktree branch commit\n')
      const branchSha = commit(dir, 'chore: worktree 브랜치')
      writeFileSync(path.join(dir, 'unstaged.txt'), 'worktree edit\n')
      const before = snapshotSource(fixture.repo)
      const worktreeStatus = statusOf(dir)

      const { exitCode, logs } = runWrapper(fixture, recordingCommand(fixture.trace, 0), {
        slowMount: true,
      })

      expect(exitCode).not.toBe(0)
      expect(existsSync(fixture.trace)).toBe(false)
      for (const line of logs) expect(line).toMatch(/^\[wiki\] test: /u)
      expect(logs.some((line) => line.includes('Git 공통 디렉터리를 공유'))).toBe(true)
      expect(snapshotSource(fixture.repo)).toEqual(before)
      expect(git(fixture.repo, ['rev-parse', 'refs/heads/sandbox-branch'])).toBe(branchSha)
      expect(git(dir, ['rev-parse', 'HEAD'])).toBe(branchSha)
      expect(statusOf(dir)).toEqual(worktreeStatus)
      expect(worktree(dir, 'unstaged.txt')).toBe('worktree edit\n')
    } finally {
      cleanup(fixture.repo, fixture.tmpRoot)
    }
  }, 60_000)
})

/** 인덱스에 든 blob id(내용 바이트가 같으면 같다). */
const indexBlob = (dir: string, file: string) => git(dir, ['ls-files', '-s', file])

describe('사용자 apply·diff 설정과 무관한 패치', () => {
  it.each([
    // error 는 적용을 거부해 원래 내용이 남고, fix 는 줄 끝 공백을 떼고 적용해 역시 원래 내용이 된다.
    ['error', { applied: false, content: 'one\ntwo\nthree\n' }],
    ['fix', { applied: true, content: 'one\ntwo\nthree\n' }],
  ])(
    '사본 git 이 읽는 전역 설정에 apply.whitespace=%s 가 있어도 줄 끝 공백 변경이 바이트 그대로 옮겨진다',
    (mode, control) => {
      const fixture = makeSource()
      try {
        writeFileSync(path.join(fixture.repo, 'ws.txt'), 'one\ntwo\nthree\n')
        commit(fixture.repo, 'chore: 공백 파일')
        writeFileSync(path.join(fixture.repo, 'ws.txt'), 'one\ntwo   \nthree\n')
        git(fixture.repo, ['add', 'ws.txt'])
        writeFileSync(path.join(fixture.repo, 'ws.txt'), 'one\ntwo   \nthree\t\n')
        // 원본 로컬 config 가 아니라 전역 설정 파일로 넣어야 사본에서 도는 git apply 도 이 설정을 읽는다.
        const globalConfig = path.join(fixture.tmpRoot, 'global.gitconfig')
        writeFileSync(globalConfig, `[apply]\n\twhitespace = ${mode}\n`)
        const env = { ...process.env, GIT_CONFIG_GLOBAL: globalConfig }
        const dir = sandboxOf(fixture)

        const { exitCode, logs } = runWrapper(fixture, ['true'], { slowMount: true, env })

        expect(exitCode, logs.join('\n')).toBe(0)
        expect(indexBlob(dir, 'ws.txt')).toBe(indexBlob(fixture.repo, 'ws.txt'))
        expect(readFileSync(path.join(dir, 'ws.txt'))).toEqual(
          readFileSync(path.join(fixture.repo, 'ws.txt')),
        )
        expect(statusOf(dir)).toEqual(statusOf(fixture.repo))

        // 대조: 같은 스테이징 패치를 같은 설정으로 옵션 없이 적용하면 실패(error)하거나 공백이 고쳐져
        // 바이트가 달라진다(fix). 위의 같음이 설정이 꺼져 있어서가 아님을 보인다.
        // 대조 패치도 문맥을 고정한다. 호출자의 GIT_DIFF_OPTS 가 명령행보다 우선해 문맥 없는 패치를
        // 만들면 공백 설정과 무관하게 적용이 실패한다.
        const diffEnv = Object.fromEntries(
          Object.entries(process.env).filter(([key]) => key !== 'GIT_DIFF_OPTS'),
        )
        const patch = spawnSync('git', ['diff', '--cached', '--binary', '--unified=3', 'ws.txt'], {
          cwd: fixture.repo,
          encoding: 'utf8',
          env: diffEnv,
        }).stdout
        const controlDir = path.join(fixture.tmpRoot, 'control')
        git(fixture.tmpRoot, ['clone', '-q', fixture.repo, controlDir])
        const plain = spawnSync('git', ['apply', '--index'], {
          cwd: controlDir,
          encoding: 'utf8',
          input: patch,
          env,
        })
        const applied = {
          applied: plain.status === 0,
          content: readFileSync(path.join(controlDir, 'ws.txt'), 'utf8'),
        }
        expect(applied, plain.stderr).toEqual(control)
        expect(applied.content).not.toBe('one\ntwo   \nthree\n')
      } finally {
        cleanup(fixture.repo, fixture.tmpRoot)
      }
    },
    60_000,
  )

  it('env 의 GIT_DIFF_OPTS=--unified=0 과 원본의 diff.context=0 에도 중간 줄 변경이 옮겨지고 입력 env 는 그대로다', () => {
    const fixture = makeSource()
    try {
      const lines = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7']
      writeFileSync(path.join(fixture.repo, 'mid.txt'), `${lines.join('\n')}\n`)
      commit(fixture.repo, 'chore: 중간 줄 파일')
      git(fixture.repo, ['config', 'diff.context', '0'])
      writeFileSync(
        path.join(fixture.repo, 'mid.txt'),
        `${lines.map((line) => (line === 'l3' ? 'staged l3' : line)).join('\n')}\n`,
      )
      git(fixture.repo, ['add', 'mid.txt'])
      writeFileSync(
        path.join(fixture.repo, 'mid.txt'),
        `${lines
          .map((line) => {
            if (line === 'l3') return 'staged l3'
            return line === 'l5' ? 'unstaged l5' : line
          })
          .join('\n')}\n`,
      )
      const env = { ...process.env, GIT_DIFF_OPTS: '--unified=0' }
      const envBefore = { ...env }
      const logs: string[] = []
      const dir = sandboxOf(fixture)

      const exitCode = main({
        env,
        repo: fixture.repo,
        argv: ['true'],
        tmpRoot: fixture.tmpRoot,
        slowMount: true,
        log: (line: string) => {
          logs.push(line)
        },
      })

      expect(exitCode, logs.join('\n')).toBe(0)
      expect(indexBlob(dir, 'mid.txt')).toBe(indexBlob(fixture.repo, 'mid.txt'))
      expect(worktree(dir, 'mid.txt')).toBe(worktree(fixture.repo, 'mid.txt'))
      expect(statusOf(dir)).toEqual(statusOf(fixture.repo))
      expect(env).toEqual(envBefore)
    } finally {
      cleanup(fixture.repo, fixture.tmpRoot)
    }
  }, 60_000)
})

describe('재진입 방지', () => {
  it('임시 위치도 느린 마운트로 판정되면 사본을 만들지 않고 명령도 돌리지 않으며 실패를 알린다', () => {
    const source = makeSource()
    try {
      const asked: string[] = []

      // 원본과 임시 위치가 모두 느리다고 판정한다 — 원본 판정으로 사본 경로에 들어간 뒤 막혀야 한다.
      const { exitCode, logs } = runWrapper(source, recordingCommand(source.trace, 0, 'unused'), {
        isSlow: (dir: string) => {
          asked.push(dir)
          return true
        },
      })

      expect(exitCode).not.toBe(0)
      expect(asked).toContain(source.repo)
      expect(asked).toContain(source.tmpRoot)
      expect(existsSync(sandboxOf(source))).toBe(false)
      expect(existsSync(source.trace)).toBe(false)
      expect(logs.length).toBeGreaterThan(0)
      for (const line of logs) expect(line).toMatch(/^\[wiki\] test: /u)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  })
})

describe('자식 프로세스 오류', () => {
  it('없는 명령은 실패하고 명령 이름과 원인을 알린다', () => {
    const source = makeSource()
    try {
      const { exitCode, logs } = runWrapper(source, ['wiki-no-such-command', 'arg'], {
        slowMount: false,
      })

      expect(exitCode).not.toBe(0)
      for (const line of logs) expect(line).toMatch(/^\[wiki\] test: /u)
      expect(
        logs.some((line) => line.includes('wiki-no-such-command') && line.includes('ENOENT')),
      ).toBe(true)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  })

  it.each([false, true])(
    '신호로 끝난 명령은 실패하고 신호를 알린다(느린 마운트 %s)',
    (slow) => {
      const source = makeSource()
      try {
        const { exitCode, logs } = runWrapper(source, ['sh', '-c', 'kill -TERM $$'], {
          slowMount: slow,
        })

        expect(exitCode).not.toBe(0)
        expect(logs.some((line) => line.includes('SIGTERM'))).toBe(true)
      } finally {
        cleanup(source.repo, source.tmpRoot)
      }
    },
    60_000,
  )

  it.each([0, 1, 42])('정상 종료 코드 %s 는 그대로 돌려준다', (code) => {
    const source = makeSource()
    try {
      expect(
        runWrapper(source, ['sh', '-c', `exit ${String(code)}`], { slowMount: false }).exitCode,
      ).toBe(code)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  })
})
