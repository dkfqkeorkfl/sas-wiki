import fs from 'node:fs'
import path from 'node:path'

export interface Frontmatter {
  [field: string]: unknown
  draft?: unknown
  id?: unknown
}

export interface ParsedMarkdown {
  body: string
  bodyLineOffset: number
  filePath: string
  frontmatter: Frontmatter
  raw: string
}

export interface DocumentPath {
  breadcrumb: string[]
  path: string
}

export interface Heading {
  anchor: string
  level: number
  text: string
}

export interface HeadingWithLine extends Heading {
  line: number
}

export interface Wikilink {
  anchorRaw: string | undefined
  display: string | undefined
  raw: string
  targetRaw: string
}

interface FrontmatterFieldLine {
  blockStart: number
  end: number
  eol: string
  match: RegExpExecArray | null
  start: number
}

export function parseFrontmatterYaml(yamlText: string, filePath = ''): Frontmatter {
  const lines = yamlText.split(/\r?\n/)
  const result: Frontmatter = {}
  let i = 0

  while (i < lines.length) {
    const line = lines[i] ?? ''
    if (line.trim() === '' || line.trimStart().startsWith('#')) {
      i += 1
      continue
    }
    const topIndent = indentOf(line)
    if (topIndent !== 0) {
      throw new Error(`frontmatter 최상위 들여쓰기 오류: ${filePath}`)
    }
    const colonIdx = line.indexOf(':')
    if (colonIdx === -1) {
      throw new Error(`frontmatter 키:값 형식 오류: ${filePath}`)
    }

    const key = line.slice(0, colonIdx).trim()
    const rest = line.slice(colonIdx + 1).trim()
    i += 1

    if (rest !== '') {
      setOwnField(result, key, parseScalar(rest))
      continue
    }

    const block = collectFrontmatterBlockLines(lines, i, topIndent)
    const { blockLines } = block
    i = block.nextIndex
    setFrontmatterBlock(result, key, blockLines)
  }

  return result
}

function collectFrontmatterBlockLines(lines: readonly string[], start: number, topIndent: number) {
  const blockLines: string[] = []
  let i = start
  while (
    i < lines.length &&
    ((lines[i] ?? '').trim() === '' || indentOf(lines[i] ?? '') > topIndent)
  ) {
    const next = lines[i] ?? ''
    if (next.trim() === '') {
      i += 1
      continue
    }
    blockLines.push(next)
    i += 1
  }
  return { blockLines, nextIndex: i }
}

function setFrontmatterBlock(result: Frontmatter, key: string, blockLines: readonly string[]) {
  if (blockLines.length === 0) {
    setOwnField(result, key, null)
    return
  }

  if (blockLines.every((line) => line.trim().startsWith('- '))) {
    setOwnField(
      result,
      key,
      blockLines.map((line) => parseScalar(line.trim().slice(2))),
    )
    return
  }

  const nested: Frontmatter = {}
  for (const nestedLine of blockLines) {
    const idx = nestedLine.indexOf(':')
    if (idx === -1) continue
    setOwnField(
      nested,
      nestedLine.slice(0, idx).trim(),
      parseScalar(nestedLine.slice(idx + 1).trim()),
    )
  }
  setOwnField(result, key, nested)
}

/**
 * frontmatter 필드 한 개의 값 — `pattern` 에 맞는 **마지막** 줄의 값을 `parseFrontmatterYaml` 과
 * 같은 스칼라 규칙으로 해석한다(같은 키가 반복되면 뒤의 값이 이기는 것도 같다).
 *
 * frontmatter 가 `parseFrontmatterYaml` 로 해석될 때만 읽는다 — 검증기가 문서로 인정하지 않는
 * frontmatter 의 값은 그 문서의 값이 아니다(닫는 `---` 가 빠지면 블록 끝이 본문의 가로줄로 밀려 본문
 * 예시가 필드처럼 보인다). 해석이 안 되면 throw 하지 않고 `undefined` 를 준다 — 과거 blob 을 훑는
 * 호출부가 깨진 한 시점 때문에 멈추지 않게 하기 위해서다.
 * 한 줄짜리 스칼라 필드 전용이다 — 들여쓴 하위 블록은 보지 않는다.
 *
 * @param markdown frontmatter 를 포함한 문서 전체 텍스트
 * @param pattern 필드 줄 하나에 맞고 캡처 그룹 1 이 콜론 뒤 원시 값인 비전역 정규식
 * @returns 해석된 값. frontmatter 가 없거나 해석되지 않거나 필드 줄이 없으면 `undefined`
 */
export function extractFrontmatterField(markdown: string, pattern: RegExp): unknown {
  const target = findFieldLine(markdown, pattern)
  if (!target?.match) return undefined
  const raw = target.match[1]
  if (raw === undefined) {
    throw new TypeError('frontmatter 필드 정규식에 값 캡처 그룹이 필요합니다')
  }
  return parseScalar(raw)
}

/**
 * frontmatter 블록이 있고 `parseFrontmatterYaml` 로 해석되는가 — 검증기가 문서로 인정하는 frontmatter 인가.
 */
