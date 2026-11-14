// @vitest-environment node
//
// prePushSandbox — 저장소가 WSL 9p 로 연결된 Windows 드라이브(v9fs) 위에 있을 때 pre-push 훅이 부르는
// 도구. 파일 I/O 가 느린 원본 작업 트리 대신, push 대상 커밋을 Linux 임시 폴더의 클론에 받아 그
// 커밋의 `.husky/pre-push` 를 클론 안에서 다시 돈다.
//
// 계약:
//   · 표준 입력은 git 이 pre-push 에 넘기는 `<local ref> <local sha> <remote ref> <remote sha>` 줄들이다.
//     삭제 push(local sha 가 0 40자)는 검사할 커밋이 없으므로 빼고, 같은 커밋은 한 번만 검사한다.
//     검사할 커밋이 없으면 클론 없이 0 으로 끝나고, 줄 형식이 틀리면 클론 없이 실패로 끝난다.
//   · 클론 위치는 `<tmpRoot>/sas-wiki-push-<원본 절대 경로 슬러그>` 다. 같은 원본은 같은
//     클론을 재사용해 처음 한 번만 클론 비용을 낸다.
//   · 클론 작업 트리는 push 대상 커밋 그대로다. 원본의 미커밋 변경과 클론에 남은 지난 잔여물은
//     섞이지 않는다. `node_modules` 는 원본의 것을 가리키는 심볼릭 링크다.
//   · 커밋마다 클론의 `.husky/pre-push` 를 돌고, 0 이 아닌 종료 코드는 그대로 돌려주며 뒤 커밋은
//     검사하지 않는다.
//   · 진행 상황은 `[wiki] pre-push:` 로 시작하는 줄로 알린다(클론 위치, 검사 커밋).
//   · `env` 는 필수다. 원본을 가리키는 GIT_DIR 같은 저장소 지정 변수는 클론 작업과 훅에 넘기지 않는다.
//   · 같은 클론은 한 번에 한 실행만 쓴다(살아 있는 실행의 잠금이면 즉시 실패, 끝나면 잠금을 푼다).
//   · 훅이 신호로 끝나면 0 이 아닌 값과 신호를 알린다.
//   · 이미 있는 클론 위치가 원본 안이거나 자기 저장소의 최상위가 아니면, 원본과 그 경로를 건드리지 않고
//     훅 없이 실패한다.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { lockSandbox } from '../lib/sandbox.ts'
import { main, parsePushRefs, sandboxDir } from '../prePushSandbox.ts'
import { cleanup, commit, git, initVault } from '../test-utils/tmpGitVault.ts'

const ZERO = '0'.repeat(40)
const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const C = 'c'.repeat(40)

/** git 이 pre-push 표준 입력에 쓰는 한 줄. */
const pushLine = (localSha: string, ref = 'refs/heads/main', remoteSha = ZERO) =>
  `${ref} ${localSha} ${ref} ${remoteSha}\n`

describe('parsePushRefs — pre-push 표준 입력', () => {
  it('push 대상 local sha 를 입력 순서대로 돌려준다', () => {
    expect(parsePushRefs(pushLine(A) + pushLine(B, 'refs/heads/topic', C))).toEqual([A, B])
  })

  it('삭제 push(local sha 가 0 40자)는 뺀다', () => {
    expect(parsePushRefs(`(delete) ${ZERO} refs/heads/old ${C}\n${pushLine(A)}`)).toEqual([A])
  })

  it('여러 ref 가 같은 커밋을 가리키면 한 번만 돌려준다', () => {
    expect(parsePushRefs(pushLine(A) + pushLine(A, 'refs/tags/v1') + pushLine(B))).toEqual([A, B])
  })

  it.each([
    ['빈 입력', ''],
    ['빈 줄만', '\n\n'],
    ['삭제 push 만', `(delete) ${ZERO} refs/heads/old ${C}\n`],
  ])('%s 이면 빈 목록이다', (_label, input) => {
    expect(parsePushRefs(input)).toEqual([])
  })

  it.each([
    ['필드가 셋', `refs/heads/main ${A} refs/heads/main\n`],
    ['필드가 다섯', `refs/heads/main ${A} refs/heads/main ${B} extra\n`],
    ['sha 가 16진수가 아님', `refs/heads/main ${'z'.repeat(40)} refs/heads/main ${B}\n`],
    ['sha 가 짧음', `refs/heads/main ${'a'.repeat(39)} refs/heads/main ${B}\n`],
  ])('%s 면 오류를 던진다', (_label, input) => {
    expect(() => parsePushRefs(input)).toThrow(Error)
  })
})

