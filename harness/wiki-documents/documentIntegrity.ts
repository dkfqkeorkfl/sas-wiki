import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { checkAnchorExists } from '#scripts/lib/derive'
import { parseCommitForFeed } from '#scripts/lib/feed'
import { applyIgnoreFeeds, loadIgnoreFeeds, reportIgnoreHygiene } from '#scripts/lib/ignore'
import {
  checkGitAvailable,
  collectGitLog,
  GIT_HISTORY_TIMEOUT_MS,
  makeGitRunner,
  memoizeGitRunner,
} from '#scripts/lib/git'
import { collectHeadDocuments, WIKI_PREFIX } from '#scripts/lib/headState'
import { extractWikilinks } from '#scripts/lib/parse'
import { assertHistoryIntegrity, parseVault } from '#scripts/lib/parseVault'
import { buildFeeds, buildSummary } from '#scripts/lib/payloads'
import { loadSchema, validateItem } from '#scripts/lib/schemaValidator'
import { auditHeadDocState } from './documentState.ts'
import {
  checkCommitConventions,
  checkFeedResolution,
  checkInvariants,
} from './documentInvariants.ts'
import { buildReport, writeReport } from './documentReport.ts'
import { findDroppedFeeds } from './droppedFeeds.ts'

import type { Env } from '#scripts/lib/cliEnv'
import type { DerivedVault } from '#scripts/lib/derive'
import type { RunGit } from '#scripts/lib/git'
import type { FeedWalkStats } from '#scripts/lib/gitWalk'
import type { HeadDocExclusion, HeadDocument, HeadDocumentSnapshot } from '#scripts/lib/headState'
import type { ParsedVault } from '#scripts/lib/parseVault'
import type { FeedsPagePayload, SummaryPayload } from '#scripts/lib/payloads'
import type { DocumentReport } from './documentReport.ts'
import type { DroppedFeed } from './droppedFeeds.ts'

type DeadlinkSeverity = 'warn' | 'error' | 'ignore'

interface Deadlink {
  anchor: string | undefined
  from: string
  reason: string
  target: string
}

interface CollectedDeadlinks {
  ambiguous: Deadlink[]
  deadlinks: Deadlink[]
}

interface InspectionProgressStats extends FeedWalkStats {
  deadlinks?: Deadlink[] | undefined
  droppedFeeds?: readonly DroppedFeed[] | undefined
  excluded?: readonly HeadDocExclusion[] | undefined
}

export interface InspectionStats extends InspectionProgressStats {
  deadlinks: Deadlink[]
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
  deadlinks?: DeadlinkSeverity | undefined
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
  deadlinks = 'warn',
  reportDir,
  onReport,
  snapshot: injectedSnapshot,
  runGit: injectedRunGit,
}: InspectVaultOptions): InspectedVault {
  const vaultDir = path.resolve(vault)
  const schemaDir = schema ? path.resolve(schema) : SCHEMA_DIR
  const runGit = memoizeGitRunner(
    injectedRunGit ??
      makeGitRunner(vaultDir, {
        timeoutMs: GIT_HISTORY_TIMEOUT_MS,
        killSignal: 'SIGKILL',
      }),
  )
  checkGitAvailable(runGit)
  assertHistoryIntegrity(runGit, vaultDir)
  const snapshot = injectedSnapshot ?? collectHeadDocuments(vaultDir)
  const headState = auditHeadDocState(snapshot, env, { runGit, schemaDir })
  const { context, stats, wire }: Omit<ParsedVault, 'stats'> & { stats: InspectionProgressStats } =
    parseVault(vaultDir, env, { runGit, headState })
  assertExcludedStats(stats)
  const commits = collectGitLog(runGit)
  const feedCommits = commits.filter((commit) => parseCommitForFeed(commit) !== null)
  const reportPayload = buildReport({
    env,
    excluded: stats.excluded,
    invalidExcludedRefs: stats.invalidExcludedRefs,
    prunedFeeds: stats.prunedFeeds,
    sourceCommit: wire.sourceCommit,
    total: headState.visibleDocs.length + stats.excluded.length,
    unresolvedPaths: stats.unresolvedPaths,
  })
  const report =
    reportDir === undefined
      ? { error: null, jsonPath: null, txtPath: null }
      : writeReport({ dir: reportDir, env, report: reportPayload })
  // 확인 가능한 진단은 정책이 실패하기 전에 전달한다. 쓰기 실패도 이 시점에 알린다.
  onReport?.(reportPayload, report)

  try {
    checkCommitConventions(commits, runGit, WIKI_PREFIX)
    gateExcluded(stats.excluded, stats.invalidExcludedRefs)
    stats.deadlinks = gateDeadlinks(
      collectDeadlinks(headState.visibleDocs, context.derived),
      deadlinks,
      vaultDir,
    )
    checkFeedResolution(stats)
    const ignore = loadIgnoreFeeds(vaultDir, schemaDir)
    const allFeedIds = new Set(feedCommits.map((commit) => commit.hash.slice(0, 12)))
    // 산출물에서 빠진 피드는 보고만 한다. 억제(applyIgnoreFeeds) 이전의 wire.items 로 세므로
    // ignore-feeds 로 숨긴 피드는 빠진 것으로 세지 않는다.
    stats.droppedFeeds = findDroppedFeeds(feedCommits, new Set(wire.items.map((item) => item.id)))
    const summary = buildSummary({
      docs: wire.docs,
      env,
      generatedAt: wire.generatedAt,
      sourceCommit: wire.sourceCommit,
      tags: wire.tags,
      tree: wire.tree,
    })
    // count로 잘리기 전 전체 피드의 스키마·불변식을 검사한다.
    const feeds = {
      ...buildFeeds({
        env,
        generatedAt: wire.generatedAt,
        items: applyIgnoreFeeds(wire.items, ignore),
        sourceCommit: wire.sourceCommit,
      }),
      nextCursor: null,
    }
    validatePayloads({ feeds, summary }, schemaDir)
    checkInvariants(summary, feeds)
    for (const stale of reportIgnoreHygiene(ignore, allFeedIds)) {
      stats.warnings.push({ reason: 'stale ignore-feeds 억제(대응 feed 없음)', sha: stale.id })
    }
    if (report.error) throw new Error(`리포트 쓰기 실패: ${report.error}`)
    assertInspectionStats(stats)
    return { feeds, report, stats, summary }
  } catch (error) {
    if (report.error && error instanceof Error && !error.message.includes(report.error)) {
      throw new Error(`${error.message}\n리포트 쓰기 실패: ${report.error}`, { cause: error })
    }
    throw error
  }
}

