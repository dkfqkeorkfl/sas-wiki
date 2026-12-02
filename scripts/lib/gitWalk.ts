import { DOC_ID_FIELD } from './docId.ts'
import { parseCommitForFeed } from './feed.ts'
import {
  anyMarkdown,
  buildPathIndex,
  COMMIT_RECORD_FORMAT,
  collectEverDeletedDocPaths,
  getCommitDocStatuses,
  isGitFailure,
  makeGitRunner,
  parseCommitRecords,
} from './git.ts'
import { judgeFeedSurvival } from './feedSurvival.ts'
import { loadHeadDocState } from './headState.ts'
import { extractFrontmatterField } from './parse.ts'

import type { FeedParseStats, ParsedFeedCommit } from './feed.ts'
import type { FeedSurvivalRef } from './feedSurvival.ts'
import type { GitCommitRecord, GitDocStatus, RunGitText } from './git.ts'
import type { HeadDocState } from './headState.ts'

export interface FeedWalkOptions {
  env?: string | undefined
  headState?:
    Pick<HeadDocState, 'headDocs' | 'invalidDocs' | 'invalidRefs' | 'strayDocPaths'> | undefined
  runGit?: RunGitText | undefined
}

export interface FeedWalkStats extends FeedParseStats {
  invalidExcludedRefs: FeedPathReference[]
  prunedDocRefs: number
  prunedFeeds: number
  unpublishedFeedCommits: NonNullable<FeedParseStats['unpublishedFeedCommits']>
  unresolvedPaths: FeedPathReference[]
}

interface FeedPathReference {
  path: string
  sha: string
}

interface ParsedFeedEntry {
  commit: GitCommitRecord
  post: ParsedFeedCommit
}

interface FeedResolveContext {
  allHeadIds: ReadonlySet<string>
  headIds: ReadonlySet<string>
  invalidIds: ReadonlySet<unknown>
  resolveInvalidPathIndex: () => Map<string, string>
  resolveEverDeletedPaths: () => Set<string>
  resolvePathIndex: () => Map<string, string>
  runGit: RunGitText
  stats: FeedWalkStats
  strayDocPaths: ReadonlySet<string>
}

export interface CollectedFeedItems {
  items: ReturnType<typeof resolveFeedItems>
  stats: FeedWalkStats
}

export type FeedItemResolver = (shas: readonly string[]) => ReturnType<typeof resolveFeedItems>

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
// 이 파일이 프로덕션에 내보내는 것은 `collectFeedItems`(생성기·문서 집행이 쓴다)와
//   `makeFeedItemResolver`(커서 워크가 주입받는 해석기) 둘뿐이다.

export function collectFeedItems(
  vaultDir: string,
  { env, headState: injectedHeadState, runGit }: FeedWalkOptions = {},
): CollectedFeedItems {
  const resolvedRunGit = runGit ?? makeGitRunner(vaultDir)
  const { context, stats } = buildResolveContext(vaultDir, resolvedRunGit, env, injectedHeadState)
  const collected = new Map<string, ReturnType<typeof resolveFeedItems>[number]>()

  // F1: **전량 워크(count 기반 조기 종료 금지)**.
  //   전량 워크는 **검증·생성에 필요한 계약**이다. 조회와는 필요한 범위가
  //   바뀐다. 조회는 더 이상 이 함수를 타지 않는다(커서 워크가 필요한 만큼만 훑는다). 이 함수의
  //   호출자는 parseVault이고, 그 소비자는 생성기와 하네스의 inspectVault다.
  //   둘 다 **히스토리 전량**을 사용한다:
  //     · 문서 집행은 미해석 feed 커밋을 checkFeedResolution으로 전수 검사한다.
  //     · 생성기는 200건 윈도우를 자르기 **전에** 전량을 알아야 억제·생존 판정이 창 밖에서도 맞다.
  //   즉 전량 워크는 비용 최적화의 미착수가 아니라 **판정의 전제**다. 조기 종료를 넣지 마라.
  const commits = revListFeedCandidates(resolvedRunGit)
  for (const item of resolveFeedItems(vaultDir, resolvedRunGit, commits, context)) {
    collected.set(item.id, item)
  }

  return { items: collected.values().toArray(), stats }
}

