// @vitest-environment node
//
// sandbox — 느린 마운트 위 저장소의 검사를 Linux 임시 폴더에서 돌릴 때 쓰는 공용 도우미.
//
// 계약:
//   isSlowMount(dir, statfs?) — `dir` 의 파일시스템 종류가 Linux V9FS_MAGIC(0x01021997, WSL 9p 로
//     연결된 Windows 드라이브)이면 true. 판단이 안 되면(경로 없음 등 statfs 오류) 던지지 않고 false.
//     statfs 는 시험용 주입점이고 기본은 `fs.statfsSync` 다.
//   sandboxPath(prefix, repo, tmpRoot) — `<tmpRoot>/<prefix>-<repo 절대 경로 슬러그>`. 슬러그는 영숫자가
//     아닌 연속을 `-` 하나로 바꾸고 앞뒤 `-` 를 뗀 것이며, 비면 `root` 다(scripts 는 해시 내장 모듈을
//     열지 않는다는 기존 가드를 따른다). 같은 저장소는 같은 위치를 재사용한다. push 검사와 test 실행은
//     접두어로 위치를 나눈다.
//   linkNodeModules(repo, dir) — `<dir>/node_modules` 를 `<repo>/node_modules` 를 가리키는 심볼릭 링크로
//     맞춘다. 없거나 다른 곳을 가리키거나 링크가 아니면 바꾸고, 이미 맞으면 그대로 둔다.
//   sandboxEnv(runGit, env) — `git rev-parse --local-env-vars` 가 알려 준 저장소 지정 변수를 빼고 pnpm 의
//     실행 전 의존성 검사(`pnpm_config_verify_deps_before_run`)를 끈 새 환경. 입력은 바꾸지 않는다.
//   safeDirectoryArgs(repo, runGit) — 원본 경로와 그 git 디렉터리(`rev-parse --absolute-git-dir`, 실패·빈
//     값이면 `<repo>/.git`)를 safe.directory 로 넘기는 `-c` 인자.
//   commandStatus(command, result, log) — 정상 종료 코드는 그대로, 실행 실패·신호·코드 없음은 1 과 이유.
//   lockSandbox(dir) — pid 한 줄을 담은 파일 `<dir>.lock` 을 배타적으로 게시해 잠그고 해제 함수를 돌려준다.
//     살아 있는 pid(신호 권한 없음 포함)면 "다른 실행" 오류, 죽은 pid 면 회수해 자기 pid 로 잡는다. 내용이
//     pid 가 아니면 한 번 다시 본 뒤 사용 중으로 실패한다. 해제는 잠금이 자기 pid 일 때만 지운다.
//     게시용 임시 파일과 회수 때 옮긴 잠금은 남기지 않는다.
//   validateSandbox(repo, dir, source, git) — 이미 있는 임시 경로를 재사용하기 전에, 심볼릭 링크가 아닌
//     디렉터리이고 원본과 같지도 원본 안에도 있지 않으며, 그 경로가 자기 저장소의 최상위이고 git
//     디렉터리와 공통 git 디렉터리(linked worktree 면 원본과 같다)가 원본과 다른지 확인한다. 어긋나면
//     아무것도 바꾸지 않고 던진다.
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
  statfsSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { cleanup, commit, git, initVault } from '#scripts/test-utils/tmpGitVault'

import {
  commandStatus,
  isSlowMount,
  linkNodeModules,
  lockSandbox,
  safeDirectoryArgs,
  sandboxEnv,
  sandboxPath,
  validateSandbox,
} from '../sandbox.ts'

const V9FS_MAGIC = 0x01_02_19_97
const OVERLAYFS_MAGIC = 0x79_4c_76_30
const TMPFS_MAGIC = 0x01_02_19_94

/** 판정할 수 없는 경로를 흉내 내는 statfs. */
const failingStatfs = () => {
  throw new Error('ENOENT')
}

