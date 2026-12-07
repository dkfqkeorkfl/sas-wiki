// 위키 본문 마크다운 검사기. 본문(머리말을 뗀 마크다운)을 CommonMark + GFM 으로 파싱해 제목·링크·남은
// 위키링크를 뽑고, 문서 한 개 안에서 끝나는 작성 규칙(본문 h1·빈 제목 id·중복 제목 id·위키링크 잔존)을
// 진단한다.
//
// - 순수 함수다. 파일 IO·Git·전역 상태가 없고 입력을 바꾸지 않으며 새 배열·객체를 돌려준다.
// - 진단과 추출의 줄은 파서 줄에 본문 시작 줄 오프셋을 더한 원문 줄이다.
// - 링크 목적지는 파서가 푼 값 그대로다(`<…>` 는 벗기고 이스케이프·엔티티는 풀지만 퍼센트 인코딩은 둔다).
//   디코딩과 해석은 링크 검사기의 몫이다.
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { toString } from 'mdast-util-to-string'
import { gfm } from 'micromark-extension-gfm'

import { slug } from '#scripts/lib/headingIds'

export type DocumentDiagnosticCode =
  | 'HEADING_H1'
  | 'HEADING_ID_EMPTY'
  | 'HEADING_ID_DUPLICATE'
  | 'WIKILINK_REMAINS'
  | 'LINK_DESTINATION_INVALID'
  | 'LINK_SCHEME_INVALID'
  | 'LINK_TARGET_MISSING'
  | 'LINK_ANCHOR_MISSING'

export interface DocumentDiagnostic {
  code: DocumentDiagnosticCode
  /** 원문 기준 1부터 시작하는 줄 */
  line: number
  /** 한국어 사유 */
  message: string
  /** 링크 진단일 때 작성한 목적지 */
  destination?: string
}

export interface MarkdownHeading {
  depth: number
  /** 제목 노드의 평문 */
  text: string
  /** 중복 접미사가 없는 기본 id. 지워지는 글자뿐인 제목은 빈 문자열이다. */
  id: string
  line: number
}

export interface MarkdownLink {
  kind: 'inline' | 'reference' | 'autolink' | 'image' | 'html'
  destination: string
  line: number
}

export interface MarkdownWikilink {
  line: number
  /** 대괄호를 포함한 원문 */
  raw: string
}

export interface ParsedDocumentMarkdown {
  headings: readonly MarkdownHeading[]
  links: readonly MarkdownLink[]
  wikilinks: readonly MarkdownWikilink[]
}

type MarkdownRoot = ReturnType<typeof fromMarkdown>
type MarkdownNode = MarkdownRoot['children'][number]

// 링크·id 를 만들 수 있는 HTML: a·img 태그나 href·src·id·name 속성. `<br>`·`</a>` 같은 태그는 제외한다.
const HTML_LINK_PATTERN = /<(?:a|img)[\s/>]|\s(?:href|src|id|name)\s*=/iu
const LINE_BREAK_PATTERN = /\r\n|\r|\n/gu
const BYTE_ORDER_MARK = '\u{FEFF}'

/** 노드와 그 줄·시작 offset. 위치가 없는 노드는 줄을 가장 가까운 위치 있는 조상에게서 빌리고 offset 은 비운다. */
interface LocatedNode {
  node: MarkdownNode
  line: number
  offset: number | undefined
}

/**
 * 노드를 문서 순서(앞서 나오는 노드 먼저)의 평평한 배열로 만든다. 파서는 GFM 맨 URL 변환이 엔티티로 쪼개진
 * 텍스트(`www&#46;…`)를 만나면 그 문단 안의 인라인 노드에서 위치를 지운다. 위치 없는 노드는 위치를 가진 가장
 * 가까운 조상(강조 같은 인라인 노드가 있으면 그것, 없으면 문단)의 시작 줄에 보고한다. 알 수 있는 가장 가까운
 * 실제 위치라서 여러 줄 문단에서는 실제 줄보다 앞설 수 있다. 문서 첫 줄은 최상위 노드에 위치가 없을 때의
 * 최후 값이다.
 */
function collectNodes(root: MarkdownRoot): LocatedNode[] {
  const located: LocatedNode[] = []
  const visit = (node: MarkdownNode, inheritedLine: number): void => {
    const start = node.position?.start
    const line = start?.line ?? inheritedLine
    located.push({ node, line, offset: start?.offset })
    if (!('children' in node)) return
    for (const child of node.children) visit(child, line)
  }
  for (const child of root.children) visit(child, 1)
  return located
}

/** 같은 라벨의 정의가 여럿이면 CommonMark 처럼 먼저 나온 정의를 쓴다. */
function collectDefinitions(located: readonly LocatedNode[]): Map<string, string> {
  const definitions = new Map<string, string>()
  for (const { node } of located) {
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url)
    }
  }
  return definitions
}

