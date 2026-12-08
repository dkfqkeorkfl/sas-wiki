import { getFileCommitDates } from './git.ts'

import type { RunGitText } from './git.ts'
import type { HeadDocument } from './headState.ts'
import type { Frontmatter } from './parse.ts'
import type { SummaryDoc, SummaryTreeNode } from './payloads.ts'

type DerivableDocument = Pick<HeadDocument, 'body' | 'breadcrumb' | 'frontmatter' | 'relPath'>

interface TreeBuilderNode {
  children: Map<string, TreeBuilderNode>
  docs: string[]
  path: string
}

export interface DerivedVault {
  docs: SummaryDoc[]
  tags: Record<string, string[]>
  tree: SummaryTreeNode[]
}

/** excerpt 최대 길이(평문 기준). 초과하면 말줄임표 없이 자른다. */
const EXCERPT_MAX = 160
const EXCERPT_LINK_LABEL_MAX = 256
const EXCERPT_LINK_DESTINATION_MAX = 2048
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/u
const INDENTED_LINE = /^(?: {4}| {0,3}\t)/u
const ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/u
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/u
const LIST_ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/u
const PARAGRAPH_INTERRUPTING_LIST_ITEM = /^ {0,3}(?:[-+*]|1[.)])[ \t]+[^ \t]/u
const QUOTE = /^ {0,3}>/u
// 겹친 인용 표지는 공백 4칸(표지 뒤 1칸 + 들여쓰기 3칸)까지 이어진다. 더 들여쓴 `>` 는 코드 글자다.
const QUOTE_MARKERS = /^(?:>(?:[ \t]{0,4}(?=>)|[ \t]?))+/u
const CODE_FENCE = /^ {0,3}(`{3,}|~{3,})/u
const ASCII_LETTER_START = /^[A-Z]/i
const LINK_TITLE_CLOSE = new Map([
  ['"', '"'],
  ["'", "'"],
  ['(', ')'],
])

function scriptRank(text: string) {
  return ASCII_LETTER_START.test(text) ? 0 : 1
}

function compareLocale(a: string, b: string) {
  return scriptRank(a) - scriptRank(b) || a.localeCompare(b, 'ko')
}

function nodeName(path: string) {
  return path.split('/').at(-1) ?? path
}

/**
 * summary 데이터(문서·폴더 트리·태그)를 만든다.
 * disable 문서는 summary 에 스텁으로 실린다.
 *
 * 중복 id·path의 정책 감사는 하네스가 소유한다. 기능 경로는 환경별로 보이는 문서를 전달하며
 * 전체 감사를 수행하지 않는다. 하네스의 검사 경로에서는 감사한 제외 목록을 먼저 반영한다.
 * 운영 산출물에 사용할 입력의 유효성은 생성 전에 실행하는 문서 집행 테스트로 확인한다.
 */
export function derive(
  parsedDocs: readonly DerivableDocument[],
  runGit: RunGitText,
  { wikiPrefix }: { wikiPrefix: string },
): DerivedVault {
  const enriched = parsedDocs.map((parsed) => {
    const relFilePath = `${wikiPrefix}${parsed.relPath}.md`
    const dates = getFileCommitDates(runGit, relFilePath)
    if (!dates.hash) throw new Error(`생성 커밋을 찾을 수 없습니다: ${relFilePath}`)
    // id 는 frontmatter 에 저작된 UUIDv7 이다(불변). created/updated 는 여전히 git history 에서
    // 파생한다 — 정체성(id)과 이력 메타의 출처가 갈린다. dates.hash 는 생성 커밋 존재 확인용으로만 쓴다.
    return {
      ...parsed,
      created: dates.created,
      id: readString(parsed.frontmatter.id) ?? '',
      updated: dates.updated,
    }
  })

  const docs: SummaryDoc[] = []
  const tags = new Map<string, string[]>()

  for (const doc of enriched) {
    const status = readString(doc.frontmatter.status)
    const title = doc.relPath.split('/').at(-1) ?? ''
    if (status === 'disable') {
      // 스텁 4키로 비활성 문서를 가리키는 링크를 유지한다.
      docs.push({
        breadcrumb: doc.breadcrumb,
        id: doc.id,
        status: 'disable',
        title,
      })
      continue
    }

    const fields = readFrontmatter(doc.frontmatter)
    for (const tag of fields.tags) {
      let taggedDocs = tags.get(tag)
      if (taggedDocs === undefined) {
        taggedDocs = []
        tags.set(tag, taggedDocs)
      }
      taggedDocs.push(doc.id)
    }

    docs.push({
      aliases: fields.aliases,
      breadcrumb: doc.breadcrumb,
      created: doc.created,
      excerpt: deriveExcerpt(doc.body),
      id: doc.id,
      status,
      tags: fields.tags,
      title,
      type: fields.type,
      updated: doc.updated,
    })
  }

  return {
    docs,
    tags: Object.fromEntries([...tags].toSorted(([a], [b]) => compareLocale(a, b))),
    tree: buildTree(docs.filter((doc) => doc.status !== 'disable')),
  }
}

function readString(value: unknown) {
  return typeof value === 'string' ? value : undefined
}

function isStringArray(value: unknown): value is string[] {
  if (!Array.isArray(value)) return false
  const entries: readonly unknown[] = value
  for (const entry of entries) {
    if (typeof entry !== 'string') return false
  }
  return true
}

function readFrontmatter(frontmatter: Frontmatter) {
  return {
    aliases: isStringArray(frontmatter.aliases) ? frontmatter.aliases : [],
    tags: isStringArray(frontmatter.tags) ? frontmatter.tags : [],
    type: readString(frontmatter.type),
  }
}

/** 폴더 트리 — 노드 키는 누적 경로(`company/반도체`), 문서는 **id 배열**. 최상위가 배열이다. */
function buildTree(activeDocs: readonly Pick<SummaryDoc, 'id' | 'title' | 'breadcrumb'>[]) {
  const idToTitle = new Map(activeDocs.map((doc) => [doc.id, doc.title]))
  const byTitle = (a: string, b: string) =>
    compareLocale(idToTitle.get(a) ?? '', idToTitle.get(b) ?? '')
  const byPath = (a: Pick<SummaryTreeNode, 'path'>, b: Pick<SummaryTreeNode, 'path'>) =>
    scriptRank(nodeName(a.path)) - scriptRank(nodeName(b.path)) || compareLocale(a.path, b.path)

  const root: TreeBuilderNode = { children: new Map(), docs: [], path: '' }
  let hasRootDocs = false

  for (const doc of activeDocs) {
    const folders = doc.breadcrumb.slice(0, -1) // 마지막은 문서 슬러그다
    if (folders.length === 0) {
      root.docs.push(doc.id)
      hasRootDocs = true
      continue
    }
    let node = root
    let accumulator = ''
    for (const part of folders) {
      accumulator = accumulator ? `${accumulator}/${part}` : part
      let child = node.children.get(part)
      if (child === undefined) {
        child = { children: new Map(), docs: [], path: accumulator }
        node.children.set(part, child)
      }
      node = child
    }
    node.docs.push(doc.id)
  }

  function toArray(node: TreeBuilderNode): SummaryTreeNode {
    return {
      children: node.children
        .values()
        .map((child) => toArray(child))
        .toArray()
        .toSorted(byPath),
      docs: node.docs.toSorted(byTitle),
      path: node.path,
    }
  }

  const top = root.children
    .values()
    .map((child) => toArray(child))
    .toArray()
    .toSorted(byPath)
  return hasRootDocs ? [{ children: [], docs: root.docs.toSorted(byTitle), path: '' }, ...top] : top
}

/**
 * 본문 첫 문단 → **평문** 160자.
 *
 * `<`·`&` 는 평문 그대로 반환한다.
 * heading 라인은 건너뛴다(vault 문서는 `## 정의` 로 시작한다).
 */
function deriveExcerpt(body: string) {
  const lines: string[] = []
  let block: ExcerptBlock | undefined
  for (const line of excerptLines(body)) {
    if (block === 'paragraph' && SETEXT_UNDERLINE.test(line)) {
      lines.length = 0
      block = undefined
      continue
    }
    const next = excerptBlock(line, block === 'paragraph')
    const continuesParagraph = block === 'paragraph' && next === 'indented'
    if (block !== undefined && block !== next && !continuesParagraph) break
    if (next === undefined) continue
    block ??= next
    lines.push(line)
  }
  // 목록 항목이나 인용행을 이어 표시할 때는 줄을 잇기 전에 각 줄을 평문으로 바꾼다.
  const text =
    block === 'paragraph'
      ? stripMarkdown(lines.join('\n'))
      : lines
          .map((line) => stripMarkdown(stripBlockMarker(line.trim(), block)))
          .filter(Boolean)
          .join(' ')
  return text.slice(0, EXCERPT_MAX)
}

type ExcerptBlock = 'paragraph' | 'quote' | 'list' | 'indented'

function stripBlockMarker(line: string, block: ExcerptBlock | undefined): string {
  if (block === 'quote') return line.replace(QUOTE_MARKERS, '')
  return block === 'list' ? line.replace(/^[-*][ \t]+/u, '') : line
}

function excerptBlock(line: string, inParagraph: boolean): ExcerptBlock | undefined {
  const trimmed = line.trim()
  if (
    trimmed === '' ||
    ATX_HEADING.test(line) ||
    THEMATIC_BREAK.test(line) ||
    /^\[\^[^\]]+\]:/u.test(trimmed)
  ) {
    return undefined
  }
  if (QUOTE.test(line)) return 'quote'
  const listItem = inParagraph ? PARAGRAPH_INTERRUPTING_LIST_ITEM : LIST_ITEM
  if (listItem.test(line)) return 'list'
  return INDENTED_LINE.test(line) ? 'indented' : 'paragraph'
}