describe('isSlowMount — 느린 마운트 판정', () => {
  it('파일시스템 종류가 V9FS_MAGIC 이면 true 다', () => {
    expect(isSlowMount('/repo', () => ({ type: V9FS_MAGIC }))).toBe(true)
  })

  it.each([
    ['overlayfs', OVERLAYFS_MAGIC],
    ['tmpfs', TMPFS_MAGIC],
  ])('%s 면 false 다', (_label, type) => {
    expect(isSlowMount('/repo', () => ({ type }))).toBe(false)
  })

  it('판정 대상 경로를 statfs 에 그대로 넘긴다', () => {
    const asked: string[] = []

    isSlowMount('/some/repo', (dir) => {
      asked.push(dir)
      return { type: V9FS_MAGIC }
    })

    expect(asked).toEqual(['/some/repo'])
  })

  it('statfs 가 실패하면 던지지 않고 false 다', () => {
    expect(isSlowMount('/repo', failingStatfs)).toBe(false)
  })

  it('실제 os.tmpdir() 판정은 그 경로의 statfs 종류와 일치한다', () => {
    // TMPDIR 이 v9fs 인 환경도 있으므로 기대값을 고정하지 않고 실제 statfs 결과에서 정한다.
    const expected = statfsSync(tmpdir()).type === V9FS_MAGIC

    expect(isSlowMount(tmpdir())).toBe(expected)
  })

  it('실제로 없는 경로는 던지지 않고 false 다', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'wiki-sandbox-missing-'))
    try {
      expect(isSlowMount(path.join(dir, 'missing', 'repo'))).toBe(false)
    } finally {
      cleanup(dir)
    }
  })
})

describe('sandboxPath — 임시 위치 이름', () => {
  it('<tmpRoot>/<prefix>-<저장소 절대 경로 슬러그> 다', () => {
    expect(sandboxPath('sas-wiki-push', '/workspace', '/sandbox-root')).toBe(
      '/sandbox-root/sas-wiki-push-workspace',
    )
    expect(sandboxPath('sas-wiki-test', '/workspace', '/sandbox-root')).toBe(
      '/sandbox-root/sas-wiki-test-workspace',
    )
  })

  it.each([
    ['구분자는 하나의 - 로', '/repo/one', '/t/p-repo-one'],
    ['영숫자가 아닌 연속은 - 하나로', '/home/me/My Project (2)/위키', '/t/p-home-me-My-Project-2'],
    ['앞뒤의 - 는 떼고', '/srv/repo.git/', '/t/p-srv-repo-git'],
    ['루트처럼 빈 슬러그는 root 로', '/', '/t/p-root'],
  ])('슬러그는 %s 만든다', (_label, repo, expected) => {
    expect(sandboxPath('p', repo, '/t')).toBe(expected)
  })

  it('같은 저장소는 같은 위치, 흔한 다른 저장소는 다른 위치다', () => {
    expect(sandboxPath('p', '/repo/one', '/t')).toBe(sandboxPath('p', '/repo/one', '/t'))
    expect(sandboxPath('p', '/repo/one/', '/t')).toBe(sandboxPath('p', '/repo/one', '/t'))
    expect(sandboxPath('p', '/repo/one', '/t')).not.toBe(sandboxPath('p', '/repo/two', '/t'))
    expect(sandboxPath('p', '/workspace', '/t')).not.toBe(sandboxPath('p', '/home/me/wiki', '/t'))
  })
})

/** 원본(`repo/node_modules/marker`)과 비어 있는 사본 폴더를 만든다. */
function makePair() {
  const root = mkdtempSync(path.join(tmpdir(), 'wiki-sandbox-link-'))
  const repo = path.join(root, 'repo')
  const dir = path.join(root, 'sandbox')
  mkdirSync(path.join(repo, 'node_modules'), { recursive: true })
  writeFileSync(path.join(repo, 'node_modules', 'marker'), 'original\n')
  mkdirSync(dir)
  return { root, repo, dir, link: path.join(dir, 'node_modules') }
}

const pointsToRepo = (link: string, repo: string) =>
  lstatSync(link).isSymbolicLink() &&
  realpathSync(link) === realpathSync(path.join(repo, 'node_modules'))