function collectHeadings(
  located: readonly LocatedNode[],
  bodyLineOffset: number,
): MarkdownHeading[] {
  const headings: MarkdownHeading[] = []
  for (const { node, line } of located) {
    if (node.type !== 'heading') continue
    const text = toString(node)
    headings.push({ depth: node.depth, text, id: slug(text), line: line + bodyLineOffset })
  }
  return headings
}

/**
 * 인라인 링크는 `[` 로 시작하고, 맨 URL·`<…>`·이메일 자동 링크는 같은 노드지만 `[` 로 시작하지 않는다.
 * 위치 없는 링크는 파서의 맨 URL 변환이 만든 것이라 자동 링크다.
 */
function linkKind(offset: number | undefined, body: string): 'inline' | 'autolink' {
  return offset !== undefined && body.charAt(offset) === '[' ? 'inline' : 'autolink'
}

function toLink(
  { node, line: nodeLine, offset }: LocatedNode,
  body: string,
  definitions: ReadonlyMap<string, string>,
  bodyLineOffset: number,
): MarkdownLink | null {
  const line = nodeLine + bodyLineOffset
  switch (node.type) {
    case 'link': {
      return { kind: linkKind(offset, body), destination: node.url, line }
    }
    case 'image': {
      return { kind: 'image', destination: node.url, line }
    }
    case 'linkReference':
    case 'imageReference': {
      // 정의가 없는 참조는 링크로 렌더되지 않는다.
      const destination = definitions.get(node.identifier)
      if (destination === undefined) return null
      return { kind: node.type === 'linkReference' ? 'reference' : 'image', destination, line }
    }
    case 'html': {
      // 목적지는 파서가 준 원문 태그 문자열이다.
      return HTML_LINK_PATTERN.test(node.value)
        ? { kind: 'html', destination: node.value, line }
        : null
    }
    default: {
      return null
    }
  }
}

function collectLinks(
  located: readonly LocatedNode[],
  body: string,
  bodyLineOffset: number,
): MarkdownLink[] {
  const definitions = collectDefinitions(located)
  const links: MarkdownLink[] = []
  for (const entry of located) {
    const link = toLink(entry, body, definitions, bodyLineOffset)
    if (link !== null) links.push(link)
  }
  return links
}

/** 개행(\r·\n)만 남기고 모든 UTF-16 코드 단위를 공백 하나로 바꾼다. 유니코드 모드 치환은 쓰지 않는다. */
function blankOut(text: string): string {
  let blanked = ''
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index)
    blanked += char === '\r' || char === '\n' ? char : ' '
  }
  return blanked
}

/**
 * 코드 노드의 원문 범위를 가린 사본. 길이(UTF-16)와 줄 구조가 원문과 같아 위치 탐지에만 쓰고, 값은 원문에서
 * 가져온다. 코드 노드는 서로 겹치지 않고 문서 순서로 나온다.
 */
function maskCode(body: string, located: readonly LocatedNode[]): string {
  const pieces: string[] = []
  let cursor = 0
  for (const { node, offset } of located) {
    if (node.type !== 'code' && node.type !== 'inlineCode') continue
    const end = node.position?.end.offset
    if (offset === undefined || end === undefined || offset < cursor) continue
    pieces.push(body.slice(cursor, offset), blankOut(body.slice(offset, end)))
    cursor = end
  }
  pieces.push(body.slice(cursor))
  return pieces.join('')
}

/** 위치 바로 앞의 연속 백슬래시가 홀수 개면 이스케이프다. */
function isEscaped(line: string, index: number): boolean {
  let backslashes = 0
  while (index > backslashes && line.charAt(index - backslashes - 1) === '\\') backslashes += 1
  return backslashes % 2 === 1
}

/**
 * 한 줄에서 위키링크 `[[…]]` 의 원문을 차례로 찾는다. 탐지는 코드를 가린 줄에서 하고 raw 는 같은 범위의 원문
 * 줄에서 자른다. 여는 `[[` 마다 이스케이프를 판정하고(이스케이프면 한 글자만 건너뛰어 다음 후보를 찾는다)
 * 닫는 `]]` 가 더 없으면 바로 끝내, 줄 길이에 선형이다.
 */
function scanWikilinks(masked: string, original: string): string[] {
  const raws: string[] = []
  let from = 0
  for (;;) {
    const open = masked.indexOf('[[', from)
    if (open === -1) break
    from = open + 1
    if (isEscaped(masked, open)) continue
    // 내용은 한 글자 이상이다.
    const close = masked.indexOf(']]', open + 2)
    if (close === -1) break
    if (close === open + 2) continue
    raws.push(original.slice(open, close + 2))
    from = close + 2
  }
  return raws
}