describe('sandboxDir — 클론 위치', () => {
  it('<tmpRoot>/sas-wiki-push-<원본 절대 경로 슬러그> 다', () => {
    expect(sandboxDir('/workspace', '/sandbox-root')).toBe('/sandbox-root/sas-wiki-push-workspace')
    expect(sandboxDir('/', '/sandbox-root')).toBe('/sandbox-root/sas-wiki-push-root')
  })

  it('같은 원본은 같은 위치, 다른 원본은 다른 위치다', () => {
    expect(sandboxDir('/repo/one', '/t')).toBe(sandboxDir('/repo/one', '/t'))
    expect(sandboxDir('/repo/one', '/t')).not.toBe(sandboxDir('/repo/two', '/t'))
    expect(sandboxDir('/repo/one', '/t')).toBe('/t/sas-wiki-push-repo-one')
  })
})

interface Source {
  repo: string
  tmpRoot: string
  trace: string
}

/**
 * 원본 저장소를 만든다. 커밋에 든 `.husky/pre-push` 는 실제 게이트 대신, 클론 안에서 돈 위치와 HEAD 를
 * trace 에 남기고 커밋된 `hook-exit` 값으로 끝난다. `node_modules` 는 원본에만 있고 커밋하지 않는다.
 */
function makeSource(): Source {
  const repo = initVault()
  const tmpRoot = mkdtempSync(path.join(tmpdir(), 'wiki-sandbox-root-'))
  const trace = path.join(tmpRoot, 'trace')
  mkdirSync(path.join(repo, '.husky'))
  writeFileSync(
    path.join(repo, '.husky', 'pre-push'),
    `pwd -P >> '${trace}'\ngit rev-parse HEAD >> '${trace}'\nexit "$(cat hook-exit)"\n`,
  )
  writeFileSync(path.join(repo, '.gitignore'), 'node_modules\n')
  mkdirSync(path.join(repo, 'node_modules'))
  writeFileSync(path.join(repo, 'node_modules', 'marker'), 'original node_modules\n')
  return { repo, tmpRoot, trace }
}

/** 원본에 `content.txt`·`hook-exit` 를 쓰고 커밋한 sha. */
function commitState(repo: string, content: string, hookExit = 0): string {
  writeFileSync(path.join(repo, 'content.txt'), content)
  writeFileSync(path.join(repo, 'hook-exit'), `${String(hookExit)}\n`)
  return commit(repo, `chore: ${content}`)
}

/** 클론 안 훅이 남긴 (실행 위치, HEAD) 쌍. */
function hookRuns(trace: string) {
  if (!existsSync(trace)) return []
  const recorded = readFileSync(trace, 'utf8').trim().split('\n')
  const runs: { cwd: string | undefined; head: string | undefined }[] = []
  for (let index = 0; index < recorded.length; index += 2) {
    runs.push({ cwd: recorded[index], head: recorded[index + 1] })
  }
  return runs
}

function runSandbox(
  source: Source,
  stdin: string,
  options: Partial<Pick<Parameters<typeof main>[0], 'env' | 'isSlow'>> = {},
) {
  const logs: string[] = []
  const exitCode = main({
    env: { ...process.env },
    repo: source.repo,
    stdin,
    tmpRoot: source.tmpRoot,
    ...options,
    log: (line: string) => {
      logs.push(line)
    },
  })
  return { exitCode, logs }
}

