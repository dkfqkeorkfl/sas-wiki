import path from 'node:path'

import { SCHEMA_VERSION } from '#scripts/lib/artifact'
import { writeFileAtomic } from '#scripts/lib/atomic'

import type { Env } from '#scripts/lib/cliEnv'
import type { HeadDocExclusion } from '#scripts/lib/headState'
import type { DocumentDiagnostic } from './documentMarkdown.ts'

export interface ReportDiagnostic extends DocumentDiagnostic {
  path: string
}

export interface ReportInput {
  diagnostics?: readonly ReportDiagnostic[]
  env: Env
  excluded: readonly HeadDocExclusion[]
  sourceCommit: string | null
  total: number
}

export interface DocumentReport extends Omit<ReportInput, 'total'> {
  generatedAt: string
  schemaVersion: number
  summary: {
    excluded: number
    included: number
    total: number
  }
}

export type ReportWriteResult =
  | {
      error: null
      jsonPath: string
      txtPath: string
    }
  | {
      error: string
      jsonPath: null
      txtPath: null
    }

export interface ReportWriteOptions {
  dir: string
  env: Env
  report: DocumentReport
}

export function buildReport({
  diagnostics,
  env,
  excluded,
  sourceCommit,
  total,
}: ReportInput): DocumentReport {
  return {
    ...(diagnostics !== undefined && { diagnostics }),
    env,
    excluded,
    generatedAt: new Date().toISOString(),
    schemaVersion: SCHEMA_VERSION,
    sourceCommit,
    summary: { excluded: excluded.length, included: total - excluded.length, total },
  }
}

/** 실패 사실을 호출자에게 돌려 보고·정책 실패 모두에서 관측하게 한다. */
export function writeReport({ dir, env, report }: ReportWriteOptions): ReportWriteResult {
  const jsonPath = path.join(dir, `wiki-validation-report.${env}.json`)
  const txtPath = path.join(dir, `wiki-validation-report.${env}.txt`)
  try {
    const safeReport =
      report.diagnostics === undefined
        ? report
        : {
            ...report,
            diagnostics: report.diagnostics.map((diagnostic) => redactDiagnostic(diagnostic)),
          }
    const json = JSON.stringify(safeReport, null, 2).replaceAll(/[\u{7F}-\u{9F}]/gu, (character) =>
      escapeControl(character),
    )
    writeFileAtomic(jsonPath, `${json}\n`)
    writeFileAtomic(txtPath, formatReportText(safeReport))
    return { error: null, jsonPath, txtPath }
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
      jsonPath: null,
      txtPath: null,
    }
  }
}

const TOKEN_BOUNDARY = /[\s"'<>`([{]/u
const ATTRIBUTE_CHARACTER = /[\w.:-]/u
const SCHEME_CHARACTER = /[A-Za-z\d+.-]/u

function precedingNameStart(text: string, end: number, character: RegExp): number {
  while (character.test(text.charAt(end - 1))) end -= 1
  return end
}

function startsUrlToken(text: string, start: number): boolean {
  const preceding = text.charAt(start - 1)
  if (start === 0 || TOKEN_BOUNDARY.test(preceding)) return true
  if (preceding !== '=') return false
  // 따옴표 없는 HTML 속성값도 URL을 시작한다. 상대 목적지의 쿼리 매개변수는 여기서 걸러진다.
  const attributeEnd = precedingNameStart(text, start - 1, /[\t\n\f\r ]/u)
  const attributeStart = precedingNameStart(text, attributeEnd, ATTRIBUTE_CHARACTER)
  return (
    attributeStart < attributeEnd &&
    (attributeStart === 0 || TOKEN_BOUNDARY.test(text.charAt(attributeStart - 1)))
  )
}

function startsAuthority(text: string, slashes: number): boolean {
  if (text.charAt(slashes - 1) !== ':') return startsUrlToken(text, slashes)
  const schemeEnd = slashes - 1
  const schemeStart = precedingNameStart(text, schemeEnd, SCHEME_CHARACTER)
  if (schemeStart === schemeEnd || !/[A-Za-z]/u.test(text.charAt(schemeStart))) return false
  const preceding = text.charAt(schemeStart - 1)
  return preceding === '=' ? startsUrlToken(text, schemeStart) : !/[?#&]/u.test(preceding)
}

function redactUserInfo(text: string): string {
  // 두 슬래시가 있을 때만 앞의 스킴·속성 이름을 읽는다. URL 안의 경로·쿼리·fragment는 통과한다.
  const url = /([^/\s?#"<>]*)(?:[/?#][^\s"'<>]*)?/uy
  const parts: string[] = []
  let urlEnd = 0
  let copied = 0
  for (const { index } of text.matchAll(/\/\//gu)) {
    if (index < urlEnd || !startsAuthority(text, index)) continue
    const start = index + 2
    url.lastIndex = start
    const at = url.exec(text)?.[1]?.lastIndexOf('@') ?? -1
    urlEnd = url.lastIndex
    if (at === -1) continue
    parts.push(text.slice(copied, start))
    copied = start + at + 1
  }
  if (copied === 0) return text
  parts.push(text.slice(copied))
  return parts.join('')
}

function redactDiagnostic(diagnostic: ReportDiagnostic): ReportDiagnostic {
  const { destination, message } = diagnostic
  return {
    ...diagnostic,
    message: redactUserInfo(message),
    ...(destination !== undefined && { destination: redactUserInfo(destination) }),
  }
}

function escapeControl(character: string): string {
  if (character === '\r') return '\\r'
  if (character === '\n') return '\\n'
  if (character === '\t') return '\\t'
  return String.raw`\u${(character.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`
}

export function formatReportDiagnostic(diagnostic: ReportDiagnostic, env?: Env): string {
  const { code, path, line, destination, message } = redactDiagnostic(diagnostic)
  const target = destination === undefined ? '' : ` → ${destination}`
  const detail = `${path}:${String(line)}${target} (${message})`
  const entry = env === undefined ? `- ${code} ${detail}` : `env=${env} ${detail} ${code}`
  return entry.replaceAll(/\p{Cc}/gu, (character) => escapeControl(character))
}

function formatReportText(report: DocumentReport) {
  const lines = [
    `wiki validation report ${report.generatedAt}`,
    `sourceCommit: ${String(report.sourceCommit)}`,
    `env: ${report.env}`,
    `total=${String(report.summary.total)} included=${String(report.summary.included)} excluded=${String(report.summary.excluded)}`,
  ]
  for (const entry of report.excluded) {
    lines.push(`- ${entry.reasonCode} ${entry.path} ${entry.id ?? 'null'} ${entry.message}`)
  }
  const diagnostics = report.diagnostics ?? []
  for (const diagnostic of diagnostics) {
    lines.push(formatReportDiagnostic(diagnostic))
  }
  return `${lines.join('\n')}\n`
}
