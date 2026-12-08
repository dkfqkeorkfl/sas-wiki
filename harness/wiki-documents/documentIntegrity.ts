import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseCommitForFeed } from '#scripts/lib/feed'
import { applyIgnoreFeeds, loadIgnoreFeeds, reportIgnoreHygiene } from '#scripts/lib/ignore'
import { collectGitLog } from '#scripts/lib/git'
import { collectHeadDocuments, WIKI_PREFIX } from '#scripts/lib/headState'
import { openHistory } from '#scripts/lib/gitWalk'
import { parseVault } from '#scripts/lib/parseVault'
import { buildFeedsPage, buildSummary } from '#scripts/lib/payloads'
import { loadSchema, validateItem } from '#scripts/lib/schemaValidator'
import { auditHeadDocState } from './documentState.ts'
import { checkCommitConventions, checkInvariants } from './documentInvariants.ts'
import { buildLinkIndex, inspectDocumentLinks, prepareLinkDocument } from './documentLinks.ts'
import { inspectDocumentMarkdown, parseDocumentMarkdown } from './documentMarkdown.ts'
import { buildReport, formatReportDiagnostic, writeReport } from './documentReport.ts'
import { findDroppedFeeds } from './droppedFeeds.ts'

import type { Env } from '#scripts/lib/cliEnv'
import type { FeedWalkStats } from '#scripts/lib/gitWalk'
import type { RunGit } from '#scripts/lib/git'
import type {
  HeadDocExclusion,
  HeadDocState,
  HeadDocument,
  HeadDocumentSnapshot,
} from '#scripts/lib/headState'
import type { IgnoreEntry } from '#scripts/lib/ignore'
import type { ParsedVault } from '#scripts/lib/parseVault'
import type { FeedsPagePayload, SummaryPayload } from '#scripts/lib/payloads'
import type { DocumentReport, ReportDiagnostic } from './documentReport.ts'
import type { DroppedFeed } from './droppedFeeds.ts'

interface InspectionProgressStats extends FeedWalkStats {
  droppedFeeds?: readonly DroppedFeed[] | undefined
  excluded?: readonly HeadDocExclusion[] | undefined
}

interface InspectionStats extends InspectionProgressStats {
  droppedFeeds: readonly DroppedFeed[]
  excluded: readonly HeadDocExclusion[]
}

export interface InspectionReportResult {
  error: string | null
  jsonPath: string | null
  txtPath: string | null
}

export interface InspectVaultOptions {
  vault: string
  env?: Env | undefined
  schema?: string | undefined
  reportDir?: string | undefined
  onReport?: ((report: DocumentReport, result: InspectionReportResult) => void) | undefined
  snapshot?: HeadDocumentSnapshot | undefined
  runGit?: RunGit | undefined
}

export interface InspectedVault {
  feeds: FeedsPagePayload
  report: InspectionReportResult
  stats: InspectionStats
  summary: SummaryPayload
}

const SCHEMA_DIR = fileURLToPath(new URL('../../scripts/schema/', import.meta.url))
const PAYLOAD_FILES = {
  feeds: 'wiki_feeds.json',
  summary: 'wiki_summary.json',
}

/** 실제 문서 집행의 내부 API. 생성·조회에서는 호출하지 않는다. */
export function inspectVault({
  vault,
  env = 'prod',
  schema,
  reportDir,
  onReport,
  snapshot: injectedSnapshot,
  runGit: injectedRunGit,
}: InspectVaultOptions): InspectedVault {
  const vaultDir = path.resolve(vault)
  const schemaDir = schema ? path.resolve(schema) : SCHEMA_DIR
  const { runGit } = openHistory(vaultDir, injectedRunGit)
  const snapshot = injectedSnapshot ?? collectHeadDocuments(vaultDir)
  const headState = auditHeadDocState(snapshot, env, { runGit, schemaDir })
  const diagnostics = collectBodyDiagnostics(headState.visibleDocs)
  const { stats, wire, commits } = prepareInspection(
    vaultDir,
    env,
    { runGit, headState },
    diagnostics,
  )
  const feedCommits = commits.filter((commit) => parseCommitForFeed(commit) !== null)
  const reportPayload = buildReport({
    diagnostics,
    env,
    excluded: stats.excluded,
    sourceCommit: wire.sourceCommit,
    total: headState.visibleDocs.length + stats.excluded.length,
  })
  const report =
    reportDir === undefined
      ? { error: null, jsonPath: null, txtPath: null }
      : writeReport({ dir: reportDir, env, report: reportPayload })
  // 확인 가능한 진단은 정책이 실패하기 전에 전달한다. 쓰기 실패도 이 시점에 알린다.
  onReport?.(reportPayload, report)
  try {
    checkCommitConventions(commits, runGit, WIKI_PREFIX)
  } catch (error) {
    throw inspectionError(error, diagnostics, report.error)
  }

  const delivered = onReport !== undefined || report.jsonPath !== null
  try {
    gateExcluded(stats.excluded)
    if (diagnostics.length > 0) {
      throw new Error(`문서 본문·링크 위반 ${String(diagnostics.length)}건을 발견했습니다.`)
    }
    const ignore = loadIgnoreFeeds(vaultDir, schemaDir)
    const allFeedIds = new Set(feedCommits.map((commit) => commit.hash.slice(0, 12)))
    // 산출물에서 빠진 피드는 보고만 한다. 억제(applyIgnoreFeeds) 이전의 wire.items 로 세므로
    // ignore-feeds 로 숨긴 피드는 빠진 것으로 세지 않는다.
    stats.droppedFeeds = findDroppedFeeds(feedCommits, new Set(wire.items.map((item) => item.id)))
    const { feeds, summary } = inspectPayloads({ env, ignore, schemaDir, wire })
    for (const stale of reportIgnoreHygiene(ignore, allFeedIds)) {
      stats.warnings.push({ reason: 'stale ignore-feeds 억제(대응 feed 없음)', sha: stale.id })
    }
    if (report.error) throw new Error(`리포트 쓰기 실패: ${report.error}`)
    assertInspectionStats(stats)
    return { feeds, report, stats, summary }
  } catch (error) {
    throw inspectionError(error, delivered ? [] : diagnostics, report.error)
  }
}

