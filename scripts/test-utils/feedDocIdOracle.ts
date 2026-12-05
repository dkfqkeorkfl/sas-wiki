import { DOC_ID_FIELD } from '../lib/docId.ts'
import { extractFrontmatterField } from '../lib/parse.ts'

import { isGitFailure } from '../lib/git.ts'

import type { RunGitText } from '../lib/git.ts'

const HISTORY_OPTIONS = [
  '--first-parent',
  '--diff-merges=first-parent',
  '--no-renames',
  '--root',
  '--no-relative',
  '--no-show-signature',
  // 개인 설정 `diff.orderFile` 이 바꾸는 경로 순서를 Git 기본 순서로 되돌린다.
  '-O/dev/null',
]
const GIT_OPTIONS = ['--literal-pathspecs', '-c', 'log.follow=false']

interface OracleChange {
  file: string
  status: string
}

function oracleFeedDocChanges(runGit: RunGitText, sha: string): OracleChange[] {
  // NUL 구분은 따옴표·탭이 든 경로도 바꾸지 않는다. 제품의 경로 파서를 공유하지 않는다.
  const fields = runGit([
    ...GIT_OPTIONS,
    'show',
    ...HISTORY_OPTIONS,
    '--name-status',
    '-z',
    '--format=',
    '--end-of-options',
    sha,
  ]).split('\0')
  const changes = []
  for (let index = 0; index < fields.length; index += 2) {
    const status = fields[index] ?? ''
    const file = fields[index + 1] ?? ''
    if (/^[AMDT]$/u.test(status) && file.endsWith('.md')) changes.push({ file, status })
  }
  return changes
}

export function oracleFeedDocPaths(runGit: RunGitText, sha: string): string[] {
  return oracleFeedDocChanges(runGit, sha).map(({ file }) => file)
}

/** `ancestor` 에서 도달하는 커밋이 모두 `commit` 에서도 도달하면(자기 자신 포함) 참이다. 종료 코드에 기대지 않는다. */
function isAncestorOrSame(runGit: RunGitText, ancestor: string, commit: string) {
  const unreachable = runGit([
    ...GIT_OPTIONS,
    'rev-list',
    '--count',
    '--end-of-options',
    ancestor,
    `^${commit}`,
    // 리비전 이름과 같은 작업 트리 파일이 있어도 경로로 읽히지 않게 한다.
    '--',
  ]).trim()
  return unreachable === '0'
}

/** 공통 조상이 없으면 null 이다(Git 은 종료 코드 1 로 알린다). */
function mergeBase(runGit: RunGitText, left: string, right: string): string | null {
  try {
    return runGit([...GIT_OPTIONS, 'merge-base', left, right]).trim()
  } catch (error: unknown) {
    if (isGitFailure(error) && error.status === 1) return null
    throw error
  }
}

function existsAt(runGit: RunGitText, commit: string, file: string) {
  const entry = runGit([...GIT_OPTIONS, 'ls-tree', commit, '--', file])
  return /^\d+ blob /u.test(entry)
}

/**
 * 삭제 커밋 `deletion` 이 피드 `sha` 의 문서에 대한 삭제인가.
 * 피드를 조상으로 가진 삭제는 그렇다. 그렇지 않은 삭제(사이드 브랜치가 갈라진 뒤 메인에서 일어난 삭제)는
 * 사이드가 갈라지기 전부터 그 경로에 문서가 있었을 때만 같은 문서의 삭제다. 사이드에서 새로 생긴 경로라면
 * 그 삭제는 다른 문서의 일이다.
 */
function deletesFeedDocument(runGit: RunGitText, file: string, sha: string, deletion: string) {
  if (isAncestorOrSame(runGit, sha, deletion)) return true
  const fork = mergeBase(runGit, sha, deletion)
  return fork !== null && existsAt(runGit, fork, file)
}

/** 피드 `sha` 의 문서를 처음 삭제한 첫 부모 줄의 커밋. */
function firstDeletionAfter(runGit: RunGitText, file: string, sha: string) {
  const deletions = runGit([
    ...GIT_OPTIONS,
    'log',
    ...HISTORY_OPTIONS,
    '--no-patch',
    '--reverse',
    '--diff-filter=D',
    '--format=%H',
    'HEAD',
    '--',
    file,
  ])
    .trim()
    .split('\n')
  return deletions.find(
    (deletion) => deletion !== '' && deletesFeedDocument(runGit, file, sha, deletion),
  )
}