describe('main — 임시 클론에서 push 대상 커밋 검사', () => {
  it('처음에는 클론을 만들고, 작업 트리를 push 커밋 그대로 두고 그 안에서 훅을 돈다', () => {
    const source = makeSource()
    try {
      const sha = commitState(source.repo, 'committed\n')
      // 원본의 미커밋 변경 — 클론에 섞이면 안 된다.
      writeFileSync(path.join(source.repo, 'content.txt'), 'uncommitted edit\n')
      writeFileSync(path.join(source.repo, 'untracked.txt'), 'untracked\n')
      const dir = sandboxDir(source.repo, source.tmpRoot)

      const { exitCode, logs } = runSandbox(source, pushLine(sha))

      expect(exitCode).toBe(0)
      expect(git(dir, ['rev-parse', 'HEAD'])).toBe(sha)
      expect(readFileSync(path.join(dir, 'content.txt'), 'utf8')).toBe('committed\n')
      expect(existsSync(path.join(dir, 'untracked.txt'))).toBe(false)
      expect(hookRuns(source.trace)).toEqual([{ cwd: realpathSync(dir), head: sha }])
      expect(logs.length).toBeGreaterThan(0)
      for (const line of logs) expect(line).toMatch(/^\[wiki\] pre-push: /u)
      expect(logs.some((line) => line.includes(dir))).toBe(true)
      expect(logs.some((line) => line.includes(sha))).toBe(true)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it('클론의 node_modules 는 원본 node_modules 를 가리키는 심볼릭 링크다', () => {
    const source = makeSource()
    try {
      const sha = commitState(source.repo, 'committed\n')
      const dir = sandboxDir(source.repo, source.tmpRoot)

      expect(runSandbox(source, pushLine(sha)).exitCode).toBe(0)

      const link = path.join(dir, 'node_modules')
      expect(lstatSync(link).isSymbolicLink()).toBe(true)
      expect(realpathSync(link)).toBe(realpathSync(path.join(source.repo, 'node_modules')))
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it('두 번째부터는 같은 클론을 재사용해 새 커밋을 받고, 클론에 남은 잔여물은 지운다', () => {
    const source = makeSource()
    try {
      const first = commitState(source.repo, 'first\n')
      const dir = sandboxDir(source.repo, source.tmpRoot)
      expect(runSandbox(source, pushLine(first)).exitCode).toBe(0)
      // 다시 클론하면 사라지는 표식과, 지난 검사가 남긴 잔여물.
      writeFileSync(path.join(dir, '.git', 'sandbox-probe'), 'kept if reused\n')
      writeFileSync(path.join(dir, 'leftover.txt'), 'leftover\n')
      writeFileSync(path.join(dir, 'content.txt'), 'edited inside clone\n')
      const second = commitState(source.repo, 'second\n')

      const { exitCode } = runSandbox(source, pushLine(second))

      expect(exitCode).toBe(0)
      expect(existsSync(path.join(dir, '.git', 'sandbox-probe'))).toBe(true)
      expect(git(dir, ['rev-parse', 'HEAD'])).toBe(second)
      expect(readFileSync(path.join(dir, 'content.txt'), 'utf8')).toBe('second\n')
      expect(existsSync(path.join(dir, 'leftover.txt'))).toBe(false)
      expect(lstatSync(path.join(dir, 'node_modules')).isSymbolicLink()).toBe(true)
      expect(hookRuns(source.trace).map((run) => run.head)).toEqual([first, second])
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it('클론 훅의 0 이 아닌 종료 코드를 그대로 돌려준다', () => {
    const source = makeSource()
    try {
      const sha = commitState(source.repo, 'failing\n', 3)

      expect(runSandbox(source, pushLine(sha)).exitCode).toBe(3)
      expect(hookRuns(source.trace).map((run) => run.head)).toEqual([sha])
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it('여러 커밋은 입력 순서대로 검사하고, 실패한 커밋 뒤는 검사하지 않는다', () => {
    const source = makeSource()
    try {
      const passing = commitState(source.repo, 'passing\n', 0)
      git(source.repo, ['branch', 'passing'])
      const failing = commitState(source.repo, 'failing\n', 4)
      git(source.repo, ['branch', 'failing'])
      const later = commitState(source.repo, 'later\n', 0)

      const stdin =
        pushLine(passing, 'refs/heads/passing') +
        pushLine(failing, 'refs/heads/failing') +
        pushLine(later)
      const { exitCode } = runSandbox(source, stdin)

      expect(exitCode).toBe(4)
      expect(hookRuns(source.trace).map((run) => run.head)).toEqual([passing, failing])
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it.each([
    ['빈 입력', ''],
    ['삭제 push 만', `(delete) ${ZERO} refs/heads/old ${C}\n`],
  ])('%s 이면 클론 없이 0 으로 끝난다', (_label, stdin) => {
    const source = makeSource()
    try {
      const dir = sandboxDir(source.repo, source.tmpRoot)

      expect(runSandbox(source, stdin).exitCode).toBe(0)
      expect(existsSync(dir)).toBe(false)
      expect(hookRuns(source.trace)).toEqual([])
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  })

  it('입력 형식이 틀리면 클론 없이 실패로 끝나고 이유를 알린다', () => {
    const source = makeSource()
    try {
      const dir = sandboxDir(source.repo, source.tmpRoot)

      const { exitCode, logs } = runSandbox(source, 'not a pre-push line\n')

      expect(exitCode).not.toBe(0)
      expect(existsSync(dir)).toBe(false)
      expect(logs.some((line) => line.startsWith('[wiki] pre-push: '))).toBe(true)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  })
})

/** 원본의 HEAD·인덱스·미커밋·미추적·무시 파일·node_modules 상태. */
function snapshotSource(repo: string) {
  return {
    head: git(repo, ['rev-parse', 'HEAD']),
    index: git(repo, ['ls-files', '-s']),
    status: git(repo, ['status', '--porcelain=v1', '--untracked-files=all', '--ignored']),
    content: readFileSync(path.join(repo, 'content.txt'), 'utf8'),
    untracked: readFileSync(path.join(repo, 'untracked.txt'), 'utf8'),
    nodeModules: readFileSync(path.join(repo, 'node_modules', 'marker'), 'utf8'),
  }
}

/** 커밋 하나 위에 스테이징·미스테이징·미추적 변경을 둔 원본과 그 push 줄. */
function makeDirtySource() {
  const fixture = makeSource()
  const sha = commitState(fixture.repo, 'committed\n')
  writeFileSync(path.join(fixture.repo, 'content.txt'), 'staged edit\n')
  git(fixture.repo, ['add', 'content.txt'])
  writeFileSync(path.join(fixture.repo, 'content.txt'), 'unstaged edit\n')
  writeFileSync(path.join(fixture.repo, 'untracked.txt'), 'untracked\n')
  return { fixture, stdin: pushLine(sha) }
}

/** 문제 경로를 클론 위치로 두고 main 을 돌린다. */
function runAt(fixture: Source, stdin: string, tmpRoot: string) {
  const logs: string[] = []
  const exitCode = main({
    env: { ...process.env },
    repo: fixture.repo,
    stdin,
    tmpRoot,
    log: (line: string) => {
      logs.push(line)
    },
  })
  return { exitCode, logs }
}

describe('main — 재사용 전 클론 경로 확인', () => {
  it('클론 위치가 원본 안이면 원본과 그 경로를 건드리지 않고 훅 없이 실패한다', () => {
    const { fixture, stdin } = makeDirtySource()
    try {
      // tmpRoot 를 원본으로 주면 클론 위치가 원본 안의 경로가 된다.
      const dir = sandboxDir(fixture.repo, fixture.repo)
      mkdirSync(dir)
      writeFileSync(path.join(dir, 'keep.txt'), 'keep\n')
      const before = snapshotSource(fixture.repo)

      const { exitCode, logs } = runAt(fixture, stdin, fixture.repo)

      expect(exitCode).not.toBe(0)
      expect(hookRuns(fixture.trace)).toEqual([])
      for (const line of logs) expect(line).toMatch(/^\[wiki\] pre-push: /u)
      expect(logs.some((line) => line.includes('원본 안'))).toBe(true)
      expect(snapshotSource(fixture.repo)).toEqual(before)
      expect(readdirSync(dir)).toEqual(['keep.txt'])
    } finally {
      cleanup(fixture.repo, fixture.tmpRoot)
    }
  }, 60_000)

  it('클론 위치가 다른 저장소의 하위 폴더(최상위가 자신이 아님)면 원본과 그 경로를 건드리지 않고 실패한다', () => {
    const { fixture, stdin } = makeDirtySource()
    const other = initVault()
    try {
      const dir = sandboxDir(fixture.repo, other)
      mkdirSync(dir)
      writeFileSync(path.join(dir, 'keep.txt'), 'keep\n')
      const before = snapshotSource(fixture.repo)

      const { exitCode, logs } = runAt(fixture, stdin, other)

      expect(exitCode).not.toBe(0)
      expect(hookRuns(fixture.trace)).toEqual([])
      for (const line of logs) expect(line).toMatch(/^\[wiki\] pre-push: /u)
      expect(logs.some((line) => line.includes('최상위'))).toBe(true)
      expect(snapshotSource(fixture.repo)).toEqual(before)
      expect(readdirSync(dir)).toEqual(['keep.txt'])
      expect(readdirSync(other).toSorted()).toEqual(['.git', path.basename(dir)].toSorted())
    } finally {
      cleanup(fixture.repo, fixture.tmpRoot, other)
    }
  }, 60_000)
})

describe('main — 재진입 방지', () => {
  it('임시 위치가 느린 마운트로 판정되면 클론을 만들지 않고 훅도 돌리지 않으며 실패를 알린다', () => {
    const source = makeSource()
    try {
      const sha = commitState(source.repo, 'committed\n')
      const asked: string[] = []

      const { exitCode, logs } = runSandbox(source, pushLine(sha), {
        isSlow: (dir: string) => {
          asked.push(dir)
          return true
        },
      })

      expect(exitCode).not.toBe(0)
      expect(asked).toContain(source.tmpRoot)
      expect(existsSync(sandboxDir(source.repo, source.tmpRoot))).toBe(false)
      expect(hookRuns(source.trace)).toEqual([])
      expect(logs.length).toBeGreaterThan(0)
      for (const line of logs) expect(line).toMatch(/^\[wiki\] pre-push: /u)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 30_000)
})

describe('main — 원본 Git 환경 격리·잠금·신호', () => {
  it('env 의 GIT_DIR·GIT_WORK_TREE·GIT_INDEX_FILE 이 원본을 가리켜도 원본은 그대로이고 클론 훅에 넘기지 않는다', () => {
    const source = makeSource()
    try {
      const envFile = path.join(source.tmpRoot, 'hook-env')
      // 이 커밋의 훅은 받은 환경 전체를 남긴다.
      writeFileSync(path.join(source.repo, '.husky', 'pre-push'), `env > '${envFile}'\n`)
      const sha = commitState(source.repo, 'committed\n')
      writeFileSync(path.join(source.repo, 'content.txt'), 'uncommitted edit\n')
      git(source.repo, ['add', 'content.txt'])
      writeFileSync(path.join(source.repo, 'content.txt'), 'unstaged edit\n')
      const status = git(source.repo, ['status', '--porcelain=v1', '--untracked-files=all'])
      const gitDir = path.join(source.repo, '.git')

      const { exitCode, logs } = runSandbox(source, pushLine(sha), {
        env: {
          ...process.env,
          GIT_DIR: gitDir,
          GIT_WORK_TREE: source.repo,
          GIT_INDEX_FILE: path.join(gitDir, 'index'),
          WIKI_PASS_THROUGH: 'kept',
        },
      })

      expect(exitCode, logs.join('\n')).toBe(0)
      expect(git(source.repo, ['rev-parse', 'HEAD'])).toBe(sha)
      expect(git(source.repo, ['status', '--porcelain=v1', '--untracked-files=all'])).toBe(status)
      expect(git(source.repo, ['show', ':content.txt'])).toBe('uncommitted edit')
      expect(readFileSync(path.join(source.repo, 'content.txt'), 'utf8')).toBe('unstaged edit\n')
      expect(git(sandboxDir(source.repo, source.tmpRoot), ['rev-parse', 'HEAD'])).toBe(sha)
      const names = readFileSync(envFile, 'utf8')
        .split('\n')
        .map((line) => line.split('=', 1)[0])
      expect(names).not.toContain('GIT_DIR')
      expect(names).not.toContain('GIT_WORK_TREE')
      expect(names).not.toContain('GIT_INDEX_FILE')
      expect(names).toContain('WIKI_PASS_THROUGH')
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it('살아 있는 실행이 잠근 클론이면 훅을 돌리지 않고 "다른 실행" 으로 실패하며, 끝난 뒤 잠금이 남지 않는다', () => {
    const source = makeSource()
    try {
      const sha = commitState(source.repo, 'committed\n')
      const dir = sandboxDir(source.repo, source.tmpRoot)
      // 이 테스트 프로세스가 살아 있는 소유자다.
      const release = lockSandbox(dir)
      let blocked: ReturnType<typeof runSandbox>
      try {
        blocked = runSandbox(source, pushLine(sha))
      } finally {
        release()
      }

      expect(blocked.exitCode).not.toBe(0)
      expect(hookRuns(source.trace)).toEqual([])
      expect(blocked.logs.some((line) => line.includes('다른 실행'))).toBe(true)
      for (const line of blocked.logs) expect(line).toMatch(/^\[wiki\] pre-push: /u)

      const failing = commitState(source.repo, 'failing\n', 3)
      expect(runSandbox(source, pushLine(failing)).exitCode).toBe(3)
      // 다시 잠글 수 있으면 실패한 실행도 잠금을 풀었다.
      expect(() => {
        lockSandbox(dir)()
      }).not.toThrow()
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)

  it('클론 훅이 신호로 끝나면 실패하고 신호를 알린다', () => {
    const source = makeSource()
    try {
      writeFileSync(path.join(source.repo, '.husky', 'pre-push'), 'kill -TERM $$\n')
      const sha = commitState(source.repo, 'signalled\n')

      const { exitCode, logs } = runSandbox(source, pushLine(sha))

      expect(exitCode).not.toBe(0)
      expect(logs.some((line) => line.includes('SIGTERM'))).toBe(true)
    } finally {
      cleanup(source.repo, source.tmpRoot)
    }
  }, 60_000)
})
