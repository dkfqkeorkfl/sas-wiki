// 위키 본문 마크다운 검사기. 본문(머리말을 뗀 마크다운)을 CommonMark + GFM 으로 파싱해 제목·링크·남은
// 위키링크를 뽑고, 문서 한 개 안에서 끝나는 작성 규칙(본문 h1·빈 제목 id·중복 제목 id·위키링크 잔존)을
// 진단한다.
//
// - 순수 함수다. 파일 IO·Git·전역 상태가 없고 입력을 바꾸지 않으며 새 배열·객체를 돌려준다.
// - 진단과 추출의 줄은 파서 줄에 본문 시작 줄 오프셋을 더한 원문 줄이다.
// - 파싱된 링크 목적지는 파서가 푼 값 그대로다. 공백으로 파싱되지 않은 목적지는 원문을 담는다.
//   퍼센트 디코딩과 해석은 링크 검사기의 몫이다.
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { toString } from 'mdast-util-to-string'
import { gfm } from 'micromark-extension-gfm'

import { slug } from '#scripts/lib/headingIds'
import { scanHtml } from './documentHtml.ts'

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
  /** 각주 정의 안의 제목은 제목 규칙을 검사하되 본문 앵커로 삼지 않는다. */
  inFootnote?: true
}

export type MarkdownLink = {
  destination: string
  line: number
} & (
  | { kind: 'inline' | 'reference' | 'autolink' | 'image' | 'html' | 'executableHtml' }
  | { kind: 'unparsed'; decodedDestination: string }
)