/**
 * 커서 워크(`scripts/lib/feedCursor.ts` `walkCursorPage`)가 주입받는 **해석기**를 만든다 —
 * 설계 §3-3 절차 ③(`feed:` 필터) + ④ 앞단(생존 판정 `judgeFeedSurvival`).
 *
 * 왜 주입인가: 배치·커서(무엇을 몇 개 훑는가)는 **비용 정책**이고, 커밋 → feed item 해석은 HEAD
 * 문서 상태·경로 역인덱스를 드는 **데이터 계층**이다. 층이 달라 실패 모드도 다르다.
 *
 * ★ 컨텍스트(HEAD 문서 상태·역인덱스)는 **첫 호출에서 한 번만** 만든다 — 2차 배치가 그것을 다시
 *   만들면 워크 1회의 비용이 두 배가 된다(D23 이 막으려는 바로 그 비용).
 *
 * @returns 커밋 해시 배열을 **워크 순서 그대로** 받아 살아남은 item
 */
export function makeFeedItemResolver(
  vaultDir: string,
  { env, headState, runGit }: FeedWalkOptions = {},
): FeedItemResolver {
  const resolvedRunGit = runGit ?? makeGitRunner(vaultDir)
  let prepared: ReturnType<typeof buildResolveContext> | null = null
  const ensure = () => (prepared ??= buildResolveContext(vaultDir, resolvedRunGit, env, headState))

  return (shas) => {
    if (shas.length === 0) return []
    const commits = readCommitRecords(resolvedRunGit, shas)
    return resolveFeedItems(vaultDir, resolvedRunGit, commits, ensure().context)
  }
}