/** 펜스가 문단을 끊도록 경계 한 줄만 내고 닫는 펜스까지 건너뛴다. */
function* excerptLines(body: string): Generator<string, void> {
  let fence: string | undefined
  for (const line of body.split(/\r\n|\r|\n/u)) {
    const [prefix = '', marker] = CODE_FENCE.exec(line) ?? []
    if (fence !== undefined) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = undefined
      continue
    }
    // 백틱 펜스의 정보 문자열에는 백틱이 올 수 없다.
    const inlineCode = marker?.startsWith('`') === true && line.includes('`', prefix.length)
    if (marker === undefined || inlineCode) {
      yield line
      continue
    }
    fence = marker
    yield ''
  }
}

function delimitedEnd(text: string, start: number, limit: number, close: string): number {
  for (let index = start; index < limit; index += 1) {
    const character = text.charAt(index)
    if (character === close) return index
    if (character === '\\') {
      if (close === '>' && /[\r\n]/u.test(text.charAt(index + 1))) return -1
      index += 1
      continue
    }
    if (close === '>' && /[<\r\n]/u.test(character)) return -1
    if (character === '(' && close === ')') return -1
  }
  return -1
}

function bareDestinationEnd(text: string, start: number, limit: number): number {
  let depth = 0
  for (let index = start; index < limit; index += 1) {
    const character = text.charAt(index)
    if (/\s/u.test(character)) return depth === 0 ? index : -1
    if (character === '\\') {
      index += 1
      continue
    }
    if (character === '(') {
      depth += 1
      continue
    }
    if (character !== ')') continue
    if (depth === 0) return index
    depth -= 1
  }
  return -1
}

