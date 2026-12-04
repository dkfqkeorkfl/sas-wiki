import { parseCommitForFeed } from './feed.ts'
import { makeFeedDocIdResolver } from './feedDocIds.ts'
import {
  checkGitAvailable,
  checkHistoryIntegrity,
  COMMIT_RECORD_FORMAT,
  GIT_HISTORY_TIMEOUT_MS,
  isGitFailure,
  makeGitRunner,
  memoizeGitRunner,
  parseCommitRecords,
} from './git.ts'

import type { FeedParseStats, ParsedFeedCommit } from './feed.ts'
import type { GitCommitRecord, RunGit, RunGitText } from './git.ts'

export interface FeedWalkOptions {
  runGit?: RunGit | undefined
}

export interface FeedWalkStats extends FeedParseStats {
  unpublishedFeedCommits: NonNullable<FeedParseStats['unpublishedFeedCommits']>
}

interface ParsedFeedEntry {
  commit: GitCommitRecord
  post: ParsedFeedCommit
}

interface FeedResolveContext {
  resolveFeedDocIds: ReturnType<typeof makeFeedDocIdResolver>
  stats: FeedWalkStats
}

export interface CollectedFeedItems {
  items: ReturnType<typeof resolveFeedItems>
  stats: FeedWalkStats
}

export type FeedItemResolver = (shas: readonly string[]) => ReturnType<typeof resolveFeedItems>

interface FeedHistory {
  items: CollectedFeedItems['items']
  runGit: RunGit
  sourceCommit: string | null
}

// 독립 실행형 피드 워크(수집+페이지 합성)는 테스트 전용 참조 구현이다(프로덕션 스캔
//   대상이 아니므로 테스트 유틸리티에 두어 스캔
//   범위 밖으로 이동했다).
//
// **페이지 합성(`pageFeeds`)도 테스트 유틸리티에 둔다.** 조회 경로가
//   커서 기반 라이브 워크(`scripts/lib/feedCursor.ts`)로 교체되면서 프로덕션 호출자가 0이 됐고, 그 함수가
//   들고 있던 세 가지 — 페이지 크기 침묵 폴백(D16) · `from`/`to` ISO 경계(D6) · `{ts,feedId}`
//   객체 커서(D8) — 는 **개념 자체가 소멸**한다. 정렬 권위도 JS 재정렬에서 git 워크 순서로 옮겨갔다
//   (D39). 남은 참조 구현으로서의 값은 테스트에만 있으므로 `scripts/test-utils/` 의 피드 워크 도우미가
//   소유한다.
//
// 이 파일이 프로덕션에 내보내는 것은 이력을 여는 `openHistory`(summary 와 피드가 같은
//   도입부를 쓴다), 피드만 읽는 `loadFeedHistory`(`--out` 생성기), 전량 수집 `collectFeedItems`,
//   커서 워크가 주입받는 해석기 `makeFeedItemResolver` 다. 피드 경로는 summary 구현(`parseVault`·`derive`·
//   `headState`)을 물지 않는다.

/**
 * 이력을 연다 — 메모이즈한 러너를 만들고 git 가용성·이력 무결성을 확인한 뒤 HEAD 를 읽는다.
 * 한 실행에서 반복되는 성공 조회를 공유한다(문서 이력 도출과 피드 해석이 같은 문서를 조회한다).
 *
 * summary(`parseVault`)와 피드(`loadFeedHistory`)가 같은 순서로 이 도입부를 거친다.
 */
