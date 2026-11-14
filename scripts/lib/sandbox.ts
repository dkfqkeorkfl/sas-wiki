import { createHash, randomUUID } from 'node:crypto'
import {
  linkSync,
  lstatSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statfsSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

import { isGitFailure } from './git.ts'

import type { RunGitText } from './git.ts'
import type { SpawnSyncReturns } from 'node:child_process'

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
  const hash = createHash('sha256').update(repo).digest('hex').slice(0, 12)
  return path.join(tmpRoot, `${prefix}-${hash}`)
}

/** 원본의 Git 지정을 자식에게 넘기지 않으며 호출자의 환경 자체는 바꾸지 않는다. */
export function sandboxEnv(runGit: RunGitText, source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const localNames = new Set(runGit(['rev-parse', '--local-env-vars']).split(/\s+/u))
  return Object.fromEntries(Object.entries(source).filter(([name]) => !localNames.has(name)))
}

function uniqueLockPath(lock: string): string {
  return `${lock}.${String(process.pid)}.${randomUUID()}`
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
