// 위키 본문 링크 검사기(documentLinks)의 목적지 해석과 진단을 합성 입력으로 확인한다.
//
// 검사기는 한 문서의 파싱 결과(제목·링크)와 가시 문서 색인을 받아 링크마다 목적지를 해석한다.
// - 색인의 문서는 wiki/ 기준 POSIX 경로('.md' 포함)·상태(active·disable)·h2~h6 기본 제목 id 를 가진다. 어떤
//   문서를 색인에 넣을지는 호출자가 정하고, 검사기는 받은 색인만 본다.
// - 이미지·HTML 링크는 목적지와 무관하게 허용하지 않는다.
// - 스킴이 있으면 외부 링크다. 호스트가 있는 http·https 만 허용하고 스킴 없는 `//host` 도 허용하지 않는다.
// - 내부 목적지는 첫 리터럴 `#` 에서 경로와 fragment 로 나눈다. 경로는 현재 문서 기준 상대경로이고 `/`
//   세그먼트마다 퍼센트 디코딩을 한 번만 한다. 쿼리·빈 fragment·디코딩 실패·인코딩된 구분자·빈 세그먼트·
//   루트 기준 경로·위키 밖으로 나가는 경로는 작성 오류다.
// - 정규화한 경로를 색인과 정확히 대조한다(파일명 검색·확장자 추론·대소문자·유니코드 정규화 없음).
// - fragment 는 한 번만 디코딩해 대상 문서의 제목 id 와 대소문자까지 정확히 비교한다(다시 슬러그화하지
//   않는다). 경로 없는 `#fragment` 는 검사 중인 문서 자신의 h2~h6 제목과 비교한다. 비활성 문서는 앵커 없는
//   링크의 대상만 될 수 있다.
//
// 기대값은 모두 리터럴이다. 「통과해야 한다」 와 「실패해야 한다」 는 같은 색인에서 짝으로 둔다. 짝이 없으면
// 정확 비교·단일 디코딩 같은 규칙을 어겨도 단언이 공허하게 통과한다. 위반 입력은 한 규칙만 어기도록 나머지
// 조건(대상 존재, 앵커 존재)을 채운다.
import { describe, expect, it } from 'vitest'

import type { LinkTargetDocument } from '../documentLinks.ts'
import { buildLinkIndex, inspectDocumentLinks, prepareLinkDocument } from '../documentLinks.ts'
import type {
  DocumentDiagnostic,
  MarkdownHeading,
  MarkdownLink,
  ParsedDocumentMarkdown,
} from '../documentMarkdown.ts'
import { parseDocumentMarkdown } from '../documentMarkdown.ts'

/** 검사 중인 문서. 색인에는 넣지 않는다 — 같은 문서 fragment 는 이 문서의 파싱된 제목으로 판정된다. */
const CURRENT_PATH = 'market/환율/현재.md'

/** 검사 중인 문서 자신의 제목. h1 은 링크 대상 색인에 들지 않는다. */
const CURRENT_HEADINGS: readonly MarkdownHeading[] = [
  { depth: 1, text: '큰 제목', id: '큰-제목', line: 1 },
  { depth: 2, text: '개요', id: '개요', line: 3 },
]

function active(path: string, headingIds: readonly string[] = []): LinkTargetDocument {
  return { path, status: 'active', headingIds: new Set(headingIds) }
}

/**
 * 가시 문서 색인의 원본. 경로는 디코딩된 실제 파일 경로다. `인코딩.md`·`해독.md` 의 id 는 실제 슬러그가
 * 만들지 않는 글자(`%`·`#`·`+`·공백)를 일부러 담아 fragment 비교 규칙(단일 디코딩, `+` 보존)만 본다.
 */
const DOCS: readonly LinkTargetDocument[] = [
  active('market/환율/b.md', ['전망', '달러인덱스dxy-메커니즘', 'dollar-index']),
  active('market/환율/sub/b.md'),
  active('market/환율/a/b.md'),
  active(String.raw`market/환율/a\b.md`),
  active('market/x/b.md', ['요약']),
  active('market/다른/c.md'),
  active('market/환율/27. 원화 강세.md'),
  active('market/환율/공백 경로.md'),
  active('market/환율/a(b).md'),
  active('market/환율/a#b.md'),
  active('market/환율/a%b.md'),
  active('market/환율/한글.md', ['한글-제목']),
  active('market/환율/인코딩.md', ['%23', 'a+b']),
  active('market/환율/해독.md', ['#', 'a b']),
  active('market/환율/활성.md', ['개요']),
  { path: 'market/환율/비활성.md', status: 'disable', headingIds: new Set(['개요']) },
  active('루트.md'),
]