export function hasReadableFrontmatter(markdown: string): boolean {
  return readFrontmatterBlock(markdown) !== null
}

/**
 * `extractFrontmatterField` 가 읽는 필드 줄의 번호(1 부터). git 처럼 `\n` 만 줄 끝으로 센다.
 *
 * @param pattern `extractFrontmatterField` 와 같은 규약의 필드 줄 정규식
 * @returns 필드 줄이 없거나 frontmatter 가 없거나 해석되지 않으면 `undefined`
 */
export function findFrontmatterFieldLine(markdown: string, pattern: RegExp): number | undefined {
  const target = findFieldLine(markdown, pattern)
  return target?.match ? markdown.slice(0, target.start).split('\n').length : undefined
}

/**
 * frontmatter 필드 한 줄을 `line` 으로 바꾼다. 필드 줄이 없으면 frontmatter 첫 줄로 넣는다.
 * 대상 줄 밖은 바이트 그대로 둔다.
 *
 * 필드가 반복되면 `extractFrontmatterField` 가 읽는 마지막 줄을 바꾼다 — 쓴 값이 곧 읽히는 값이다.
 *
 * @param pattern `extractFrontmatterField` 와 같은 규약의 필드 줄 정규식
 * @param line 넣을 줄(줄끝 제외)
 * @returns 바뀐 문서. frontmatter 가 없거나 해석되지 않으면 `null`
 */
export function upsertFrontmatterField(
  markdown: string,
  pattern: RegExp,
  line: string,
): string | null {
  const target = findFieldLine(markdown, pattern)
  if (target === null) return null
  if (target.match) {
    return markdown.slice(0, target.start) + line + markdown.slice(target.end)
  }
  return (
    markdown.slice(0, target.blockStart) + line + target.eol + markdown.slice(target.blockStart)
  )
}

export function slugifyHeading(text: unknown): string {
  return String(text)
    .trim()
    .toLowerCase()
    .replaceAll(/\s+/g, '-')
    .replaceAll(/[^\p{L}\p{N}-]/gu, '')
    .replaceAll(/-+/g, '-')
    .replaceAll(/^-|-$/g, '')
}

export function withDedupSuffix(baseSlug: string, usedCount: Map<string, number>): string {
  const previous = usedCount.get(baseSlug)
  const n = previous === undefined || Number.isNaN(previous) ? 0 : previous
  usedCount.set(baseSlug, n + 1)
  return n === 0 ? baseSlug : `${baseSlug}-${String(n + 1)}`
}

const WIKILINK_RE = /\[\[([^\]|#]+)?(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g

export function collectMarkdownFilesRecursive(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  const out: string[] = []
  function walk(currentDir: string): void {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true })
    for (const entry of entries) {
      const full = path.join(currentDir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && entry.name.endsWith('.md')) out.push(full)
    }
  }
  walk(dir)
  return out.toSorted((a, b) => a.localeCompare(b))
}

/**
 * 문서의 위치 — `breadcrumb` 는 **폴더들 + 문서 슬러그**다(README · 계층).
 *
 * 마지막 원소가 문서 슬러그이므로 `breadcrumb.join('/') === path` 가 성립한다(불변식 5 의 전제).
 * 계약에 문자열 `path` 필드는 없다 — 경로가 필요하면 이 유도식을 쓴다.
 * 폴더 크럼(표시용)은 `breadcrumb.slice(0, -1)` 이다.
 */
export function derivePathAndBreadcrumb(filePath: string, wikiDir: string): DocumentPath {
  const relWithExtension = path.relative(wikiDir, filePath).split(path.sep).join('/')
  const rel = relWithExtension.replace(/\.md$/, '')
  return { breadcrumb: rel.split('/'), path: rel }
}

export function extractBlockIds(body: string, filePath = ''): Set<string> {
  const ids = new Set<string>()
  const re = /\^([a-z0-9-]+)\s*$/gim
  let match
  while ((match = re.exec(body)) !== null) {
    const [, id = ''] = match
    if (ids.has(id)) throw new Error(`중복 블록 id 발견: ${filePath}#${id}`)
    ids.add(id)
  }
  return ids
}

export function extractFootnoteDefs(body: string): Record<string, string> {
  const defs: Record<string, string> = {}
  const re = /^\[\^([^\]]+)\]:\s*(\S.*|[^\S\r\n\u{2028}\u{2029}])$/gmu
  let match
  while ((match = re.exec(body)) !== null) {
    const [, id = '', text = ''] = match
    defs[id] = text.trim()
  }
  return defs
}

export function extractHeadings(body: string): Heading[] {
  return extractHeadingsWithLines(body).map(({ anchor, level, text }) => ({ anchor, level, text }))
}