/** 커밋 `commit` 이 첫 부모와 견준 변경에서 `file` 을 추가·수정·유형 변경했는가. */
function writesFile(runGit: RunGitText, commit: string, file: string) {
  const fields = runGit([
    ...GIT_OPTIONS,
    'diff',
    '--name-status',
    '--no-renames',
    // 개인 설정 `diff.orderFile` 이 바꾸는 경로 순서를 Git 기본 순서로 되돌린다.
    '-O/dev/null',
    '-z',
    `${commit}^`,
    commit,
    '--',
    file,
  ]).split('\0')
  for (let index = 0; index < fields.length; index += 2) {
    if (/^[AMT]$/u.test(fields[index] ?? '') && fields[index + 1] === file) return true
  }
  return false
}

/** 피드 `sha` 와 `commit` 의 공통 조상에 `file` 이 문서로 없었는가. */
function missingAtCommonAncestor(runGit: RunGitText, file: string, sha: string, commit: string) {
  const fork = mergeBase(runGit, sha, commit)
  return fork === null || !existsAt(runGit, fork, file)
}

/** 피드 `sha` 가 첫 부모 줄과 갈라진 곳의 공통 조상에 `file` 이 문서로 없었는가. 첫 부모 줄 위의 피드는 해당이 없다. */
function missingAtForkPoint(runGit: RunGitText, file: string, sha: string) {
  const merge = mergeCommitOf(runGit, sha)
  if (merge === sha) return false
  return missingAtCommonAncestor(runGit, file, sha, merge === undefined ? 'HEAD' : `${merge}^`)
}

/**
 * 마지막 기록 커밋 `written` 이 피드 `sha` 의 문서와 이어지지 않는 다른 문서의 기록인가.
 *   · 피드의 조상이면 이어진다. 다만 피드가 경로를 새로 더했거나(`added`) 피드가 병합되는 지점의 공통 조상에
 *     경로가 문서로 없었다면 조상의 기록은 이 문서의 것이 아니다.
 *   · 병합 전 메인(피드의 조상도 후손도 아님)이면 공통 조상에 경로가 문서로 있었을 때만 이어진다.
 *   · 피드의 후손이면 이어진다. 다만 병합 커밋이 경로를 기록하지 않았다면 사이드 문서가 첫 부모 줄에 들어오지
 *     못했을 수 있으므로, 병합 직전 줄 커밋과 피드의 공통 조상에 경로가 있었을 때만 이어진다.
 *   · 첫 부모 줄 위의 피드는 병합이 없으므로 항상 이어진다.
 */
function isForeignWrite(
  runGit: RunGitText,
  file: string,
  sha: string,
  written: string,
  added: boolean,
) {
  if (isAncestorOrSame(runGit, written, sha)) {
    return written !== sha && (added || missingAtForkPoint(runGit, file, sha))
  }
  if (!isAncestorOrSame(runGit, sha, written)) {
    return missingAtCommonAncestor(runGit, file, sha, written)
  }
  const merge = mergeCommitOf(runGit, sha)
  return (
    merge !== undefined &&
    merge !== sha &&
    merge !== written &&
    !writesFile(runGit, merge, file) &&
    missingAtCommonAncestor(runGit, file, sha, `${merge}^`)
  )
}

/** 첫 부모 줄에서 피드 `sha` 를 조상으로 가진 가장 이른 커밋(병합 커밋). 피드를 조상으로 가진 커밋은 줄의 뒷부분이라 이분 탐색한다. */
function mergeCommitOf(runGit: RunGitText, sha: string) {
  const line = runGit([...GIT_OPTIONS, 'rev-list', '--first-parent', '--reverse', 'HEAD'])
    .trim()
    .split('\n')
  let low = 0
  let high = line.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (isAncestorOrSame(runGit, sha, line[middle] ?? 'HEAD')) high = middle
    else low = middle + 1
  }
  return line[low]
}

/**
 * 피드 `sha` 가 들어온 병합 커밋까지 사이드 줄기에서 경로가 마지막으로 기록된 커밋. 찾지 못하면 피드 자신이다.
 * 경로 지정은 같은 이름의 폴더 아래 파일의 변경도 후보로 내므로, 후보마다 그 이름이 정확히 기록됐는지 본다.
 */
