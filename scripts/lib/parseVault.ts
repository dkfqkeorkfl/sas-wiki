import { derive } from './derive.ts'
import { collectFeedItems } from './gitWalk.ts'
import {
  checkGitAvailable,
  checkHistoryIntegrity,
  GIT_HISTORY_TIMEOUT_MS,
  isGitFailure,
  makeGitRunner,
  memoizeGitRunner,
} from './git.ts'
import { WIKI_PREFIX, loadHeadDocState } from './headState.ts'

import type { Env } from './cliEnv.ts'
import type { DerivedVault } from './derive.ts'
import type { RunGit, RunGitText } from './git.ts'
import type { CollectedFeedItems, FeedWalkStats } from './gitWalk.ts'
import type { HeadDocState } from './headState.ts'

interface ParseVaultOptions {
  headState?: HeadDocState | undefined
  runGit?: RunGit | undefined
}

interface ParsedFeedHistory {
  items: CollectedFeedItems['items']
  runGit: RunGit
  sourceCommit: string | null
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
 * 피드 해석의 환경 없는 경로. 피드는 실행 환경(`dev`·`prod`)을 모른다 — 읽은 문서 id 를 그대로 싣고,
 * draft 문서를 숨기는 일은 summary(`--env prod`)와 대조하는 소비자가 맡는다. 그래서 이 함수는 `env` 를
 * 받지 않고 HEAD 문서 상태도 읽지 않는다.
 *
 * git 가용성·이력 무결성·`sourceCommit` 확인(`openHistory`)과 전량 피드 해석만 한다.
 *
 * @param vaultDir vault 리포 루트(절대경로)
 * @param options 한 실행에서 재사용할 처리 상태
 */
export function parseFeedHistory(
  vaultDir: string,
  { runGit: injectedRunGit }: Pick<ParseVaultOptions, 'runGit'> = {},
): ParsedFeedHistory {
  const { runGit, sourceCommit } = openHistory(vaultDir, injectedRunGit)
  const { items } = collectFeedItems(vaultDir, { runGit })
  return { items, runGit, sourceCommit }
}

/**
 * 기능 파싱·피드 해석의 공통 경로. 문서 감사와 억제 목록 위생 검사는 하네스가 소유한다.
 *
 * summary 는 환경(`env`)으로 draft 문서를 가르고, 피드는 환경을 모른다(`parseFeedHistory`).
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

/**
 * 두 경로가 공유하는 도입부 — 메모이즈한 러너를 만들고 git 가용성·이력 무결성을 확인한 뒤 HEAD 를 읽는다.
 * 한 실행에서 반복되는 성공 조회를 공유한다(이력 도출과 피드 해석이 같은 문서를 조회한다).
 */
function openHistory(vaultDir: string, injectedRunGit: RunGit | undefined) {
  const runGit = memoizeGitRunner(
    injectedRunGit ??
      makeGitRunner(vaultDir, {
        timeoutMs: GIT_HISTORY_TIMEOUT_MS,
        killSignal: 'SIGKILL',
      }),
  )
  checkGitAvailable(runGit)
  assertHistoryIntegrity(runGit, vaultDir)
  return { runGit, sourceCommit: readSourceCommit(runGit) }
}

/**
 * 아티팩트 `generatedAt` — **`max(doc.updated)`만**(D-B). item ts 는 더 이상 입력이 아니다.
 *
 * summary 전용이다. 억제된 피드의 ts 가 이 값에 남으면 CWE-204 급 누출이라 여기서 item ts 는 입력이
 * 아니다. feeds 의 `generatedAt` 은 이 값이 아니라 응답에 실린(억제 후) item ts 의 최댓값이다
 * (`latestItemTimestamp`).
 */
// ECMA-262(Date 객체 절 · "Time Values and Time Range")가 규정한 표현 가능 범위 — 초과분에
// `new Date(...).toISOString()` 을 걸면 무엇이 왜 잘못됐는지 말하지 않는 `RangeError: Invalid time
// value` 만 남는다(값도 허용범위도 노출하지 않는 불투명 실패).
const MAX_DATE_VALUE_MS = 8_640_000_000_000_000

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

/**
 * 얕은/부분 클론 선제 fail. 얕은 히스토리는 생성 커밋을 잘라 **문서 id 와 피드를 조용히 틀리게 만든다**
 * — 빌드는 exit 0, 스키마는 통과, 화면은 정상 렌더. 데이터만 틀린다. 그래서 여기서 시끄럽게 끊는다.
 */
export function assertHistoryIntegrity(runGit: RunGitText, vaultDir: string): void {
  const { partialFilter, shallow } = checkHistoryIntegrity(runGit)
  if (shallow) {
    throw new Error(
      `얕은(shallow) 히스토리입니다: ${vaultDir}\n` +
        '얕은 히스토리는 생성 커밋과 feed: 커밋을 잘라 문서 id 와 피드를 조용히 틀리게 만듭니다.\n' +
        `복구: git -C ${vaultDir} fetch --unshallow  (CI 는 actions/checkout 의 fetch-depth: 0)`,
    )
  }
  if (partialFilter) {
    throw new Error(
      `partial clone(필터 "${partialFilter}")입니다: ${vaultDir}\n` +
        'blob 이 지연 로드되면 문서 본문 검증이 조용히 어긋납니다.\n' +
        `복구: 필터 없이 다시 클론하세요 (git -C ${vaultDir} config --unset remote.origin.partialclonefilter 후 full fetch)`,
    )
  }
}

/**
 * 커밋이 없는 저장소의 exit 1만 null로 표현한다. 다른 Git 실패는 원인 그대로 전파한다.
 */
function readSourceCommit(runGit: RunGitText) {
  try {
    return runGit(['rev-parse', '--verify', '-q', 'HEAD']).trim()
  } catch (error: unknown) {
    // null·undefined 실패도 기존과 같은 예외 종류로 거절한다.
    if (error === null || error === undefined) {
      throw new TypeError(`Git 실패의 상태를 읽을 수 없습니다: ${String(error)}`, { cause: error })
    }
    if (isGitFailure(error) && error.status === 1) return null
    throw error
  }
}