describe('linkNodeModules — 원본 node_modules 공유', () => {
  it('없으면 원본 node_modules 를 가리키는 링크를 만든다', () => {
    const { root, repo, dir, link } = makePair()
    try {
      linkNodeModules(repo, dir)

      expect(pointsToRepo(link, repo)).toBe(true)
      expect(readFileSync(path.join(link, 'marker'), 'utf8')).toBe('original\n')
    } finally {
      cleanup(root)
    }
  })

  it('이미 맞는 링크면 그대로 둔다(두 번 불러도 오류가 없다)', () => {
    const { root, repo, dir, link } = makePair()
    try {
      linkNodeModules(repo, dir)
      const before = readlinkSync(link)

      linkNodeModules(repo, dir)

      expect(readlinkSync(link)).toBe(before)
      expect(pointsToRepo(link, repo)).toBe(true)
    } finally {
      cleanup(root)
    }
  })

  it('다른 곳을 가리키는 링크는 원본으로 바꾼다', () => {
    const { root, repo, dir, link } = makePair()
    try {
      const other = path.join(root, 'other-node_modules')
      mkdirSync(other)
      symlinkSync(other, link, 'dir')

      linkNodeModules(repo, dir)

      expect(pointsToRepo(link, repo)).toBe(true)
      expect(existsSync(other)).toBe(true)
    } finally {
      cleanup(root)
    }
  })

  it('링크가 아닌 실제 폴더면 원본을 가리키는 링크로 바꾼다', () => {
    const { root, repo, dir, link } = makePair()
    try {
      mkdirSync(link)
      writeFileSync(path.join(link, 'stale'), 'stale\n')

      linkNodeModules(repo, dir)

      expect(pointsToRepo(link, repo)).toBe(true)
      expect(existsSync(path.join(repo, 'node_modules', 'stale'))).toBe(false)
    } finally {
      cleanup(root)
    }
  })
})

describe('sandboxEnv — 원본 저장소 지정 변수 제거', () => {
  it('git 이 알려 준 저장소 지역 변수만 빼고 나머지는 그대로 두며 입력을 바꾸지 않는다', () => {
    const source = {
      GIT_DIR: '/repo/.git',
      GIT_WORK_TREE: '/repo',
      GIT_INDEX_FILE: '/repo/.git/index',
      GIT_CONFIG_GLOBAL: '/dev/null',
      PATH: '/usr/bin',
    }
    const asked: (readonly string[])[] = []

    const result = sandboxEnv((args) => {
      asked.push(args)
      return 'GIT_DIR\nGIT_WORK_TREE\nGIT_INDEX_FILE\nGIT_OBJECT_DIRECTORY\n'
    }, source)

    expect(asked).toEqual([['rev-parse', '--local-env-vars']])
    expect(result).toEqual({
      GIT_CONFIG_GLOBAL: '/dev/null',
      PATH: '/usr/bin',
      pnpm_config_verify_deps_before_run: 'false',
    })
    expect(source.GIT_DIR).toBe('/repo/.git')
    expect(source).not.toHaveProperty('pnpm_config_verify_deps_before_run')
  })

  it('pnpm 의 실행 전 의존성 검사(자동 설치)는 입력에 켜져 있어도 끈다', () => {
    // 사본의 node_modules 는 원본 링크라, 사본에서 설치가 돌면 원본 의존성을 바꿀 수 있다.
    const source = { PATH: '/usr/bin', pnpm_config_verify_deps_before_run: 'true' }

    const result = sandboxEnv(() => 'GIT_DIR\n', source)

    expect(result).toEqual({ PATH: '/usr/bin', pnpm_config_verify_deps_before_run: 'false' })
    expect(source.pnpm_config_verify_deps_before_run).toBe('true')
  })
})