function sideLineageWrite(runGit: RunGitText, file: string, sha: string) {
  const merge = mergeCommitOf(runGit, sha)
  if (merge === undefined) return sha
  const candidates = runGit([
    ...GIT_OPTIONS,
    'rev-list',
    '--full-history',
    '--ancestry-path',
    '--topo-order',
    '--end-of-options',
    `${sha}..${merge}`,
    '--',
    file,
  ])
    .trim()
    .split('\n')
  return (
    candidates.find((candidate) => candidate !== '' && writesFile(runGit, candidate, file)) ?? sha
  )
}

function lastDocId(runGit: RunGitText, { file, status }: OracleChange, sha: string): string | null {
  // 피드 자신이 지운 경로는 실제 부모에서 읽는다.
  const firstDeletion = status === 'D' ? sha : firstDeletionAfter(runGit, file, sha)
  const base = firstDeletion ? `${firstDeletion}^` : 'HEAD'
  const found = runGit([
    ...GIT_OPTIONS,
    'log',
    ...HISTORY_OPTIONS,
    '--no-patch',
    '-1',
    '--diff-filter=AMT',
    '--format=%H',
    base,
    '--',
    file,
  ]).trim()
  if (found === '') return null
  const lastPresent =
    status !== 'D' && isForeignWrite(runGit, file, sha, found, status === 'A')
      ? sideLineageWrite(runGit, file, sha)
      : found

  const content = runGit([
    ...GIT_OPTIONS,
    'show',
    '--no-show-signature',
    '--end-of-options',
    `${lastPresent}:${file}`,
  ])
  const id = extractFrontmatterField(content, DOC_ID_FIELD)
  return typeof id === 'string' ? id : null
}

/**
 * 피드가 실은 문서 id 와 오라클(`feedDocIdOracle`)이 Git 에서 다시 계산한 id 를 피드마다 맞대
 * 어긋난 피드의 진단 문장을 돌려준다. 피드 집합(어느 피드가 남는가)과 피드별 id 집합이 모두 같으면 빈 배열이다.
 * 기대값을 데이터로 다시 적지 않으므로 예제 내용이 바뀌어도 규칙이 지켜지는 한 통과한다.
 */
export function feedDocIdMismatches(
  items: readonly { docs: readonly { id: string }[]; id: string; title: string }[],
  oracle: ReadonlyMap<string, readonly string[]>,
): string[] {
  const mismatches: string[] = []
  const carried = new Set(items.map((item) => item.id))
  for (const feedId of oracle.keys()) {
    if (!carried.has(feedId)) mismatches.push(`오라클이 실을 피드 ${feedId} 가 응답에 없다`)
  }
  for (const item of items) {
    const expected = oracle.get(item.id)
    if (expected === undefined) {
      mismatches.push(`피드 ${item.id} "${item.title}" 은 오라클에 실을 문서가 없는데 응답에 있다`)
      continue
    }
    const actualIds = item.docs.map((doc) => doc.id).toSorted()
    const expectedIds = [...expected].toSorted()
    if (actualIds.join(',') !== expectedIds.join(',')) {
      mismatches.push(
        `피드 ${item.id} "${item.title}" 의 문서 id [${actualIds.join(', ')}] 가 오라클 [${expectedIds.join(', ')}] 과 다르다`,
      )
    }
  }
  return mismatches
}

/**
 * 피드와 경로마다 Git을 다시 조회해 문서 id를 하나라도 싣는 피드의 id를 순서대로 계산한다.
 * 피드는 문서의 draft·삭제 여부를 판정하지 않으므로 그 판정으로 걸러지는 피드는 없다.
 */
export function feedDocIdOracle(runGit: RunGitText): Map<string, string[]> {
  const rows = runGit([
    ...GIT_OPTIONS,
    'log',
    '--author-date-order',
    '--no-show-signature',
    '--format=%H%x09%s',
    'HEAD',
  ])
    .trimEnd()
    .split('\n')
  const feeds = new Map<string, string[]>()
  for (const row of rows) {
    const [sha = '', subject = ''] = row.split('\t', 2)
    if (!/^feed:\s+\S/u.test(subject)) continue
    const ids = new Set<string>()
    for (const change of oracleFeedDocChanges(runGit, sha)) {
      const id = lastDocId(runGit, change, sha)
      if (id !== null) ids.add(id)
    }
    if (ids.size > 0) feeds.set(sha.slice(0, 12), [...ids])
  }
  return feeds
}
