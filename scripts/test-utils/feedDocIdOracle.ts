import { DOC_ID_FIELD } from '../lib/docId.ts'
import { extractFrontmatterField } from '../lib/parse.ts'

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

function lastDocId(runGit: RunGitText, file: string, range: string): string | null {
  const firstDeletion = runGit([
    ...GIT_OPTIONS,
    'log',
    ...HISTORY_OPTIONS,
    '--no-patch',
    '--reverse',
    '--diff-filter=D',
    '--format=%H',
    range,
    '--',
    file,
  ])
    .trim()
    .split('\n', 1)[0]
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

/** 피드와 경로마다 Git을 다시 조회해 dev에서 살아남는 피드의 id를 순서대로 계산한다. */
export function feedDocIdOracle(runGit: RunGitText): Map<string, string[]> {
  const rows = runGit([
    ...GIT_OPTIONS,
    'log',
    '--author-date-order',
    '--no-show-signature',
    '--format=%H%x09%P%x09%s',
    'HEAD',
  ])
    .trimEnd()
    .split('\n')
  const feeds = new Map<string, string[]>()
  for (const row of rows) {
    const [sha = '', parents = '', subject = ''] = row.split('\t', 3)
    if (!/^feed:\s+\S/u.test(subject)) continue
    const paths = oracleFeedDocPaths(runGit, sha)
    const range = parents === '' ? 'HEAD' : `${sha}^..HEAD`
    const ids = new Set<string>()
    for (const file of paths) {
      const id = lastDocId(runGit, file, range)
      if (id !== null) ids.add(id)
    }
    if (ids.size > 0) feeds.set(sha.slice(0, 12), [...ids])
  }
  return feeds
}