interface InspectOptions {
  path?: string
  headings?: readonly MarkdownHeading[]
  docs?: readonly LinkTargetDocument[]
}

function inspectParsed(
  parsed: ParsedDocumentMarkdown,
  { path = CURRENT_PATH, docs = DOCS }: Omit<InspectOptions, 'headings'> = {},
): DocumentDiagnostic[] {
  const document = prepareLinkDocument({ path, parsed, status: 'active' })
  return inspectDocumentLinks(document, buildLinkIndex(docs))
}

/** 손으로 만든 링크 목록을 검사한다. 제목은 기본으로 검사 중인 문서의 제목을 쓴다. */
function inspectLinks(
  links: readonly MarkdownLink[],
  { headings = CURRENT_HEADINGS, ...rest }: InspectOptions = {},
): DocumentDiagnostic[] {
  return inspectParsed({ headings, links, wikilinks: [] }, rest)
}

function inline(destination: string, line = 1): MarkdownLink {
  return { kind: 'inline', destination, line }
}

/** 1줄의 인라인 링크 하나를 검사한다. */
function inspectDestination(destination: string, options?: InspectOptions): DocumentDiagnostic[] {
  return inspectLinks([inline(destination)], options)
}

/** 줄 목록을 본문으로 잇는다. 배열 위치 + 1 이 본문 줄 번호라 기대 줄을 눈으로 대조할 수 있다. */
function body(...lines: string[]): string {
  return `${lines.join('\n')}\n`
}

function summarize(diagnostics: readonly DocumentDiagnostic[]) {
  return diagnostics.map(({ code, line, destination }) => ({ code, line, destination }))
}

/** 입력을 깊게 얼린다. 검사기가 입력을 고치려 하면 엄격 모드에서 TypeError 로 드러난다. */
function deepFreeze<T extends object>(value: T): T {
  Object.freeze(value)
  const children: unknown[] = Object.values(value)
  for (const child of children) {
    if (typeof child === 'object' && child !== null) deepFreeze(child)
  }
  return value
}

describe('통과하는 목적지', () => {
  it.each([
    { destination: 'b.md', why: '같은 폴더' },
    { destination: './b.md', why: '같은 폴더(./)' },
    { destination: '../x/b.md', why: '상위 폴더' },
    { destination: 'sub/b.md', why: '하위 폴더' },
    { destination: '../../루트.md', why: '위키 루트까지 올라가는 상대경로' },
    { destination: '#개요', why: '같은 문서의 h2 제목' },
    { destination: 'b.md#전망', why: '다른 문서의 제목' },
    { destination: '../x/b.md#요약', why: '상위 폴더 문서의 제목' },
    { destination: 'b.md#dollar-index', why: '대소문자가 같은 fragment' },
    { destination: 'b.md#달러인덱스dxy-메커니즘', why: '제목 id 그대로 쓴 fragment' },
    { destination: '27.%20원화%20강세.md', why: '%20 으로 쓴 공백' },
    { destination: 'a(b).md', why: '괄호가 든 경로' },
    { destination: 'a%28b%29.md', why: '퍼센트 인코딩한 괄호' },
    { destination: 'a%23b.md', why: '퍼센트 인코딩한 #' },
    { destination: 'a%25b.md', why: '퍼센트 인코딩한 %' },
    { destination: '한글.md', why: '한글 경로' },
    { destination: '%ED%95%9C%EA%B8%80.md', why: '퍼센트 인코딩한 한글 경로' },
    { destination: '한글.md#한글-제목', why: '한글 fragment' },
    {
      destination: '한글.md#%ED%95%9C%EA%B8%80-%EC%A0%9C%EB%AA%A9',
      why: '퍼센트 인코딩한 한글 fragment',
    },
    { destination: '인코딩.md#%2523', why: '한 번 디코딩한 fragment 가 id 와 같다' },
    { destination: '인코딩.md#a+b', why: '+ 를 그대로 비교한 fragment 가 id 와 같다' },
    { destination: '비활성.md', why: '비활성 문서로의 앵커 없는 링크' },
    { destination: '활성.md#개요', why: '활성 문서의 제목' },
    { destination: 'https://example.com', why: 'https 외부 링크' },
    { destination: 'https://example.com/a?b=1#c', why: '쿼리·fragment 가 있는 https 외부 링크' },
  ])('$destination 은 진단이 없다($why)', ({ destination }) => {
    expect(inspectDestination(destination)).toEqual([])
  })

  it('<…> 로 감싼 공백 경로, 맨 https 주소, http 스킴이 붙는 맨 www 주소를 파싱한 문서는 진단이 없다', () => {
    // GFM 은 맨 www 주소에 http 스킴을 붙인다. http 외부 링크도 호스트가 있으면 허용된다.
    const parsed = parseDocumentMarkdown(
      body('[공백](<공백 경로.md>) 과 https://example.com 과 www.example.com 끝'),
    )

    expect(inspectParsed(parsed)).toEqual([])
  })

  it('정의를 쓰는 참조 링크도 같은 목적지 규칙으로 통과한다', () => {
    const parsed = parseDocumentMarkdown(body('[글][좋은] 문단', '', '[좋은]: ../x/b.md#요약'))

    expect(inspectParsed(parsed)).toEqual([])
  })
})

