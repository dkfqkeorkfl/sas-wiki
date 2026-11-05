import path from 'node:path'

import { SCHEMA_VERSION } from '../../scripts/lib/artifact.ts'
import { writeFileAtomic } from '../../scripts/lib/atomic.ts'

import type { Env } from '../../scripts/lib/cliEnv.ts'
import type { FeedWalkStats } from '../../scripts/lib/gitWalk.ts'
import type { HeadDocExclusion } from '../../scripts/lib/headState.ts'

export interface ReportInput {
  env: Env
  excluded: readonly HeadDocExclusion[]
  invalidExcludedRefs: Readonly<FeedWalkStats['invalidExcludedRefs']>
  prunedFeeds: number
  sourceCommit: string | null
  total: number
  unresolvedPaths: Readonly<FeedWalkStats['unresolvedPaths']>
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
  env,
  excluded,
  invalidExcludedRefs,
  prunedFeeds,
  sourceCommit,
  total,
  unresolvedPaths,
}: ReportInput): DocumentReport {
  return {
    env,
    excluded,
    generatedAt: new Date().toISOString(),
    invalidExcludedRefs,
    prunedFeeds,
    schemaVersion: SCHEMA_VERSION,
    sourceCommit,
    summary: { excluded: excluded.length, included: total - excluded.length, total },
    unresolvedPaths,
  }
}

/** 실패 사실을 호출자에게 돌려 보고·정책 실패 모두에서 관측하게 한다. */
export function writeReport({ dir, env, report }: ReportWriteOptions): ReportWriteResult {
  const jsonPath = path.join(dir, `summary.report.${env}.json`)
  const txtPath = path.join(dir, `summary.report.${env}.txt`)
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

function formatReportText(report: DocumentReport) {
  const lines = [
    `summary report ${report.generatedAt}`,
    `sourceCommit: ${String(report.sourceCommit)}`,
    `env: ${report.env}`,
    `total=${String(report.summary.total)} included=${String(report.summary.included)} excluded=${String(report.summary.excluded)}`,
    `prunedFeeds=${String(report.prunedFeeds)} unresolvedPaths=${String(report.unresolvedPaths.length)} invalidExcludedRefs=${String(report.invalidExcludedRefs.length)}`,
  ]
  for (const entry of report.excluded) {
    lines.push(`- ${entry.reasonCode} ${entry.path} ${entry.id ?? 'null'} ${entry.message}`)
  }
  for (const entry of report.unresolvedPaths) {
    lines.push(`- unresolved: ${entry.sha.slice(0, 12)} ${entry.path}`)
  }
  return `${lines.join('\n')}\n`
}