describe('safeDirectoryArgs — 원본 clone·fetch 의 소유자 검사 허용', () => {
  it('원본 경로와 git 이 알려 준 git 디렉터리를 모두 safe.directory 로 넘긴다', () => {
    const asked: (readonly string[])[] = []

    const result = safeDirectoryArgs('/srv/repo', (args) => {
      asked.push(args)
      return '/srv/worktrees/main.git\n'
    })

    expect(result).toEqual([
      '-c',
      'safe.directory=/srv/repo',
      '-c',
      'safe.directory=/srv/worktrees/main.git',
    ])
    // git 디렉터리를 묻는 호출 자체도 소유자 검사를 통과하도록 두 후보를 허용한다.
    expect(asked).toEqual([
      [
        '-c',
        'safe.directory=/srv/repo',
        '-c',
        'safe.directory=/srv/repo/.git',
        'rev-parse',
        '--absolute-git-dir',
      ],
    ])
  })

  it.each([
    ['빈 값을 돌려주면', () => '  \n'],
    [
      '실패하면',
      () => {
        throw new Error('fatal: detected dubious ownership')
      },
    ],
  ])('git 디렉터리 조회가 %s <repo>/.git 을 쓴다', (_label, runGit) => {
    expect(safeDirectoryArgs('/srv/repo', runGit)).toEqual([
      '-c',
      'safe.directory=/srv/repo',
      '-c',
      'safe.directory=/srv/repo/.git',
    ])
  })

  it('실제 저장소에서는 그 저장소의 .git 절대 경로를 쓴다', () => {
    const repo = initVault()
    try {
      expect(safeDirectoryArgs(repo, (args) => git(repo, args))).toEqual([
        '-c',
        `safe.directory=${repo}`,
        '-c',
        `safe.directory=${path.join(repo, '.git')}`,
      ])
    } finally {
      cleanup(repo)
    }
  })
})

/** 결과 하나를 commandStatus 에 넘겨 종료 코드와 알린 줄을 돌려준다. */
function observeStatus(result: Parameters<typeof commandStatus>[1]) {
  const logs: string[] = []
  const code = commandStatus('probe-cmd', result, (line) => {
    logs.push(line)
  })
  return { code, logs }
}

describe('commandStatus — 자식 결과를 종료 코드로', () => {
  it.each([0, 1, 42])('정상 종료 코드 %s 는 그대로이고 알리지 않는다', (status) => {
    expect(observeStatus({ signal: null, status })).toEqual({
      code: status,
      logs: [],
    })
  })

  it('실행 생성 실패는 1 이고 명령과 원인을 알린다', () => {
    const { code, logs } = observeStatus({
      error: new Error('spawn probe-cmd ENOENT'),
      signal: null,
      status: null,
    })

    expect(code).toBe(1)
    expect(logs.some((line) => line.includes('probe-cmd') && line.includes('ENOENT'))).toBe(true)
  })

  it('신호 종료는 1 이고 신호를 알린다', () => {
    const { code, logs } = observeStatus({ signal: 'SIGTERM', status: null })

    expect(code).toBe(1)
    expect(logs.some((line) => line.includes('probe-cmd') && line.includes('SIGTERM'))).toBe(true)
  })

  it('종료 코드도 신호도 없으면 1 이고 알린다', () => {
    const { code, logs } = observeStatus({ signal: null, status: null })

    expect(code).toBe(1)
    expect(logs.length).toBeGreaterThan(0)
  })
})

/** 잠금 대상 위치(`<root>/sandbox`)와 그 부모. 잠금은 pid 한 줄을 담은 파일 `<위치>.lock` 이다. */
function makeLockTarget() {
  const root = mkdtempSync(path.join(tmpdir(), 'wiki-sandbox-lock-'))
  return { root, dir: path.join(root, 'sandbox'), lock: path.join(root, 'sandbox.lock') }
}

/** 끝난 자식 프로세스의 pid. */
const deadPid = () => spawnSync('true').pid
const lockOwner = (lock: string) => readFileSync(lock, 'utf8').trim()
/** 잠금 옆에 남은 파일(게시용 임시 파일·회수 때 옮긴 잠금 포함)까지 보려고 부모 목록을 읽는다. */
const entriesOf = (root: string) => readdirSync(root).toSorted()

