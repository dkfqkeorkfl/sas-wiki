import { DOC_ID_FIELD } from './docId.ts'
import {
  anyMarkdown,
  FEED_HISTORY_DIFF_OPTIONS,
  FEED_PATH_GIT_OPTIONS,
  isGitFailure,
  isMaxBufferFailure,
  unquoteGitPath,
} from './git.ts'
import { extractFrontmatterField } from './parse.ts'

import type { RunGit } from './git.ts'

interface FeedDocRef {
  id: string | null
}

interface MarkdownChange {
  path: string
  status: string
}

/** 경로 하나가 첫 부모 줄에서 삭제·기록된 위치(줄 안 순번, 오름차순). */
interface PathHistory {
  deletions: number[]
  writes: number[]
}

interface CommitEntry {
  paths: string[]
  position: number
}

/** 첫 부모 줄을 오래된 순으로 한 번 훑어 얻은 색인. */
interface FirstParentHistory {
  byCommit: Map<string, CommitEntry>
  byPath: Map<string, PathHistory>
  commits: string[]
}

// `.` 은 U+2028·U+2029·`\r` 을 건너뛴다. `core.quotepath=false` 에서 앞의 두 문자는 인용 없이 그대로 나오므로
// 경로 전체를 `s` 플래그로 받는다.
const STATUS_LINE = /^([AMDT])\t(.+)$/su
const OBJECT_HEADER = /^(?:[0-9a-f]{40}|[0-9a-f]{64}) (blob|tree|commit|tag) (\d+)$/u

// `cat-file --batch` 는 요청한 blob 의 본문 전체를 stdout 으로 낸다. 러너의 stdout 버퍼 상한
//   (`makeGitRunner` 의 `maxBuffer`, 64 MiB)을 넘으면 호출이 실패하므로 한 번에 요청하는 참조 수를
//   제한한다. 256 개면 문서 한 건이 평균 256 KiB 까지 커져도 상한에 닿지 않는다. 큰 문서가 몰려 그래도
//   상한을 넘으면(`ENOBUFS` 계열 오류만) 그 요청을 반으로 나눠 다시 부른다. 참조 하나가 혼자서 상한을
//   넘으면 더 나눌 수 없으므로 그 오류를 그대로 전파한다(조용히 틀린 id 를 내지 않는다).
export const BLOB_BATCH_LIMIT = 256

function markdownChanges(raw: string, command: string) {
  const changes: MarkdownChange[] = []
  for (const line of raw.split('\n')) {
    const match = STATUS_LINE.exec(line)
    if (!match) continue
    const [, status = '', quotedPath = ''] = match
    const path = unquoteGitPath(quotedPath, command)
    if (anyMarkdown(path)) changes.push({ path, status })
  }
  return changes
}

/** 개인 Git 설정에 결과가 흔들리지 않도록 고정 옵션을 붙여 이력 명령(log·show)을 실행한다. */
function runFeedHistoryGit(runGit: RunGit, command: 'log' | 'show', args: readonly string[]) {
  return runGit([...FEED_PATH_GIT_OPTIONS, command, ...FEED_HISTORY_DIFF_OPTIONS, ...args])
}

function readFirstParentHistory(runGit: RunGit): FirstParentHistory {
  const raw = runFeedHistoryGit(runGit, 'log', ['--name-status', '--format=%x00%H', 'HEAD'])
  const commits: string[] = []
  const byCommit = new Map<string, CommitEntry>()
  const byPath = new Map<string, PathHistory>()

  // 시간 대신 첫 부모 줄의 순서로 삭제·기록 시점을 비교한다. 커밋 시각은 순서를 보장하지 않는다.
  for (const record of raw.split('\0').toReversed()) {
    if (record === '') continue
    const newline = record.indexOf('\n')
    const sha = newline === -1 ? record : record.slice(0, newline)
    const position = commits.length
    const paths = []
    commits.push(sha)
    for (const { path, status } of markdownChanges(record, 'git log --name-status')) {
      paths.push(path)
      let events = byPath.get(path)
      if (events === undefined) {
        events = { deletions: [], writes: [] }
        byPath.set(path, events)
      }
      const positions = status === 'D' ? events.deletions : events.writes
      positions.push(position)
    }
    byCommit.set(sha, { paths, position })
  }

  return { byCommit, byPath, commits }
}

/** 정렬된 사건 목록에서 position 이상인 첫 사건의 인덱스. */
function firstAtOrAfter(events: readonly number[], position: number) {
  let low = 0
  let high = events.length
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if ((events[mid] ?? Infinity) < position) low = mid + 1
    else high = mid
  }
  return low
}

