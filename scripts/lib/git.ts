import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import path from 'node:path'

import { DOC_ID_FIELD } from './docId.ts'
import { extractFrontmatterField, findFrontmatterFieldLine } from './parse.ts'

export interface GitRunOptions {
  encoding?: BufferEncoding | 'buffer' | null | undefined
  input?: string | NodeJS.ArrayBufferView | undefined
}

export interface GitTextOptions extends GitRunOptions {
  encoding?: BufferEncoding | undefined
}

export interface GitBufferOptions extends GitRunOptions {
  encoding: 'buffer' | null
}

export interface RunGit {
  (args: readonly string[], options?: GitTextOptions): string
  (args: readonly string[], options: GitBufferOptions): Buffer
  (args: readonly string[], options: GitRunOptions): string | Buffer
}

export type RunGitText = (args: readonly string[], options?: GitTextOptions) => string

type GitQuery<Result> = (args: readonly string[], options?: GitRunOptions) => Result

export interface GitRunnerOptions {
  env?: NodeJS.ProcessEnv | undefined
  timeoutMs?: number | undefined
  killSignal?: NodeJS.Signals | number | undefined
}

export interface GitFailure {
  code?: unknown
  status?: unknown
  stderr?: unknown
  message?: unknown
}

export interface PathIndexDocument {
  filePath: string
  id: string
}

export type DocPathPredicate = (filePath: string) => boolean

export interface DocPathOptions {
  isDocPath: DocPathPredicate
}

export interface GitHistoryIntegrity {
  partialFilter: string
  shallow: boolean
}

export interface DeletedDocEvent {
  path: string
  sha: string
}

export interface GitCommitRecord {
  authorDate: string
  body: string
  hash: string
  subject: string
}

export interface GitDocStatus {
  oldPath?: string | undefined
  path: string
  status: string
}

export interface GitCommitStatusOptions {
  diffMerges?: string | undefined
}

export interface GitHistoryHeader {
  sha: string
  ts: string
}

export interface GitFileHistoryEntry extends GitHistoryHeader {
  oldPath?: string | undefined
  pathAtCommit: string
  status: string
}

export interface GitFileCommitDates {
  created: string | null
  hash: string | null
  updated: string | null
}

export interface FrontmatterFieldChangeOptions {
  contents: string
  headPath?: string | undefined
  pattern: RegExp
}

export interface StagedDocChange {
  oldPath?: string | undefined
  path: string
  status: string
}

export interface TemporaryIndexOptions {
  cwd: string
  indexFile: string | undefined
}

export interface GitBlobReference {
  path: string
  sha: string
}

export interface GitBlameRecord {
  path: string
  previous: GitBlobReference | null
  sha: string
}

export function isGitFailure(error: unknown): error is GitFailure {
  return (typeof error === 'object' && error !== null) || typeof error === 'function'
}

// `--name-status` 의 상태줄. rename/copy 는 `R100\told\tnew`(탭 2개), A/M/D 는 `M\tpath`(탭 1개).
// 커밋 헤더줄(`<hash>\t<date>`)은 소문자 hex 로 시작하므로 이 패턴에 걸리지 않는다.
const STATUS_LINE_RE = /^([A-Z])\d*\t(.+)$/

// 상태줄의 경로는 `core.quotepath=false` 여도 `"`·`\\`·제어문자·탭·개행이 들어 있으면 git 이 C 식으로
// 따옴표를 쳐 내보낸다(`"wiki/a\"b.md"`). 탭 분리는 인용 안의 탭이 `\t` 로 이스케이프되어 있어 안전하다.
// 파싱한 경로는 모두 `unquoteGitPath` 를 거쳐 원 경로로 되돌린 뒤 문서 판정에 쓴다.

// 한글 경로가 octal escape(`"wiki/company/\354\202\274…"`)로 나오면 역인덱스 키가 통째로
// 어긋난다 — 모든 경로 조회 호출에 붙인다.
const QUOTEPATH_OFF = ['-c', 'core.quotepath=false']

// `%x00` 은 git `Documentation/pretty-formats.adoc` 이 규정한 바이트 값 placeholder 다. 모든 필드
// 사이에 이것을 두면 **저자가 쓰는 커밋 텍스트가 레코드 구분자가 되지 못한다** — 커밋 메시지에 담을
// 수 있는 제어문자(US·RS·TAB 등)를 구분자로 쓰면 body 한 줄로 경계를 밀어 `hash` 자리를 탈취할 수
// 있고, 그 값이 뒤이어 `git show <hash>` 의 위치 인자로 흘러간다.
//
// `-z` 로 대체할 수 없다 — `git rev-list -z --format=…` 은 fatal 이라 `git log` 경로와 갈라진다.
// 두 경로가 공유할 수 있는 앵커는 `%x00` placeholder 뿐이다.
export const COMMIT_RECORD_FORMAT = '%H%x00%aI%x00%s%x00%b%x00'

const COMMIT_HASH_RE = /^[0-9a-f]{40}$/u
const COMMIT_HEADER_RE = /^\r?\n?(?:commit [0-9a-f]{40}\r?\n)?/u

/** 히스토리 계층 술어 — 경로 prefix 는 HEAD 상태 개념이라 과거 경로에 걸면 안 된다. */
export const anyMarkdown = (filePath: string): boolean => filePath.endsWith('.md')

/** 계약 계층 술어 — "지금 규약의 경로" 안에 있는가. */
export const underWikiPrefix =
  (wikiPrefix: string): DocPathPredicate =>
  (filePath) =>
    filePath.startsWith(wikiPrefix) && filePath.endsWith('.md')

/**
 * (커밋, 당시경로) → 현재 문서 id 역인덱스.
 *
 * 피드 커밋의 diff 경로는 **그 커밋 당시의 경로**다. 문서가 이후 이동했다면 현재 경로로는 절대
 * 조회되지 않는다 — 이 역인덱스가 없으면 이동한 문서의 과거 피드가 **에러 없이 사라진다**.
 *
 * @param docs HEAD 문서(리포 상대 posix 경로 + 문서 id)
 * @returns `${sha}:${당시경로}` → docId
 */