interface MarkdownWikilink {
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

const LINE_BREAK_PATTERN = /\r\n|\r|\n/gu
const LINK_TITLE_OPEN = new Map([
  ['"', '"'],
  ["'", "'"],
  [')', '('],
])
const BYTE_ORDER_MARK = '\u{FEFF}'

/** 노드와 그 줄·시작 offset. 위치가 없는 노드는 줄을 가장 가까운 위치 있는 조상에게서 빌리고 offset 은 비운다. */
interface LocatedNode {
  node: MarkdownNode
  line: number
  offset: number | undefined
  inFootnote: boolean
}

interface SourceRange {
  start: number
  end: number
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
  const visit = (node: MarkdownNode, inheritedLine: number, inFootnote: boolean): void => {
    const start = node.position?.start
    const line = start?.line ?? inheritedLine
    const insideFootnote = inFootnote || node.type === 'footnoteDefinition'
    located.push({ node, line, offset: start?.offset, inFootnote: insideFootnote })
    if (!('children' in node)) return
    for (const child of node.children) visit(child, line, insideFootnote)
  }
  for (const child of root.children) visit(child, 1, false)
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
  for (const { node, line, inFootnote } of located) {
    if (node.type !== 'heading') continue
    const text = toString(node, { includeHtml: false })
    headings.push({
      depth: node.depth,
      text,
      id: slug(text),
      line: line + bodyLineOffset,
      ...(inFootnote && { inFootnote: true }),
    })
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

function* htmlLinks(html: string, firstLine: number): Generator<MarkdownLink, void> {
  const violations = scanHtml(html)
  let line = firstLine
  let cursor = 0
  for (const { kind, start, end } of violations) {
    line += html.slice(cursor, start).match(LINE_BREAK_PATTERN)?.length ?? 0
    cursor = start
    yield { kind, destination: html.slice(start, end), line }
  }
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
    default: {
      return null
    }
  }
}

function collectLinks(
  located: readonly LocatedNode[],
  body: string,
  codeMasked: string,
  bodyLineOffset: number,
): MarkdownLink[] {
  const definitions = collectDefinitions(located)
  const links: MarkdownLink[] = []
  const { masked, consumed } = maskParsedLinks(codeMasked, located)
  const unparsed = scanUnparsedLinks(
    body,
    masked,
    located,
    bodyLineOffset,
    parsedLabelOverlap(consumed),
  )
  let candidate = unparsed.next()
  for (const entry of located) {
    while (!candidate.done && entry.offset !== undefined && candidate.value.offset < entry.offset) {
      links.push(candidate.value.link)
      candidate = unparsed.next()
    }
    if (entry.node.type === 'html') {
      const linksInHtml = htmlLinks(entry.node.value, entry.line + bodyLineOffset)
      for (const link of linksInHtml) links.push(link)
      continue
    }
    const link = toLink(entry, body, definitions, bodyLineOffset)
    if (link !== null) links.push(link)
  }
  while (!candidate.done) {
    links.push(candidate.value.link)
    candidate = unparsed.next()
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
 * 지정한 노드의 원문 범위를 가린 사본. 길이(UTF-16)와 줄 구조가 같아 값은 원문에서 가져올 수 있다.
 */
function maskNodes(
  body: string,
  located: readonly LocatedNode[],
  shouldMask: (entry: LocatedNode) => boolean,
): string {
  const pieces: string[] = []
  let cursor = 0
  for (const entry of located) {
    if (!shouldMask(entry)) continue
    const { node, offset } = entry
    const end = node.position?.end.offset
    if (offset === undefined || end === undefined || offset < cursor) continue
    pieces.push(body.slice(cursor, offset), blankOut(body.slice(offset, end)))
    cursor = end
  }
  pieces.push(body.slice(cursor))
  return pieces.join('')
}

function maskParsedLinks(body: string, located: readonly LocatedNode[]) {
  const consumed: SourceRange[] = []
  const masked = maskNodes(body, located, ({ node, offset }) => {
    if (['link', 'linkReference', 'footnoteReference'].includes(node.type)) {
      const end = node.position?.end.offset
      if (offset !== undefined && end !== undefined) consumed.push({ start: offset, end })
    }
    // 맨 URL은 파싱되지 않은 링크의 목적지에 남아 있을 수 있다. 스킴을 판정할 때 원문이 필요하다.
    return node.type === 'link'
      ? linkKind(offset, body) === 'inline'
      : ['image', 'linkReference', 'imageReference', 'definition', 'html'].includes(node.type)
  })
  return { masked, consumed }
}

/** 후보의 닫는 대괄호 순서로 파서가 소비한 범위를 함께 진행한다. */
function parsedLabelOverlap(consumed: readonly SourceRange[]) {
  const ranges = consumed.values()
  let range = ranges.next()
  let consumedEnd = 0
  return (start: number, end: number): boolean => {
    while (!range.done && range.value.start < end) {
      consumedEnd = Math.max(consumedEnd, range.value.end)
      range = ranges.next()
    }
    return start < consumedEnd
  }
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

/** 따옴표 제목 안의 괄호는 목적지를 닫지 않는다. 제목의 문법 확인은 파서가 맡는다. */
function quotedTitleEnds(block: string): Map<number, number> {
  const ends = new Map<number, number>()
  const previous = new Map<string, number>()
  for (const { 0: quote, index } of block.matchAll(/["']/gu)) {
    if (isEscaped(block, index)) continue
    const start = previous.get(quote)
    previous.set(quote, index)
    if (start === undefined || !/\s/u.test(block.charAt(start - 1))) continue
    let after = index + 1
    while (/\s/u.test(block.charAt(after))) after += 1
    if (block.charAt(after) === ')') ends.set(start, after)
  }
  return ends
}

interface OpenParenthesis {
  offset: number
  fallback?: number
}

/** 닫는 괄호를 한 번만 찾는다. 닫히지 않은 후보가 연달아 나와도 같은 목적지를 다시 훑지 않는다. */
function closingParentheses(block: string): Map<number, number> {
  const closes = new Map<number, number>()
  const opens: OpenParenthesis[] = []
  const titleEnds = quotedTitleEnds(block)
  let titleEnd = 0
  for (const { 0: character, index } of block.matchAll(/[()"']/gu)) {
    if (index < titleEnd || isEscaped(block, index)) continue
    if (character === '(') {
      opens.push({ offset: index })
      continue
    }
    if (character === ')') {
      recordClose(block, opens, closes, index)
      continue
    }
    const open = opens.at(-1)
    if (open !== undefined && block.charAt(open.offset - 1) === ']') {
      titleEnd = titleEnds.get(index) ?? titleEnd
    }
  }
  recordFallbackCloses(block, opens.toReversed(), closes)
  return closes
}

function recordClose(
  block: string,
  opens: OpenParenthesis[],
  closes: Map<number, number>,
  index: number,
) {
  const open = opens.pop()
  if (open === undefined) return
  closes.set(open.offset, index)
  const parent = opens.at(-1)
  if (parent !== undefined && block.charAt(open.offset - 1) !== ']') {
    parent.fallback = index
  }
}

/** 파일명에 여는 괄호가 남을 때 마지막으로 닫힌 짝을 쓴다. 다음 링크 후보의 괄호는 빌리지 않는다. */
function recordFallbackCloses(
  block: string,
  reversedOpens: readonly OpenParenthesis[],
  closes: Map<number, number>,
) {
  let fallbackClose: number | undefined
  for (const { offset, fallback } of reversedOpens) {
    fallbackClose ??= fallback
    if (block.charAt(offset - 1) !== ']') continue
    if (fallbackClose !== undefined) closes.set(offset, fallbackClose)
    fallbackClose = undefined
  }
}

function trailingTitleStart(raw: string): number {
  const last = raw.length - 1
  const open = LINK_TITLE_OPEN.get(raw.charAt(last))
  if (open === undefined || isEscaped(raw, last)) return raw.length
  for (let index = last - 1; index > 0; index -= 1) {
    if (raw.charAt(index) !== open || isEscaped(raw, index)) continue
    return /\s/u.test(raw.charAt(index - 1)) ? index : raw.length
  }
  return raw.length
}

function unparsedLink(raw: string, line: number): MarkdownLink | undefined {
  const titleStart = trailingTitleStart(raw)
  const destination = raw.slice(0, titleStart).trim()
  if (!/\s/u.test(destination) || destination.startsWith('<')) return undefined
  // 꺾쇠만 보완한 링크로 제목의 문법을 확인하고, 엔티티·이스케이프 해석은 파서에 맡긴다.
  const title = titleStart === raw.length ? '' : ` ${raw.slice(titleStart)}`
  const probe = `[x](<${destination.replaceAll(LINE_BREAK_PATTERN, ' ')}>${title})`
  const [paragraph] = fromMarkdown(probe).children
  if (paragraph?.type !== 'paragraph') return undefined
  const [link] = paragraph.children
  if (paragraph.children.length !== 1 || link?.type !== 'link') return undefined
  const path = link.url.split(/[?#]/u, 1)[0]
  return link.url.startsWith('#') || path?.endsWith('.md')
    ? { kind: 'unparsed', destination, decodedDestination: link.url, line }
    : undefined
}

function* locatedBrackets(masked: string, firstLine: number) {
  let line = firstLine
  for (const { 0: token, index } of masked.matchAll(/\r\n|[\r\n[\]]/gu)) {
    if (token === '\n' || token.startsWith('\r')) {
      line += 1
      continue
    }
    if (!isEscaped(masked, index)) yield { token, index, line }
  }
}

function isImageLabel(masked: string, start: number): boolean {
  return masked.charAt(start - 1) === '!' && !isEscaped(masked, start - 1)
}

function* scanBlockLinks(
  original: string,
  masked: string,
  firstLine: number,
  overlapsParsedLabel: (start: number, end: number) => boolean,
) {
  if (!masked.includes('](')) return
  const closes = closingParentheses(masked)
  const labels: { index: number; line: number }[] = []
  let destinationEnd = 0
  for (const { token, index, line } of locatedBrackets(masked, firstLine)) {
    if (index < destinationEnd) continue
    if (token === '[') {
      labels.push({ index, line })
      continue
    }
    const label = labels.pop()
    const close = closes.get(index + 1)
    if (label === undefined || close === undefined || isImageLabel(masked, label.index)) continue
    destinationEnd = close + 1
    if (overlapsParsedLabel(label.index, index + 1)) continue
    const raw = original.slice(index + 2, close)
    if (raw !== masked.slice(index + 2, close)) continue
    const link = unparsedLink(raw.trim(), label.line)
    if (link !== undefined) yield { link, offset: label.index }
  }
}

function* scanUnparsedLinks(
  body: string,
  masked: string,
  located: readonly LocatedNode[],
  bodyLineOffset: number,
  overlapsParsedLabel: (start: number, end: number) => boolean,
): Generator<{ link: MarkdownLink; offset: number }, void> {
  for (const { node, line, offset } of located) {
    if (node.type !== 'paragraph' && node.type !== 'heading' && node.type !== 'tableCell') continue
    const end = node.position?.end.offset
    if (offset === undefined || end === undefined) continue
    const candidates = scanBlockLinks(
      body.slice(offset, end),
      masked.slice(offset, end),
      line + bodyLineOffset,
      (start, end) => overlapsParsedLabel(offset + start, offset + end),
    )
    for (const candidate of candidates) {
      yield { link: candidate.link, offset: offset + candidate.offset }
    }
  }
}

/**
 * 위키링크는 AST 가 아니라 원문 줄에서 찾는다. 텍스트 노드의 값은 이스케이프를 잃고, 표에서는 raw 파이프가
 * 위키링크를 두 셀로 끊기 때문이다. 가림 사본과 원문은 길이가 같아 같은 줄 범위로 함께 자른다.
 */
function collectWikilinks(
  body: string,
  masked: string,
  bodyLineOffset: number,
): MarkdownWikilink[] {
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
  const codeMasked = maskNodes(
    body,
    located,
    ({ node }) => node.type === 'code' || node.type === 'inlineCode',
  )
  return {
    headings: collectHeadings(located, bodyLineOffset),
    links: collectLinks(located, body, codeMasked, bodyLineOffset),
    wikilinks: collectWikilinks(body, codeMasked, bodyLineOffset),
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