function skipWhitespace(text: string, index: number, limit: number): number {
  while (index < limit && /[ \t\r\n]/u.test(text.charAt(index))) index += 1
  return index
}

function linkDestinationEnd(text: string, start: number): number | undefined {
  // 닫히지 않은 후보가 반복되어도 후보 하나에서 훑는 길이는 고정 상한을 넘지 않는다.
  const limit = Math.min(text.length, start + EXCERPT_LINK_DESTINATION_MAX + 1)
  const destinationStart = skipWhitespace(text, start, limit)
  const angle = text.charAt(destinationStart) === '<'
  const end = angle
    ? delimitedEnd(text, destinationStart + 1, limit, '>')
    : bareDestinationEnd(text, destinationStart, limit)
  if (end === -1) return undefined
  const afterDestination = angle ? end + 1 : end
  const titleStart = skipWhitespace(text, afterDestination, limit)
  if (titleStart >= limit) return undefined
  if (text.charAt(titleStart) === ')') return titleStart
  const close = LINK_TITLE_CLOSE.get(text.charAt(titleStart))
  if (close === undefined || titleStart === afterDestination) return undefined
  const titleEnd = delimitedEnd(text, titleStart + 1, limit, close)
  if (titleEnd === -1) return undefined
  const index = skipWhitespace(text, titleEnd + 1, limit)
  return index < limit && text.charAt(index) === ')' ? index : undefined
}

interface CodeSpan {
  contentStart: number
  contentEnd: number
  end: number
}

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0
  while (text.charAt(index - backslashes - 1) === '\\') backslashes += 1
  return backslashes % 2 === 1
}

/** 닫는 백틱 묶음을 역순으로 찾아, 짝이 없는 백틱에서도 뒷부분을 다시 훑지 않는다. */
function findCodeSpans(text: string): ReadonlyMap<number, CodeSpan> {
  const spans = new Map<number, CodeSpan>()
  const nextByLength = new Map<number, number>()
  let index = text.length
  while (index > 0) {
    const contentStart = index
    while (text.charAt(index - 1) === '`') index -= 1
    const length = contentStart - index
    if (length === 0) {
      index -= 1
      continue
    }
    // 이스케이프된 첫 백틱은 여는 구분자에서 빠진다. 닫는 구분자 길이는 그대로 센다.
    const open = index + Number(isEscaped(text, index))
    const openLength = contentStart - open
    const contentEnd = nextByLength.get(openLength)
    if (contentEnd !== undefined)
      spans.set(open, { contentStart, contentEnd, end: contentEnd + openLength })
    nextByLength.set(length, index)
  }
  return spans
}

