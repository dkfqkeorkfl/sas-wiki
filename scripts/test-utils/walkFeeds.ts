// 독립 실행형 피드 워크(수집(`collectFeedItems`) + 억제·정렬·개수 제한의 합성).
//
// **프로덕션 경로는 이것을 부르지 않는다**(테스트 전용 참조 구현).
// `deepDocGate` 가면이 사라지며 얕은 티어 프로덕션 호출자가 0이 됐고(D-I), 이 함수는 항상 이제
// **깊은 티어**로만 판정한다(`collectFeedItems` → `loadHeadDocState` 가 항상 `runGit` 을 문다).
// 전체 파싱 없이 피드만 훑고 싶은 테스트를 위한 참조 구현으로 남는다.
//
// vitest.config.ts 는 `scripts/**/*.test.ts` 를 수집하므로 test-utils 의 일반 `.ts` 는 수집하지 않는다.
import path from 'node:path'

import { byRecencyThenId } from '../lib/feed.ts'
import { collectFeedItems } from '../lib/gitWalk.ts'
import { applyIgnoreFeeds, loadIgnoreFeeds } from '../lib/ignore.ts'

import type { FeedWalkOptions, FeedWalkStats } from '../lib/gitWalk.ts'
import type { IgnoreEntry } from '../lib/ignore.ts'
import type { FeedItem } from '../lib/payloads.ts'

export interface WalkFeedsOptions extends Omit<FeedWalkOptions, 'env'> {
  count?: number | null | undefined
  env?: string | undefined
}

interface FeedMetadata {
  readonly stats: FeedWalkStats
}

export interface WalkFeedItems extends Array<FeedItem>, FeedMetadata {}

// 이 파일은 `collectFeedItems`(전량 수집)의 결과에 억제·정렬·개수 제한을 적용하고 수집 통계를 붙이는
//   것만 맡는다. 조회 경로가 커서 기반 라이브 워크(`scripts/lib/feedCursor.ts`)로 교체됐으므로 페이지
//   경계·커서·날짜 경계는 여기에 두지 않는다 — 그건 프로덕션 라이브 워크의 몫이다.

const DEFAULT_FEED_LIMIT = 50

export function walkFeeds(
  vault: string,
  { count, env, headState, runGit }: WalkFeedsOptions = {},
): WalkFeedItems {
  const vaultDir = path.resolve(vault)
  const ignoreEntries = loadIgnoreFeeds(vaultDir)
  const collected = collectFeedItems(vaultDir, { env, headState, runGit })
  const items = limitFeeds(collected.items, ignoreEntries, count)
  assertFeedMetadata(items, collected.stats)
  return items
}

/**
 * `limit` **미지정**(undefined/null)만 `DEFAULT_FEED_LIMIT` 로 조용히 채운다(호출부가 count 를 안 줘도
 * 되는 자리). 지정했는데 **양의 정수가 아니면 던진다**: 소수(`1.5`)는 `slice(0, limit)` 의 경계가 정수
 * 아닌 값에서 뜻이 불분명해지고, `Infinity` 는 상한이 사실상 사라져 이 함수의 존재 이유(개수 제한)를
 * 무력화한다.
 */
function resolveLimit(limit: number | null | undefined) {
  if (limit === undefined || limit === null) return DEFAULT_FEED_LIMIT
  if (!Number.isFinite(limit) || Math.trunc(limit) !== limit || limit <= 0) {
    throw new Error(`walkFeeds count 는 양의 정수여야 한다: ${JSON.stringify(limit)}`)
  }
  return limit
}

function limitFeeds<T extends Pick<FeedItem, 'id' | 'ts'>>(
  items: readonly T[],
  ignoreEntries: readonly Pick<IgnoreEntry, 'id'>[],
  limit: number | null | undefined,
): T[] {
  const resolvedLimit = resolveLimit(limit)
  return applyIgnoreFeeds(items, ignoreEntries).toSorted(byRecencyThenId).slice(0, resolvedLimit)
}

function assertFeedMetadata<T>(
  items: T[],
  stats: FeedWalkStats,
): asserts items is T[] & FeedMetadata {
  Object.defineProperty(items, 'stats', {
    configurable: true,
    enumerable: false,
    value: stats,
  })
}
