import { derive } from './derive.ts'
import { collectFeedItems, openHistory } from './gitWalk.ts'
import { WIKI_PREFIX, loadHeadDocState } from './headState.ts'

import type { Env } from './cliEnv.ts'
import type { DerivedVault } from './derive.ts'
import type { RunGit } from './git.ts'
import type { CollectedFeedItems, FeedWalkStats } from './gitWalk.ts'
import type { HeadDocState } from './headState.ts'

interface ParseVaultOptions {
  headState?: HeadDocState | undefined
  runGit?: RunGit | undefined
}

export interface ParsedVault {
  context: {
    derived: DerivedVault
    headState: HeadDocState
    runGit: RunGit
  }
  stats: FeedWalkStats & { excluded?: HeadDocState['excluded'] | undefined }
  wire: Pick<DerivedVault, 'docs' | 'tags' | 'tree'> & {
    generatedAt: string
    items: CollectedFeedItems['items']
    sourceCommit: string | null
  }
}

/**
 * 기능 파싱·피드 해석의 공통 경로. 문서 감사와 억제 목록 위생 검사는 하네스가 소유한다.
 *
 * summary 는 환경(`env`)으로 draft 문서를 가르고, 피드는 환경을 모른다(`loadFeedHistory`).
 * 단계 순서는 이력 열기(`openHistory`) → 문서 로드·파생 → 피드 수집이다.
 *
 * @param vaultDir vault 리포 루트(절대경로)
 * @param options 한 실행에서 재사용할 처리 상태
 */
export function parseVault(
  vaultDir: string,
  env: Env,
  { runGit: injectedRunGit, headState: injectedHeadState }: ParseVaultOptions = {},
): ParsedVault {
  const { runGit, sourceCommit } = openHistory(vaultDir, injectedRunGit)

  const headState = injectedHeadState ?? loadHeadDocState(vaultDir, env)
  const derived = derive(headState.visibleDocs, runGit, { wikiPrefix: WIKI_PREFIX })
  const {
    items,
    stats,
  }: {
    items: CollectedFeedItems['items']
    stats: ParsedVault['stats']
  } = collectFeedItems(vaultDir, { runGit })
  stats.excluded = headState.excluded

  return {
    context: { derived, headState, runGit },
    stats,
    wire: {
      docs: derived.docs,
      generatedAt: deriveGeneratedAt(derived.docs),
      items,
      sourceCommit,
      tags: derived.tags,
      tree: derived.tree,
    },
  }
}

// ECMA-262(Date 객체 절 · "Time Values and Time Range")가 규정한 표현 가능 범위 — 초과분에
// `new Date(...).toISOString()` 을 걸면 무엇이 왜 잘못됐는지 말하지 않는 `RangeError: Invalid time
// value` 만 남는다(값도 허용범위도 노출하지 않는 불투명 실패).
const MAX_DATE_VALUE_MS = 8_640_000_000_000_000

/**
 * summary 아티팩트 `generatedAt` — **`max(doc.updated)`만**. item ts 는 입력이 아니다.
 *
 * summary 전용이다. 억제된 피드의 ts 가 이 값에 남으면 CWE-204 급 누출이라 여기서 item ts 는 입력이
 * 아니다. feeds 의 `generatedAt` 은 이 값이 아니라 응답에 실린(억제 후) item ts 의 최댓값이다
 * (`buildFeedsPage`).
 */
export function deriveGeneratedAt(
  docs: readonly (object & { updated?: string | null | undefined })[],
): string {
  const epoch = process.env.SOURCE_DATE_EPOCH
  if (epoch) {
    if (!/^\d+$/.test(epoch)) {
      throw new Error(
        `SOURCE_DATE_EPOCH 형식이 올바르지 않습니다(0 이상의 정수만 허용): "${epoch}"`,
      )
    }
    const epochMs = Number(epoch) * 1000
    if (!Number.isFinite(epochMs) || epochMs > MAX_DATE_VALUE_MS) {
      throw new Error(
        `SOURCE_DATE_EPOCH 값이 표현 가능한 날짜 범위를 벗어났습니다: "${epoch}"` +
          `(허용: 0 ~ ${String(MAX_DATE_VALUE_MS / 1000)}초)`,
      )
    }
    return new Date(epochMs).toISOString()
  }
  const timestamps = []
  for (const doc of docs) if (doc.updated) timestamps.push(new Date(doc.updated).toISOString())
  timestamps.sort()
  const [latest = '1970-01-01T00:00:00.000Z'] = timestamps.slice(-1)
  return latest
}