function linkLabelEnd(text: string, start: number, spans: ReadonlyMap<number, CodeSpan>): number {
  const limit = Math.min(text.length, start + EXCERPT_LINK_LABEL_MAX + 1)
  let nestedStart = -1
  let index = start
  while (index < limit) {
    const character = text.charAt(index)
    const spanEnd = spans.get(index)?.end
    if (spanEnd !== undefined || character === '\\') {
      index = spanEnd ?? index + 2
      continue
    }
    const position = index
    index += 1
    switch (character) {
      case '[': {
        if (nestedStart !== -1) return -1
        nestedStart = position
        continue
      }
      case ']': {
        if (nestedStart === -1) return position
        if (nestedLinkAt(text, nestedStart, position)) return -1
        nestedStart = -1
      }
    }
  }
  return -1
}

function nestedLinkAt(text: string, start: number, end: number): boolean {
  if (text.charAt(end + 1) !== '(') return false
  const isImage = text.charAt(start - 1) === '!' && !isEscaped(text, start - 1)
  return !isImage && linkDestinationEnd(text, end + 2) !== undefined
}

interface ExcerptPart {
  value: string
  code?: true
}

function appendLabel(
  parts: ExcerptPart[],
  text: string,
  start: number,
  end: number,
  spans: ReadonlyMap<number, CodeSpan>,
): void {
  let cursor = start
  let index = start
  while (index < end) {
    const span = spans.get(index)
    if (span === undefined) {
      index += 1
      continue
    }
    parts.push(
      { value: text.slice(cursor, index).replaceAll(/\\([\\[\]|])/gu, '$1') },
      { value: text.slice(span.contentStart, span.contentEnd), code: true },
    )
    index = span.end
    cursor = index
  }
  parts.push({ value: text.slice(cursor, end).replaceAll(/\\([\\[\]|])/gu, '$1') })
}

function excerptParts(text: string): ExcerptPart[] {
  const parts: ExcerptPart[] = []
  const spans = findCodeSpans(text)
  const lastClose = text.lastIndexOf(')')
  let cursor = 0
  let index = 0
  while (index < text.length) {
    const character = text.charAt(index)
    if (character === '\\' || (character === '!' && text.charAt(index + 1) === '[')) {
      index += 2
      continue
    }
    const span = spans.get(index)
    if (span !== undefined) {
      parts.push(
        { value: text.slice(cursor, index) },
        { value: text.slice(span.contentStart, span.contentEnd), code: true },
      )
      index = span.end
      cursor = index
      continue
    }
    const labelEnd =
      character === '[' && index < lastClose ? linkLabelEnd(text, index + 1, spans) : -1
    const end =
      labelEnd > index + 1 && text.charAt(labelEnd + 1) === '('
        ? linkDestinationEnd(text, labelEnd + 2)
        : undefined
    if (end === undefined) {
      index += 1
      continue
    }
    parts.push({ value: text.slice(cursor, index) })
    appendLabel(parts, text, index + 1, labelEnd, spans)
    index = end + 1
    cursor = index
  }
  parts.push({ value: text.slice(cursor) })
  return parts
}

/** 마크다운 마커 제거 — 링크 목적지 · 각주 마커 · 강조 · 인라인 코드. */
function stripMarkdown(text: string) {
  const literals: string[] = []
  const protect = (value: string) => {
    const index = literals.length
    literals.push(value)
    return `\0${String(index)}\0`
  }
  // 강조는 코드 양쪽에 걸칠 수 있다. 코드 내용을 복원하기 전까지 번호가 붙은 자리표시자로 둔다.
  return excerptParts(text)
    .map(({ code, value }) => (code ? protect(value) : value.replaceAll('\0', () => protect('\0'))))
    .join('')
    .replaceAll(/\[\^(?:[^\]\0]+\]|[^\]\0]*(?=\0|$))/gu, (match) =>
      match.endsWith(']') ? '' : match,
    )
    .replaceAll(/\*\*([^*]+)\*\*/g, '$1')
    .replaceAll(/\*([^*]+)\*/g, '$1')
    .replaceAll(/\0(\d+)\0/gu, (_match, index: string) => literals[Number(index)] ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim()
}
