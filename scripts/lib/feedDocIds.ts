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

/** 첫 부모 줄에서 `from` 이후(포함) 경로가 처음 삭제된 위치. 이분 탐색으로 하나만 읽고 뒤의 삭제는 복사하지 않는다. */
function firstDeletionFrom(index: FirstParentHistory, path: string, from: number) {
  const deletions = index.byPath.get(path)?.deletions ?? []
  return deletions[firstAtOrAfter(deletions, from)]
}

/** 첫 부모 줄에서 `from` 이후(포함) 경로가 삭제된 위치들. 사이드 피드가 후보를 차례로 가릴 때만 쓴다. */
function deletionsFrom(index: FirstParentHistory, path: string, from: number) {
  const deletions = index.byPath.get(path)?.deletions ?? []
  return deletions.slice(firstAtOrAfter(deletions, from))
}

/** 삭제 위치 직전의 위치. 삭제가 없으면 줄의 끝(HEAD)이다. */
function positionBefore(index: FirstParentHistory, deletion: number | undefined) {
  return (deletion ?? index.commits.length) - 1
}

// 첫 부모 줄 밖(사이드 브랜치)의 피드는 첫 부모 줄에서 일어난 삭제가 피드의 문서를 지운 것인지 따로 가려야
//   한다. 같은 경로에 다른 문서가 있던 때의 삭제를 세면 그 문서의 id 를 읽기 때문이다.
//   · 피드의 조상(갈라지기 전)에서 일어난 삭제는 세지 않는다. 피드보다 앞선 문서의 일이다.
//   · 피드를 조상으로 가진 삭제(병합 이후)는 센다.
//   · 그 사이(갈라진 뒤 병합 전)의 삭제는 피드와 그 커밋의 공통 조상에 경로가 살아 있었을 때만 센다. 갈라지기
//     전부터 있던 문서이거나 사이드의 앞선 커밋을 메인이 먼저 병합해 받은 문서라면 같은 문서의 삭제다.
//   마지막 기록 커밋도 같은 틀로 거른다. 공통 조상에 경로가 없던 시점의 기록은 다른 문서의 기록이므로 쓰지
//   않고, 피드가 속한 사이드 줄기의 마지막 기록으로 대신한다. 병합 뒤의 기록도 병합 커밋이 경로를 기록하지
//   않았다면(사이드 문서가 첫 부모 줄에 들어오지 못함) 같은 방식으로 거른다. 피드의 조상 구간에 있는 마지막 기록은
//   피드가 경로를 더했을 때(상태 A) 또는 갈라진 시점에 경로가 비어 있었을 때 이 문서의 것이 아니다. 상태 A 는 첫
//   부모에 견준 파일 추가일 뿐이라 갈라진 시점에 경로가 살아 있었는데 사이드가 지웠다 다시 만든 경우도 A 이고, 갈라
//   지기 전에 비워진 경로에 사이드가 일반 커밋으로 문서를 쓰고 피드가 고친 경우는 M 이지만 갈라진 시점에 경로가
//   비어 있었다. 갈라진 시점에 있던 문서를 사이드가 고치기만 한 피드는 조상 구간의 기록을 그대로 인정한다.
// 풀리지 않는 모서리.
//   · 갈라지기 전부터 있던 경로를 사이드가 지웠다가 다른 문서로 다시 만든 피드(상태 A)를 메인이 병합 전에 같은
//     경로에서 지웠다면, 갈라진 지점에 경로가 살아 있으므로 메인의 삭제가 기준을 당긴다. 메인이 그 전에 경로를
//     고치지 않았다면 당겨진 기준의 마지막 기록이 피드의 조상 구간이라 대체 조회로 풀려 사이드 문서의 id 를 읽는다.
//     메인이 지우기 전에 경로를 고쳤다면(id 정정 등) 그 기록이 갈라진 시점에 살아 있던 문서의 이력으로 인정돼 메인
//     쪽 id 를 읽는다. 사이드 줄기 안의 삭제는 첫 부모 줄에 나타나지 않아 구분하지 않는다.
//   · 사이드 줄기에서 새로 생겨 병합 결과에 들어오지 못한 문서의 id 는, 병합 커밋이 그 경로를 아예 기록하지
//     않는 경우에만 사이드 줄기에서 읽는다. 첫 부모 줄에 그 경로의 기록이 하나도 없으면(사이드에서 만들고
//     옮긴 문서 등) 읽을 기록이 없어 피드의 그 참조는 id 없음이다.
//   · 공통 조상이 여럿인 병합(criss-cross)은 Git 이 고른 하나만 쓴다.
//   · HEAD 에서 도달할 수 없는 피드는 병합 지점이 없다. 갈라진 뒤의 삭제는 모두 병합 전의 일로 보아 피드와 그
//     커밋의 공통 조상에 경로가 살아 있을 때만 세고(피드의 조상에서 일어난 삭제는 세지 않는다), 마지막 기록도
//     같은 틀로 거른다. 피드 자신의 기록은 걸러진 경우에만 읽는다. 갈라지기 전부터 있던 문서를 메인이 정정한 id
//     (OLD 를 NEW 로)는 같은 문서의 id 로 보므로, 병합하지 않은 사이드 피드가 NEW 를 읽는다.
//   · 앞선 병합이 사이드의 파일을 채택하지 않고(수동 해결), 메인이 같은 경로에 독립적으로 문서를 만들어 옮긴 뒤
//     마지막 병합이 사이드의 파일을 채택하면, 그 경로가 공통 조상(앞서 병합된 사이드 커밋)에 있으므로 메인의 삭제와
//     기록을 인정해 메인 문서를 읽는다. 트리만으로는 문서의 계보를 가릴 수 없다.
//   · 사이드 안에서 중첩 병합이 있으면, 버려진 부모에서 이뤄진 id 정정을 사이드 줄기의 대체 조회가 먼저 고를 수
//     있다(`--full-history` 는 버려진 부모의 이력도 따른다).
//   · 공통 조상의 심볼릭 링크도 blob 이라 문서가 있었던 것으로 센다. 문서 검사는 일반 파일 모드만 인정하므로
//     이런 입력은 성립하지 않는다.

