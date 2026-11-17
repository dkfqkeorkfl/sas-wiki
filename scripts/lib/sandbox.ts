import {
  linkSync,
  lstatSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statfsSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

import { isGitFailure, makeGitRunner } from './git.ts'

import type { RunGitText } from './git.ts'
import type { SpawnSyncReturns } from 'node:child_process'

const lockCounter = { value: 0 }

/** WSL 9p 마운트는 파일 I/O 가 느려 임시 사본에서 검사한다. */
export function isSlowMount(
  dir: string,
  statfs: (dir: string) => { type: number } = statfsSync,
): boolean {
  try {
    return statfs(dir).type === 0x01_02_19_97
  } catch {
    return false
  }
}

export function sandboxPath(prefix: string, repo: string, tmpRoot: string): string {
  // /a-b 와 /a/b 는 같은 슬러그가 된다. 같은 사용자의 로컬 도구에서 드문 충돌은 구분하지 않는다.
  const slug = path
    .resolve(repo)
    .replaceAll(/[^0-9A-Za-z]+/gu, '-')
    .replaceAll(/^-|-$/gu, '')
  return path.join(tmpRoot, `${prefix}-${slug || 'root'}`)
}

/** 원본의 Git 지정을 자식에게 넘기지 않으며 호출자의 환경 자체는 바꾸지 않는다. */
export function sandboxEnv(runGit: RunGitText, source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const localNames = new Set(runGit(['rev-parse', '--local-env-vars']).split(/\s+/u))
  return {
    ...Object.fromEntries(Object.entries(source).filter(([name]) => !localNames.has(name))),
    // node_modules 는 원본 링크라 사본의 의존성 검사는 의미가 없고 설치가 원본 의존성을 지울 수 있다.
    // pnpm 11 이상은 pnpm_config_ 접두만 읽으므로 npm_config_ 대신 이 이름을 쓴다.
    pnpm_config_verify_deps_before_run: 'false',
  }
}

/** 로컬 clone·fetch 의 소유자 검사는 원본의 Git 디렉터리 경로도 확인한다. */
export function safeDirectoryArgs(repo: string, runGit: RunGitText): string[] {
  const fallback = path.join(repo, '.git')
  const repository = ['-c', `safe.directory=${repo}`]
  let gitDirectory: string
  try {
    gitDirectory =
      runGit([
        ...repository,
        '-c',
        `safe.directory=${fallback}`,
        'rev-parse',
        '--absolute-git-dir',
      ]).trim() || fallback
  } catch {
    gitDirectory = fallback
  }
  return [...repository, '-c', `safe.directory=${gitDirectory}`]
}

/** 기존 임시 경로를 재사용하기 전에 원본과 분리된 저장소인지 읽기 전용으로 확인한다. */
export function validateSandbox(
  repo: string,
  dir: string,
  source: RunGitText,
  git: RunGitText,
): void {
  if (!lstatSync(dir).isDirectory()) {
    throw new Error(`임시 경로 ${dir} 는 심볼릭 링크가 아닌 디렉터리여야 합니다.`)
  }
  const original = realpathSync(repo)
  const copy = realpathSync(dir)
  const relative = path.relative(original, copy)
  if (
    relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  ) {
    throw new Error(`임시 경로 ${dir} 가 원본과 같거나 원본 안에 있습니다.`)
  }
  const topLevel = realpathSync(git(['rev-parse', '--show-toplevel']).trim())
  if (topLevel !== copy) {
    throw new Error(`임시 경로 ${dir} 가 저장소 최상위 경로와 다릅니다.`)
  }
  const originalGit = realpathSync(source(['rev-parse', '--absolute-git-dir']).trim())
  const copyGit = realpathSync(git(['rev-parse', '--absolute-git-dir']).trim())
  if (copyGit === originalGit) {
    throw new Error(`임시 경로 ${dir} 가 원본의 Git 디렉터리를 공유합니다.`)
  }
  // linked worktree 는 브랜치 참조를 공유하므로 독립 사본으로 쓸 수 없다.
  // https://git-scm.com/docs/git-worktree
  const originalCommon = realpathSync(
    path.resolve(original, source(['rev-parse', '--git-common-dir']).trim()),
  )
  const copyCommon = realpathSync(path.resolve(copy, git(['rev-parse', '--git-common-dir']).trim()))
  if (copyCommon === originalCommon) {
    throw new Error(`임시 경로 ${dir} 가 원본의 Git 공통 디렉터리를 공유합니다.`)
  }
}

/** 잠금을 잡은 뒤 호출한다. 원본은 주입 환경으로 읽고 사본은 저장소 지정 변수를 뺀 환경으로 다룬다. */
export function prepareSandbox(repo: string, dir: string, env: NodeJS.ProcessEnv) {
  const sourceGit = makeGitRunner(repo, { env })
  const safeDirectory = safeDirectoryArgs(repo, sourceGit)
  const source: RunGitText = (args) => sourceGit([...safeDirectory, ...args])
  const copyEnv = sandboxEnv(source, env)
  const git = makeGitRunner(dir, { env: copyEnv })
  if (lstatSync(dir, { throwIfNoEntry: false }) === undefined) {
    makeGitRunner(repo, { env: copyEnv })([
      ...safeDirectory,
      'clone',
      '--quiet',
      '--no-checkout',
      repo,
      dir,
    ])
  } else {
    validateSandbox(repo, dir, source, git)
  }
  return { source, git, safeDirectory, env: copyEnv }
}

/** 여러 줄의 오류도 각 줄에 같은 접두사를 붙인다. */
export function sandboxReporter(prefix: string, log: (line: string) => void) {
  return (message: string) => {
    for (const line of message.split(/\r?\n/u)) log(`${prefix}${line}`)
  }
}

function uniqueLockPath(lock: string): string {
  lockCounter.value += 1
  return `${lock}.${String(process.pid)}.${String(Date.now())}.${String(lockCounter.value)}`
}

function publishLock(lock: string): boolean {
  const temporary = uniqueLockPath(lock)
  try {
    writeFileSync(temporary, `${String(process.pid)}\n`, { flag: 'wx' })
    linkSync(temporary, lock)
    return true
  } catch (error) {
    if (isGitFailure(error) && error.code === 'EEXIST') return false
    throw error
  } finally {
    rmSync(temporary, { force: true })
  }
}

function readLockPid(lock: string): number | undefined {
  try {
    const owner = readFileSync(lock, 'utf8').trim()
    if (!/^[1-9]\d*$/u.test(owner)) return undefined
    const pid = Number(owner)
    return pid <= 2_147_483_647 && Number.isSafeInteger(pid) ? pid : undefined
  } catch {
    return undefined
  }
}

function pidIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // 권한 부족은 프로세스가 종료했다는 증거가 아니다.
    if (isGitFailure(error) && error.code === 'ESRCH') return false
    if (isGitFailure(error) && error.code === 'EPERM') return true
    throw error
  }
}

