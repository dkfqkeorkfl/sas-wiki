interface HtmlViolation {
  kind: 'html' | 'executableHtml'
  start: number
  end: number
}

const LINK_TAGS = new Set(['a', 'img'])
const LINK_ATTRIBUTES = new Set(['href', 'src', 'id', 'name'])
const EXECUTABLE_TAGS = new Set(['script', 'iframe'])
const EVENT_ATTRIBUTE = /^[Oo][Nn][A-Za-z]+$/u

function skipSpace(html: string, start: number): number {
  let cursor = start
  while (/[\t\n\f\r ]/u.test(html.charAt(cursor))) cursor += 1
  return cursor
}

function readValueEnd(html: string, start: number): number {
  const quote = html.charAt(start)
  if (quote === '"' || quote === "'") {
    const close = html.indexOf(quote, start + 1)
    return close === -1 ? html.length : close + 1
  }
  const value = /[^\t\n\f\r >]*/uy
  value.lastIndex = start
  return start + (value.exec(html)?.[0].length ?? 0)
}

function scanAttributes(html: string, start: number) {
  const attributeName = /[^\t\n\f\r />][^\t\n\f\r />=]*/uy
  let event = false
  let link = false
  let cursor = start
  while (cursor < html.length) {
    cursor = skipSpace(html, cursor)
    if (html.charAt(cursor) === '>') return { end: cursor + 1, closed: true, event, link }
    if (html.charAt(cursor) === '/') {
      cursor += 1
      continue
    }

    attributeName.lastIndex = cursor
    const attribute = attributeName.exec(html)?.[0]
    if (attribute === undefined) break
    cursor = skipSpace(html, attributeName.lastIndex)
    event ||= EVENT_ATTRIBUTE.test(attribute)
    link ||= LINK_ATTRIBUTES.has(attribute.toLowerCase())
    if (html.charAt(cursor) !== '=') continue
    cursor = readValueEnd(html, skipSpace(html, cursor + 1))
  }
  return { end: cursor, closed: false, event, link }
}

function commentEnd(html: string, start: number): number {
  if (html.startsWith('>', start)) return start + 1
  if (html.startsWith('->', start)) return start + 2
  const end = /--!?>/gu
  end.lastIndex = start
  return end.exec(html) === null ? html.length : end.lastIndex
}

function declarationEnd(html: string, start: number): number {
  const close = html.indexOf('>', start)
  return close === -1 ? html.length : close + 1
}

function classifyTag(
  html: string,
  start: number,
  name: string,
  { end, closed, event, link }: ReturnType<typeof scanAttributes>,
): HtmlViolation | undefined {
  const tagName = name.toLowerCase()
  const executable = event || EXECUTABLE_TAGS.has(tagName)
  if (!executable && !link && !LINK_TAGS.has(tagName)) return undefined
  // 닫히지 않은 태그는 뒤 블록에서 완성될 수 있다. 이미 읽은 이름은 진단하고 여는 줄만 싣는다.
  const lineBreak = closed ? -1 : html.slice(start, end).search(/[\r\n]/u)
  return {
    kind: executable ? 'executableHtml' : 'html',
    start,
    end: lineBreak === -1 ? end : start + lineBreak,
  }
}

/** MDAST HTML 조각의 여는 태그를 검사한다. 커서는 주석과 속성 값을 건너뛰며 앞으로만 이동한다. */
export function scanHtml(html: string): HtmlViolation[] {
  const tag = /<(\/?)([A-Za-z][^\t\n\f\r />]*)/uy
  const violations: HtmlViolation[] = []
  let cursor = 0
  for (;;) {
    const start = html.indexOf('<', cursor)
    if (start === -1) return violations
    if (html.startsWith('<!--', start)) {
      cursor = commentEnd(html, start + 4)
      continue
    }

    tag.lastIndex = start
    const [, closing, name] = tag.exec(html) ?? []
    if (name === undefined) {
      cursor = /[!?/]/u.test(html.charAt(start + 1)) ? declarationEnd(html, start + 2) : start + 1
      continue
    }
    const attributes = scanAttributes(html, tag.lastIndex)
    cursor = attributes.end
    if (closing === '/') continue
    const violation = classifyTag(html, start, name, attributes)
    if (violation !== undefined) violations.push(violation)
  }
}