/** 첫 부모 줄에서 피드의 조상인 마지막 커밋의 위치(갈라진 지점). 조상이 없으면 -1. */
function forkPosition(runGit: RunGit, index: FirstParentHistory, sha: string) {
  // 첫 부모 줄 중 피드의 조상이 아닌 커밋이 갈라진 뒤의 뒷부분이고, 목록의 마지막 줄이 그중 가장 오래된 커밋이다.
  // 끝의 `--` 는 리비전 범위와 이름이 같은 작업 트리 파일이 있어도 경로로 읽히지 않게 한다.
  const after = runGit([
    'rev-list',
    '--first-parent',
    '--end-of-options',
    `${sha}..HEAD`,
    '--',
  ]).trim()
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
 * (HEAD 에서 도달할 수 없는 피드) 줄의 끝을 돌려줘 줄 위의 모든 삭제를 병합 전의 일로 취급한다.
 */
function mergeInPosition(runGit: RunGit, index: FirstParentHistory, sha: string) {
  const merges = runGit([
    'rev-list',
    '--ancestry-path',
    '--merges',
    '--end-of-options',
    `${sha}..HEAD`,
    '--',
  ])
  let earliest = index.commits.length
  for (const merge of merges.split('\n')) {
    const position = index.byCommit.get(merge)?.position
    if (position !== undefined && position < earliest) earliest = position
  }
  return earliest
}

/** 피드와 첫 부모 줄의 커밋(`position`)의 공통 조상에서 경로가 문서였는지 묻는 질의. */
interface AncestorQuery {
  path: string
  position: number
}

/** `<커밋>:<경로>` 참조마다 그 자리에 문서(blob)가 있는지 한 번에 묻는다. */
function readBlobExistence(runGit: RunGit, refs: readonly string[]) {
  const delimiter = refs.some((ref) => ref.includes('\n')) ? '\0' : '\n'
  const output = runGit(['cat-file', '--batch-check', ...(delimiter === '\0' ? ['-Z'] : [])], {
    input: refs.join(delimiter) + delimiter,
    uncached: true,
  })
  const headers = output.split(delimiter)
  if (headers.pop() !== '' || headers.length !== refs.length) {
    throw new Error('git cat-file --batch-check 응답이 요청과 맞지 않습니다')
  }
  // `<요청> missing` 과 `<해시> <유형> <크기>` 만 해석한다. `ambiguous` 같은 다른 응답을 없는 문서로 읽으면 틀린 id 가 나가므로 오류로 올린다.
  return headers.map((header, position) => {
    const ref = refs[position] ?? ''
    if (header === `${ref} missing`) return false
    const parsed = OBJECT_HEADER.exec(header)
    if (parsed === null) {
      throw new Error(`git cat-file --batch-check 응답을 해석할 수 없습니다: ${ref}`)
    }
    return parsed[1] === 'blob'
  })
}

function keyOf({ path, position }: AncestorQuery) {
  return `${String(position)}\0${path}`
}

/** 피드와 `commit` 의 공통 조상. 공통 조상이 없으면 null(Git 은 종료 코드 1 로 알린다). */
function readMergeBase(runGit: RunGit, sha: string, commit: string) {
  try {
    return runGit(['merge-base', '--end-of-options', sha, commit]).trim()
  } catch (error: unknown) {
    if (isGitFailure(error) && error.status === 1) return null
    throw error
  }
}

/**
 * 첫 부모 줄 밖의 피드 하나가 첫 부모 줄과 맺는 관계. 갈라진 지점·병합 지점·공통 조상 같은 Git 조회는
 * 처음 필요할 때 한 번만 한다. 피드가 경로를 직접 지웠거나 첫 부모 줄에 아무 일도 없으면 하지 않는다.
 */
function makeSideLineage(runGit: RunGit, index: FirstParentHistory, sha: string) {
  let forkAt: number | undefined
  let mergedAt: number | undefined
  const mergeBases = new Map<number, string | null>()
  const alive = new Map<string, boolean>()

  function mergeBaseAt(position: number) {
    let base = mergeBases.get(position)
    if (base === undefined) {
      base = readMergeBase(runGit, sha, index.commits[position] ?? 'HEAD')
      mergeBases.set(position, base)
    }
    return base
  }

  return {
    forkAt: () => (forkAt ??= forkPosition(runGit, index, sha)),
    mergedAt: () => (mergedAt ??= mergeInPosition(runGit, index, sha)),

    /** 아직 모르는 질의만 모아 공통 조상을 찾고, 존재 확인은 한 번에 한다. */
    learn(queries: readonly AncestorQuery[]) {
      const pending = new Map<string, AncestorQuery>()
      for (const query of queries) {
        if (!alive.has(keyOf(query))) pending.set(keyOf(query), query)
      }
      const asked: { key: string; ref: string }[] = []
      for (const [key, query] of pending) {
        const base = mergeBaseAt(query.position)
        if (base === null) alive.set(key, false)
        else asked.push({ key, ref: `${base}:${query.path}` })
      }
      if (asked.length === 0) return
      const exists = readBlobExistence(
        runGit,
        asked.map(({ ref }) => ref),
      )
      for (const [position, { key }] of asked.entries()) alive.set(key, exists[position] === true)
    },

    /** `learn` 으로 먼저 물어 둔 질의에서, 공통 조상에 경로가 문서로 있었는가. */
    isAliveAtAncestor: (query: AncestorQuery) => alive.get(keyOf(query)) === true,
  }
}

/**
 * 병합 커밋 `tip` 으로 들어온 사이드 줄기에서 피드 이후 경로가 마지막으로 기록된 커밋. 없으면 undefined.
 * 경로 지정은 같은 이름의 폴더 아래 파일의 기록도 내보내므로, 이름이 정확히 같은 기록만 고른다.
 */
function readSideLineageWrite(
  runGit: RunGit,
  sha: string,
  tip: string,
  path: string,
  pathspec: string,
) {
  // 첫 부모 줄만 따르면 병합 커밋에서 사이드로 들어가지 못하므로 첫 부모 제한을 뺀다.
  const raw = runGit([
    ...FEED_PATH_GIT_OPTIONS,
    'log',
    ...FEED_HISTORY_DIFF_OPTIONS.filter((option) => option !== '--first-parent'),
    '--full-history',
    '--ancestry-path',
    '--topo-order',
    '--name-status',
    '--format=%x00%H',
    '--diff-filter=AMT',
    '--end-of-options',
    `${sha}..${tip}`,
    '--',
    pathspec,
  ])
  const written = raw
    .split('\0')
    .find((record) =>
      markdownChanges(record, 'git log --name-status').some((change) => change.path === path),
    )
  return written?.split('\n', 1)[0]
}

/** 첫 부모 줄에서 `position` 에 경로가 문서로 있었는가. 마지막 기록이 마지막 삭제보다 뒤여야 한다. */
function isAliveAt(index: FirstParentHistory, path: string, position: number) {
  const { deletions = [], writes = [] } = index.byPath.get(path) ?? {}
  const written = lastAtOrBefore(writes, position)
  if (written === undefined) return false
  const deleted = lastAtOrBefore(deletions, position)
  return deleted === undefined || deleted < written
}

/** `position` 이하에서 마지막으로 일어난 사건의 위치. 없으면 undefined. */
function lastAtOrBefore(events: readonly number[], position: number) {
  return events[firstAtOrAfter(events, position + 1) - 1]
}

/** `base` 위치까지의 마지막 기록 커밋. */
function lastWrite(index: FirstParentHistory, writes: readonly number[], base: number) {
  const last = lastAtOrBefore(writes, base)
  return last === undefined ? undefined : index.commits[last]
}

type SideLineage = ReturnType<typeof makeSideLineage>

/** 갈라진 뒤 첫 부모 줄에서 일어난 삭제와 피드가 첫 부모 줄에 들어온 위치. 삭제를 후보로 삼을 일이 없으면 비어 있다. */
function sideDeletionCandidates(index: FirstParentHistory, lineage: SideLineage, path: string) {
  const none = { after: [], mergedAt: 0 }
  if ((index.byPath.get(path)?.deletions.length ?? 0) === 0) return none
  const after = deletionsFrom(index, path, lineage.forkAt() + 1)
  return after.length === 0 ? none : { after, mergedAt: lineage.mergedAt() }
}

/** `<커밋>:<경로>` 참조의 커밋이 놓인 첫 부모 줄의 위치. 줄 밖의 커밋이거나 참조가 없으면 undefined. */
function recordPosition(index: FirstParentHistory, ref: string | null) {
  return ref === null ? undefined : index.byCommit.get(ref.slice(0, ref.indexOf(':')))?.position
}

/**
 * 마지막 기록(첫 부모 줄의 `position`)이 피드의 조상 구간에 있으면서 이 피드의 문서 이력이 아닌가.
 * 피드가 경로를 새로 더했거나(`added`) 갈라진 시점에 경로가 문서로 없었다면 그 기록은 다른 문서의 것이다.
 * 갈라진 시점에 있던 문서를 피드가 고치기만 했다면 이어진 이력이다. 색인만 읽고 Git 을 부르지 않는다.
 */
function isPredatingRecord(
  index: FirstParentHistory,
  lineage: SideLineage,
  path: string,
  position: number | undefined,
  added: boolean,
) {
  // 갈라진 지점은 기록이 있을 때만 묻는다(처음 한 번만 Git 을 부른다).
  return (
    position !== undefined &&
    position <= lineage.forkAt() &&
    (added || !isAliveAt(index, path, lineage.forkAt()))
  )
}

/**
 * 마지막 기록(첫 부모 줄의 `position`)이 이 피드의 문서 이력인지 공통 조상으로 확인해야 하는 자리면 그 질의를 돌려준다.
 *   · 피드의 조상이거나 병합 커밋 자신이면 확인하지 않는다.
 *   · 갈라진 뒤 병합 전이면 그 커밋과 피드의 공통 조상에 경로가 있었는지 본다.
 *   · 병합 뒤인데 병합 커밋이 경로를 기록하지 않았다면 사이드 문서가 첫 부모 줄에 들어오지 못했을 수 있다.
 *     병합 직전 줄 커밋과 피드의 공통 조상에 경로가 없었다면 이후의 기록은 다른 문서의 것이다.
 */
function ancestorQueryFor(
  index: FirstParentHistory,
  lineage: SideLineage,
  path: string,
  position: number | undefined,
): AncestorQuery | undefined {
  if (position === undefined || position <= lineage.forkAt()) return undefined
  const mergedAt = lineage.mergedAt()
  if (position < mergedAt) return { path, position }
  const writes = index.byPath.get(path)?.writes ?? []
  const mergeWroteIt = position === mergedAt || lastAtOrBefore(writes, mergedAt) === mergedAt
  return mergeWroteIt ? undefined : { path, position: mergedAt - 1 }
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
      const deletion = firstDeletionFrom(index, path, position)
      return refAtPosition(index, path, positionBefore(index, deletion))
    })
  }

  /** 사이드 줄기에서 피드 이후 경로가 마지막으로 기록된 커밋의 참조. 찾지 못하면 피드 자신의 기록이다. */
  function refInSideLineage(
    index: FirstParentHistory,
    lineage: SideLineage,
    sha: string,
    path: string,
  ) {
    const tip = index.commits[lineage.mergedAt()]
    const written =
      tip === undefined ? undefined : readSideLineageWrite(runGit, sha, tip, path, queryPath(path))
    return (written ?? sha) + ':' + path
  }

  function refsForSideCommit(index: FirstParentHistory, sha: string) {
    const side = readSideCommit(runGit, sha)
    const lineage = makeSideLineage(runGit, index, sha)
    const ownDeletion = (status: string) => status === 'D' && side.parent !== null
    const paths = side.changes.filter(({ status }) => !ownDeletion(status)).map(({ path }) => path)

    // 경로마다 이 피드의 문서를 지운 첫 삭제를 찾는다. 공통 조상 질의는 모든 경로를 모아 한 번에 한다.
    const candidates = new Map(
      paths.map((path) => [path, sideDeletionCandidates(index, lineage, path)]),
    )
    lineage.learn(
      [...candidates].flatMap(([path, { after, mergedAt }]) =>
        after.filter((position) => position < mergedAt).map((position) => ({ path, position })),
      ),
    )
    const refs = new Map<string, string | null>()
    for (const [path, { after, mergedAt }] of candidates) {
      const deletion = after.find(
        (position) => position >= mergedAt || lineage.isAliveAtAncestor({ path, position }),
      )
      refs.set(path, refAtRevision(path, index.commits[positionBefore(index, deletion)] ?? 'HEAD'))
    }

    // 찾은 마지막 기록이 이 피드의 문서 이력인지 의심스러운 자리에 있으면 공통 조상에 경로가 있었는지 확인한다.
    // 피드의 조상에 있는 기록은 피드가 경로를 새로 더했거나(상태 A), 갈라진 시점에 경로가 비어 있었다면(그 뒤 사이드가
    // 일반 커밋으로 문서를 쓰고 피드가 고친 경우) 이 문서의 것이 아니다.
    const added = new Set(
      side.changes.filter(({ status }) => status === 'A').map(({ path }) => path),
    )
    const predating: string[] = []
    const doubtful: AncestorQuery[] = []
    for (const [path, ref] of refs) {
      const position = recordPosition(index, ref)
      if (isPredatingRecord(index, lineage, path, position, added.has(path))) {
        predating.push(path)
        continue
      }
      const query = ancestorQueryFor(index, lineage, path, position)
      if (query !== undefined) doubtful.push(query)
    }
    lineage.learn(doubtful)
    const foreign = [
      ...predating,
      ...doubtful.filter((query) => !lineage.isAliveAtAncestor(query)).map(({ path }) => path),
    ]
    for (const path of foreign) refs.set(path, refInSideLineage(index, lineage, sha, path))

    return side.changes.map(({ path, status }) =>
      ownDeletion(status) && side.parent !== null
        ? refAtRevision(path, side.parent)
        : (refs.get(path) ?? null),
    )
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
