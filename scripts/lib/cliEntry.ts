// 엔드포인트 CLI 의 진입 공통부. 종료 코드는 README 「종료 코드」를 따른다 — 기능 실행 실패는 1,
// 호출 오류(알 수 없는 인자·잘못된 형식)는 2 다.
import { pathToFileURL } from 'node:url'

/** `node <파일>` 로 띄운 모듈인가. 같은 모듈을 import 하는 껍데기에서는 거짓이다. */
export function isDirectRun(moduleUrl: string, argv: readonly string[] = process.argv): boolean {
  return argv[1] !== undefined && pathToFileURL(argv[1]).href === moduleUrl
}

/** main 이 던지면 기능 실행 실패로 끝낸다. 정상 반환이면 main 이 세운 종료 코드를 그대로 둔다. */
export async function runCliEntry(main: () => Promise<void>): Promise<void> {
  try {
    await main()
  } catch (error) {
    printErrorMessage(error)
    process.exitCode = 1
  }
}

/**
 * 동기 CLI 본체(`run`)를 `main` 으로 만든다. 인자를 생략하면 `process.argv` 를 쓰고, 본체가 던지면
 * 반환된 Promise 가 거부된다.
 */
export function syncCliMain(
  run: (argv: readonly string[]) => void,
): (argv?: readonly string[]) => Promise<void> {
  return (argv = process.argv.slice(2)) =>
    new Promise((resolve) => {
      run(argv)
      resolve()
    })
}

/** 인자 해석기가 던지면 호출 오류로 끝내고 undefined 를 돌려준다. */
export function parseCliInvocation<T>(parse: () => T): T | undefined {
  try {
    return parse()
  } catch (error) {
    printErrorMessage(error)
    process.exitCode = 2
    return undefined
  }
}

function printErrorMessage(error: unknown): void {
  console.error(error instanceof Error ? error.message : String(error))
}