export function openHistory(vaultDir: string, injectedRunGit: RunGit | undefined) {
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
 * 환경 없는 피드 경로. 피드는 실행 환경(`dev`·`prod`)을 모른다 — 읽은 문서 id 를 그대로 싣고, draft 문서를
 * 숨기는 일은 summary(`--env prod`)와 대조하는 소비자가 맡는다. 그래서 `env` 를 받지 않고 HEAD 문서 상태도
 * 읽지 않는다. 이력을 열고(`openHistory`) 전량 피드를 해석할 뿐이다.
 *
 * @param vaultDir vault 리포 루트(절대경로)
 */
export function loadFeedHistory(vaultDir: string, { runGit }: FeedWalkOptions = {}): FeedHistory {
  const history = openHistory(vaultDir, runGit)
  const { items } = collectFeedItems(vaultDir, { runGit: history.runGit })
  return { items, ...history }
}

/**
 * 얕은/부분 클론 선제 fail. 얕은 히스토리는 생성 커밋을 잘라 **문서 id 와 피드를 조용히 틀리게 만든다**
 * — 빌드는 exit 0, 스키마는 통과, 화면은 정상 렌더. 데이터만 틀린다. 그래서 여기서 시끄럽게 끊는다.
 */
function assertHistoryIntegrity(runGit: RunGitText, vaultDir: string): void {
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

export function collectFeedItems(
  vaultDir: string,
  { runGit }: FeedWalkOptions = {},
): CollectedFeedItems {
  const resolvedRunGit = runGit ?? makeGitRunner(vaultDir)
  const context = buildResolveContext(resolvedRunGit)
  const collected = new Map<string, ReturnType<typeof resolveFeedItems>[number]>()

  // F1: **전량 워크(count 기반 조기 종료 금지)**.
  //   전량 워크는 **검증·생성에 필요한 계약**이다. 조회와는 필요한 범위가
  //   바뀐다. 조회는 더 이상 이 함수를 타지 않는다(커서 워크가 필요한 만큼만 훑는다). 이 함수의
  //   호출자는 `loadFeedHistory`(`--out` 생성기)와 `parseVault`(하네스의 inspectVault)다.
  //   둘 다 **히스토리 전량**을 사용한다:
  //     · 문서 집행은 문서를 싣지 못해 드랍된 feed 커밋을 전수 보고한다.
  //     · 생성기는 200건 윈도우를 자르기 **전에** 전량을 알아야 억제가 창 밖에서도 맞다.
  //   즉 전량 워크는 비용 최적화의 미착수가 아니라 **판정의 전제**다. 조기 종료를 넣지 마라.
  const commits = revListFeedCandidates(resolvedRunGit)
  for (const item of resolveFeedItems(commits, context)) {
    collected.set(item.id, item)
  }

  return { items: collected.values().toArray(), stats: context.stats }
}

/**
 * 커서 워크가 주입받는 해석기를 만든다. 문서 이력과 경로별 id 는 한 워크의 배치들이 공유한다.
 *
 * @returns 커밋 해시 배열을 **워크 순서 그대로** 받아 문서를 싣는 item
 */
export function makeFeedItemResolver(
  vaultDir: string,
  { runGit }: FeedWalkOptions = {},
): FeedItemResolver {
  const resolvedRunGit = runGit ?? makeGitRunner(vaultDir)
  const context = buildResolveContext(resolvedRunGit)

  return (shas) => {
    if (shas.length === 0) return []
    const commits = readCommitRecords(resolvedRunGit, shas)
    return resolveFeedItems(commits, context)
  }
}

/** 전량 수집과 커서 조회는 같은 방식으로 문서 id 를 읽는다. 해석은 git 이력만 읽는다. */
function buildResolveContext(resolvedRunGit: RunGit): FeedResolveContext {
  return {
    resolveFeedDocIds: makeFeedDocIdResolver(resolvedRunGit),
    stats: { unpublishedFeedCommits: [], warnings: [] },
  }
}

function revListFeedCandidates(runGit: RunGitText) {
  let raw
  try {
    raw = runGit(['rev-list', '--author-date-order', 'HEAD', `--format=${COMMIT_RECORD_FORMAT}`])
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    if (/does not have any commits yet|unknown revision|bad revision/i.test(message)) return []
    throw error
  }

  return parseCommitRecords(raw)
}

/**
 * 이미 정해진 커밋 해시 목록의 메타(해시·author-date·subject·body)를 **워크 순서 그대로** 읽는다.
 *
 * `--no-walk=unsorted` 가 계약이다 — 기본 `--no-walk`(=sorted)는 커밋 날짜로 **다시 정렬**하므로
 * 커서 워크가 정한 순서(= 페이지 순서이자 `nextCursor` 의 근거)가 조용히 뒤바뀐다.
 * `--max-count` 은 **붙이지 않는다**: 이 호출은 배치 워크가 아니라 메타 조회이고, 붙이면 배치 관측
 * (WA1~WA3·WA9 가 `rev-list` + `--max-count=` 로 배치를 식별한다)이 오염된다.
 */
function readCommitRecords(runGit: RunGitText, shas: readonly string[]) {
  const raw = runGit([
    'rev-list',
    '--no-walk=unsorted',
    `--format=${COMMIT_RECORD_FORMAT}`,
    '--end-of-options',
    ...shas,
  ])
  return parseCommitRecords(raw)
}

/**
 * 피드 커밋이 건드린 경로에서 읽은 문서 id 를 그대로 싣는다. 문서의 상태(draft·삭제·검사 제외)는
 * 보지 않는다 — 그 판단은 summary 를 가진 소비자의 몫이다. 같은 id 는 한 번만 싣고, id 를 읽지
 * 못한 참조는 뺀다. 실을 id 가 하나도 없으면 중요도와 무관하게 피드를 건너뛴다.
 */
function resolveFeedItems(commits: readonly GitCommitRecord[], context: FeedResolveContext) {
  const feedCommits = commits
    .map((commit) => ({ commit, post: parseCommitForFeed(commit, context.stats) }))
    .filter((entry): entry is ParsedFeedEntry => entry.post !== null)

  const refsByCommit = context.resolveFeedDocIds(feedCommits.map(({ commit }) => commit.hash))

  const items = []
  for (const { commit, post } of feedCommits) {
    const docs = uniqueDocIds(refsByCommit.get(commit.hash) ?? [])
    if (docs.length === 0) continue
    items.push({
      body: post.articleBody,
      docs,
      id: commit.hash.slice(0, 12),
      importance: post.importance,
      keywords: post.keywords,
      title: post.headline,
      ts: post.authorDate,
    })
  }
  return items
}

function uniqueDocIds(refs: readonly { id: string | null }[]) {
  const ids = new Set<string>()
  for (const { id } of refs) if (id !== null) ids.add(id)
  return [...ids].map((id) => ({ id }))
}