function readSideCommit(runGit: RunGit, sha: string) {
  const raw = runFeedHistoryGit(runGit, 'show', [
    '--name-status',
    '--format=%P',
    '--end-of-options',
    sha,
  ])
  const parents = raw.split('\n', 1)[0]
  return {
    changes: markdownChanges(raw, 'git show --name-status'),
    // 피드 자신이 지운 경로는 첫 부모 줄에 삭제로 나타나지 않을 수 있어 실제 부모를 기준으로 삼는다.
    parent: parents ? `${sha}^` : null,
  }
}

function readPathCommits(
  runGit: RunGit,
  revision: string,
  path: string,
  filters: readonly string[],
) {
  return runFeedHistoryGit(runGit, 'log', [
    '--no-patch',
    '--format=%H',
    ...filters,
    '--end-of-options',
    revision,
    '--',
    path,
  ]).trim()
}

function readBlobIds(runGit: RunGit, refs: readonly string[]) {
  const ids = new Map<string, string | null>()
  // 실패한 요청을 특정할 수 있는 경우(참조가 하나뿐인 요청)는 분할 여부와 무관하게 전체 요청 기준이다.
  const single = refs.length === 1
  for (let start = 0; start < refs.length; start += BLOB_BATCH_LIMIT) {
    const batch = readBlobBatchSplitting(
      runGit,
      refs.slice(start, start + BLOB_BATCH_LIMIT),
      single,
    )
    for (const [ref, id] of batch) ids.set(ref, id)
  }
  return ids
}

/** 응답이 버퍼 상한을 넘으면 요청을 반으로 나눠 다시 부른다. 그 밖의 실패와 단건의 초과는 그대로 던진다. */
function readBlobBatchSplitting(
  runGit: RunGit,
  refs: readonly string[],
  single: boolean,
): Map<string, string | null> {
  try {
    return readBlobBatch(runGit, refs, single)
  } catch (error: unknown) {
    if (!isMaxBufferFailure(error) || refs.length < 2) throw error
    const middle = Math.ceil(refs.length / 2)
    return new Map([
      ...readBlobBatchSplitting(runGit, refs.slice(0, middle), single),
      ...readBlobBatchSplitting(runGit, refs.slice(middle), single),
    ])
  }
}

function readBlobBatch(runGit: RunGit, refs: readonly string[], single: boolean) {
  const ids = new Map<string, string | null>()

  // Unix 파일명에 개행이 있으면 줄 단위 요청에서 별개 객체로 잘리므로 NUL 구분자를 쓴다.
  const delimiter = refs.some((ref) => ref.includes('\n')) ? '\0' : '\n'
  const output = readBatch(runGit, refs, delimiter, single)
  const delimiterByte = delimiter.codePointAt(0)
  let offset = 0
  for (const ref of refs) {
    const endHeader = output.indexOf(delimiter, offset)
    if (endHeader === -1) throw new Error(`git cat-file --batch 응답이 잘렸습니다: ${ref}`)
    const header = output.toString('utf8', offset, endHeader)
    offset = endHeader + 1
    if (header === `${ref} missing`) {
      ids.set(ref, null)
      continue
    }
    const parsed = OBJECT_HEADER.exec(header)
    const size = Number(parsed?.[2])
    const endBlob = offset + size
    if (!Number.isSafeInteger(size) || output[endBlob] !== delimiterByte) {
      throw new Error(`git cat-file --batch 응답을 해석할 수 없습니다: ${ref}`)
    }
    // 같은 이름의 폴더(tree) 같은 문서 파일이 아닌 객체는 그 참조만 id 없음으로 둔다. 본문은 건너뛰고 다음 응답을 읽는다.
    const id =
      parsed?.[1] === 'blob'
        ? extractFrontmatterField(output.toString('utf8', offset, endBlob), DOC_ID_FIELD)
        : null
    ids.set(ref, typeof id === 'string' ? id : null)
    offset = endBlob + 1
  }
  if (offset !== output.length)
    throw new Error('git cat-file --batch 응답에 추가 데이터가 있습니다')
  return ids
}

function readBatch(
  runGit: RunGit,
  refs: readonly string[],
  delimiter: string,
  single: boolean,
): Buffer {
  try {
    // 본문 전체가 실린 응답이라 메모이즈 러너가 보관하지 않게 한다. 해석된 id 는 해석기의 `idsByRef` 가 재사용한다.
    return runGit(['cat-file', '--batch', ...(delimiter === '\0' ? ['-Z'] : [])], {
      encoding: null,
      input: refs.join(delimiter) + delimiter,
      uncached: true,
    })
  } catch (error: unknown) {
    const stderr = isGitFailure(error) ? error.stderr : undefined
    const message = Buffer.isBuffer(stderr) ? stderr.toString('utf8') : stderr
    const [ref] = refs
    // 실패한 요청을 특정할 수 있을 때만 경로 부재를 빈 참조로 처리한다.
    if (
      ref !== undefined &&
      single &&
      typeof message === 'string' &&
      /^fatal: path '[\s\S]*' (?:does not exist in|exists on disk, but not in)/mu.test(message)
    ) {
      return Buffer.from(ref + ' missing' + delimiter)
    }
    throw error
  }
}

