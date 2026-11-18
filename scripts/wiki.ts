#!/usr/bin/env node
// wiki 엔드포인트 — 호출자가 지정한 마크다운 파일 1건을 파싱해 원문과 머리말 투영만 반환한다.
import { parseArgs } from 'node:util'

import { isDirectRun, parseCliInvocation, runCliEntry } from './lib/cliEntry.ts'
import { parseMarkdownFile } from './lib/parse.ts'

export interface WikiResult {
  md: string
  meta: unknown
  status: unknown
}

/**
 * 마크다운 파일 1건을 파싱한다. 머리말이 없거나 파손된 파일은 문서 부재와 같은 `null` 로 접는다.
 * 파일 자체가 없을 때의 읽기 예외는 그대로 호출자에게 전파한다.
 *
 * @param filePath 읽을 마크다운 파일 경로
 */
export function wiki(filePath: string): WikiResult | null {
  const parsed = parseMarkdownFile(filePath)
  if (parsed === null) return null
  const meta = parsed.frontmatter.meta
  const hasMetadata = Boolean(meta)
  const metadata: unknown = hasMetadata ? meta : {}

  return {
    md: parsed.body,
    meta: metadata,
    status: parsed.frontmatter.status,
  }
}

export function main(argv?: readonly string[]): Promise<void> {
  return new Promise((resolve) => {
    runCli(argv)
    resolve()
  })
}

function runCli(argv: readonly string[] = process.argv.slice(2)) {
  const values = parseCliInvocation(
    () =>
      parseArgs({
        allowPositionals: false,
        args: argv,
        options: {
          file: { type: 'string' },
        },
      }).values,
  )
  if (values === undefined) return

  if (values.file === undefined) {
    console.error('--file 은 필수 인자입니다 — 파싱할 마크다운 파일 경로를 명시하세요.')
    process.exitCode = 2
    return
  }

  const result = wiki(values.file)
  process.stdout.write(`${JSON.stringify(result)}\n`)
}

if (isDirectRun(import.meta.url)) await runCliEntry(main)