function recoverLock(lock: string, dir: string): void {
  const recovered = uniqueLockPath(lock)
  try {
    renameSync(lock, recovered)
  } catch {
    // 다른 실행이 먼저 회수했을 수 있으므로 잠금 게시부터 다시 시도한다.
    return
  }
  const pid = readLockPid(recovered)
  if (pid !== undefined && !pidIsAlive(pid)) {
    unlinkSync(recovered)
    return
  }
  // 재확인한 PID 가 살아 있거나 확인 불가이면 옮긴 잠금을 복원한다.
  // 복원 중 또 다른 게시로 EEXIST 가 나는 3중 경쟁은 처리하지 않는다.
  try {
    linkSync(recovered, lock)
  } finally {
    unlinkSync(recovered)
  }
  throw new Error(`다른 실행이 ${dir} 을 쓰는 중입니다.`)
}

/**
 * 준비부터 자식 종료까지 같은 임시 사본의 동시 사용을 막는다.
 * Ctrl-C 때 Node 의 기본 SIGINT 처리는 finally 없이 종료하므로 죽은 PID 잠금의 회수가 필요하다.
 * 잠금은 래퍼 PID 만 본다. 래퍼만 강제 종료(SIGKILL 등)되면 자식이 살아 있어도 회수될 수 있다.
 * 그때는 자식(vitest·훅)이 끝났는지 확인한 뒤 다시 실행한다.
 * Ctrl-C 는 터미널이 전경 프로세스 그룹 전체에 SIGINT 를 보내므로 자식도 함께 신호를 받는다.
 */
export function lockSandbox(dir: string): () => void {
  const lock = `${dir}.lock`
  // 읽기 실패·잘못된 PID·회수 경쟁에는 기다리지 않고 한 번만 다시 시도한다.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (publishLock(lock)) {
      return () => {
        // 다른 실행이 회수를 확인하려고 잠시 옮겨 둔 사이면 파일이 없다. 없는 잠금의 해제는 성공으로 본다.
        if (readLockPid(lock) === process.pid) rmSync(lock, { force: true })
      }
    }
    const pid = readLockPid(lock)
    if (pid === undefined) continue
    if (pidIsAlive(pid)) throw new Error(`다른 실행이 ${dir} 을 쓰는 중입니다.`)
    recoverLock(lock, dir)
  }
  throw new Error(`다른 실행이 ${dir} 을 쓰는 중입니다.`)
}

export function commandStatus(
  command: string,
  result: Pick<SpawnSyncReturns<Buffer>, 'error' | 'signal' | 'status'>,
  log: (line: string) => void,
): number {
  if (result.error) {
    log(`${command}: 실행 생성 실패 — ${result.error.message}`)
    return 1
  }
  if (result.signal) {
    log(`${command}: 신호 ${result.signal} 로 종료했습니다.`)
    return 1
  }
  if (result.status === null) {
    log(`${command}: 종료 코드를 확인할 수 없습니다.`)
    return 1
  }
  return result.status
}

/** 의존성은 복사하지 않고 원본을 공유하며, 기존 링크의 대상은 지우지 않는다. */
export function linkNodeModules(repo: string, dir: string): void {
  const target = path.join(repo, 'node_modules')
  const link = path.join(dir, 'node_modules')
  const current = lstatSync(link, { throwIfNoEntry: false })
  if (current?.isSymbolicLink() && path.resolve(dir, readlinkSync(link)) === target) return
  if (current) rmSync(link, { recursive: true, force: true })
  symlinkSync(target, link, 'dir')
}
