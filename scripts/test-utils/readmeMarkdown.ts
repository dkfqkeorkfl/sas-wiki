// README 마크다운을 읽는 테스트용 스캔 헬퍼. 제목·앵커 링크·마커 블록을 추출하며 판정하지 않는다.
import fs from 'node:fs'

/**
 * CommonMark 코드펜스는 최대 세 칸 들여쓴 줄에서 같은 백틱이나 물결표 세 개 이상으로 열린다.
 * 닫는 줄에는 같은 종류의 문자가 여는 줄만큼 있어야 한다.
 */
function matchFenceMarker(line: string) {
  const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
  return marker === undefined ? null : { char: marker.charAt(0), length: marker.length }
}

/**
 * 코드펜스 안 여부를 줄 단위로 계산한다. 제목·앵커 링크·마커 추출이 같은 펜스 규칙을 공유한다.
 *
 * @returns `lines` 와 같은 길이 — i번째 줄이 펜스 **안**(여는/닫는 줄 포함)이면 true
 */
function computeFenceMask(lines: readonly string[]) {
  const mask = []
  let opening: ReturnType<typeof matchFenceMarker> = null
  for (const line of lines) {
    const marker = matchFenceMarker(line)
    if (opening === null) {
      if (marker) {
        opening = marker
        mask.push(true)
      } else {
        mask.push(false)
      }
      continue
    }
    mask.push(true)
    if (marker?.char === opening.char && marker.length >= opening.length) {
      opening = null
    }
  }
  return mask
}

/**
 * 마크다운을 줄로 나눈다. `unfenced` 는 코드펜스 밖 줄을 원래 줄 번호와 함께 담는다 — 펜스 안의 제목·링크·
 * 마커는 예시 텍스트이지 문서 구조가 아니기 때문이다.
 */
function splitLines(markdown: string) {
  const lines = markdown.split(/\r?\n/u)
  const fenced = computeFenceMask(lines)
  const unfenced = lines
    .map((line, index) => ({ index, line }))
    .filter(({ index }) => !fenced.at(index))
  return { lines, unfenced }
}

/**
 * CommonMark ATX 제목은 최대 세 칸 들여쓸 수 있다. 여는 `#` 뒤에는 공백·탭 또는 줄 끝이 온다.
 * 제목 뒤의 닫는 `#`는 앞에 공백이나 탭이 있고 뒤에 공백이나 탭만 있을 때 제거한다.
 */
function matchAtxHeading(line: string) {
  const opening = /^ {0,3}#{1,6}(?:[ \t](.*))?$/.exec(line)
  if (!opening) return null
  const raw = (opening[1] ?? '').trim()
  return raw.replace(/(?:^|[ \t])#+[ \t]*$/, '').trim()
}

/** 코드펜스 밖의 ATX 제목을 읽는다. 셸 예제의 `#` 주석을 제목으로 읽으면 깨진 링크가 통과할 수 있다. */
export function extractHeadings(markdown: string): string[] {
  const headings = []
  for (const { line } of splitLines(markdown).unfenced) {
    const heading = matchAtxHeading(line)
    if (heading !== null) headings.push(heading)
  }
  return headings
}

/**
 * 한 줄 안의 인라인 코드 스팬을 제거한다. CommonMark에서는 여는 쪽과 닫는 쪽의 백틱 개수가
 * 같아야 스팬이 닫힌다.
 */
function stripInlineCode(line: string) {
  return line.replaceAll(/(`+)[^`]*\1/g, '')
}

/**
 * 코드펜스와 인라인 코드 밖에 있는 같은 문서의 링크에서 slug를 읽는다.
 * 외부 링크를 확인하려면 느리고 비결정적인 네트워크 요청이 필요하다.
 */
export function extractAnchorLinks(markdown: string): string[] {
  return splitLines(markdown).unfenced.flatMap(({ line }) =>
    stripInlineCode(line)
      .matchAll(/(?<=\]\(#)[^)]+(?=\))/g)
      .map(([slug]) => slug)
      .toArray(),
  )
}

/**
 * 결속 마커 구간 — `<!-- contract:<name> -->` … `<!-- /contract:<name> -->` 사이의 줄들.
 * **코드펜스 안의 마커는 세지 않는다** — 안 그러면 코드블록에 마커를 적어 계약 구간을 위조할 수 있다
 * (스푸핑).
 *
 * 마커가 없거나 중복되면 `null`을 반환한다. 호출한 케이스가 누락·중복을 실패로 보고한다.
 * 열고 닫는 마커가 각각 하나여야 두 번째 구간에 들어간 설명을 놓치지 않는다.
 */
export function extractMarkerBlock(markdown: string, name: string): string[] | null {
  const { lines, unfenced } = splitLines(markdown)
  const indexesOf = (marker: string) =>
    unfenced.filter(({ line }) => line.includes(marker)).map(({ index }) => index)
  const [openIndex, ...extraOpens] = indexesOf(`<!-- contract:${name} -->`)
  const [closeIndex, ...extraCloses] = indexesOf(`<!-- /contract:${name} -->`)
  if (
    openIndex === undefined ||
    closeIndex === undefined ||
    extraOpens.length > 0 ||
    extraCloses.length > 0
  ) {
    return null
  }
  return closeIndex <= openIndex ? null : lines.slice(openIndex + 1, closeIndex)
}

/** 호출자가 넘긴 경로의 파일을 UTF-8 원문으로 읽는다. 판정 없이 사실만 돌려준다. */
export function readMarkdown(filePath: string): string {
  return fs.readFileSync(filePath, 'utf8')
}
