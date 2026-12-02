// 엔드포인트 CLI 의 `main(argv)` 를 테스트 프로세스 안에서 실행하고 stdout·stderr·종료 코드를 모은다.
//
// 자식 프로세스로 띄운 실행은 뮤테이션 도구가 관측하지 못한다. 같은 계약을 같은 프로세스에서도 보려고
// 이 도우미를 쓴다(자식 프로세스 계약 테스트는 실제 프로세스 경계를 보는 별개의 층으로 남는다).
//
// 순서를 섞어 실행해도 다른 테스트에 영향이 없도록 가로챈 출력과 `process.exitCode` 를 실행이 끝나면
// (던져도) 원래대로 되돌린다. 실행 전에는 `process.exitCode` 를 비워 앞 실행의 값이 섞이지 않게 한다.
import { format } from 'node:util'

import { runCliEntry } from '../lib/cliEntry.ts'

interface InProcessCliRun {
  exitCode: typeof process.exitCode
  stderr: string
  stdout: string
}

/**
 * `run` 을 실행하는 동안 `process.stdout.write`·`console.log` 를 stdout 으로, `console.error` 를
 * stderr 로 모은다. `run` 이 던지면 출력·종료 코드를 되돌린 뒤 그대로 던진다.
 *
 * @param run `main(argv)` 나 `runCliEntry(...)` 를 부르는 함수
 */
export async function runCliInProcess(run: () => Promise<unknown>): Promise<InProcessCliRun> {
  const stdout: string[] = []
  const stderr: string[] = []
  const stdoutStream = process.stdout
  const originalWriteDescriptor = Object.getOwnPropertyDescriptor(stdoutStream, 'write')
  const originalLog = console.log
  const originalError = console.error
  const previousExitCode = process.exitCode

  const captureWrite: typeof stdoutStream.write = (chunk: string | Uint8Array) => {
    stdout.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'))
    return true
  }
  Object.defineProperty(stdoutStream, 'write', {
    configurable: originalWriteDescriptor?.configurable ?? true,
    value: captureWrite,
    writable: true,
  })
  try {
    process.exitCode = undefined
    console.log = (...args: unknown[]) => {
      stdout.push(`${format(...args)}\n`)
    }
    console.error = (...args: unknown[]) => {
      stderr.push(`${format(...args)}\n`)
    }
    await run()
    return { exitCode: process.exitCode, stderr: stderr.join(''), stdout: stdout.join('') }
  } finally {
    console.log = originalLog
    console.error = originalError
    process.exitCode = previousExitCode
    if (originalWriteDescriptor === undefined) {
      Reflect.deleteProperty(stdoutStream, 'write')
    } else {
      Object.defineProperty(stdoutStream, 'write', originalWriteDescriptor)
    }
  }
}

/** 직접 실행과 같은 진입부를 거쳐 명시한 인자로 CLI 를 실행한다. */
export function runCliMainInProcess(
  main: (argv: readonly string[]) => Promise<void>,
  argv: readonly string[],
): Promise<InProcessCliRun> {
  return runCliInProcess(() => runCliEntry(() => main(argv)))
}
