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
//   · 느리면 사본 위치는 `<tmpRoot>/sas-wiki-test-<원본 절대 경로의 sha256 앞 12자>` 다. 사본의 HEAD 는
//     원본 HEAD 와 같고 커밋을 만들지 않는다. 원본의 스테이징·미스테이징·미추적·삭제 변경이 인덱스
//     상태까지 그대로 나타나고, gitignore 대상은 옮기지 않는다. `node_modules` 는 원본의 것을 가리키는
//     심볼릭 링크다. 같은 원본은 같은 사본을 재사용하되(`.git` 유지) 지난 실행의 잔여물은 지운다.
//   · 로그 줄은 모두 `[wiki] test: ` 로 시작한다(사본 위치 등).
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { sandboxPath } from '../lib/sandbox.ts'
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

function runWrapper(source: Source, argv: string[], slowMount?: boolean) {
  const logs: string[] = []
  const exitCode = main({
    repo: source.repo,
    argv,
    tmpRoot: source.tmpRoot,
    ...(slowMount !== undefined && { slowMount }),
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
      const logs: string[] = []

      const exitCode = main({
        repo: source.repo,
        argv: ['vitest', 'run', '--config', 'vitest.harness.config.ts'],
        tmpRoot: source.tmpRoot,
        slowMount: false,
        log: (line: string) => {
          logs.push(line)
        },
        run: (command: string, args: readonly string[], cwd: string) => {
          calls.push({ command, args, cwd })
          return 9
        },
      })

      expect(exitCode).toBe(9)
      expect(calls).toEqual([
        {
          command: 'vitest',
          args: ['run', '--config', 'vitest.harness.config.ts'],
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
  it('사본 cwd 에서 명령을 돌리고 인자와 종료 코드를 그대로 전달한다', () => {
    const source = makeSource()
    try {
      const argv = recordingCommand(source.trace, 3, 'a b', '--flag=x', '*')

      const { exitCode, logs } = runWrapper(source, argv, true)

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

      expect(runWrapper(source, ['true'], true).exitCode).toBe(0)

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

      expect(runWrapper(source, ['true'], true).exitCode).toBe(0)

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
      expect(runWrapper(source, ['true'], true).exitCode).toBe(0)
      // 다시 클론하면 사라지는 표식과, 지난 실행이 남긴 잔여물.
      writeFileSync(path.join(dir, '.git', 'sandbox-probe'), 'kept if reused\n')
      writeFileSync(path.join(dir, 'leftover.txt'), 'leftover\n')
      writeFileSync(path.join(dir, 'ignored.log'), 'written by last run\n')
      writeFileSync(path.join(dir, 'staged.txt'), 'edited inside sandbox\n')
      // 그사이 원본은 커밋하고 다른 미커밋 변경을 만든다.
      const head = commit(source.repo, 'chore: 변경 커밋')
      writeFileSync(path.join(source.repo, 'staged.txt'), 'second round\n')

      expect(runWrapper(source, ['true'], true).exitCode).toBe(0)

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
