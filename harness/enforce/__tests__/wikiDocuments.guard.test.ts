import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { collectMarkdownFilesRecursive } from '#scripts/lib/parse'
import { collectHeadDocuments } from '#scripts/lib/headState'
import { GIT_HISTORY_TIMEOUT_MS, makeGitRunner, memoizeGitRunner } from '#scripts/lib/git'
import { inspectVault } from '#harness/wiki-documents/documentIntegrity'
import { inspectDocument } from '#harness/wiki-documents/documentRules'
import type { HeadDocumentSnapshot } from '#scripts/lib/headState'
import type { RunGit } from '#scripts/lib/git'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const wikiDir = path.join(root, 'wiki')
const files = collectMarkdownFilesRecursive(wikiDir)
const relativePath = (base: string, file: string) =>
  path.relative(base, file).split(path.sep).join('/')
let snapshot: HeadDocumentSnapshot
let runGit: RunGit
let initialized = false

function prepareVault() {
  const rawCount = process.env.GIT_CONFIG_COUNT ?? '0'
  const count = Number(rawCount)
  if (
    !/^\d+$/u.test(rawCount) ||
    !Number.isSafeInteger(count) ||
    count >= Number.MAX_SAFE_INTEGER
  ) {
    throw new Error(`GIT_CONFIG_COUNT가 유효한 Git 설정 개수가 아닙니다: ${rawCount}`)
  }
  // 전역 설정을 읽지 않는 테스트 환경에서도 이 실제 vault만 신뢰한다. 기존 설정은 보존한다.
  vi.stubEnv(`GIT_CONFIG_KEY_${String(count)}`, 'safe.directory')
  vi.stubEnv(`GIT_CONFIG_VALUE_${String(count)}`, path.resolve(root))
  vi.stubEnv('GIT_CONFIG_COUNT', String(count + 1))
  if (initialized) return
  snapshot = collectHeadDocuments(root)
  runGit = memoizeGitRunner(
    makeGitRunner(root, { timeoutMs: GIT_HISTORY_TIMEOUT_MS, killSignal: 'SIGKILL' }),
  )
  initialized = true
}

const logReport: NonNullable<Parameters<typeof inspectVault>[0]['onReport']> = (payload, write) => {
  console.log(
    `[wiki] env=${payload.env} total=${String(payload.summary.total)}` +
      ` included=${String(payload.summary.included)} excluded=${String(payload.summary.excluded)}` +
      ` sourceCommit=${String(payload.sourceCommit)}`,
  )
  for (const entry of payload.excluded) {
    console.log(`[wiki] excluded: ${entry.path} ${entry.reasonCode} ${entry.message}`)
  }
  const diagnostics = payload.diagnostics ?? []
  for (const { code, path, line, destination, message } of diagnostics) {
    const target = destination === undefined ? '' : ` → ${destination}`
    console.log(
      `[wiki] diagnostic: env=${payload.env} ${path}:${String(line)}${target} (${message}) ${code}`
        .replaceAll('\r', '\\r')
        .replaceAll('\n', '\\n'),
    )
  }
  if (write.error) console.error(`[wiki] report error (${payload.env}): ${write.error}`)
}

it('위키 가드는 링크 진단의 환경·위치·목적지·사유·코드를 한 줄에 출력한다', () => {
  const output: string[] = []
  function capture(...args: unknown[]) {
    output.push(args.join(' '))
  }
  const report = {
    generatedAt: '2026-05-01T01:00:00.000Z',
    sourceCommit: '0123456789abcdef0123456789abcdef01234567',
    schemaVersion: 1,
    summary: { total: 1, included: 1, excluded: 0 },
    excluded: [],
  }
  const written = { error: null, jsonPath: null, txtPath: null }
  const clean = { ...report, env: 'dev' as const, diagnostics: [] }
  const invalid = {
    ...report,
    env: 'prod' as const,
    diagnostics: [
      {
        path: 'wiki/concept/source.md',
        line: 9,
        destination: '<a\nhref="missing.md">',
        code: 'LINK_TARGET_MISSING' as const,
        message: '대상 문서를\r\n찾을 수 없다',
      },
    ],
  }

  const spies = (['log', 'warn', 'error'] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(capture),
  )
  // 이 파일은 restoreMocks 가 없는 임시 설정으로도 실행되므로 뒤 케이스의 출력이 삼켜지지 않게 직접 복원한다.
  onTestFinished(() => {
    for (const spy of spies) spy.mockRestore()
  })
  logReport(clean, written)
  logReport(invalid, written)
  const diagnosticLines = output.filter((line) => line.includes('LINK_TARGET_MISSING'))

  expect(diagnosticLines).toHaveLength(1)
  expect(diagnosticLines[0]).toMatch(/\bprod\b/u)
  expect(diagnosticLines[0]).toContain(
    'wiki/concept/source.md:9 → <a\\nhref="missing.md"> (대상 문서를\\r\\n찾을 수 없다)',
  )
})

describe('실제 위키 문서', () => {
  beforeEach(prepareVault)

  it('집행할 마크다운 문서가 존재한다', () => {
    expect(files.length, `${wikiDir}: 검사할 마크다운 문서가 없습니다.`).toBeGreaterThan(0)
  })

  it.each(files.map((file) => [relativePath(wikiDir, file), file]))(
    '%s의 작성 규칙을 지킨다',
    (relativeFile, file) => {
      const parsed = snapshot.parsedDocs.find((doc) => doc.filePath === file) ?? null
      const issues = inspectDocument(relativeFile, parsed)
      const issueMessages = issues.map((issue) => `${issue.code}: ${issue.message}`).join('\n')
      expect(issues, `${relativeFile}\n${issueMessages}`).toEqual([])
    },
  )

  it.each(['dev', 'prod'] as const)(
    '%s 문서·이력·참조·산출물의 무결성을 지킨다',
    (env) => {
      const { feeds, report, stats, summary } = inspectVault({
        env,
        snapshot,
        runGit,
        onReport: logReport,
        reportDir: path.join(root, 'logs'),
        vault: root,
      })

      console.log(
        `[wiki] docs=${String(summary.docs.length)} feeds=${String(feeds.items.length)}` +
          ` dropped=${String(stats.droppedFeeds.length)}` +
          ` warnings=${String(stats.warnings.length + stats.unpublishedFeedCommits.length)}`,
      )
      for (const entry of stats.warnings) {
        console.warn(`[wiki] warning: ${entry.sha} ${entry.reason}`)
      }
      for (const entry of stats.unpublishedFeedCommits) {
        console.warn(`[wiki] unpublished-feed: ${entry.sha} ${entry.subject}`)
      }
      // 산출물에서 빠진 피드의 보고다. 판정이 아니고 테스트를 실패시키지 않으며 warnings= 에 더하지 않는다.
      for (const entry of stats.droppedFeeds) {
        console.warn(`[wiki] dropped-feed: ${entry.sha} ${entry.subject}`)
      }

      expect(report.error, `${env} 보고서 쓰기 실패: ${String(report.error)}`).toBeNull()
    },
    180_000,
  )
})
