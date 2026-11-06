import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { collectMarkdownFilesRecursive } from '../../../scripts/lib/parse.ts'
import { collectHeadDocuments } from '../../../scripts/lib/headState.ts'
import {
  GIT_HISTORY_TIMEOUT_MS,
  makeGitRunner,
  memoizeGitRunner,
} from '../../../scripts/lib/git.ts'
import { inspectVault } from '../documentIntegrity.ts'
import { inspectDocument } from '../documentRules.ts'
import type { HeadDocumentSnapshot } from '../../../scripts/lib/headState.ts'
import type { RunGit } from '../../../scripts/lib/git.ts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const wikiDir = path.join(root, 'wiki')
const files = collectMarkdownFilesRecursive(wikiDir)
const relativePath = (base: string, file: string) =>
  path.relative(base, file).split(path.sep).join('/')
let snapshot: HeadDocumentSnapshot
let runGit: RunGit

beforeAll(() => {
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
  snapshot = collectHeadDocuments(root)
  runGit = memoizeGitRunner(
    makeGitRunner(root, { timeoutMs: GIT_HISTORY_TIMEOUT_MS, killSignal: 'SIGKILL' }),
  )
})

afterAll(() => {
  vi.unstubAllEnvs()
})

describe('실제 위키 문서', () => {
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
      const { body, feeds, report, stats, summary } = inspectVault({
        env,
        snapshot,
        runGit,
        onReport(payload, write) {
          console.log(
            `[wiki] env=${payload.env} total=${String(payload.summary.total)}` +
              ` included=${String(payload.summary.included)} excluded=${String(payload.summary.excluded)}` +
              ` prunedFeeds=${String(payload.prunedFeeds)} unresolved=${String(payload.unresolvedPaths.length)}` +
              ` invalidExcludedRefs=${String(payload.invalidExcludedRefs.length)}` +
              ` sourceCommit=${String(payload.sourceCommit)}`,
          )
          for (const entry of payload.excluded) {
            console.log(`[wiki] excluded: ${entry.path} ${entry.reasonCode} ${entry.message}`)
          }
          for (const entry of payload.unresolvedPaths) {
            console.log(`[wiki] unresolved: ${entry.sha} ${entry.path}`)
          }
          for (const entry of payload.invalidExcludedRefs) {
            console.log(`[wiki] invalid-excluded-ref: ${entry.sha} ${entry.path}`)
          }
          if (write.error) console.error(`[wiki] report error (${env}): ${write.error}`)
        },
        reportDir: path.join(root, 'logs'),
        vault: root,
      })

      console.log(
        `[wiki] docs=${String(summary.docs.length)} body=${String(Object.keys(body.docs).length)} feeds=${String(feeds.items.length)}` +
          ` prune=${String(stats.prunedDocRefs)} prunedFeeds=${String(stats.prunedFeeds)}` +
          ` unresolved=${String(stats.unresolvedPaths.length)}` +
          ` warnings=${String(stats.warnings.length + stats.unpublishedFeedCommits.length + stats.deadlinks.length)}`,
      )
      for (const entry of stats.deadlinks) {
        const anchor = entry.anchor ? '#' + entry.anchor : ''
        console.warn(
          `[wiki] deadlink: ${relativePath(root, entry.from)}` +
            ` -> [[${entry.target}${anchor}]] (${entry.reason})`,
        )
      }
      for (const entry of stats.warnings) {
        console.warn(`[wiki] warning: ${entry.sha} ${entry.reason}`)
      }
      for (const entry of stats.unpublishedFeedCommits) {
        console.warn(`[wiki] unpublished-feed: ${entry.sha} ${entry.subject}`)
      }

      expect(report.error, `${env} 보고서 쓰기 실패: ${String(report.error)}`).toBeNull()
    },
    180_000,
  )
})