describe('목적지 작성 오류', () => {
  it('링크로 파싱되지 않는 내부 목적지의 공백을 원문 위치와 함께 보고한다', () => {
    const parsed = parseDocumentMarkdown(
      body(
        '## 메모리 로드맵',
        '',
        '[문서](28. 원화 강세.md)와 [같은 문서](#메모리 로드맵)를 참조한다.',
        '',
        '| 자료 |',
        '| --- |',
        '| [다른 문서의 제목](b.md#시장 전망) |',
      ),
      6,
    )

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 9, destination: '28. 원화 강세.md' },
      { code: 'LINK_DESTINATION_INVALID', line: 9, destination: '#메모리 로드맵' },
      { code: 'LINK_DESTINATION_INVALID', line: 13, destination: 'b.md#시장 전망' },
    ])
  })

  it('인코딩·꺾쇠·제목을 사용한 정상 링크는 공백 위반으로 보고하지 않는다', () => {
    const parsed = parseDocumentMarkdown(
      body('[인코딩](a%20b.md), [꺾쇠](<a b.md>), [제목](a.md "설명 b.md")'),
    )
    const docs = [active('market/환율/a b.md'), active('market/환율/a.md')]

    expect(inspectParsed(parsed, { docs })).toEqual([])
  })

  it('표의 서로 다른 셀에 놓인 대괄호 조각은 하나의 링크로 보지 않는다', () => {
    const parsed = parseDocumentMarkdown(
      body('| 첫째 | 둘째 |', '| --- | --- |', '| [표시 | 나머지](a b.md) |'),
    )

    expect(inspectParsed(parsed)).toEqual([])
  })

  it('한 문단에서 표시문이 두 줄에 걸치면 링크가 시작한 원문 줄에 진단한다', () => {
    const parsed = parseDocumentMarkdown(body('앞 문장', '이어서 [표시', '나머지](a b.md)'), 6)

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 8, destination: 'a b.md' },
    ])
  })

  it.each([
    ['큰따옴표 제목', '[글](a b.md "설명")', '[글](<a b.md> "설명")'],
    ['괄호 제목', '[글](a b.md (설명))', '[글](<a b.md> (설명))'],
  ])('%s이 붙은 공백 경로는 제목을 제외한 목적지를 진단한다', (_name, invalid, valid) => {
    const parsed = parseDocumentMarkdown(body(invalid, valid))
    const docs = [active('market/환율/a b.md')]

    expect(summarize(inspectParsed(parsed, { docs }))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 1, destination: 'a b.md' },
    ])
  })

  it('스킴의 콜론을 엔티티로 쓴 외부 주소는 내부 목적지의 공백 위반으로 보고하지 않는다', () => {
    const parsed = parseDocumentMarkdown(body('[글](https&colon;//example.com/a b.md)'))

    expect(inspectParsed(parsed)).toEqual([])
  })

  it.each(['a b.md?x=1', 'a b.md?x=1#h', 'a (b.md', 'a ((b.md'])(
    '파싱할 수 없는 공백 경로 %s를 진단한다',
    (destination) => {
      const parsed = parseDocumentMarkdown(body(`[글](${destination})`))

      expect(summarize(inspectParsed(parsed))).toEqual([
        { code: 'LINK_DESTINATION_INVALID', line: 1, destination },
      ])
    },
  )

  it('정상 링크를 감싼 대괄호는 내부 목적지의 공백 위반으로 보고하지 않는다', () => {
    const parsed = parseDocumentMarkdown(body('[앞 [정상](ok.md) 뒤](a b.md)'))
    const docs = [active('market/환율/ok.md')]

    expect(inspectParsed(parsed, { docs })).toEqual([])
  })

  it('각주 참조 뒤의 괄호는 내부 목적지의 공백 위반으로 보고하지 않는다', () => {
    const parsed = parseDocumentMarkdown(body('[^a](구간 1.md)', '', '[^a]: 각주'))

    expect(inspectParsed(parsed)).toEqual([])
  })

  it('자동 링크 안에서 시작하는 대괄호는 내부 목적지의 공백 위반으로 보고하지 않는다', () => {
    const parsed = parseDocumentMarkdown(body('https://example.com/[x](chapter one.md)'))

    expect(inspectParsed(parsed)).toEqual([])
  })

  it('코드·이스케이프·일반 괄호와 외부 주소는 내부 목적지의 공백 위반으로 보고하지 않는다', () => {
    const parsed = parseDocumentMarkdown(
      body(
        '`[코드](a b.md)` [1](약 3 억) [외부](https://example.com/a b.md)',
        String.raw`\[이스케이프](a b.md)`,
        '',
        '```md',
        '[펜스](a b.md)',
        '```',
        '',
        '    [들여쓰기](a b.md)',
      ),
    )

    expect(inspectParsed(parsed)).toEqual([])
  })

  it('http·https 외부 링크는 `://` 뒤에 URL 로 해석되는 호스트가 있어야 한다', () => {
    const diagnostics = inspectLinks([
      inline('https:example.com', 1),
      inline('https:/example.com', 2),
      inline('https:///example.com', 3),
      inline('https://example.com:65536/', 4),
      inline('https://example.com/a?b#c', 5),
      inline('HTTP://example.com', 6),
      inline('https://user@example.com:8443/', 7),
    ])

    expect(summarize(diagnostics)).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 1, destination: 'https:example.com' },
      { code: 'LINK_DESTINATION_INVALID', line: 2, destination: 'https:/example.com' },
      { code: 'LINK_DESTINATION_INVALID', line: 3, destination: 'https:///example.com' },
      { code: 'LINK_DESTINATION_INVALID', line: 4, destination: 'https://example.com:65536/' },
    ])
  })

  it.each([
    { destination: '', why: '빈 목적지' },
    { destination: 'b.md?x=1', why: '내부 쿼리' },
    { destination: 'b.md?x=1#전망', why: 'fragment 앞의 내부 쿼리' },
    { destination: 'b.md#', why: '빈 fragment' },
    { destination: '#', why: '같은 문서의 빈 fragment' },
    { destination: 'b%E0.md', why: '경로 디코딩 실패' },
    { destination: 'b.md#%E0', why: 'fragment 디코딩 실패' },
    { destination: 'a%2Fb.md', why: '인코딩된 /' },
    { destination: 'a%5Cb.md', why: '인코딩된 \\' },
    { destination: '../../../루트.md', why: '위키 밖으로 나가는 ..' },
    { destination: '/market/환율/b.md', why: '루트 기준 경로' },
    { destination: 'a//b.md', why: '빈 세그먼트' },
    { destination: 'b.md/', why: '끝 / 뒤의 빈 세그먼트' },
    { destination: 'https://', why: '호스트 없는 https' },
  ])('$destination 은 LINK_DESTINATION_INVALID 다($why)', ({ destination }) => {
    expect(summarize(inspectDestination(destination))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 1, destination },
    ])
  })

  it.each([
    { kind: 'image', destination: 'b.md', why: '있는 문서를 가리키는 이미지' },
    { kind: 'image', destination: 'https://example.com/a.png', why: 'https 이미지' },
    { kind: 'html', destination: '<a href="b.md">', why: '있는 문서를 가리키는 HTML 링크' },
    { kind: 'html', destination: '<span id="개요">', why: '수동 id' },
  ] as const)(
    '$kind 링크는 목적지와 무관하게 LINK_DESTINATION_INVALID 다($why)',
    ({ kind, destination }) => {
      const diagnostics = inspectLinks([{ kind, destination, line: 4 }])

      expect(summarize(diagnostics)).toEqual([
        { code: 'LINK_DESTINATION_INVALID', line: 4, destination },
      ])
      expect(diagnostics[0]?.message).toMatch(/이미지/u)
      expect(diagnostics[0]?.message).toMatch(/HTML/u)
    },
  )

  it('같은 ../../ 목적지가 위키 루트 바로 아래 폴더의 문서에서는 위키 밖이다', () => {
    // 같은 목적지가 market/환율/현재.md 에서는 루트.md 로 풀려 통과한다(통과하는 목적지 표).
    expect(summarize(inspectDestination('../../루트.md', { path: 'market/현재.md' }))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 1, destination: '../../루트.md' },
    ])
  })

  it('파싱한 이미지와 HTML 링크도 LINK_DESTINATION_INVALID 다', () => {
    const parsed = parseDocumentMarkdown(body('![그림](b.md) <a href="b.md">b</a>'))

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 1, destination: 'b.md' },
      { code: 'LINK_DESTINATION_INVALID', line: 1, destination: '<a href="b.md">' },
    ])
  })

  it.each([
    {
      name: 'script 태그',
      source: '<ScRiPt>\n스크립트 본문\n</ScRiPt>',
      openingTag: '<ScRiPt>',
      allowed: '<style>\n스타일 본문\n</style>',
    },
    {
      name: 'iframe 태그',
      source: '본문 <iFrAmE title="예시">내용</iFrAmE>',
      openingTag: '<iFrAmE title="예시">',
      allowed: '본문 <span title="예시">내용</span>',
    },
    {
      name: '여러 줄에 걸친 이벤트 속성',
      source: '<DiV\n  title="a > b"\n  ONclick = "예시">\n내용\n</DiV>',
      openingTag: '<DiV\n  title="a > b"\n  ONclick = "예시">',
      allowed: '<div\n  title="onclick=x"\n  data-onclick=x>\n내용\n</div>',
    },
  ])('$name 항목은 실행 가능한 HTML로 보고한다', ({ source, openingTag, allowed }) => {
    const message: unknown = expect.stringContaining('실행 가능한 HTML')

    expect(inspectParsed(parseDocumentMarkdown(source))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 1, destination: openingTag, message },
    ])
    expect(inspectParsed(parseDocumentMarkdown(allowed))).toEqual([])
  })

  it('한 HTML 블록의 여러 위반은 각 여는 태그와 원문 줄에 보고한다', () => {
    const parsed = parseDocumentMarkdown(
      body(
        '<div id="예시">',
        '<script type="module">',
        '스크립트 본문',
        '</script>',
        '<span ONFOCUS>본문</span>',
        '</div>',
      ),
      7,
    )

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 8, destination: '<div id="예시">' },
      { code: 'LINK_DESTINATION_INVALID', line: 9, destination: '<script type="module">' },
      { code: 'LINK_DESTINATION_INVALID', line: 12, destination: '<span ONFOCUS>' },
    ])
  })

  it('코드·주석·자동 링크를 실행 가능한 태그로 보지 않는다', () => {
    const parsed = parseDocumentMarkdown(
      body(
        '`<script>예시</script>`와 <https://example.com/script>',
        '',
        '```html',
        '<iframe></iframe>',
        '```',
        '',
        '<!-- <div onfocus="예시"> -->',
      ),
    )

    expect(inspectParsed(parsed)).toEqual([])
  })

  it.each([
    {
      name: '따옴표가 섞인 속성 뒤의 수동 ID',
      tag: '<span 예"시 id=x>',
      allowed: '<span 예"시 data-id=x>',
    },
    {
      name: '따옴표와 꺾쇠가 섞인 속성 뒤의 이벤트 처리 속성',
      tag: "<span 예'<시 onclick=x>",
      allowed: "<span 예'<시 onclick2=x>",
    },
    {
      name: '점이 있는 태그 이름',
      tag: '<widget.panel onclick=x>',
      allowed: '<widget.panel data-onclick=x>',
    },
    {
      name: 'SVG title의 자식 태그',
      tag: '<span onclick=x>',
      source: '<svg><title><span onclick=x></span></title></svg>',
      allowed: '<svg><title><span on-click=x>내용</span></title></svg>',
    },
  ])('$name 항목은 실제 속성 이름으로 판정한다', ({ tag, source = tag, allowed }) => {
    const invalid = parseDocumentMarkdown(body('<div>', source, '</div>'))
    const valid = parseDocumentMarkdown(body('<div>', allowed, '</div>'))

    expect(summarize(inspectParsed(invalid))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 2, destination: tag },
    ])
    expect(inspectParsed(valid)).toEqual([])
  })

  it('HTML 선언은 첫 닫는 꺾쇠까지 건너뛰고 뒤의 태그를 검사한다', () => {
    const parsed = parseDocumentMarkdown(
      body('<div>', '<![CDATA[ <script> ]]><iframe></iframe>', '</div>'),
    )

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 2, destination: '<iframe>' },
    ])
  })

  it.each([
    { source: '<script\n', destination: '<script' },
    { source: '<div class="예시"\n  id=anc\n\n> 다음 문단\n', destination: '<div class="예시"' },
    { source: '<div\n  onfocus="예시"\n\n> 다음 문단\n', destination: '<div' },
  ])('닫히지 않은 금지 HTML의 여는 줄만 진단한다($destination)', ({ source, destination }) => {
    const parsed = parseDocumentMarkdown(source, 8)

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 9, destination },
    ])
  })

  it.each(['href', 'src', 'id', 'name'])('%s 속성은 값이 없어도 위반이다', (name) => {
    const tag = `<span ${name}>`
    const parsed = parseDocumentMarkdown(body(`본문 ${tag}내용</span>`))

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 1, destination: tag },
    ])
  })

  it('이벤트 속성은 대소문자를 가리지 않고 ASCII 영문자만 일치시킨다', () => {
    const tag = '<div oNcLiCk=x>'
    const parsed = parseDocumentMarkdown(body(tag, '<div onclic\u{212A}=x>', '</div>'))

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_DESTINATION_INVALID', line: 1, destination: tag },
    ])
  })
})