function assertExcludedStats(
  stats: InspectionProgressStats,
): asserts stats is InspectionProgressStats & { excluded: readonly HeadDocExclusion[] } {
  if (stats.excluded === undefined) throw new Error('문서 제외 검사 결과가 없습니다.')
}

function assertInspectionStats(stats: InspectionProgressStats): asserts stats is InspectionStats {
  assertExcludedStats(stats)
  if (stats.deadlinks === undefined) throw new Error('데드링크 검사 결과가 없습니다.')
  if (stats.droppedFeeds === undefined) throw new Error('빠진 피드 보고 결과가 없습니다.')
}

function collectDeadlinks(parsedDocs: readonly HeadDocument[], derived: DerivedVault) {
  const { pathToDoc, resolveTargetPath } = derived
  const deadlinks: Deadlink[] = []
  const ambiguous: Deadlink[] = []
  for (const doc of parsedDocs) {
    collectDocumentDeadlinks(doc, pathToDoc, resolveTargetPath, deadlinks, ambiguous)
  }
  return { ambiguous, deadlinks }
}

function collectDocumentDeadlinks(
  doc: HeadDocument,
  pathToDoc: DerivedVault['pathToDoc'],
  resolveTargetPath: DerivedVault['resolveTargetPath'],
  deadlinks: Deadlink[],
  ambiguous: Deadlink[],
) {
  for (const link of extractWikilinks(doc.body)) {
    if (!link.targetRaw) {
      if (link.anchorRaw && !checkAnchorExists(pathToDoc, doc.relPath, link.anchorRaw)) {
        deadlinks.push({
          anchor: link.anchorRaw,
          from: doc.filePath,
          reason: '대상 앵커 없음',
          target: doc.relPath,
        })
      }
      continue
    }
    const resolved = resolveTargetPath(link.targetRaw)
    if (resolved.ambiguous) {
      ambiguous.push({
        anchor: link.anchorRaw,
        from: doc.filePath,
        reason: '동명 문서 충돌',
        target: link.targetRaw,
      })
      continue
    }
    if (!resolved.path) {
      deadlinks.push({
        anchor: link.anchorRaw,
        from: doc.filePath,
        reason: '대상 문서 없음',
        target: link.targetRaw,
      })
      continue
    }
    if (link.anchorRaw && !checkAnchorExists(pathToDoc, resolved.path, link.anchorRaw)) {
      deadlinks.push({
        anchor: link.anchorRaw,
        from: doc.filePath,
        reason: '대상 앵커 없음',
        target: link.targetRaw,
      })
    }
  }
}

function gateDeadlinks(
  { ambiguous, deadlinks }: CollectedDeadlinks,
  severity: DeadlinkSeverity,
  vaultDir: string,
) {
  if (ambiguous.length > 0) throw new Error(formatDeadlinks(ambiguous, vaultDir, '동명 문서 충돌'))
  if (severity === 'ignore') return []
  if (severity === 'warn' || deadlinks.length === 0) return deadlinks
  const header = `데드링크 ${String(deadlinks.length)}건 발견`
  throw new Error(
    `${formatDeadlinks(deadlinks, vaultDir, header)}\n내부 deadlinks 정책을 warn 또는 ignore로 지정할 수 있습니다.`,
  )
}

function formatDeadlinks(deadlinks: readonly Deadlink[], vaultDir: string, header: string) {
  const detail = deadlinks
    .map((dead) => {
      const anchor = dead.anchor ? `#${dead.anchor}` : ''
      return `  - ${path.relative(vaultDir, dead.from)} -> [[${dead.target}${anchor}]] (${dead.reason})`
    })
    .join('\n')
  return `${header}:\n${detail}`
}

function gateExcluded(
  excluded: readonly HeadDocExclusion[],
  invalidRefs: Readonly<FeedWalkStats['invalidExcludedRefs']>,
) {
  if (excluded.length === 0) return
  const detail = excluded
    .map((entry) => `  - ${entry.path}: ${entry.reasonCode} ${entry.message}`)
    .join('\n')
  const refs = invalidRefs
    .map((entry) => `    - ${entry.sha.slice(0, 12)} ${entry.path}`)
    .join('\n')
  const refDetail = refs === '' ? '' : `\n  이 문서를 가리킨 feed 커밋:\n${refs}`
  throw new Error(
    `문서 제외 ${String(excluded.length)}건이 허용치 0건을 초과했습니다:\n${detail}${refDetail}`,
  )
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