export function extractHeadingsWithLines(body: string): HeadingWithLine[] {
  const headings: HeadingWithLine[] = []
  const usedSlugCounts = new Map<string, number>()
  for (const [idx, line] of body.split(/\r?\n/).entries()) {
    const match = /^(#{1,6})\s+(\S.*|[^\S\r\n\u{2028}\u{2029}])$/u.exec(line)
    if (!match) continue
    const [, marks = '', rawText = ''] = match
    const level = marks.length
    const text = rawText.trim()
    const anchor = withDedupSuffix(slugifyHeading(text), usedSlugCounts)
    headings.push({ anchor, level, line: idx + 1, text })
  }
  return headings
}

export function extractWikilinks(body: string): Wikilink[] {
  const links: Wikilink[] = []
  let match
  WIKILINK_RE.lastIndex = 0
  while ((match = WIKILINK_RE.exec(body)) !== null) {
    const [raw, targetRaw = '', anchorRaw = '', displayRaw = ''] = match
    links.push({
      anchorRaw: anchorRaw.trim() || undefined,
      display: displayRaw.trim() || undefined,
      raw,
      targetRaw: targetRaw.trim(),
    })
  }
  return links
}

export function parseMarkdownFile(filePath: string): ParsedMarkdown | null {
  const raw = fs.readFileSync(filePath, 'utf8')
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw)
  if (!match) return null
  const [, yamlText = '', body = ''] = match
  // 프론트매터 뒤에 남는 **빈 줄만** 벗긴다 — `[ \t]*\r?\n` 한 덩이는 "공백/탭만 있다가 개행으로
  // 끝나는 한 줄"만 매치하므로, 들여쓰기로 시작하는 실제 본문 줄(예: 4-space 들여쓰기 코드블록)의
  // 앞쪽 공백은 건드리지 않는다. `\s` 하나로 뭉뚱그리면 개행과 들여쓰기 공백을 구분하지 못해 그
  // 들여쓰기까지 먹어치운다(재현: body 가 빈 줄 하나 뒤 들여쓰기 코드로 시작하면 그 들여쓰기가
  // 사라진다).
  const strippedBody = body.replace(/^(?:[ \t]*\r?\n)+/, '')
  const bodyStartIndex = raw.length - body.length
  const frontmatterLineCount = raw.slice(0, bodyStartIndex).split('\n').length - 1
  const strippedLeadingLineCount =
    body.slice(0, body.length - strippedBody.length).split('\n').length - 1
  return {
    body: strippedBody.replace(/\s+$/, '\n'),
    bodyLineOffset: frontmatterLineCount + strippedLeadingLineCount,
    filePath,
    frontmatter: parseFrontmatterYaml(yamlText, filePath),
    raw,
  }
}

const FRONTMATTER_BLOCK_RE = /^---(\r?\n)([\s\S]*?)\r?\n---/u

function readFrontmatterBlock(markdown: string) {
  const block = FRONTMATTER_BLOCK_RE.exec(markdown)
  if (!block) return null
  const [, eol = '', yamlText = ''] = block
  try {
    parseFrontmatterYaml(yamlText)
  } catch {
    return null
  }
  return { eol, yamlText }
}

/**
 * frontmatter 블록 안에서 `pattern` 에 맞는 마지막 줄의 위치.
 *
 * @returns 블록이 없거나 해석되지 않으면 null. 맞는 줄이 없으면 `match` 가
 *   null 이다.
 */
function findFieldLine(markdown: string, pattern: RegExp) {
  const block = readFrontmatterBlock(markdown)
  if (!block) return null
  const { eol, yamlText } = block
  const blockStart = '---'.length + eol.length
  let found: FrontmatterFieldLine = {
    blockStart,
    end: blockStart,
    eol,
    match: null,
    start: blockStart,
  }
  let offset = blockStart
  for (const rawLine of yamlText.split('\n')) {
    const text = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    const match = pattern.exec(text)
    if (match) found = { blockStart, end: offset + text.length, eol, match, start: offset }
    offset += rawLine.length + 1
  }
  return found
}

// 일반 대입(`obj[key] = value`)은 키가 `__proto__` 면 값을 저장하지 않고 프로토타입을 바꾼다.
// 정의 연산으로 자기 데이터 프로퍼티를 만들고, 같은 키가 다시 오면 뒤의 값으로 덮어쓴다.
function setOwnField(target: Frontmatter, key: string, value: unknown) {
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: true,
    value,
    writable: true,
  })
}

function indentOf(line: string) {
  const match = /^(\s*)/.exec(line)
  if (!match) return 0
  const [, indent = ''] = match
  return indent.length
}

function parseScalar(raw: string): unknown {
  const value = raw.trim()
  if (['', 'null', '~'].includes(value)) return null
  if (value === 'true') return true
  if (value === 'false') return false
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1)
  }
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim()
    return inner === '' ? [] : inner.split(',').map((entry) => parseScalar(entry.trim()))
  }
  if (value.startsWith('{') && value.endsWith('}')) {
    return parseInlineObject(value)
  }
  return /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : value
}

function parseInlineObject(value: string) {
  const inner = value.slice(1, -1).trim()
  if (inner === '') return {}
  const object = {}
  for (const pair of inner.split(',')) {
    const idx = pair.indexOf(':')
    if (idx === -1) continue
    setOwnField(object, pair.slice(0, idx).trim(), parseScalar(pair.slice(idx + 1).trim()))
  }
  return object
}