it('색인에 없는 자기 문서의 제목은 활성 문서에서만 앵커가 된다', () => {
  const parsed = parseDocumentMarkdown(body('## 개요', '', '[제목](#개요)'))
  const activeDocument = prepareLinkDocument({ path: 'source.md', parsed, status: 'active' })
  const disabledDocument = { ...activeDocument, status: 'disable' as const }
  const index = buildLinkIndex([])

  const activeDiagnostics = inspectDocumentLinks(activeDocument, index)
  const disabledDiagnostics = inspectDocumentLinks(disabledDocument, index)
  const disabledReason: unknown = expect.stringMatching(/비활성/u)

  expect({ activeDiagnostics, disabledDiagnostics }).toEqual({
    activeDiagnostics: [],
    disabledDiagnostics: [
      {
        code: 'LINK_ANCHOR_MISSING',
        line: 3,
        destination: '#개요',
        message: disabledReason,
      },
    ],
  })
})

describe('허용하지 않는 스킴', () => {
  it.each([
    'javascript:alert(1)',
    'mailto:a@b.c',
    'sftp://example.com',
    'data:text/plain,b',
    'file:///x',
    '//example.com',
    String.raw`C:\x.md`,
  ])('%s 은 LINK_SCHEME_INVALID 다', (destination) => {
    expect(summarize(inspectDestination(destination))).toEqual([
      { code: 'LINK_SCHEME_INVALID', line: 1, destination },
    ])
  })

  it('맨 이메일 주소가 만든 mailto 자동 링크도 LINK_SCHEME_INVALID 다', () => {
    const parsed = parseDocumentMarkdown(body('', '문의는 user@example.com 으로'))

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_SCHEME_INVALID', line: 2, destination: 'mailto:user@example.com' },
    ])
  })
})