function prepareInspection(
  vaultDir: string,
  env: Env,
  options: { runGit: RunGit; headState: HeadDocState },
  diagnostics: readonly ReportDiagnostic[],
) {
  try {
    const { stats, wire }: Omit<ParsedVault, 'stats'> & { stats: InspectionProgressStats } =
      parseVault(vaultDir, env, options)
    assertExcludedStats(stats)
    return { stats, wire, commits: collectGitLog(options.runGit) }
  } catch (error) {
    throw inspectionError(error, diagnostics, null)
  }
}

function inspectionError(
  error: unknown,
  diagnostics: readonly ReportDiagnostic[],
  reportError: string | null,
): unknown {
  const details = diagnostics.map((diagnostic) => formatReportDiagnostic(diagnostic))
  if (reportError && error instanceof Error && !error.message.includes(reportError)) {
    details.push(`리포트 쓰기 실패: ${reportError}`)
  }
  if (details.length === 0) return error
  const message = error instanceof Error ? error.message : String(error)
  return new Error([message, ...details].join('\n'), { cause: error })
}

function inspectPayloads({
  env,
  ignore,
  schemaDir,
  wire,
}: {
  env: Env
  ignore: readonly IgnoreEntry[]
  schemaDir: string
  wire: ParsedVault['wire']
}): Pick<InspectedVault, 'feeds' | 'summary'> {
  const summary = buildSummary({
    docs: wire.docs,
    env,
    generatedAt: wire.generatedAt,
    sourceCommit: wire.sourceCommit,
    tags: wire.tags,
    tree: wire.tree,
  })
  // 억제를 적용한 뒤 count로 잘리기 전의 전체 피드를 스키마·불변식으로 검사한다.
  const feedItems = applyIgnoreFeeds(wire.items, ignore)
  const feeds = buildFeedsPage({
    items: feedItems,
    nextCursor: null,
    sourceCommit: wire.sourceCommit,
  })
  validatePayloads({ feeds, summary }, schemaDir)
  checkInvariants(summary, feeds)
  return { feeds, summary }
}

function collectBodyDiagnostics(visibleDocs: readonly HeadDocument[]): ReportDiagnostic[] {
  const documents = visibleDocs.map((doc) => {
    const parsed = parseDocumentMarkdown(doc.body, doc.bodyLineOffset)
    return prepareLinkDocument({
      path: `${doc.relPath}.md`,
      status: doc.frontmatter.status === 'disable' ? 'disable' : 'active',
      parsed,
    })
  })
  const index = buildLinkIndex(documents)
  return documents.flatMap((doc) => {
    const diagnostics = [
      ...inspectDocumentMarkdown(doc.parsed),
      ...inspectDocumentLinks(doc, index),
    ]
    return diagnostics
      .toSorted((a, b) => a.line - b.line)
      .map((diagnostic) => ({ ...diagnostic, path: `${WIKI_PREFIX}${doc.path}` }))
  })
}

function assertExcludedStats(
  stats: InspectionProgressStats,
): asserts stats is InspectionProgressStats & { excluded: readonly HeadDocExclusion[] } {
  if (stats.excluded === undefined) throw new Error('문서 제외 검사 결과가 없습니다.')
}

function assertInspectionStats(stats: InspectionProgressStats): asserts stats is InspectionStats {
  assertExcludedStats(stats)
  if (stats.droppedFeeds === undefined) throw new Error('빠진 피드 보고 결과가 없습니다.')
}

function gateExcluded(excluded: readonly HeadDocExclusion[]) {
  if (excluded.length === 0) return
  const detail = excluded
    .map((entry) => `  - ${entry.path}: ${entry.reasonCode} ${entry.message}`)
    .join('\n')
  throw new Error(`문서 제외 ${String(excluded.length)}건이 허용치 0건을 초과했습니다:\n${detail}`)
}

function validatePayloads(payloads: Record<string, unknown>, schemaDir: string) {
  const violations = []
  for (const [key, file] of Object.entries(PAYLOAD_FILES)) {
    const errors = validateItem(
      payloads[key],
      loadSchema(path.join(schemaDir, `${key}.schema.json`)),
      `$${file}`,
    )
    if (errors.length === 0) continue
    const detail = errors.map((error) => `      * ${error}`).join('\n')
    violations.push(`  - ${file}:\n${detail}`)
  }
  if (violations.length > 0)
    throw new Error(`산출물 스키마 위반 ${String(violations.length)}건:\n${violations.join('\n')}`)
}