describe('lockSandbox — 같은 임시 위치의 동시 사용 방지', () => {
  it('잡으면 `<dir>.lock` 파일에 자기 pid 를 쓰고 게시용 임시 파일을 남기지 않는다', () => {
    const { root, dir, lock } = makeLockTarget()
    try {
      const release = lockSandbox(dir)

      expect(lstatSync(lock).isFile()).toBe(true)
      expect(lockOwner(lock)).toBe(String(process.pid))
      expect(entriesOf(root)).toEqual(['sandbox.lock'])

      release()

      expect(entriesOf(root)).toEqual([])
    } finally {
      cleanup(root)
    }
  })

  it('잡은 동안은 다시 잡을 수 없고 잠금은 그대로이며, 풀면 다시 잡을 수 있다', () => {
    const { root, dir, lock } = makeLockTarget()
    try {
      const release = lockSandbox(dir)

      expect(() => lockSandbox(dir)).toThrow(/다른 실행/u)
      expect(lockOwner(lock)).toBe(String(process.pid))
      expect(entriesOf(root)).toEqual(['sandbox.lock'])

      release()

      expect(existsSync(lock)).toBe(false)
      expect(() => {
        lockSandbox(dir)()
      }).not.toThrow()
    } finally {
      cleanup(root)
    }
  })

  it.each([
    ['살아 있는 다른 프로세스(부모)', () => process.ppid],
    // 다른 사용자의 프로세스는 신호 확인이 EPERM 이어도 살아 있는 것으로 본다(root 로 돌면 그냥 살아 있다).
    ['신호 권한이 없을 수 있는 init', () => 1],
  ])('%s 의 pid 가 든 잠금이면 사용 중으로 실패하고 잠금을 그대로 둔다', (_label, ownerPid) => {
    const { root, dir, lock } = makeLockTarget()
    try {
      const owner = String(ownerPid())
      writeFileSync(lock, `${owner}\n`)

      expect(() => lockSandbox(dir)).toThrow(/다른 실행/u)
      expect(lockOwner(lock)).toBe(owner)
      expect(entriesOf(root)).toEqual(['sandbox.lock'])
    } finally {
      cleanup(root)
    }
  })

  it('죽은 pid 의 잠금은 회수해 자기 pid 로 잡고 임시·옮긴 파일을 남기지 않는다', () => {
    const { root, dir, lock } = makeLockTarget()
    try {
      writeFileSync(lock, `${String(deadPid())}\n`)

      const release = lockSandbox(dir)

      expect(lockOwner(lock)).toBe(String(process.pid))
      expect(entriesOf(root)).toEqual(['sandbox.lock'])
      release()
      expect(entriesOf(root)).toEqual([])
    } finally {
      cleanup(root)
    }
  })

  it.each([
    ['빈 파일', ''],
    ['숫자 아님', 'not-a-pid\n'],
    ['0', '0\n'],
    ['음수', '-5\n'],
  ])(
    '내용이 %s 인 잠금은 한 번 다시 본 뒤에도 사용 중으로 실패하고 지우지 않는다',
    (_label, text) => {
      const { root, dir, lock } = makeLockTarget()
      try {
        writeFileSync(lock, text)

        expect(() => lockSandbox(dir)).toThrow(/다른 실행/u)
        expect(readFileSync(lock, 'utf8')).toBe(text)
        expect(entriesOf(root)).toEqual(['sandbox.lock'])
      } finally {
        cleanup(root)
      }
    },
  )

  it('해제는 자기 pid 일 때만 지우고, 그사이 다른 pid 로 바뀐 잠금은 남긴다', () => {
    const { root, dir, lock } = makeLockTarget()
    try {
      const release = lockSandbox(dir)
      const other = String(process.ppid)
      writeFileSync(lock, `${other}\n`)

      release()

      expect(lockOwner(lock)).toBe(other)
      expect(entriesOf(root)).toEqual(['sandbox.lock'])
    } finally {
      cleanup(root)
    }
  })
})

