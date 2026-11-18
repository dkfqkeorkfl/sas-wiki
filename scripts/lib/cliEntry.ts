import { pathToFileURL } from 'node:url'

export function isDirectRun(moduleUrl: string, argv: readonly string[] = process.argv): boolean {
  return argv[1] !== undefined && pathToFileURL(argv[1]).href === moduleUrl
}

export async function runCliEntry(main: () => Promise<void>): Promise<void> {
  try {
    await main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}

export function parseCliInvocation<T>(parse: () => T): T | undefined {
  try {
    return parse()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
    return undefined
  }
}