/** 첫 부모 줄에서 `feedPosition` 이후 첫 삭제 직전의 위치. 삭제가 없으면 줄의 끝(HEAD)이다. */
function basePosition(
  index: FirstParentHistory,
  deletions: readonly number[],
  feedPosition: number,
) {
  // 피드 커밋 자체의 삭제도 포함한다. 같은 경로에 재등록된 문서로 이어지면 안 된다.
  const deletion = deletions[firstAtOrAfter(deletions, feedPosition)]
  return (deletion ?? index.commits.length) - 1
}

// 첫 부모 줄 밖(사이드 브랜치)의 피드는 삭제를 세기 시작할 자리가 경로가 어디서 생겼는지에 달려 있다.
//   · 사이드가 갈라지기 전부터 있던 문서를 만진 피드라면, 갈라진 뒤 메인이 그 경로를 지운 것도 그 문서의
//     삭제다. 출발점은 갈라진 지점의 다음 커밋이다.
//   · 경로가 사이드 줄기에서 새로 생겼다면, 병합 전 메인의 삭제는 다른 문서의 일이다. 그 삭제로 기준을
//     당기면 사이드 문서 대신 메인에서 그 경로에 있던 문서의 id 를 읽는다. 출발점은 병합 지점이다.
// 모서리 하나: 갈라지기 전부터 있던 경로를 사이드가 지웠다가 다른 문서로 다시 만든 피드는 앞의 경우로
//   분류된다. 메인이 그 경로를 병합 전에 지웠다면 메인 쪽 문서의 id 를 읽는다. 첫 부모 줄만으로는 사이드
//   줄기 안의 삭제를 알 수 없어 구분하지 않는다.

/** 첫 부모 줄에서 피드의 조상인 마지막 커밋의 위치(갈라진 지점). 조상이 없으면 -1. */
function forkPosition(runGit: RunGit, index: FirstParentHistory, sha: string) {
  // 첫 부모 줄 중 피드의 조상이 아닌 커밋이 갈라진 뒤의 뒷부분이고, 목록의 마지막 줄이 그중 가장 오래된 커밋이다.
  const after = runGit(['rev-list', '--first-parent', '--end-of-options', `${sha}..HEAD`]).trim()
  // 목록이 비면(줄 전체가 피드의 조상) `oldest` 가 비어 줄의 끝이 갈라진 지점이 된다.
  const oldest = after.slice(after.lastIndexOf('\n') + 1)
  return (index.byCommit.get(oldest)?.position ?? index.commits.length) - 1
}

/**
 * 첫 부모 줄 밖의 피드가 첫 부모 줄에 처음 들어온 위치(병합 커밋의 순번).
 *
 * 피드를 조상으로 가진 첫 부모 줄의 커밋은 줄의 뒷부분을 이룬다. 줄에서 피드를 조상으로 가진 가장 앞
 * 커밋은 병합 커밋이므로 피드의 후손 병합 커밋 중 줄에서 가장 앞선 것을 고른다. 첫 부모 이력 제한을
 * 걸지 않고 조회하므로 사이드 브랜치 안쪽에서 거듭 병합된 피드도 후손으로 센다. 후손 병합이 없으면
 * (HEAD 에서 도달할 수 없는 피드) 줄의 끝을 돌려줘 삭제가 하나도 없는 것으로 본다.
 */
function mergeInPosition(runGit: RunGit, index: FirstParentHistory, sha: string) {
  const merges = runGit([
    'rev-list',
    '--ancestry-path',
    '--merges',
    '--end-of-options',
    `${sha}..HEAD`,
  ])
  let earliest = index.commits.length
  for (const merge of merges.split('\n')) {
    const position = index.byCommit.get(merge)?.position
    if (position !== undefined && position < earliest) earliest = position
  }
  return earliest
}

/** `position` 이하에서 마지막으로 일어난 사건의 위치. 없으면 undefined. */
function lastAtOrBefore(events: readonly number[], position: number) {
  return events[firstAtOrAfter(events, position + 1) - 1]
}

/** 첫 부모 줄의 `position` 시점에 경로가 살아 있는가(마지막 사건이 기록이다). */
function isAliveAt(index: FirstParentHistory, path: string, position: number) {
  const events = index.byPath.get(path)
  const written = lastAtOrBefore(events?.writes ?? [], position)
  if (written === undefined) return false
  const deleted = lastAtOrBefore(events?.deletions ?? [], position)
  return deleted === undefined || deleted < written
}

