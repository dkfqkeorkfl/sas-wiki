// 위키 본문 링크 검사기. 한 문서의 파싱 결과(제목·링크)와 가시 문서 색인을 받아 링크마다 목적지를 해석하고
// 작성 오류를 진단한다.
//
// - 순수 함수다. 파일 IO·Git·전역 상태가 없고 입력을 바꾸지 않으며 새 배열·객체를 돌려준다.
// - 색인에 어떤 문서를 넣을지(dev 는 draft 포함, prod 는 draft 제외)는 호출자가 정한다. 검사기는 받은 색인만 본다.
// - 링크 하나당 진단은 최대 한 건이다. 처음 어긴 규칙만 보고한다.
// - 판정 순서: 이미지·HTML → 빈 목적지 → 외부(스킴·`//host`) → 루트 기준 경로·내부 쿼리·빈 fragment →
//   fragment 디코딩 → 경로 해석 → 대상 문서 존재 → fragment 존재.
// - 경로는 `/` 세그먼트마다 퍼센트 디코딩을 한 번만 하고, 현재 문서 디렉터리 기준으로 정규화한 뒤 색인과
//   정확히 대조한다(파일명 검색·확장자 추론·대소문자·유니코드 정규화 없음).
// - fragment 는 한 번만 디코딩해 대상 문서의 제목 id 와 정확히 비교한다. 다시 슬러그화하지 않는다.
import nodePath from 'node:path'

import type {
  DocumentDiagnostic,
  DocumentDiagnosticCode,
  MarkdownLink,
  ParsedDocumentMarkdown,
} from './documentMarkdown.ts'

export interface LinkTargetDocument {
  /** wiki/ 기준 POSIX 경로. 확장자 `.md` 를 포함한다. */
  path: string
  status: 'active' | 'disable'
  /** 본문 h2~h6의 비어 있지 않은 기본 id. */
  headingIds: ReadonlySet<string>
}

interface ParsedLinkDocument extends LinkTargetDocument {
  parsed: ParsedDocumentMarkdown
}

export type LinkIndex = ReadonlyMap<string, LinkTargetDocument>

type LinkViolationCode = Extract<
  DocumentDiagnosticCode,
  'LINK_DESTINATION_INVALID' | 'LINK_SCHEME_INVALID' | 'LINK_TARGET_MISSING' | 'LINK_ANCHOR_MISSING'
>

interface Violation {
  code: LinkViolationCode
  message: string
}

/** 단계 결과. `{ value }` 는 성공이고 다음 단계로 넘길 값이며, `{ violation }` 은 규칙 위반이다. */
type Step<T> = { violation: Violation } | { value: T }

interface LinkContext {
  /** 검사 중인 문서 자신. 색인에 없어도 같은 문서 fragment 를 판정할 수 있다. */
  ownDocument: LinkTargetDocument
  index: LinkIndex
}

interface SplitDestination {
  path: string
  /** 디코딩 전 fragment. `#` 가 없으면 `undefined` 다. */
  fragment: string | undefined
}