/** 줄 경계를 가리키는 [시작, 끝) 범위 목록. 같은 길이의 두 문자열에 같은 경계를 적용하려고 쓴다. */
function lineRanges(text: string): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = []
  let start = 0
  for (const match of text.matchAll(LINE_BREAK_PATTERN)) {
    ranges.push({ start, end: match.index })
    start = match.index + match[0].length
  }
  ranges.push({ start, end: text.length })
  return ranges
}

/**
 * 위키링크는 AST 가 아니라 원문 줄에서 찾는다. 텍스트 노드의 값은 이스케이프를 잃고, 표에서는 raw 파이프가
 * 위키링크를 두 셀로 끊기 때문이다. 가림 사본과 원문은 길이가 같아 같은 줄 범위로 함께 자른다.
 */
function collectWikilinks(
  body: string,
  located: readonly LocatedNode[],
  bodyLineOffset: number,
): MarkdownWikilink[] {
  const masked = maskCode(body, located)
  const wikilinks: MarkdownWikilink[] = []
  for (const [index, { start, end }] of lineRanges(body).entries()) {
    const line = index + 1 + bodyLineOffset
    const raws = scanWikilinks(masked.slice(start, end), body.slice(start, end))
    for (const raw of raws) wikilinks.push({ line, raw })
  }
  return wikilinks
}

/** 본문을 파싱해 제목·링크·남은 위키링크를 문서 순서로 낸다. 줄은 `bodyLineOffset` 을 더한 원문 줄이다. */
export function parseDocumentMarkdown(source: string, bodyLineOffset = 0): ParsedDocumentMarkdown {
  // 파서는 원문의 선두 BOM 하나를 스스로 건너뛰고 그 뒤부터 offset 을 센다(둘째 BOM 부터는 본문 글자다).
  // 그래서 파서에는 원문을 그대로 넘기고, offset 으로 읽는 쪽에는 같은 BOM 하나만 뗀 문자열을 준다.
  const body = source.startsWith(BYTE_ORDER_MARK) ? source.slice(1) : source
  const root = fromMarkdown(source, {
    extensions: [gfm({ singleTilde: false })],
    mdastExtensions: [gfmFromMarkdown()],
  })
  const located = collectNodes(root)
  return {
    headings: collectHeadings(located, bodyLineOffset),
    links: collectLinks(located, body, bodyLineOffset),
    wikilinks: collectWikilinks(body, located, bodyLineOffset),
  }
}

/** 제목 하나만 보고 가리는 규칙(본문 h1·빈 id)의 진단. 해당하지 않으면 `null` 이다. */
function inspectHeadingForm({ depth, id, line }: MarkdownHeading): DocumentDiagnostic | null {
  if (depth === 1) {
    return {
      code: 'HEADING_H1',
      line,
      message: '본문에 h1 제목을 쓸 수 없다. 문서 제목은 파일명이 맡으므로 h2 이하를 쓴다',
    }
  }
  if (id === '') {
    return {
      code: 'HEADING_ID_EMPTY',
      line,
      message: '제목에서 만든 id 가 비어 있다. 링크 대상이 될 수 있게 글자를 더한다',
    }
  }
  return null
}

function inspectHeadings(headings: readonly MarkdownHeading[]): DocumentDiagnostic[] {
  const diagnostics: DocumentDiagnostic[] = []
  const firstLineById = new Map<string, number>()
  // 입력 순서와 무관하게 먼저 나온 제목을 첫 제목으로 삼는다.
  const ordered = headings.toSorted((a, b) => a.line - b.line)
  for (const heading of ordered) {
    const formDiagnostic = inspectHeadingForm(heading)
    if (formDiagnostic !== null) {
      diagnostics.push(formDiagnostic)
      continue
    }
    const firstLine = firstLineById.get(heading.id)
    if (firstLine === undefined) {
      firstLineById.set(heading.id, heading.line)
      continue
    }
    diagnostics.push({
      code: 'HEADING_ID_DUPLICATE',
      line: heading.line,
      message: `제목 id "${heading.id}" 가 ${String(firstLine)}줄의 제목과 같다. 제목 글자를 다르게 쓴다`,
    })
  }
  return diagnostics
}

/** 문서 한 개 안에서 끝나는 작성 규칙을 판정한다. 진단은 줄 순서이고 입력은 바뀌지 않는다. */
export function inspectDocumentMarkdown(parsed: ParsedDocumentMarkdown): DocumentDiagnostic[] {
  const wikilinkDiagnostics = parsed.wikilinks.map(({ line, raw }): DocumentDiagnostic => ({
    code: 'WIKILINK_REMAINS',
    line,
    message: `위키링크 ${raw} 를 쓸 수 없다. 표준 마크다운 링크로 쓴다`,
  }))
  return [...inspectHeadings(parsed.headings), ...wikilinkDiagnostics].toSorted(
    (a, b) => a.line - b.line,
  )
}