/** 피드 하나에 대해 경로마다 삭제를 세기 시작할 첫 부모 줄의 위치를 정하는 함수를 만든다. */
function makeSideBoundary(runGit: RunGit, index: FirstParentHistory, sha: string) {
  const forkAt = forkPosition(runGit, index, sha)
  let mergedAt: number | undefined
  return (path: string) => {
    if (isAliveAt(index, path, forkAt)) return forkAt + 1
    mergedAt ??= mergeInPosition(runGit, index, sha)
    return mergedAt
  }
}

function sideBasePosition(index: FirstParentHistory, path: string, boundary: number) {
  return basePosition(index, index.byPath.get(path)?.deletions ?? [], boundary)
}

/** `base` 위치까지의 마지막 기록 커밋. */
function lastWrite(index: FirstParentHistory, writes: readonly number[], base: number) {
  const last = lastAtOrBefore(writes, base)
  return last === undefined ? undefined : index.commits[last]
}

/** 한 워크에서 첫 부모 이력과 경로별 id 를 배치 사이에 공유한다. */
export function makeFeedDocIdResolver(runGit: RunGit) {
  let history: FirstParentHistory | undefined
  let cwdPrefix: string | undefined
  const refByBase = new Map<string, string | null>()
  const idsByRef = new Map<string, string | null>()

  function queryPath(path: string) {
    // diff 출력은 루트 기준이고, log 의 pathspec 은 하위 폴더에서도 cwd 기준이다.
    cwdPrefix ??= runGit(['rev-parse', '--show-prefix']).trimEnd()
    return '../'.repeat(cwdPrefix.split('/').length - 1) + path
  }

  /** 기준 커밋 `baseSha` 까지 경로의 마지막 존재 커밋을 `<커밋>:<경로>` 참조로 돌려준다. 같은 (기준, 경로) 는 한 번만 찾는다. */
  function memoizedRef(baseSha: string, path: string, findLastPresent: () => string | undefined) {
    const key = baseSha + ':' + path
    const cached = refByBase.get(key)
    if (cached !== undefined) return cached
    const present = findLastPresent()
    const ref = present ? present + ':' + path : null
    refByBase.set(key, ref)
    return ref
  }

  /** 첫 부모 줄의 `position` 을 기준으로 한다. 색인이 메모리에 있어 Git 을 부르지 않는다. */
  function refAtPosition(index: FirstParentHistory, path: string, position: number) {
    return memoizedRef(index.commits[position] ?? 'HEAD', path, () =>
      lastWrite(index, index.byPath.get(path)?.writes ?? [], position),
    )
  }

  /** 첫 부모 줄 밖의 리비전을 기준으로 한다. 경로마다 Git 에 묻는다. */
  function refAtRevision(path: string, revision: string) {
    return memoizedRef(revision, path, () =>
      readPathCommits(runGit, revision, queryPath(path), ['--diff-filter=AMT', '-1']),
    )
  }

  function refsForFirstParentCommit(index: FirstParentHistory, { paths, position }: CommitEntry) {
    return paths.map((path) => {
      const base = basePosition(index, index.byPath.get(path)?.deletions ?? [], position)
      return refAtPosition(index, path, base)
    })
  }

  function refsForSideCommit(index: FirstParentHistory, sha: string) {
    const side = readSideCommit(runGit, sha)
    const deletedByFeed = new Set(
      side.changes.filter(({ status }) => status === 'D').map(({ path }) => path),
    )
    const boundaryOf = makeSideBoundary(runGit, index, sha)
    return side.changes.map(({ path }) => {
      const base =
        deletedByFeed.has(path) && side.parent !== null
          ? side.parent
          : (index.commits[sideBasePosition(index, path, boundaryOf(path))] ?? 'HEAD')
      return refAtRevision(path, base)
    })
  }

  function refsForCommit(index: FirstParentHistory, sha: string) {
    const entry = index.byCommit.get(sha)
    return entry === undefined
      ? refsForSideCommit(index, sha)
      : refsForFirstParentCommit(index, entry)
  }

  return function resolveFeedDocIds(feedCommits: readonly string[]): Map<string, FeedDocRef[]> {
    if (feedCommits.length === 0) return new Map()
    const index = (history ??= readFirstParentHistory(runGit))
    const refsByCommit = feedCommits.map((sha) => [sha, refsForCommit(index, sha)] as const)
    const pending = new Set<string>()
    for (const [, refs] of refsByCommit) {
      for (const ref of refs) {
        if (ref !== null && !idsByRef.has(ref)) pending.add(ref)
      }
    }

    const blobIds = readBlobIds(runGit, [...pending])
    for (const [ref, id] of blobIds) idsByRef.set(ref, id)
    return new Map(
      refsByCommit.map(([sha, refs]) => [
        sha,
        refs.map((ref) => ({ id: ref === null ? null : (idsByRef.get(ref) ?? null) })),
      ]),
    )
  }
}