export function buildPathIndex(
  docs: readonly PathIndexDocument[],
  runGit: RunGitText,
): Map<string, string> {
  const index = new Map<string, string>()
  for (const doc of docs) {
    for (const entry of getFileHistory(runGit, doc.filePath)) {
      index.set(`${entry.sha}:${entry.pathAtCommit}`, doc.id)
      // rename(R) 의 옛 경로는 **같은 문서**다 → 색인한다. copy(C) 의 원본은 지금도 살아 있는
      // **다른 문서**이므로 색인하면 그 문서의 커밋을 엉뚱한 id 로 해석하게 된다.
      if (entry.status === 'R' && entry.oldPath) index.set(`${entry.sha}:${entry.oldPath}`, doc.id)
    }
  }
  return index
}

export function checkGitAvailable(runGit: RunGitText): boolean {
  try {
    runGit(['--version'])
    runGit(['rev-parse', '--git-dir'])
    return true
  } catch (error: unknown) {
    throw new Error(
      `git CLI 또는 저장소를 사용할 수 없습니다: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
}

/**
 * 히스토리 완전성 판정 — 얕은/부분 클론은 **조용히 틀린 데이터**를 만든다.
 *
 * shallow 면 생성 커밋이 잘려 문서 id 가 바뀌고 `feed:` 커밋이 사라진다. 에러 없이.
 *
 * `extensions.partialClone` 이 가리키는 remote 외에도 promisor remote 를 둘 수 있다. 모든 remote 의
 * 필터·promisor 설정을 확인한다. 필터 없는 promisor 도 객체가 빠질 수 있으므로 설정 키를 사유로 낸다.
 * boolean 은 git 에게 정규화시켜 yes·on·1 같은 표기도 같은 의미로 판정한다.
 */
export function checkHistoryIntegrity(runGit: RunGitText): GitHistoryIntegrity {
  const shallow = tryGit(runGit, ['rev-parse', '--is-shallow-repository']).trim() === 'true'
  const promisorRemote = tryGit(runGit, ['config', '--get', 'extensions.partialClone']).trim()
  const filterRemote = promisorRemote || 'origin'
  const primaryFilter = tryGit(runGit, [
    'config',
    '--get',
    `remote.${filterRemote}.partialclonefilter`,
  ]).trim()
  const remoteFilters = tryGit(runGit, [
    'config',
    '--get-regexp',
    '^remote\\..*\\.partialclonefilter$',
  ])
  const promisors = tryGit(runGit, [
    'config',
    '--type=bool',
    '--get-regexp',
    '^remote\\..*\\.promisor$',
  ])
  const filter = remoteFilters
    .split(/\r?\n/)
    .map((line) => {
      const match = /^remote\..+\.partialclonefilter[ \t](.*)$/u.exec(line)
      if (match === null) return
      const [, value = ''] = match
      return value.trim()
    })
    .find(Boolean)
  const promisor = promisors.split(/\r?\n/).find((line) => line.endsWith(' true'))
  let partialFilter = primaryFilter
  if (primaryFilter === '') {
    const promisorFilter = promisor ? `${promisor.slice(0, -5)}=true` : ''
    partialFilter = filter ?? promisorFilter
  }
  return { partialFilter, shallow }
}

/** 과거에 한 번이라도 삭제된 vault 문서 경로. HEAD 재생성 여부와 무관하게 feed prune 설명에 쓴다. */
export function collectEverDeletedDocPaths(
  runGit: RunGitText,
  { isDocPath }: DocPathOptions,
): Set<string> {
  const raw = tryGit(runGit, [
    ...QUOTEPATH_OFF,
    'log',
    '--diff-filter=D',
    '--name-status',
    '--format=',
  ])
  const deleted = new Set<string>()
  for (const line of raw.split(/\r?\n/)) {
    const match = STATUS_LINE_RE.exec(line)
    if (match?.[1] !== 'D') continue
    const rawPaths = match[2] ?? ''
    const filePath = unquoteGitPath(
      rawPaths.split('\t').at(-1) ?? '',
      'git log --diff-filter=D --name-status',
    )
    if (!isDocPath(filePath)) continue
    deleted.add(filePath)
  }
  return deleted
}

/**
 * 문서 **삭제 이벤트** 목록 — `{ path, sha }`(그 문서가 지워진 커밋). 한 경로가 여러 번 살고
 * 죽었다면 이벤트도 여러 건이다.
 *
 * `--find-renames` 를 **명시**한다. 이동은 삭제가 아니므로 `R` 로 잡혀 여기 들어오면 안 되는데,
 * `diff.renames=false` 는 사용자가 로컬에 설정할 수 있는 값이라 config 에 맡기면 게이트의 의미가
 * 그 사람 환경에 따라 달라진다(정당한 `git mv` 가 삭제로 보인다). 커맨드라인 플래그가 config 를
 * 이기므로 여기서 못박는다 — `getFileHistory` 가 이미 같은 이유로 같은 플래그를 쓴다.
 */
export function collectDeletedDocEvents(
  runGit: RunGitText,
  { isDocPath }: DocPathOptions,
): DeletedDocEvent[] {
  const raw = tryGit(runGit, [
    ...QUOTEPATH_OFF,
    'log',
    '--diff-filter=D',
    '--find-renames',
    '--name-status',
    '--format=%H',
  ])
  const events: DeletedDocEvent[] = []
  let sha: string | null = null
  for (const line of raw.split(/\r?\n/)) {
    if (line.trim() === '') continue
    const match = STATUS_LINE_RE.exec(line)
    if (!match) {
      sha = line.trim()
      continue
    }
    if (sha === null || match[1] !== 'D') continue
    const rawPaths = match[2] ?? ''
    const filePath = unquoteGitPath(
      rawPaths.split('\t').at(-1) ?? '',
      'git log --diff-filter=D --name-status',
    )
    if (!isDocPath(filePath)) continue
    events.push({ path: filePath, sha })
  }
  return events
}

/**
 * 삭제 **직전** blob 의 frontmatter id — 즉 *지워진 그 문서* 의 id.
 *
 * 현재 경로의 이력(`getFileHistory` · blame)으로 읽으면 안 된다: 둘 다 문서가 생긴 커밋에서 끊기므로
 * **삭제 후 재생성된 경로에서는 새 문서의 id** 를 본다(의도된 동작 — 재생성은 새 문서다). 삭제된
 * 쪽의 id 를 알아야 하는 이 게이트에는 정반대 값이다.
 *
 * @returns id. frontmatter·id 가 없으면 null(pre-id era).
 */
export function readIdAtDeletion(
  runGit: RunGitText,
  { path: relFilePath, sha }: DeletedDocEvent,
): unknown {
  let blob: string
  try {
    blob = runGit([...QUOTEPATH_OFF, 'show', `${sha}^:${relFilePath}`])
  } catch (error: unknown) {
    // 조회 실패를 null(=pre-id era = 면제)로 삼키면 게이트가 조용히 꺼진다 — 멈춘다(H6 와 같은 규칙).
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`삭제 직전 blob 을 읽지 못했습니다(${relFilePath} @ ${sha}^): ${message}`, {
      cause: error,
    })
  }
  return extractFrontmatterField(blob, DOC_ID_FIELD) ?? null
}

export function collectGitLog(runGit: RunGitText): GitCommitRecord[] {
  let raw: string
  try {
    raw = runGit(['log', `--format=${COMMIT_RECORD_FORMAT}`, '--date=iso-strict'])
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    if (/does not have any commits yet|unknown revision/i.test(message)) return []
    throw error
  }
  return parseCommitRecords(raw)
}

/**
 * `%H%x00%aI%x00%s%x00%b%x00` 출력의 공용 파서.
 *
 * git 은 마지막 NUL 뒤에 개행을 붙이므로 split 결과는 레코드당 4토큰과 잉여 1토큰이다. 빈 stdout
 * 은 그 잉여 토큰만 가진다. `git rev-list --format` 이 붙이는 `commit <hash>` 헤더와 레코드 사이
 * 개행은 hash 토큰에서 제거하되, arity 와 40-hex hash 가 깨지면 조용히 필드를 밀지 않고 멈춘다.
 */
export function parseCommitRecords(raw: string): GitCommitRecord[] {
  if (raw === '') return []

  const tokens = raw.split('\u{0}')
  if (tokens.length % 4 !== 1) {
    throw new Error(`git 커밋 레코드 프레이밍이 올바르지 않습니다: 토큰 ${String(tokens.length)}개`)
  }

  const trailer = tokens.pop()
  if (trailer !== '\n' && trailer !== '\r\n' && trailer !== '') {
    throw new Error('git 커밋 레코드 프레이밍이 올바르지 않습니다: 잘못된 후행 데이터')
  }

  const records: GitCommitRecord[] = []
  for (let index = 0; index < tokens.length; index += 4) {
    const [rawHash = '', authorDate = '', subject = '', body = ''] = tokens.slice(index, index + 4)
    const hash = rawHash.replace(COMMIT_HEADER_RE, '')
    if (!COMMIT_HASH_RE.test(hash)) {
      throw new Error(`git 커밋 hash 형식이 올바르지 않습니다: ${hash}`)
    }
    records.push({
      authorDate: normalizeUtcOffset(authorDate),
      body: body.replace(/^\n+/, '').replace(/\s+$/u, ''),
      hash,
      subject,
    })
  }
  return records
}

/**
 * 단일 커밋의 vault 문서 상태. rename 은 `{ status:'R', oldPath, path }` 로 낸다.
 *
 * 컨벤션 검사는 커밋 전체의 A/D/R 을 봐야 한다. `git log --follow` 는 문서 단위라 여기엔 맞지 않고,
 * `git show --name-status` 가 커밋 당시의 실제 판정을 그대로 준다.
 *
 */
export function getCommitDocStatuses(
  runGit: RunGitText,
  sha: string,
  isDocPath: DocPathPredicate,
  { diffMerges }: GitCommitStatusOptions = {},
): GitDocStatus[] {
  const raw = tryGit(runGit, [
    ...QUOTEPATH_OFF,
    'show',
    '--find-renames',
    ...(diffMerges ? [`--diff-merges=${diffMerges}`] : []),
    '--name-status',
    '--format=',
    // ★ `sha` 는 마지막 **위치 인자**라 옵션 종료 없이는 `--output=<경로>` 같은 값이 옵션으로 승격해
    //   git 이 임의 경로에 파일을 쓴다(실측: 파일 생성 + exit 0). `--` 로는 대체할 수 없다 — 값이
    //   pathspec 이 되어 exit 0 + 빈 결과가 되고, 그 빈 결과가 "변경 없음"으로 오독된다.
    //   `gitcli(7)` 이 이 용도로 `--end-of-options` 를 규정하며, `git-show(1)`·`git-rev-list(1)`
    //   man page 에는 없지만 git 의 `revision.c setup_revisions()` 가 리비전을 받는 명령 전반에서
    //   처리한다.
    '--end-of-options',
    sha,
  ])
  const statuses: GitDocStatus[] = []
  for (const line of raw.split(/\r?\n/)) {
    const match = STATUS_LINE_RE.exec(line)
    if (!match) continue
    const [, code = '', rawPaths = ''] = match
    const paths = rawPaths
      .split('\t')
      .map((rawPath) => unquoteGitPath(rawPath, 'git show --name-status'))
    const filePath = paths.at(-1) ?? ''
    if (!isDocPath(filePath)) continue
    const entry: GitDocStatus = { path: filePath, status: code }
    if ((code === 'R' || code === 'C') && paths.length > 1) entry.oldPath = paths[0]
    statuses.push(entry)
  }
  return statuses
}

/**
 * 문서의 생성 커밋·최신 커밋. `getFileHistory` 위의 얇은 래퍼다(중복 `git log` 호출 금지).
 *
 * **id = 가장 최근 `A`(추가) 커밋** — "가장 오래된 커밋"이 아니다. 삭제 후 같은 경로에 새 문서를
 * 만들면 그것은 **새 문서**이고(README · 문서 id), 옛 생성 해시를 부활시키면 과거 피드가 엉뚱한
 * 새 문서를 가리킨다.
 */
export function getFileCommitDates(runGit: RunGitText, relFilePath: string): GitFileCommitDates {
  const history = getFileHistory(runGit, relFilePath)
  const [latest] = history
  if (latest === undefined) return { created: null, hash: null, updated: null }
  const addition = history.find((entry) => isCreation(entry)) ?? history.at(-1) ?? latest
  return { created: addition.ts, hash: addition.sha, updated: latest.ts }
}

/**
 * 문서 하나의 커밋 히스토리 — **당시 경로**를 포함한다(최신순).
 *
 * `--follow` 는 단일 경로에만 동작한다(git 제약) → 문서마다 호출한다.
 *
 */
export function getFileHistory(runGit: RunGitText, relFilePath: string): GitFileHistoryEntry[] {
  let raw: string
  try {
    raw = runGit([
      // 글롭 문자(`[`·`*` 등)가 든 이름이 비슷한 다른 파일에 맞지 않도록 pathspec 을 글자 그대로 읽게 한다
      //   (`git(1)` `--literal-pathspecs`, 모든 pathspec 에 `:(literal)` 을 붙인 것과 같다).
      '--literal-pathspecs',
      ...QUOTEPATH_OFF,
      'log',
      '--follow',
      '--find-renames',
      '--name-status',
      '--format=%H%x09%aI',
      '--',
      relFilePath,
    ])
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    if (/does not have any commits yet|unknown revision/i.test(message)) return []
    throw error
  }

  const history: GitFileHistoryEntry[] = []
  let header: GitHistoryHeader | null = null
  for (const line of raw.split(/\r?\n/)) {
    if (line.trim() === '') continue
    const status = STATUS_LINE_RE.exec(line)
    if (status && header) {
      const entry = parseFileHistoryStatus(status, header, relFilePath)
      history.push(entry)
      // 생성 커밋에서 끊는다. 그 이전은 **이 문서의 히스토리가 아니다** —
      // `--follow` 는 내부적으로 copy 탐지(find_copies_harder)를 켜므로, 비슷한 문서를 새로 만들면
      // 그 add 를 기존 문서로부터의 `C`(copy)로 보고 **남의 히스토리를 계속 따라간다**.
      // 자르지 않으면 (a) 새 문서가 남의 생성 해시(=id)를 물려받고 (b) 역인덱스가 남의 커밋을
      // 이 문서로 매핑한다. 삭제 후 재생성도 같은 규칙으로 **새 문서**가 된다(README · 문서 id).
      if (isCreation(entry)) break
      continue
    }
    header = parseFileHistoryHeader(line, relFilePath)
  }
  return history
}

function parseFileHistoryStatus(
  status: RegExpExecArray,
  header: GitHistoryHeader,
  relFilePath: string,
) {
  const [, code = '', rawPaths = ''] = status
  const paths = rawPaths
    .split('\t')
    .map((rawPath) => unquoteGitPath(rawPath, `git log --follow --name-status (${relFilePath})`))
  const entry: GitFileHistoryEntry = {
    pathAtCommit: paths.at(-1) ?? '',
    sha: header.sha,
    status: code,
    ts: header.ts,
  }
  if ((code === 'R' || code === 'C') && paths.length > 1) entry.oldPath = paths[0]
  return entry
}

function parseFileHistoryHeader(line: string, relFilePath: string) {
  const [sha = '', ts] = line.split('\t', 2)
  if (ts === undefined || ts.trim() === '') {
    throw new Error(
      `git log --follow --name-status 출력 헤더에 시각이 없습니다(${relFilePath}): ${line.slice(0, 120)}`,
    )
  }
  return { sha, ts: normalizeUtcOffset(ts) }
}

/**
 * frontmatter 필드 한 개의 [전, 후] — 문서 id 변경 판별의 재료다(`judgeDocId`).
 *
 * - **후**: `contents`(작업 트리나 인덱스의 문서 내용)에서 읽은 값.
 * - **전**: 그 필드 줄을 마지막으로 바꾼 커밋의 **바로 전** 값. `git blame --contents -` 로 그 줄의
 *   마지막 변경을 찾고, porcelain 출력의 `previous <커밋> <경로>`(변경 직전 부모와 그때의 경로)에서
 *   값을 읽는다. 아직 커밋하지 않은 변경은 그 자체가 마지막 변경이라 `previous` 가 HEAD 다. 그 줄이
 *   문서가 생길 때부터 있었으면 `previous` 가 없고 전도 없다(`undefined`).
 * - 필드 줄이 `contents` 에 없으면 blame 할 줄이 없다. 이때 전은 HEAD 의 값이다 — 줄이 지워진
 *   변경이 아직 커밋 전이면 그것이 마지막 변경이기 때문이다. 아직 커밋하지 않은 이동이면 HEAD 에는
 *   옛 경로로 있으므로 `headPath` 로 그 경로를 준다.
 * - HEAD·인덱스 어디에도 없는 문서, 커밋이 없는 저장소는 이력이 없어 전이 없다.
 *
 * blame 은 파일 이름 변경을 따라가고(`git-blame(1)`: _"The origin of lines is automatically
 * followed across whole-file renames"_), 비교는 줄 글자가 아니라 해석한 값으로 한다 — 따옴표나
 * 공백만 바꾼 커밋은 전과 후가 같은 값이 된다.
 *
 * @param relFilePath 리포 상대 posix 경로
 * @param options `pattern` 은
 *   `extractFrontmatterField` 규약. `headPath` 는 HEAD 에서의 경로(기본: `relFilePath`)
 * @returns [전, 후]
 */
export function readFrontmatterFieldChange(
  runGit: RunGitText,
  relFilePath: string,
  { contents, headPath = relFilePath, pattern }: FrontmatterFieldChangeOptions,
): [unknown, unknown] {
  const after = extractFrontmatterField(contents, pattern)
  const line = findFrontmatterFieldLine(contents, pattern)
  if (line === undefined) {
    const head = readHeadFile(runGit, headPath)
    return [head === undefined ? undefined : extractFrontmatterField(head, pattern), after]
  }

  // blame 은 HEAD 나 인덱스에 있는 경로만 받는다. 이력이 없음을 git 의 오류 문구로 가리지 않는다 —
  //   그 문구는 로케일에 따라 번역된다.
  if (!hasHead(runGit) || !isTracked(runGit, relFilePath)) return [undefined, after]

  let porcelain: string
  try {
    porcelain = runGit(
      [
        ...QUOTEPATH_OFF,
        'blame',
        '--porcelain',
        // 저장소 설정 `blame.ignoreRevsFile` 은 지정한 커밋을 건너뛰어 변경 커밋을 숨긴다. 이 옵션이
        //   설정의 목록까지 비운다(`--ignore-revs-file ""` 는 설정한 파일이 없으면 오히려 실패한다).
        '--no-ignore-revs-file',
        '--contents',
        '-',
        '-L',
        `${String(line)},${String(line)}`,
        '--',
        relFilePath,
      ],
      { input: contents },
    )
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    const stderr =
      isGitFailure(error) && typeof error.stderr === 'string' && error.stderr
        ? `\n${error.stderr}`
        : ''
    throw new Error(`필드 줄의 변경 이력을 읽지 못했습니다(${relFilePath}): ${message}${stderr}`, {
      cause: error,
    })
  }

  const blamed = parseBlamePorcelain(porcelain, relFilePath)
  // blame 은 줄 글자를 따라간다. 그 줄이 생긴 커밋에서 그 줄이 실제로 쓰이던 값이 아니었다면(같은
  //   키가 뒤에 또 있었거나 frontmatter 밖 본문이었다) 그 뒤 다른 줄을 지우거나 경계를 옮기는 커밋만으로
  //   값이 바뀐 것이다. 그때는 그 커밋에서 실제로 쓰이던 값이 전이다.
  if (!/^0+$/u.test(blamed.sha)) {
    const atBlamed = extractFrontmatterField(readBlob(runGit, blamed.sha, blamed.path), pattern)
    if (atBlamed !== after) return [atBlamed, after]
  }
  if (blamed.previous === null) return [undefined, after]
  return [
    extractFrontmatterField(readBlob(runGit, blamed.previous.sha, blamed.previous.path), pattern),
    after,
  ]
}

/**
 * 이번 커밋에 들어가는 문서 — 인덱스에서 추가(A)·수정(M)·이동(R)·타입 변경(T, 예: 심볼릭 링크였던
 * 경로가 일반 파일이 됨)된 문서와 이동 전 경로. 삭제는 뺀다.
 *
 * `--find-renames` 를 명시한다. 사용자가 `diff.renames=false` 를 설정하면 이동이 삭제+추가로 보여
 * 옮긴 문서가 새 문서로 판단되기 때문이다(커맨드라인 플래그가 설정을 이긴다). `-z` 로 받아 따옴표·
 * 탭이 든 경로도 그대로 읽는다. HEAD 가 없는 첫 커밋 전에는 git 이 빈 트리와 비교하므로 전부 A 다.
 * 일반 파일(모드 100644·100755)만 낸다 — validate 도 일반 파일만 문서로 읽는다.
 *
 * @returns 리포 상대 posix 경로
 */
export function listStagedDocChanges(
  runGit: RunGitText,
  { isDocPath }: DocPathOptions,
): StagedDocChange[] {
  // `--raw -z` 한 항목: `:<옛 모드> <새 모드> <옛 blob> <새 blob> <상태>\0<경로>\0`, 이동은 경로 둘.
  const fields = runGit([
    'diff',
    '--cached',
    '--raw',
    '-z',
    '--find-renames',
    '--diff-filter=AMRT',
  ]).split('\0')
  const changes: StagedDocChange[] = []
  for (let index = 0; index < fields.length - 1;) {
    const record = fields[index] ?? ''
    const fieldsAtRecord = record.split(' ', 5)
    const newMode = fieldsAtRecord[1] ?? ''
    const statusField = fieldsAtRecord[4]
    if (statusField === undefined || statusField === '') {
      throw new Error(
        `git diff --cached --raw -z 출력의 상태 칸이 없습니다(${fields[index + 1] ?? ''}): ${record.slice(0, 120)}`,
      )
    }
    const status = statusField.charAt(0)
    const paths = fields.slice(index + 1, index + (status === 'R' ? 3 : 2))
    index += 1 + paths.length
    const docPath = paths.at(-1) ?? ''
    if (!/^100(?:644|755)$/u.test(newMode) || !isDocPath(docPath)) continue
    changes.push(
      status === 'R' ? { oldPath: paths[0], path: docPath, status } : { path: docPath, status },
    )
  }
  return changes
}

/**
 * 병합이 진행 중인가(충돌을 풀고 병합 커밋을 만들기 전 — `MERGE_HEAD` 가 있다).
 *
 * `rev-parse -q --verify` 는 ref 가 없으면 아무것도 출력하지 않고 exit 1 로 끝낸다(`git-rev-parse(1)`
 * `--quiet`). 그 한 가지 실패만 "진행 중 아님" 으로 읽고, 나머지는 그대로 던진다.
 */
export function isMergeInProgress(runGit: RunGitText): boolean {
  try {
    runGit(['rev-parse', '-q', '--verify', 'MERGE_HEAD'])
    return true
  } catch (error: unknown) {
    if (isGitFailure(error) && error.status === 1 && !error.stderr) return false
    throw error
  }
}

/** 인덱스(stage 0)에 올라간 파일 내용 — 작업 트리가 아니라 이번 커밋에 들어갈 내용이다. 바이트 그대로. */
export function readStagedBytes(runGit: RunGit, relFilePath: string): Buffer {
  return runGit(['cat-file', 'blob', `:${relFilePath}`], { encoding: 'buffer' })
}

/**
 * 인덱스의 파일 내용만 `content` 로 바꾼다. 작업 트리와 파일 모드는 건드리지 않는다.
 *
 * 작업 트리를 고친 뒤 `git add` 하면 사용자가 일부러 스테이징하지 않은 변경(`git add -p`)까지
 * 커밋에 섞인다. 그래서 blob 을 직접 만들어 인덱스 항목만 교체한다(`git-hash-object(1)`,
 * `git-update-index(1)` 의 `--cacheinfo`). 모드를 읽을 때 경로를 `:(literal)` 로 넘긴다 — 글롭으로
 * 읽으면 `[2024]` 같은 이름이 비슷한 다른 파일에 맞아 그 파일의 모드를 씌운다.
 */
export function writeStagedFile(
  runGit: RunGitText,
  relFilePath: string,
  content: string | NodeJS.ArrayBufferView,
): void {
  const record = runGit(['ls-files', '--stage', '-z', '--', `:(literal)${relFilePath}`])
  const match = /^(\d{6}) [0-9a-f]+ (\d)\t([^\0]*)\0$/u.exec(record)
  if (match?.[2] !== '0' || match[3] !== relFilePath) {
    throw new Error(`인덱스에 없는 경로입니다: ${relFilePath}`)
  }
  const [, mode = ''] = match
  // `--cacheinfo` 는 항목을 새로 만들어 skip-worktree·assume-unchanged 표시를 지운다. `ls-files -v` 의
  //   태그로 읽어 두었다가 다시 건다(`git-ls-files(1)` `-v`: 대문자 S = skip-worktree, 소문자 태그 =
  //   assume-unchanged).
  const tag = runGit(['ls-files', '-v', '-z', '--', `:(literal)${relFilePath}`])[0]
  if (tag === undefined) {
    throw new Error(`git ls-files -v -z 출력의 태그가 없습니다(${relFilePath})`)
  }
  const blob = runGit(['hash-object', '-w', '--stdin'], { input: content }).trim()
  runGit(['update-index', '--cacheinfo', `${mode},${blob},${relFilePath}`])
  if (tag === 'S' || tag === 's') runGit(['update-index', '--skip-worktree', '--', relFilePath])
  if (tag !== tag.toUpperCase()) runGit(['update-index', '--assume-unchanged', '--', relFilePath])
}

/**
 * 훅이 보고 있는 인덱스(`GIT_INDEX_FILE`)가 커밋 뒤 버려지는 임시 인덱스인가.
 *
 * 경로 지정 커밋(`git commit <경로>`)은 저장소 인덱스를 먼저 써 둔 뒤 훅을 별도 임시 인덱스 위에서
 * 돌리고 커밋 후 그것을 버린다(github.com/git/git `builtin/commit.c` `prepare_index` 의 "A partial
 * commit" 절차). 거기에 쓴 변경은 커밋에는 들어가도 저장소 인덱스에는 남지 않아, 다음 커밋이 그
 * 변경을 되돌린다. 커밋 뒤 저장소 인덱스로 남는 것은 `<git-dir>/index`(일반 커밋)와 그 잠금 파일
 * `<git-dir>/index.lock`(`commit -a`·`--include`) 둘뿐이다.
 *
 * @param options `indexFile` 이 상대 경로면 `cwd` 기준
 */
export function isTemporaryIndex(
  runGit: RunGitText,
  { cwd, indexFile }: TemporaryIndexOptions,
): boolean {
  if (!indexFile) return false
  const repositoryIndex = canonicalPath(
    path.join(runGit(['rev-parse', '--absolute-git-dir']).trim(), 'index'),
  )
  const target = canonicalPath(path.resolve(cwd, indexFile))
  return target !== repositoryIndex && target !== `${repositoryIndex}.lock`
}

/** 디렉터리 부분의 심볼릭 링크를 풀어 같은 파일을 같은 문자열로 만든다(파일 자체는 없어도 된다). */
function canonicalPath(file: string) {
  return path.join(realpathSync(path.dirname(file)), path.basename(file))
}

/**
 * vault 를 cwd 로 고정한 git 러너. 비0 종료는 **throw** 다(`execFileSync` 극성 그대로).
 * 두 번째 인자 `{ input }` 을 주면 그 문자열을 git 의 stdin 으로 넘기고, `{ encoding: 'buffer' }` 면
 * stdout 을 디코딩하지 않은 Buffer 로 돌려준다.
 *
 * ★ **`timeoutMs` 가 spawn 타임아웃이다**. 미지정이면 옵션 자체를 붙이지 않아
 * 오늘과 **바이트 동일한 동작**이다 — Node `child_process` 의 `timeout` 기본값이 `undefined` 이고
 * (문서 축자: _"the maximum amount of time the process is allowed to run. **Default:**
 * `undefined`"_), 값을 정하는 것은 이 커밋이 아니라 **실측**이다.
 *
 * 값을 채울 때의 구조적 제약은 하나다 — **`SCRIPT_TIMEOUT_MS`(webfront `dev/wiki-backend/
 * plugin.ts` = 30초) 미만**이어야 한다. 그래야 서버가 자기 상한에 먼저 걸려 500 을 내는 대신
 * 스크립트가 스스로 끝내 의미 있는 에러를 낼 수 있다.
 *
 * ★ `killSignal` 기본은 `SIGTERM`(문서)이고 **포착 가능한 신호**다 — "타임아웃 = 즉시 회수" 를
 * 가정하지 않는다.
 *
 */
export function makeGitRunner(
  cwd: string,
  { env, timeoutMs, killSignal }: GitRunnerOptions = {},
): RunGit {
  return defineGitRunner((args, { encoding = 'utf8', input }) => {
    return execFileSync('git', args, {
      cwd,
      encoding,
      maxBuffer: 64 * 1024 * 1024,
      ...(env !== undefined && { env }),
      ...(input === undefined
        ? { stdio: ['ignore', 'pipe', 'pipe'] }
        : { input, stdio: ['pipe', 'pipe', 'pipe'] }),
      ...(timeoutMs !== undefined && { timeout: timeoutMs }),
      ...(killSignal !== undefined && { killSignal }),
    })
  })
}

/** encoding 별 반환형을 git 실행기와 관측 래퍼가 공유한다. */
export function defineGitRunner(
  query: (args: readonly string[], options: GitRunOptions) => string | Buffer,
): RunGit {
  function run(args: readonly string[], options?: GitTextOptions): string
  function run(args: readonly string[], options: GitBufferOptions): Buffer
  function run(args: readonly string[], options: GitRunOptions): string | Buffer
  function run(args: readonly string[], options: GitRunOptions = {}): string | Buffer {
    return query(args, options)
  }
  return run
}

/** 이력 해석의 비상 상한. 커서 배치의 짧은 시간 예산과 별개다. */
export const GIT_HISTORY_TIMEOUT_MS = 600_000

/** 한 실행의 성공 질의만 공유한다. stdin·encoding 차이와 실패는 숨기지 않는다. */
export function memoizeGitRunner(runGit: RunGit): RunGit
export function memoizeGitRunner<Result extends string | Buffer>(
  runGit: (args: readonly string[], options: GitRunOptions) => Result,
): GitQuery<Result>
export function memoizeGitRunner<Result extends string | Buffer>(
  runGit: (args: readonly string[], options: GitRunOptions) => Result,
): GitQuery<Result> {
  const cache = new Map<string, Result>()
  function run(args: readonly string[], options: GitRunOptions = {}) {
    // encoding 생략은 utf8 문자열이고 null 은 Buffer 라서 같은 키로 묶으면 안 된다.
    const encoding = options.encoding === undefined ? 'utf8' : options.encoding
    const key = JSON.stringify([args, options.input ?? null, encoding])
    const cached = cache.get(key)
    if (cached !== undefined) return cached
    const value = runGit(args, options)
    cache.set(key, value)
    return value
  }
  return run
}

/** HEAD 의 파일 내용. HEAD 가 없거나(커밋 0건) HEAD 에 그 경로가 없으면 `undefined`. */
export function readHeadFile(runGit: RunGitText, relFilePath: string): string | undefined {
  return hasHead(runGit) && isInHead(runGit, relFilePath)
    ? readBlob(runGit, 'HEAD', relFilePath)
    : undefined
}

/**
 * 커밋이 하나라도 있는가. `-q --verify` 는 ref 가 없으면 출력 없이 exit 1 로 끝난다
 * (`git-rev-parse(1)` `--quiet`). 그 한 가지 실패만 "없음" 으로 읽는다.
 */
function hasHead(runGit: RunGitText) {
  try {
    runGit(['rev-parse', '-q', '--verify', 'HEAD'])
    return true
  } catch (error: unknown) {
    if (isGitFailure(error) && error.status === 1 && !error.stderr) return false
    throw error
  }
}

function isInHead(runGit: RunGitText, relFilePath: string) {
  return (
    runGit([...QUOTEPATH_OFF, 'ls-tree', '-z', 'HEAD', '--', `:(literal)${relFilePath}`]) !== ''
  )
}

/** HEAD 나 인덱스에 있는 경로인가 — blame 이 받는 경로다. */
function isTracked(runGit: RunGitText, relFilePath: string) {
  return isInHead(runGit, relFilePath)
    ? true
    : runGit([...QUOTEPATH_OFF, 'ls-files', '-z', '--', `:(literal)${relFilePath}`]) !== ''
}

function readBlob(runGit: RunGitText, rev: string, relFilePath: string | null) {
  return runGit(['cat-file', 'blob', `${rev}:${String(relFilePath)}`])
}

/**
 * `git blame --porcelain` 한 줄 출력 — 그 줄을 마지막으로 바꾼 커밋(`sha`)과 그때의 경로(`path`),
 * 바로 전 부모(`previous`, 없으면 null). 커밋 전 내용이면 `sha` 가 0 으로만 이뤄진다.
 *
 * 경로는 `core.quotepath=false` 여도 `"`·`\\`·제어문자가 들어 있으면 C 식으로 따옴표를 친다.
 */
function parseBlamePorcelain(porcelain: string, relFilePath: string) {
  const lines = porcelain.split('\n')
  const [firstLine = ''] = lines
  const [sha = ''] = firstLine.split(' ', 1)
  let filePath: string | undefined
  let previous: GitBlobReference | null = null
  for (const line of lines.slice(1)) {
    if (line.startsWith('\t')) break
    if (line.startsWith('filename ')) {
      filePath = unquoteGitPath(
        line.slice('filename '.length),
        `git blame --porcelain (${relFilePath})`,
      )
    }
    if (!line.startsWith('previous ')) continue
    const rest = line.slice('previous '.length)
    const space = rest.indexOf(' ')
    previous = {
      path: unquoteGitPath(rest.slice(space + 1), `git blame --porcelain (${relFilePath})`),
      sha: rest.slice(0, space),
    }
  }
  if (filePath === undefined) {
    throw new Error(
      `git blame --porcelain 출력에 filename 줄이 없습니다(${relFilePath}): ${firstLine.slice(0, 120)}`,
    )
  }
  return { path: filePath, previous, sha } satisfies GitBlameRecord
}

/** git `quote.c` 의 이름 있는 이스케이프 — 전부 단일 바이트다. */
const GIT_PATH_ESCAPES: Readonly<Record<string, number>> = {
  '"': 0x22,
  '\\': 0x5c,
  a: 0x07,
  b: 0x08,
  f: 0x0c,
  n: 0x0a,
  r: 0x0d,
  t: 0x09,
  v: 0x0b,
}

/** git 의 C 식 경로 따옴표를 푼다(`quote.c` `unquote_c_style`: `\\a` 류 이스케이프와 3자리 8진 바이트). */
function unquoteGitPath(text: string, command: string) {
  if (!text.startsWith('"')) return text
  const invalidPath = () =>
    new Error(`${command} 출력의 인용 경로를 해석할 수 없습니다: ${text.slice(0, 120)}`)
  if (text.length < 2 || !text.endsWith('"')) throw invalidPath()
  const bytes: number[] = []
  let index = 1
  while (index < text.length - 1) {
    const char = String.fromCodePoint(text.codePointAt(index) ?? NaN)
    if (char !== '\\') {
      bytes.push(...Buffer.from(char, 'utf8'))
      index += char.length
      continue
    }
    index = appendGitPathEscape(text, index, bytes, invalidPath) + 1
  }
  return Buffer.from(bytes).toString('utf8')
}

function appendGitPathEscape(
  text: string,
  index: number,
  bytes: number[],
  invalidPath: () => Error,
) {
  if (index + 1 >= text.length - 1) throw invalidPath()
  const next = text[index + 1]
  if (/[0-3]/u.test(String(next))) {
    const octal = text.slice(index + 1, index + 4)
    if (!/^[0-3][0-7]{2}$/u.test(octal)) throw invalidPath()
    bytes.push(Number.parseInt(octal, 8))
    return index + 3
  }
  const escaped = GIT_PATH_ESCAPES[String(next)]
  if (escaped === undefined) throw invalidPath()
  bytes.push(escaped)
  return index + 1
}

/**
 * git 이 준 strict ISO 8601 시각(`%aI`)의 UTC 표기를 `Z` 하나로 맞춘다.
 *
 * git 2.45 부터 이 형식은 UTC 를 `+00:00` 대신 `Z` 로 쓴다(github.com/git/git
 * `Documentation/RelNotes/2.45.0.adoc`: _"The output format for dates "iso-strict" has been tweaked
 * to show a time in the Zulu timezone with "Z" suffix, instead of "+00:00"."_). 이 값은 문서
 * created/updated 와 피드 ts 에 그대로 실리므로, 맞추지 않으면 같은 커밋이라도 빌드한 컴퓨터의 git
 * 버전에 따라 결과가 다른 글자가 된다. 최신 git 의 표기인 `Z` 로 맞추고, 다른 오프셋(`+09:00` 등)은
 * 커밋한 시간대 그대로 둔다.
 */
function normalizeUtcOffset(isoDate: string) {
  return isoDate.replace(/\+00:00$/u, 'Z')
}

/**
 * 이 커밋에서 문서가 **생겨났는가**.
 *
 * `A`(추가)뿐 아니라 `C`(copy)도 생성이다 — copy 는 원본이 **지금도 살아 있는 다른 문서**라는
 * 뜻이므로, 복사본은 그 순간 태어난 새 문서다. rename(`R`)만이 "같은 문서가 옮겨졌다"를 뜻한다.
 */
function isCreation(entry: Pick<GitFileHistoryEntry, 'status'>) {
  return entry.status === 'A' || entry.status === 'C'
}

/**
 * `config --get` 이 "값이 없다" 로 끝내는 실패인가 — exit 1 · stderr 없음이 그 계약이다.
 *
 * F-20: 예전엔 `tryGit` 이 **모든** 예외를 흡수했다. 그러면 고장난 git 러너의 실패가 "삭제된 적
 * 없음" 으로 둔갑해 피드 사유가 `deleted` → `unresolved` 로 뒤집히고 fail-closed 드랍이 된다
 * (AG4). 여기서 흡수 범위를 이 한 가지 알려진 양성 실패로만 좁힌다.
 */
function isBenignConfigMiss(args: readonly string[], error: unknown) {
  return args[0] === 'config' && isGitFailure(error) && error.status === 1 && !error.stderr
}

/**
 * **아직 커밋이 없는 리포**도 양성 실패다 — "삭제 이력이 없다" 가 참인 상태이지 고장이 아니다.
 *
 * 이 조건이 빠져 있었다(리뷰 실측): F-20 이 흡수 범위를 `config --get` 하나로 좁혔는데, 같은 phase 가
 * 얕은 티어를 없애면서(D-I) `collectDeletedDocEvents`·`collectEverDeletedDocPaths` 가 **서빙 경로에서도
 * 항상** 돌게 됐다. 예전엔 얕은 티어라 그 블록이 스킵돼 문제가 드러나지 않았고, `tryGit` 의 catch-all
 * 이 이 케이스를 우연히 덮고 있었다. 둘이 겹치면서 커밋 0건 vault 에서 `parseVault` 전체가 죽는다
 * (재현 확인). 형제 함수들(`collectGitLog:160`·`getFileHistory:247`·`revListFeedCandidates`)은 전부
 * 자체 try/catch 로 같은 패턴을 이미 막고 있었다 — 여기만 그 방어가 없었다.
 *
 * **범위는 여전히 좁다**: 고장난 러너·권한 오류·잘못된 인자는 그대로 던진다(F-20 의 취지 유지).
 */
export function isEmptyHistory(error: unknown): boolean {
  const failure = isGitFailure(error) ? error : undefined
  const message = typeof failure?.message === 'string' ? failure.message : ''
  const stderr = typeof failure?.stderr === 'string' ? failure.stderr : ''
  const text = `${message}\n${stderr}`
  return /does not have any commits yet|unknown revision|bad revision/iu.test(text)
}

/**
 * 알려진 양성 실패(`config --get` 값 없음)만 `''` 로 흡수한다 — 그 외는 rethrow(F-20).
 *
 * rethrow 시 `stderr` 를 메시지에 합친다 — `execFileSync` 실패의 `message` 는 종종 원인을 담지
 * 않고(`Command failed: …`) 실제 사유는 `stderr` 에 있다. 합치지 않으면 "고장났다" 는 알아도
 * "왜" 는 알 수 없다.
 */
function tryGit(runGit: RunGitText, args: readonly string[]) {
  try {
    return runGit(args)
  } catch (error: unknown) {
    if (isBenignConfigMiss(args, error) || isEmptyHistory(error)) return ''
    const message = error instanceof Error ? error.message : String(error)
    const stderr =
      isGitFailure(error) && typeof error.stderr === 'string' && error.stderr
        ? `\n${error.stderr}`
        : ''
    throw new Error(`${message}${stderr}`, { cause: error })
  }
}