/** `resolveFeedItems` 가 요구하는 HEAD 상태·역인덱스·통계 — 수집 경로와 커서 경로가 공유한다. */
function buildResolveContext(
  vaultDir: string,
  resolvedRunGit: RunGitText,
  env: string | undefined,
  injectedHeadState:
    Pick<HeadDocState, 'headDocs' | 'invalidDocs' | 'invalidRefs' | 'strayDocPaths'> | undefined,
) {
  // 판정은 **`dev` 만 전량, 그 외는 전부 prod**(fail-closed) — scripts/lib/parseVault.ts 의 visibleDocs 와
  // 같은 극성이어야 한다. `pathIndex` 는 draft 포함 전 문서로 만들어야 삭제와 draft 배제 사유를 가른다.
  const excludeDrafts = env !== 'dev'
  const headState = injectedHeadState ?? loadHeadDocState(vaultDir, env ?? 'prod')
  const headDocs = headState.headDocs
  const visibleHeadDocs = excludeDrafts ? headDocs.filter((doc) => !doc.draft) : headDocs
  const headIds = new Set(visibleHeadDocs.map((doc) => doc.id))
  const allHeadIds = new Set(headDocs.map((doc) => doc.id))
  const invalidIds = new Set(headState.invalidDocs.map((doc) => doc.frontmatter.id))
  // id 부여 이전 피드의 경로 역인덱스(경로→현재 doc-id · rename 추적). 전량 수집(collectFeedItems)과
  // 커서 조회(makeFeedItemResolver)가 이 컨텍스트를 공유하고, HEAD 전 문서로 buildPathIndex 를 1회
  // 구성한다. **지연**: blob id 로 전부 풀리면 만들지 않아 비용 0이다.
  let pathIndex: Map<string, string> | null = null
  const resolvePathIndex = () => (pathIndex ??= buildPathIndex(headDocs, resolvedRunGit))
  let invalidPathIndex: Map<string, string> | null = null
  const resolveInvalidPathIndex = () =>
    (invalidPathIndex ??= buildPathIndex(headState.invalidRefs, resolvedRunGit))
  let everDeletedPaths: Set<string> | null = null
  const resolveEverDeletedPaths = () =>
    (everDeletedPaths ??= collectEverDeletedDocPaths(resolvedRunGit, { isDocPath: anyMarkdown }))
  const stats: FeedWalkStats = {
    invalidExcludedRefs: [],
    prunedDocRefs: 0,
    prunedFeeds: 0,
    unpublishedFeedCommits: [],
    unresolvedPaths: [],
    warnings: [],
  }

  return {
    context: {
      allHeadIds,
      headIds,
      invalidIds,
      resolveInvalidPathIndex,
      resolveEverDeletedPaths,
      resolvePathIndex,
      runGit: resolvedRunGit,
      stats,
      strayDocPaths: headState.strayDocPaths,
    },
    stats,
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

function resolveFeedItems(
  vaultDir: string,
  runGit: RunGitText,
  commits: readonly GitCommitRecord[],
  context: FeedResolveContext,
) {
  const stats = context.stats
  const feedCommits = commits
    .map((commit) => ({ commit, post: parseCommitForFeed(commit, stats) }))
    .filter((entry): entry is ParsedFeedEntry => entry.post !== null)

  // 커밋별 touched 문서 상태. 현재 id 해석은 rename-aware pathIndex 로 통일한다.
  const statusesByCommit = new Map<string, GitDocStatus[]>()
  for (const { commit } of feedCommits) {
    const statuses = getCommitDocStatuses(runGit, commit.hash, anyMarkdown, {
      diffMerges: 'first-parent',
    })
    statusesByCommit.set(commit.hash, statuses)
  }

  const items = []
  for (const { commit, post } of feedCommits) {
    const docs = Array.from(statusesByCommit.get(commit.hash) ?? [], (status) =>
      resolveDocRef(status, commit.hash, context),
    )
    const survival = judgeFeedSurvival({ importance: post.importance, refs: docs })
    // `unresolved`(stray 문서 참조)를 이 합에서 빠뜨리면 그 사유로
    //   드랍된 feed 가 `items` 에서는 사라지는데(아래 continue) `prunedFeeds`/`prunedDocRefs` 는 0인
    //   채로 남는다 — "버려졌다" 는 사실 자체가 리포트에서 조용히 유실된다(PL11 이 그 유실을 잡는다).
    //   `deleted`·`draft-excluded`·`invalid-excluded` 와 같은 자리에서 세야 진단이 실제 드랍과 일치한다.
    stats.prunedDocRefs +=
      survival.counters.deleted +
      survival.counters.draftExcluded +
      survival.counters.invalidExcluded +
      survival.counters.unresolved
    if (!survival.feedSurvives) {
      if (
        survival.counters.deleted +
          survival.counters.draftExcluded +
          survival.counters.invalidExcluded +
          survival.counters.unresolved >
        0
      ) {
        stats.prunedFeeds += 1
      }
      continue
    }
    items.push({
      body: post.articleBody,
      docs: survival.docs,
      id: commit.hash.slice(0, 12),
      importance: post.importance,
      keywords: post.keywords,
      title: post.headline,
      ts: post.authorDate,
    })
  }
  return items
}

/**
 * feed 커밋이 건드린 문서 → 현재 doc-id (전량 수집과 커서 조회가 공유하는 해석).
 *   ① 고속경로(post-D1): `<sha>:<당시경로>` blob frontmatter id 를 읽어 summary(headIds)에 있으면 채택.
 *   ② 폴백(pre-D1: 그 시점 blob 에 id 부재 → readBlobId null): `buildPathIndex`(경로→현재 id · rename
 *      추적)로 resolve.
 *   어느 쪽도 headIds 에 없으면(문서 삭제됨) null → prune. 폴백은 ①이 풀리지 않을 때만 얹는다 —
 *   `resolvePathIndex`/`resolveInvalidPathIndex` 는 지연·메모(호출자 쪽 `??=`)이므로, ①이 매 status
 *   마다 전부 풀리는 vault(피드 id 부여 이후로만 이뤄진 히스토리)에서는 이 폴백이 **한 번도** 구성
 *   비용(`buildPathIndex` 의 문서별 `git log --follow`)을 내지 않는다.
 *   ★ 피드가 id 부여보다 먼저인 vault 는 ①이 매번 null 이고,
 *   그래서 ②가 어차피 매 status 마다 필요해 이 순서 교환의 성능 이득은 **오늘은 0**이다(①을 먼저
 *   시도하는 비용만 추가된다). 이득은 피드 id 부여 이후에 생긴 커밋이 실제로 쌓여야 나타난다.
 */
function resolveDocRef(status: GitDocStatus, sha: string, context: FeedResolveContext) {
  const {
    allHeadIds,
    headIds,
    invalidIds,
    resolveEverDeletedPaths,
    resolveInvalidPathIndex,
    resolvePathIndex,
    runGit,
    stats,
    strayDocPaths,
  } = context
  const blobRef = resolveBlobDocRef(status, sha, { allHeadIds, headIds, invalidIds, runGit, stats })
  if (blobRef !== null) return blobRef
  const pathIndex = resolvePathIndex()
  const invalidPathIndex = resolveInvalidPathIndex()
  const indexedRef = resolveIndexedDocRef(status, sha, pathIndex, invalidPathIndex, {
    allHeadIds,
    headIds,
    invalidIds,
    stats,
  })
  if (indexedRef !== null) return indexedRef
  if (strayDocPaths.has(status.path) || (status.oldPath && strayDocPaths.has(status.oldPath))) {
    stats.invalidExcludedRefs.push({ path: status.path, sha })
    stats.unresolvedPaths.push({ path: status.path, sha })
    return { id: null, reason: 'unresolved' } satisfies FeedSurvivalRef
  }
  const deleted = resolveEverDeletedPaths()
  // ★ 여기서 `stats.unresolvedPaths` 에 기록하지 않는 것이 의도다. 그 목록은 "프루닝된 모든 경로"가 아니라
  //   `checkFeedResolution` 이 빌드를 중단시키는 게이트라서, 위키 밖 `.md` 를 건드린 feed 처럼 정상적으로
  //   여기까지 오는 참조를 기록하면 평범한 커밋이 빌드를 죽인다. 기록 대상은 stray 문서 분기 하나뿐이다.
  return {
    id: null,
    reason:
      deleted.has(status.path) || (status.oldPath && deleted.has(status.oldPath))
        ? 'deleted'
        : 'unresolved',
  } satisfies FeedSurvivalRef
}

function resolveBlobDocRef(
  status: GitDocStatus,
  sha: string,
  context: Pick<FeedResolveContext, 'allHeadIds' | 'headIds' | 'invalidIds' | 'runGit' | 'stats'>,
) {
  for (const ref of refsForStatus(sha, status)) {
    const id = readBlobId(context.runGit, ref)
    if (id && context.headIds.has(id)) return { id, reason: null } satisfies FeedSurvivalRef
    const excludedRef = resolveExcludedDocRef(id, id, { path: status.path, sha }, context)
    if (excludedRef !== null) return excludedRef
  }
  return null
}

function resolveIndexedDocRef(
  status: GitDocStatus,
  sha: string,
  pathIndex: ReadonlyMap<string, string>,
  invalidPathIndex: ReadonlyMap<string, string>,
  context: Pick<FeedResolveContext, 'allHeadIds' | 'headIds' | 'invalidIds' | 'stats'>,
) {
  const keys = [`${sha}:${status.path}`, status.oldPath ? `${sha}:${status.oldPath}` : null]
  for (const key of keys) {
    if (key === null) {
      continue
    }

    const id = pathIndex.get(key)
    if (id && context.headIds.has(id)) return { id, reason: null } satisfies FeedSurvivalRef
    const invalidId = invalidPathIndex.get(key)
    const excludedRef = resolveExcludedDocRef(id, invalidId, { path: status.path, sha }, context)
    if (excludedRef !== null) return excludedRef
  }
  return null
}

/** 유효 문서 조회 뒤 제외 사유를 판정한다. 무효 id 는 경로 인덱스에서 별도로 올 수 있다. */
function resolveExcludedDocRef(
  id: string | null | undefined,
  invalidId: string | null | undefined,
  ref: FeedPathReference,
  {
    allHeadIds,
    invalidIds,
    stats,
  }: Pick<FeedResolveContext, 'allHeadIds' | 'invalidIds' | 'stats'>,
): FeedSurvivalRef | null {
  if (invalidId && invalidIds.has(invalidId)) {
    stats.invalidExcludedRefs.push(ref)
    return { id: null, reason: 'invalid-excluded' }
  }
  return id && allHeadIds.has(id) ? { id: null, reason: 'draft-excluded' } : null
}

/**
 * `git show <ref>` 이 없다고 답하는 것과 **읽을 수 없어서 죽는 것**은 다른 사건이다 — 전자는 이
 * status(추가·삭제·rename)에서 정말로 존재하지 않는 참조를 시도했을 뿐인 정상 흐름이고
 * (`refsForStatus` 가 만드는 `${sha}^:<oldPath>` 는 sha 가 루트 커밋이면 항상 이 형태로 실패한다),
 * 후자는 권한·I/O·타임아웃처럼 **이 vault 를 더 신뢰할 수 없다는 신호**다. 실측(git 2.51.1):
 * 경로 부재는 `"...does not exist in..."`/`"exists on disk, but not in..."`, 존재하지 않는 객체
 * (예: 부모 없는 커밋의 `^`)는 `"invalid object name..."` 로 답한다 — 전부 `fatal:` 접두의 정상 종료
 * 메시지다. 이 셋 밖은 흡수하지 않는다.
 */
function isMissingBlobRef(error: unknown) {
  // execFileSync 의 message 에는 경로를 포함한 명령 인자도 들어간다. git 의 stderr 만 판정한다.
  const text = isGitFailure(error) && typeof error.stderr === 'string' ? error.stderr : ''
  return /does not exist in|exists on disk, but not in|invalid object name/iu.test(text)
}

function readBlobId(runGit: RunGitText, ref: string) {
  let blob
  try {
    blob = runGit(['-c', 'core.quotepath=false', 'show', ref])
  } catch (error: unknown) {
    if (isMissingBlobRef(error)) return null
    // 정상 부재가 아닌 실패(권한·I/O·타임아웃 등)를 "id 없음"으로 삼키면 그 status 가 조용히
    //   `unresolved`/`deleted` 로 접혀 피드가 이유 없이 사라진다 — 멈춘다(scripts/lib/git.ts `tryGit` 과 같은 규칙).
    const message = error instanceof Error ? error.message : String(error)
    const stderr =
      isGitFailure(error) && typeof error.stderr === 'string' && error.stderr
        ? `\n${error.stderr}`
        : ''
    throw new Error(`feed 문서 blob 을 읽지 못했습니다(${ref}): ${message}${stderr}`, {
      cause: error,
    })
  }
  const id = extractFrontmatterField(blob, DOC_ID_FIELD)
  return typeof id === 'string' ? id : null
}

function refsForStatus(sha: string, status: GitDocStatus) {
  const refs = [`${sha}:${status.path}`]
  if (status.oldPath) {
    refs.push(`${sha}:${status.oldPath}`, `${sha}^:${status.oldPath}`)
  }
  return refs
}
