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
]
const GIT_OPTIONS = ['--literal-pathspecs', '-c', 'log.follow=false']

export function oracleFeedDocPaths(runGit: RunGitText, sha: string): string[] {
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
  const paths = []
  for (let index = 0; index < fields.length; index += 2) {
    const status = fields[index] ?? ''
    const file = fields[index + 1] ?? ''
    if (/^[AMDT]$/u.test(status) && file.endsWith('.md')) paths.push(file)
  }
  return paths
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

function lastDocId(runGit: RunGitText, file: string, sha: string): string | null {
  const firstDeletion = firstDeletionAfter(runGit, file, sha)
  const base = firstDeletion ? `${firstDeletion}^` : 'HEAD'
  const lastPresent = runGit([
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
  if (lastPresent === '') return null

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
    const paths = oracleFeedDocPaths(runGit, sha)
    const ids = new Set<string>()
    for (const file of paths) {
      const id = lastDocId(runGit, file, sha)
      if (id !== null) ids.add(id)
    }
    if (ids.size > 0) feeds.set(sha.slice(0, 12), [...ids])
  }
  return feeds
}