describe('대상 문서 누락', () => {
  it.each([
    { destination: '없는.md', why: '색인에 없는 문서' },
    { destination: '없는.md#전망', why: '없는 문서의 fragment(앵커는 따로 보고하지 않는다)' },
    { destination: 'b', why: '확장자 없는 경로(확장자를 추론하지 않는다)' },
    { destination: 'c.md', why: '다른 폴더에만 있는 파일명(파일명으로 찾지 않는다)' },
    { destination: 'B.md', why: '대소문자가 다른 경로' },
    {
      destination: '\u{1112}\u{1161}\u{11AB}\u{1100}\u{1173}\u{11AF}.md',
      why: '색인(NFC)과 유니코드 정규화 형태가 다른(NFD) 한글 경로',
    },
  ])('$destination 은 LINK_TARGET_MISSING 이다($why)', ({ destination }) => {
    expect(summarize(inspectDestination(destination))).toEqual([
      { code: 'LINK_TARGET_MISSING', line: 1, destination },
    ])
  })

  it('같은 링크가 대상을 담은 색인에서는 통과하고 대상을 뺀 색인에서는 LINK_TARGET_MISSING 이다', () => {
    const draft = active('market/환율/초안.md', ['요점'])
    const links = [inline('초안.md#요점', 6)]

    expect(inspectLinks(links, { docs: [...DOCS, draft] })).toEqual([])
    expect(summarize(inspectLinks(links, { docs: DOCS }))).toEqual([
      { code: 'LINK_TARGET_MISSING', line: 6, destination: '초안.md#요점' },
    ])
  })
})