/** 원본 저장소(커밋 1개)와 그 독립 클론, 그리고 둘을 담는 임시 부모. */
function makeRepoPair() {
  const root = mkdtempSync(path.join(tmpdir(), 'wiki-sandbox-validate-'))
  const repo = path.join(root, 'repo')
  mkdirSync(repo)
  git(repo, ['init', '-q'])
  writeFileSync(path.join(repo, 'tracked.txt'), 'tracked\n')
  commit(repo, 'chore: 원본')
  const clone = path.join(root, 'clone')
  git(root, ['clone', '-q', '--no-checkout', repo, clone])
  return { root, repo, clone }
}

/** 원본·사본 후보에 대고 도는 git 러너로 검증한다. */
const validate = (repo: string, dir: string) => {
  validateSandbox(
    repo,
    dir,
    (args) => git(repo, args),
    (args) => git(dir, args),
  )
}

describe('validateSandbox — 재사용할 임시 경로 확인', () => {
  it('원본과 git 디렉터리가 다른 독립 클론은 통과한다', () => {
    const { root, repo, clone } = makeRepoPair()
    try {
      expect(() => {
        validate(repo, clone)
      }).not.toThrow()
    } finally {
      cleanup(root)
    }
  })

  it('원본을 가리키는 심볼릭 링크는 거부한다', () => {
    const { root, repo } = makeRepoPair()
    try {
      const link = path.join(root, 'link')
      symlinkSync(repo, link, 'dir')

      expect(() => {
        validate(repo, link)
      }).toThrow(/심볼릭 링크가 아닌 디렉터리/u)
    } finally {
      cleanup(root)
    }
  })

  it.each([
    ['원본 자신', ''],
    ['원본 안의 폴더', 'inner'],
  ])('%s 는 거부한다', (_label, inner) => {
    const { root, repo } = makeRepoPair()
    try {
      const dir = path.join(repo, inner)
      mkdirSync(dir, { recursive: true })

      expect(() => {
        validate(repo, dir)
      }).toThrow(/원본과 같거나 원본 안/u)
    } finally {
      cleanup(root)
    }
  })

  it('git 저장소가 아닌 폴더는 거부한다', () => {
    const { root, repo } = makeRepoPair()
    try {
      const plain = path.join(root, 'plain')
      mkdirSync(plain)

      expect(() => {
        validate(repo, plain)
      }).toThrow(Error)
    } finally {
      cleanup(root)
    }
  })

  it('다른 저장소의 하위 폴더(최상위가 자신이 아님)는 거부한다', () => {
    const { root, repo, clone } = makeRepoPair()
    try {
      const nested = path.join(clone, 'nested')
      mkdirSync(nested)

      expect(() => {
        validate(repo, nested)
      }).toThrow(/최상위 경로와 다릅니다/u)
    } finally {
      cleanup(root)
    }
  })

  it('원본의 linked worktree(다른 브랜치)는 공통 git 디렉터리를 공유하므로 거부한다', () => {
    const { root, repo } = makeRepoPair()
    try {
      const worktreeDir = path.join(root, 'worktree')
      git(repo, ['worktree', 'add', '-q', '-b', 'sandbox-branch', worktreeDir])

      expect(() => {
        validate(repo, worktreeDir)
      }).toThrow(/Git 공통 디렉터리를 공유/u)
    } finally {
      cleanup(root)
    }
  })

  it('원본 .git 을 가리키는 gitfile 로 git 디렉터리를 공유하는 폴더는 거부한다', () => {
    const { root, repo } = makeRepoPair()
    try {
      const shared = path.join(root, 'shared')
      mkdirSync(shared)
      writeFileSync(path.join(shared, '.git'), `gitdir: ${path.join(repo, '.git')}\n`)

      expect(() => {
        validate(repo, shared)
      }).toThrow(/Git 디렉터리를 공유/u)
    } finally {
      cleanup(root)
    }
  })
})
