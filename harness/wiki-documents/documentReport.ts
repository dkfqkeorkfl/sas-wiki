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
    writeFileAtomic(jsonPath, `${JSON.stringify(report, null, 2)}\n`)
    writeFileAtomic(txtPath, formatReportText(report))
    return { error: null, jsonPath, txtPath }
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
      jsonPath: null,
      txtPath: null,
    }
  }
}

export function formatReportDiagnostic({
  code,
  path,
  line,
  destination,
  message,
}: ReportDiagnostic) {
  const target = destination === undefined ? '' : ` → ${destination}`
  const entry = `- ${code} ${path}:${String(line)}${target} (${message})`
  // 여러 줄 HTML 태그나 디코딩한 앵커에 개행이 있어도 진단 한 건은 한 줄에 남긴다. JSON 은 원문을 담는다.
  return entry.replaceAll('\r', '\\r').replaceAll('\n', '\\n')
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