describe('앵커 누락', () => {
  it('인라인 HTML 태그를 뺀 제목 ID로 이동할 수 있다', () => {
    const parsed = parseDocumentMarkdown(body('## 첫<br>둘', '', '[글](#첫둘) [이전 ID](#첫br둘)'))

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_ANCHOR_MISSING', line: 3, destination: '#첫br둘' },
    ])
  })

  it.each([
    { destination: 'b.md#없는-앵커', why: '대상 문서에 없는 fragment' },
    { destination: 'b.md#Dollar-Index', why: '대소문자가 다른 fragment' },
    {
      destination: 'b.md#달러인덱스(DXY)%20메커니즘',
      why: '제목 원문 표기(다시 슬러그화하지 않는다)',
    },
    { destination: 'b.md#^abc', why: '블록 id' },
    { destination: '#^abc', why: '같은 문서의 블록 id' },
    { destination: '#없는-제목', why: '같은 문서에 없는 fragment' },
    { destination: '#큰-제목', why: '같은 문서의 h1(제목 색인은 h2~h6)' },
    { destination: '비활성.md#개요', why: '비활성 문서로의 fragment' },
    { destination: '해독.md#%2523', why: '두 번 디코딩해야 id 와 같은 fragment' },
    { destination: '해독.md#a+b', why: '+ 를 공백으로 바꿔야 id 와 같은 fragment' },
  ])('$destination 은 LINK_ANCHOR_MISSING 이다($why)', ({ destination }) => {
    expect(summarize(inspectDestination(destination))).toEqual([
      { code: 'LINK_ANCHOR_MISSING', line: 1, destination },
    ])
  })

  it('같은 문서 fragment 는 색인이 아니라 검사 중인 문서의 h2~h6 제목과 비교한다', () => {
    const headings = [{ depth: 2, text: '고유 제목', id: '고유-제목', line: 5 }]
    const links = [inline('#고유-제목', 9), inline('#개요', 10)]

    expect(summarize(inspectLinks(links, { headings }))).toEqual([
      { code: 'LINK_ANCHOR_MISSING', line: 10, destination: '#개요' },
    ])
  })

  it('<…> 로 감싼 제목 원문 fragment 는 LINK_ANCHOR_MISSING 이다', () => {
    const parsed = parseDocumentMarkdown(body('[앵커](<b.md#달러인덱스(DXY) 메커니즘>)'))

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_ANCHOR_MISSING', line: 1, destination: 'b.md#달러인덱스(DXY) 메커니즘' },
    ])
  })

  it('각주의 자동 id 는 앵커가 아니고 같은 줄의 제목 id 링크는 통과한다', () => {
    const parsed = parseDocumentMarkdown(
      body(
        '## 본문 제목',
        '',
        '설명[^1] [각주로](#user-content-fn-1) [각주로2](#fn-1) [제목으로](#본문-제목)',
        '',
        '[^1]: 각주 내용',
      ),
    )

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_ANCHOR_MISSING', line: 3, destination: '#user-content-fn-1' },
      { code: 'LINK_ANCHOR_MISSING', line: 3, destination: '#fn-1' },
    ])
  })

  it('각주 정의에서만 나타나는 제목으로 이동하는 링크는 실패한다', () => {
    const parsed = parseDocumentMarkdown(
      body(
        '## 본문 제목',
        '',
        '설명[^1] [각주 제목으로](#각주-제목) [본문 제목으로](#본문-제목)',
        '',
        '[^1]: ## 각주 제목',
      ),
    )

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_ANCHOR_MISSING', line: 3, destination: '#각주-제목' },
    ])
  })
})