const SCHEME_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:/u
const HTTP_SCHEME_PATTERN = /^https?:/iu
const HTTP_AUTHORITY_PATTERN = /^https?:\/\/[^\s/\\?#]/iu
const PATH_SEPARATOR_PATTERN = /[/\\]/u
const OUTSIDE_WIKI_PATTERN = /^\.\.(?:\/|$)/u
const MIN_TARGET_HEADING_DEPTH = 2

/** 위반을 만드는 유일한 곳이다. 코드를 생략하면 목적지 작성 오류다. */
function violationOf(
  message: string,
  code: LinkViolationCode = 'LINK_DESTINATION_INVALID',
): Violation {
  return { code, message }
}

function fail(message: string, code?: LinkViolationCode): { violation: Violation } {
  return { violation: violationOf(message, code) }
}

/** 한 번만 디코딩한다. 이중 디코딩과 `+` → 공백 변환은 하지 않는다. */
function decodeOnce(text: string, failureMessage: string): Step<string> {
  try {
    return { value: decodeURIComponent(text) }
  } catch {
    return fail(failureMessage)
  }
}

/** 스킴이 있거나 스킴 없는 `//host` 이면 외부 링크로 본다. 이 판정이 `?`·`#` 분리와 루트 기준 판정보다 먼저다. */
function isExternal(destination: string): boolean {
  return SCHEME_PATTERN.test(destination) || destination.startsWith('//')
}

/** http·https URL 은 `://` 뒤에 호스트(사용자 정보·포트 허용)가 있고 URL 로 해석돼야 한다. */
function inspectExternal(destination: string): Violation | null {
  if (!HTTP_SCHEME_PATTERN.test(destination)) {
    return violationOf(
      '외부 링크는 호스트가 있는 http·https 만 쓸 수 있다(다른 스킴과 //host 는 허용하지 않는다)',
      'LINK_SCHEME_INVALID',
    )
  }
  return HTTP_AUTHORITY_PATTERN.test(destination) && URL.canParse(destination)
    ? null
    : violationOf('유효한 http·https URL 로 해석할 수 없다')
}

/** 첫 리터럴 `#` 에서 경로와 fragment 로 나눈다. 루트 기준 경로·내부 쿼리·빈 fragment 는 작성 오류다. */
function splitDestination(destination: string): Step<SplitDestination> {
  if (destination.startsWith('/')) {
    return fail('루트 기준 경로(/ 로 시작)는 쓸 수 없다. 현재 문서 기준 상대경로를 쓴다')
  }
  const hashIndex = destination.indexOf('#')
  const path = hashIndex === -1 ? destination : destination.slice(0, hashIndex)
  if (path.includes('?')) {
    return fail('내부 링크에 쿼리(?)를 쓸 수 없다')
  }
  const fragment = hashIndex === -1 ? undefined : destination.slice(hashIndex + 1)
  return fragment === '' ? fail('# 뒤의 fragment 가 비어 있다') : { value: { path, fragment } }
}

function decodeFragment(fragment: string | undefined): Step<string | undefined> {
  return fragment === undefined
    ? { value: undefined }
    : decodeOnce(fragment, 'fragment 의 퍼센트 인코딩을 디코딩할 수 없다')
}

/** 경로를 세그먼트마다 한 번 디코딩하고 현재 문서 디렉터리 기준으로 정규화한다. 위키 밖은 거부한다. */
function resolvePath(rawPath: string, currentPath: string): Step<string> {
  const decoded: string[] = []
  for (const segment of rawPath.split('/')) {
    if (segment === '') {
      return fail('경로에 빈 세그먼트(// 또는 끝의 /)를 쓸 수 없다')
    }
    const step = decodeOnce(segment, '경로의 퍼센트 인코딩을 디코딩할 수 없다')
    if ('violation' in step) return step
    if (PATH_SEPARATOR_PATTERN.test(step.value)) {
      return fail(
        '경로 세그먼트에 구분자(/·\\)를 쓸 수 없다. 리터럴 \\ 와 %2F·%5C 로 디코딩되는 구분자도 허용하지 않는다',
      )
    }
    decoded.push(step.value)
  }
  const normalized = nodePath.posix.join(nodePath.posix.dirname(currentPath), decoded.join('/'))
  return OUTSIDE_WIKI_PATTERN.test(normalized)
    ? fail('경로가 위키 밖으로 나간다')
    : { value: normalized }
}

/** 경로가 없으면 검사 중인 문서이고, 있으면 정규화한 경로를 색인에서 정확히 찾는다. */
function findTarget(rawPath: string, context: LinkContext): Step<LinkTargetDocument> {
  if (rawPath === '') return { value: context.ownDocument }
  const resolved = resolvePath(rawPath, context.ownDocument.path)
  if ('violation' in resolved) return resolved
  const target = context.index.get(resolved.value)
  return target === undefined
    ? fail(
        `대상 문서 ${resolved.value} 가 색인에 없다(없거나 이 환경에서 보이지 않는다)`,
        'LINK_TARGET_MISSING',
      )
    : { value: target }
}

function inspectAnchor(target: LinkTargetDocument, fragment: string | undefined): Violation | null {
  if (fragment === undefined) return null
  if (target.status === 'disable') {
    return violationOf(
      `비활성 문서 ${target.path} 는 제목 앵커의 대상이 될 수 없다`,
      'LINK_ANCHOR_MISSING',
    )
  }
  if (target.headingIds.has(fragment)) return null
  return violationOf(
    `대상 문서 ${target.path} 에 제목 id "${fragment}" 가 없다(id 는 대소문자까지 정확히 비교한다)`,
    'LINK_ANCHOR_MISSING',
  )
}

function inspectInternal(destination: string, context: LinkContext): Violation | null {
  const split = splitDestination(destination)
  if ('violation' in split) return split.violation
  const fragment = decodeFragment(split.value.fragment)
  if ('violation' in fragment) return fragment.violation
  const target = findTarget(split.value.path, context)
  return 'violation' in target ? target.violation : inspectAnchor(target.value, fragment.value)
}

function inspectUnparsedLink(destination: string): Violation | null {
  if (isExternal(destination)) return null
  const hash = destination.indexOf('#')
  const [path = ''] = destination.split(/[?#]/u, 1)
  const advice: string[] = []
  if (/\s/u.test(path)) advice.push('경로의 공백을 %20으로 인코딩하거나 목적지를 꺾쇠로 감싼다')
  const beforeFragment = hash === -1 ? destination : destination.slice(0, hash)
  if (beforeFragment.includes('?')) advice.push('내부 링크에 쿼리 문자열을 쓸 수 없다')
  if (hash !== -1 && /\s/u.test(destination.slice(hash + 1))) {
    advice.push('fragment에는 대상 제목의 실제 id(github-slugger 규칙)를 쓴다')
  }
  return violationOf(advice.join('. '))
}

function inspectLink(link: MarkdownLink, context: LinkContext): Violation | null {
  const { kind, destination } = link
  if (kind === 'unparsed') {
    return inspectUnparsedLink(link.decodedDestination)
  }
  if (kind === 'executableHtml') {
    return violationOf('실행 가능한 HTML은 쓸 수 없다')
  }
  if (kind === 'image' || kind === 'html') {
    return violationOf('이미지·HTML 링크·수동 id 는 쓸 수 없다. 표준 마크다운 링크를 쓴다')
  }
  if (destination === '') return violationOf('링크 목적지가 비어 있다')
  if (isExternal(destination)) return inspectExternal(destination)
  return inspectInternal(destination, context)
}

/** 가시 문서 색인과 같은 문서 fragment 판정에서 쓸 제목 id 를 함께 준비한다. */
export function prepareLinkDocument({
  path,
  status,
  parsed,
}: Omit<ParsedLinkDocument, 'headingIds'>): ParsedLinkDocument {
  const headingIds = new Set(
    parsed.headings
      .filter(
        ({ depth, id, inFootnote }) =>
          !inFootnote && depth >= MIN_TARGET_HEADING_DEPTH && id !== '',
      )
      .map(({ id }) => id),
  )
  return { path, status, headingIds, parsed }
}

/** 문서 목록을 경로로 찾는 색인으로 만든다. 같은 경로가 여럿이면 뒤의 문서가 앞의 문서를 대신한다. */
export function buildLinkIndex(docs: readonly LinkTargetDocument[]): LinkIndex {
  return new Map(docs.map((doc) => [doc.path, doc]))
}

/** 문서의 링크를 모두 판정한다. 진단은 줄 순서(같은 줄은 작성 순서)이고 입력은 바뀌지 않는다. */
export function inspectDocumentLinks(
  document: ParsedLinkDocument,
  index: LinkIndex,
): DocumentDiagnostic[] {
  const context: LinkContext = { ownDocument: document, index }
  const diagnostics: DocumentDiagnostic[] = []
  for (const link of document.parsed.links) {
    const violation = inspectLink(link, context)
    if (violation === null) continue
    diagnostics.push({ ...violation, line: link.line, destination: link.destination })
  }
  return diagnostics.toSorted((a, b) => a.line - b.line)
}
