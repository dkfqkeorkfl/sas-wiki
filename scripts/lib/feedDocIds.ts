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

const STATUS_LINE = /^([AMDT])\t(.+)$/u
const BLOB_HEADER = /^(?:[0-9a-f]{40}|[0-9a-f]{64}) blob (\d+)$/u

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
    range: parents ? `${sha}^..HEAD` : 'HEAD',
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
    const size = Number(BLOB_HEADER.exec(header)?.[1])
    const endBlob = offset + size
    if (!Number.isSafeInteger(size) || output[endBlob] !== delimiterByte) {
      throw new Error(`git cat-file --batch 응답을 해석할 수 없습니다: ${ref}`)
    }
    const id = extractFrontmatterField(output.toString('utf8', offset, endBlob), DOC_ID_FIELD)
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

function sideBasePosition(runGit: RunGit, index: FirstParentHistory, range: string, path: string) {
  // --reverse -1 은 가장 최근 한 건을 먼저 고른다. 삭제를 오래된 순으로 받아 첫 건을 쓴다.
  const [deletion] = readPathCommits(runGit, range, path, ['--diff-filter=D', '--reverse']).split(
    '\n',
    1,
  )
  if (!deletion) return index.commits.length - 1
  const deletedAt = index.byCommit.get(deletion)
  if (deletedAt === undefined) throw new Error('첫 부모 이력에 없는 삭제 커밋: ' + deletion)
  return deletedAt.position - 1
}

/** `base` 위치까지의 마지막 기록 커밋. */
function lastWrite(index: FirstParentHistory, writes: readonly number[], base: number) {
  const last = writes[firstAtOrAfter(writes, base + 1) - 1]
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
    return side.changes.map(({ path }) => {
      const base =
        deletedByFeed.has(path) && side.parent !== null
          ? side.parent
          : (index.commits[sideBasePosition(runGit, index, side.range, queryPath(path))] ?? 'HEAD')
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