describe('진단의 위치·순서·모양', () => {
  it('표·인용·각주 정의 안을 포함한 여러 위반을 원문 줄 순서로 모두 보고하고 진단마다 한국어 사유가 있다', () => {
    const parsed = parseDocumentMarkdown(
      body(
        '## 개요',
        '',
        '[정상](b.md) [없음](없는.md)',
        '',
        '| 표 | 링크 |',
        '| --- | --- |',
        '| a | [앵커](b.md#없는-앵커) |',
        '',
        '> [인용](javascript:alert(1))',
        '',
        '본문[^1]',
        '',
        '[^1]: [각주 안](/market/환율/b.md)',
      ),
      4,
    )

    const diagnostics = inspectParsed(parsed)

    expect(summarize(diagnostics)).toEqual([
      { code: 'LINK_TARGET_MISSING', line: 7, destination: '없는.md' },
      { code: 'LINK_ANCHOR_MISSING', line: 11, destination: 'b.md#없는-앵커' },
      { code: 'LINK_SCHEME_INVALID', line: 13, destination: 'javascript:alert(1)' },
      { code: 'LINK_DESTINATION_INVALID', line: 17, destination: '/market/환율/b.md' },
    ])
    for (const { message } of diagnostics) expect(message).toMatch(/\p{Script=Hangul}/u)
  })

  it('한 줄의 여러 위반을 작성 순서대로 모두 보고한다', () => {
    const parsed = parseDocumentMarkdown(body('[가](없는.md) [나](mailto:a@b.c) [다](b.md#)'))

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_TARGET_MISSING', line: 1, destination: '없는.md' },
      { code: 'LINK_SCHEME_INVALID', line: 1, destination: 'mailto:a@b.c' },
      { code: 'LINK_DESTINATION_INVALID', line: 1, destination: 'b.md#' },
    ])
  })

  it('링크 목록이 줄 순서가 아니어도 진단은 줄 순서다', () => {
    const links = [inline('없는.md', 9), inline('b.md', 5), inline('javascript:x', 2)]

    expect(summarize(inspectLinks(links))).toEqual([
      { code: 'LINK_SCHEME_INVALID', line: 2, destination: 'javascript:x' },
      { code: 'LINK_TARGET_MISSING', line: 9, destination: '없는.md' },
    ])
  })

  it('h1·빈 id 제목·위키링크가 있어도 링크가 모두 맞으면 빈 배열이다(제목·위키링크 규칙은 판정하지 않는다)', () => {
    const parsed = parseDocumentMarkdown(body('# 큰 제목', '', '[[위키]] [정상](b.md)', '', '## ★'))

    expect(inspectParsed(parsed)).toEqual([])
  })

  it('빈 본문은 빈 배열이다', () => {
    expect(inspectParsed(parseDocumentMarkdown(''))).toEqual([])
  })

  it('코드 안의 링크 구문은 판정하지 않고 코드 밖 같은 링크는 판정한다', () => {
    const parsed = parseDocumentMarkdown(
      body(
        '`[코드](없는.md)` 와 [밖](없는.md)',
        '',
        '```',
        '[펜스](없는.md)',
        '```',
        '',
        '    [들여](없는.md)',
      ),
    )

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_TARGET_MISSING', line: 1, destination: '없는.md' },
    ])
  })

  it('입력 파싱 결과와 색인 원본을 바꾸지 않는다', () => {
    const parsed = deepFreeze({
      headings: [{ depth: 2, text: '개요', id: '개요', line: 3 }],
      links: [inline('없는.md', 8), inline('#개요', 4)],
      wikilinks: [{ line: 6, raw: '[[다]]' }],
    })
    const docs = deepFreeze(structuredClone([...DOCS]))
    const parsedBefore = structuredClone(parsed)
    const docsBefore = structuredClone(docs)

    expect(summarize(inspectParsed(parsed, { docs }))).toEqual([
      { code: 'LINK_TARGET_MISSING', line: 8, destination: '없는.md' },
    ])
    expect(parsed).toEqual(parsedBefore)
    expect(docs).toEqual(docsBefore)
  })
})

describe('참조 링크', () => {
  it('정의 하나를 두 곳에서 쓰면 사용 위치마다 그 줄에 보고하고 정의 줄에는 보고하지 않는다', () => {
    const parsed = parseDocumentMarkdown(
      body(
        '[첫째][정의] 문단',
        '',
        '둘째 [정의] 와 [좋은][좋은] 사용',
        '',
        '[정의]: 없는.md#x',
        '[좋은]: b.md',
      ),
    )

    expect(summarize(inspectParsed(parsed))).toEqual([
      { code: 'LINK_TARGET_MISSING', line: 1, destination: '없는.md#x' },
      { code: 'LINK_TARGET_MISSING', line: 3, destination: '없는.md#x' },
    ])
  })
})

describe('아주 긴 목적지', () => {
  it('./ 를 20만 번 붙인 목적지도 예외 없이 판정하고 뒤의 링크 진단을 계속 보고한다', () => {
    const links = [inline(`${'./'.repeat(200_000)}b.md`, 2), inline('없는.md', 5)]

    expect(summarize(inspectLinks(links))).toEqual([
      { code: 'LINK_TARGET_MISSING', line: 5, destination: '없는.md' },
    ])
  })
})
