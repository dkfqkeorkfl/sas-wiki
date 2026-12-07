// 위키 본문 마크다운 검사기(documentMarkdown)의 동작을 합성 문서로 확인한다.
//
// 검사기는 본문(머리말을 뗀 마크다운)을 CommonMark + GFM(표·각주·맨 URL 자동 링크, 취소선은 이중 물결만)
// 으로 파싱해 세 가지를 뽑는다.
// - 제목: 깊이, 평문(제목 노드의 텍스트 내용), 기본 id(평문을 공개 제목 id 규칙 `slug` 에 넣은 값, 접미사
//   없음), 원문 줄.
// - 링크: 종류(inline·reference·autolink·image·html), 목적지(파서가 푼 url 그대로 — `<…>` 는 벗기고
//   백슬래시 이스케이프·엔티티는 풀지만 퍼센트 인코딩은 그대로 둔다), 원문 줄.
// - 남은 위키링크 `[[…]]`: 원문 줄에서 찾는다. 파서의 텍스트 값은 이스케이프를 잃고, 표에서는 raw 파이프가
//   위키링크를 두 셀로 끊기 때문이다. 코드 안과 홀수 개 백슬래시 뒤의 `[[` 는 위키링크가 아니다.
//
// 그리고 한 문서 안에서 끝나는 작성 규칙을 진단한다: 본문 h1(ATX·Setext), 빈 기본 id, 같은 문서의 중복
// 기본 id(접미사로 구분되는 경우도 실패), 남은 위키링크. 진단의 줄은 파서 줄에 본문 시작 줄 오프셋을 더한
// 원문 줄이다.
//
// 기대값은 모두 리터럴이다. 패키지나 구현에서 유도하면 규칙이 바뀌어도 기대가 함께 바뀐다. 코드 블록 제외
// 같은 「없어야 한다」 단언은 코드 밖 같은 구문이 잡히는 단언과 한 문서에 묶어 공허해지지 않게 한다.
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

// 테스트가 요구하는 검사기 표면. 모듈의 타입 선언이 아니라 이 테스트의 계약이다.
interface MarkdownHeading {
  depth: number
  text: string
  id: string
  line: number
}

interface MarkdownLink {
  kind: 'inline' | 'reference' | 'autolink' | 'image' | 'html'
  destination: string
  line: number
}

interface MarkdownWikilink {
  line: number
  raw: string
}

interface ParsedDocumentMarkdown {
  headings: MarkdownHeading[]
  links: MarkdownLink[]
  wikilinks: MarkdownWikilink[]
}

interface DocumentDiagnostic {
  code: string
  line: number
  message: string
  destination?: string
}

interface DocumentMarkdownModule {
  parseDocumentMarkdown: (body: string, bodyLineOffset?: number) => ParsedDocumentMarkdown
  inspectDocumentMarkdown: (parsed: ParsedDocumentMarkdown) => DocumentDiagnostic[]
}

// 검사기를 정적 import 하면 모듈이 없거나 표면이 틀릴 때 파일 전체가 수집 오류로 사라진다. 동적 import 로
// 불러 오류를 붙들어 두었다가 케이스가 모듈을 쓰는 순간 던져 케이스마다 실패하게 한다.
const MODULE_PATH = fileURLToPath(new URL('../documentMarkdown.ts', import.meta.url))

function assertDocumentMarkdownModule(value: unknown): asserts value is DocumentMarkdownModule {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('parseDocumentMarkdown' in value) ||
    typeof value.parseDocumentMarkdown !== 'function' ||
    !('inspectDocumentMarkdown' in value) ||
    typeof value.inspectDocumentMarkdown !== 'function'
  ) {
    throw new TypeError(
      `${MODULE_PATH} 가 parseDocumentMarkdown·inspectDocumentMarkdown 함수를 내보내지 않는다`,
    )
  }
}

async function loadDocumentMarkdown(): Promise<() => DocumentMarkdownModule> {
  try {
    const loaded: unknown = await import(MODULE_PATH)
    assertDocumentMarkdownModule(loaded)
    return () => loaded
  } catch (error: unknown) {
    return () => {
      throw error
    }
  }
}

const documentMarkdown = await loadDocumentMarkdown()

function parse(body: string, bodyLineOffset?: number): ParsedDocumentMarkdown {
  return documentMarkdown().parseDocumentMarkdown(body, bodyLineOffset)
}

function inspect(body: string, bodyLineOffset?: number): DocumentDiagnostic[] {
  const { inspectDocumentMarkdown, parseDocumentMarkdown } = documentMarkdown()
  return inspectDocumentMarkdown(parseDocumentMarkdown(body, bodyLineOffset))
}

/** 줄 목록을 본문으로 잇는다. 배열 위치 + 1 이 본문 줄 번호라 기대 줄을 눈으로 대조할 수 있다. */
function body(...lines: string[]): string {
  return `${lines.join('\n')}\n`
}

function codesAndLines(
  diagnostics: readonly DocumentDiagnostic[],
): { code: string; line: number }[] {
  return diagnostics.map(({ code, line }) => ({ code, line }))
}

function kindsAndLines(links: readonly MarkdownLink[]): { kind: string; line: number }[] {
  return links.map(({ kind, line }) => ({ kind, line }))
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

describe('제목 추출', () => {
  it('h2~h6 제목의 깊이·평문·기본 id·본문 줄을 낸다', () => {
    const source = body(
      '## 환율 전망',
      '',
      '### 금리 *경로*',
      '',
      '#### 세부 `항목`',
      '',
      '##### 다섯',
      '',
      '###### 여섯',
    )

    expect(parse(source).headings).toEqual([
      { depth: 2, text: '환율 전망', id: '환율-전망', line: 1 },
      { depth: 3, text: '금리 경로', id: '금리-경로', line: 3 },
      { depth: 4, text: '세부 항목', id: '세부-항목', line: 5 },
      { depth: 5, text: '다섯', id: '다섯', line: 7 },
      { depth: 6, text: '여섯', id: '여섯', line: 9 },
    ])
  })

  it.each([
    {
      source: '## `npm` *강조* [링크](a.md) &amp; 끝',
      text: 'npm 강조 링크 & 끝',
      id: 'npm-강조-링크--끝',
    },
    { source: '## Q&A 정리', text: 'Q&A 정리', id: 'qa-정리' },
  ])('$source 의 평문은 $text, id 는 $id 다', ({ source, text, id }) => {
    expect(parse(body(source)).headings).toEqual([{ depth: 2, text, id, line: 1 }])
  })

  it('Setext 제목은 = 밑줄이 h1, - 밑줄이 h2 다', () => {
    const source = body('첫째', '===', '', '둘째', '---')

    expect(parse(source).headings).toEqual([
      { depth: 1, text: '첫째', id: '첫째', line: 1 },
      { depth: 2, text: '둘째', id: '둘째', line: 4 },
    ])
  })

  it('인용·목록 안의 제목도 제목이다', () => {
    const source = body('> ## 인용 제목', '', '- ## 목록 제목')

    expect(parse(source).headings).toEqual([
      { depth: 2, text: '인용 제목', id: '인용-제목', line: 1 },
      { depth: 2, text: '목록 제목', id: '목록-제목', line: 3 },
    ])
  })

  it('펜스·들여쓰기 코드, 표 셀, HTML 블록 안의 # 줄은 제목이 아니고 그 밖의 제목만 잡는다', () => {
    const source = body(
      '```text',
      '# 펜스 주석',
      '```',
      '',
      '    # 들여쓰기 주석',
      '',
      '| 열 |',
      '| --- |',
      '| # 셀 |',
      '',
      '<div>',
      '# HTML 안',
      '</div>',
      '',
      '## 실제 제목',
    )

    expect(parse(source).headings).toEqual([
      { depth: 2, text: '실제 제목', id: '실제-제목', line: 15 },
    ])
  })

  it('각주 정의의 문단은 제목이 아니다', () => {
    const source = body('본문[^1]', '', '## 각주 앞 제목', '', '[^1]: 각주 문단')

    expect(parse(source).headings).toEqual([
      { depth: 2, text: '각주 앞 제목', id: '각주-앞-제목', line: 3 },
    ])
  })

  it('추출한 id 는 중복 접미사가 없는 기본 id 다', () => {
    const source = body('## 개요', '', '## 개요', '', '## 개요 1')

    expect(parse(source).headings.map(({ id }) => id)).toEqual(['개요', '개요', '개요-1'])
  })
})

describe('본문 h1 진단', () => {
  it.each([
    { style: 'ATX', source: body('# 제목', '', '본문') },
    { style: 'Setext', source: body('제목', '====', '', '본문') },
  ])('$style h1 을 첫 줄 위치로 실패시킨다', ({ source }) => {
    expect(codesAndLines(inspect(source))).toEqual([{ code: 'HEADING_H1', line: 1 }])
  })

  it('Setext - 밑줄(h2)과 ATX h2 는 h1 진단을 내지 않는다', () => {
    expect(inspect(body('소제목', '---', '', '## 다른 제목'))).toEqual([])
  })

  it('펜스 안 # 줄은 h1 이 아니고 펜스 밖 # 줄만 h1 이다', () => {
    const source = body('```', '# 코드 주석', '```', '', '# 바깥 제목')

    expect(codesAndLines(inspect(source))).toEqual([{ code: 'HEADING_H1', line: 5 }])
  })

  it('h1 은 id 중복 판정에 넣지 않는다', () => {
    const source = body('# 개요', '', '## 개요')

    expect(codesAndLines(inspect(source))).toEqual([{ code: 'HEADING_H1', line: 1 }])
  })
})

describe('빈 제목 id 진단', () => {
  it('내용이 없는 제목과 id 로 바꾸면 모든 글자가 지워지는 제목을 실패시키고 정상 제목은 통과시킨다', () => {
    const source = body('##', '', '## ★', '', '## ?!', '', '## 정상 제목')

    expect(codesAndLines(inspect(source))).toEqual([
      { code: 'HEADING_ID_EMPTY', line: 1 },
      { code: 'HEADING_ID_EMPTY', line: 3 },
      { code: 'HEADING_ID_EMPTY', line: 5 },
    ])
  })
})

describe('중복 제목 id 진단', () => {
  it('같은 기본 id 의 둘째 제목부터 실패하고 메시지가 첫 제목의 원문 줄을 가리킨다', () => {
    // 오프셋 11 을 더해 첫 제목이 원문 12줄이 된다. 다른 줄 번호와 겹치지 않는 값을 골랐다.
    const diagnostics = inspect(body('## 개요', '', '본문', '', '## 개요', '', '## 개요'), 11)

    expect(codesAndLines(diagnostics)).toEqual([
      { code: 'HEADING_ID_DUPLICATE', line: 16 },
      { code: 'HEADING_ID_DUPLICATE', line: 18 },
    ])
    for (const { message } of diagnostics) expect(message).toMatch(/(?<!\d)12(?!\d)/u)
  })

  it('깊이가 달라도 기본 id 가 같으면 중복이다', () => {
    const diagnostics = inspect(body('## 시장 동향', '', '### 시장 동향'))

    expect(codesAndLines(diagnostics)).toEqual([{ code: 'HEADING_ID_DUPLICATE', line: 3 }])
  })

  it('평문이 달라도 기본 id 가 같으면 중복이다', () => {
    const diagnostics = inspect(body('## Q&A', '', '## QA'))

    expect(codesAndLines(diagnostics)).toEqual([{ code: 'HEADING_ID_DUPLICATE', line: 3 }])
  })

  it('중복 접미사(-1)로 구분될 제목도 기본 id 로 판정해 실패시킨다', () => {
    // 접미사 생성기라면 개요·개요-1·개요-1-1 로 모두 달라지지만 기본 id 는 개요·개요·개요-1 이다.
    const diagnostics = inspect(body('## 개요', '', '## 개요', '', '## 개요 1'))

    expect(codesAndLines(diagnostics)).toEqual([{ code: 'HEADING_ID_DUPLICATE', line: 3 }])
  })

  it('기본 id 가 다르면 중복이 아니다', () => {
    expect(inspect(body('## 개요', '', '## 개요 요약'))).toEqual([])
  })
})

describe('남은 위키링크', () => {
  it('본문의 위키링크를 원문 그대로 줄과 함께 추출하고 실패시킨다', () => {
    const source = body('앞 [[대상]] 뒤', '', '[[폴더/대상#앵커|표시]] 문장')

    expect(parse(source).wikilinks).toEqual([
      { line: 1, raw: '[[대상]]' },
      { line: 3, raw: '[[폴더/대상#앵커|표시]]' },
    ])
    expect(codesAndLines(inspect(source))).toEqual([
      { code: 'WIKILINK_REMAINS', line: 1 },
      { code: 'WIKILINK_REMAINS', line: 3 },
    ])
  })

  it('한 줄의 여러 위키링크를 각각 잡는다', () => {
    expect(parse(body('[[가]] 와 [[나]]')).wikilinks).toEqual([
      { line: 1, raw: '[[가]]' },
      { line: 1, raw: '[[나]]' },
    ])
  })

  it('표 셀 안의 raw 파이프 위키링크를 한 건으로 잡는다', () => {
    const source = body('| 열 | 값 |', '| --- | --- |', '| [[a|b]] | c |')

    expect(parse(source).wikilinks).toEqual([{ line: 3, raw: '[[a|b]]' }])
    expect(codesAndLines(inspect(source))).toEqual([{ code: 'WIKILINK_REMAINS', line: 3 }])
  })

  it('인라인·펜스·들여쓰기 코드 안은 제외하고 같은 줄의 코드 밖 위키링크는 잡는다', () => {
    const source = body(
      '`[[인라인]]` 과 [[밖]]',
      '',
      '```text',
      '[[펜스]]',
      '```',
      '',
      '    [[들여쓰기]]',
    )

    expect(parse(source).wikilinks).toEqual([{ line: 1, raw: '[[밖]]' }])
  })

  it('홀수 개 백슬래시 뒤의 [[ 는 이스케이프 예시이고 짝수 개 뒤는 위키링크다', () => {
    const source = body(
      String.raw`\[[하나]]`,
      String.raw`\\[[둘]]`,
      String.raw`\\\[[셋]]`,
      String.raw`\[\[예시\]\]`,
    )

    expect(parse(source).wikilinks).toEqual([{ line: 2, raw: '[[둘]]' }])
  })
})

describe('링크 추출', () => {
  it('인라인 링크의 목적지와 줄을 낸다(한 줄의 여러 링크 포함)', () => {
    expect(parse(body('[가](a.md) 와 [나](https://example.com/x)')).links).toEqual([
      { kind: 'inline', destination: 'a.md', line: 1 },
      { kind: 'inline', destination: 'https://example.com/x', line: 1 },
    ])
  })

  it('표 셀·인용·목록·각주 정의 안의 링크도 낸다', () => {
    const source = body(
      '| 열 |',
      '| --- |',
      '| [표](t.md) |',
      '',
      '> [인용](q.md)',
      '',
      '- [목록](l.md)',
      '',
      '각주 참조[^1]',
      '',
      '[^1]: [각주](f.md)',
    )

    expect(parse(source).links).toEqual([
      { kind: 'inline', destination: 't.md', line: 3 },
      { kind: 'inline', destination: 'q.md', line: 5 },
      { kind: 'inline', destination: 'l.md', line: 7 },
      { kind: 'inline', destination: 'f.md', line: 11 },
    ])
  })

  it('목적지는 <…> 를 벗기고 이스케이프·엔티티를 풀되 퍼센트 인코딩은 그대로 둔 값이다', () => {
    const source = body(
      '[a](<공백 경로.md>)',
      '[b](27.%20원화%20강세.md)',
      '[c](a(b).md)',
      String.raw`[d](\(x\).md)`,
      '[e](A&amp;B.md)',
      '[f](../폴더/문서.md#한글-제목)',
    )

    expect(parse(source).links).toEqual([
      { kind: 'inline', destination: '공백 경로.md', line: 1 },
      { kind: 'inline', destination: '27.%20원화%20강세.md', line: 2 },
      { kind: 'inline', destination: 'a(b).md', line: 3 },
      { kind: 'inline', destination: '(x).md', line: 4 },
      { kind: 'inline', destination: 'A&B.md', line: 5 },
      { kind: 'inline', destination: '../폴더/문서.md#한글-제목', line: 6 },
    ])
  })

  it('참조 링크는 사용 위치마다 정의의 목적지로 한 건이고 정의 없는 참조·쓰이지 않는 정의는 링크가 아니다', () => {
    const source = body(
      '[전체][참조] 와 [참조] 와 [없음][모름]',
      '',
      '[참조]: target.md#x',
      '[안씀]: unused.md',
    )

    expect(parse(source).links).toEqual([
      { kind: 'reference', destination: 'target.md#x', line: 1 },
      { kind: 'reference', destination: 'target.md#x', line: 1 },
    ])
  })

  it('맨 URL·이메일·<…> 는 autolink 이고 같은 URL 을 쓴 인라인 링크는 inline 이다', () => {
    const source = body(
      'https://example.com 과 [https://example.com](https://example.com)',
      '',
      '<https://example.org> 와 user@example.com',
    )

    expect(parse(source).links).toEqual([
      { kind: 'autolink', destination: 'https://example.com', line: 1 },
      { kind: 'inline', destination: 'https://example.com', line: 1 },
      { kind: 'autolink', destination: 'https://example.org', line: 3 },
      { kind: 'autolink', destination: 'mailto:user@example.com', line: 3 },
    ])
  })

  it('www 로 시작하는 맨 주소도 스킴을 붙인 autolink 다', () => {
    // GFM 은 www 맨 주소에 http 스킴을 붙인다. 스킴 판정은 링크 검사기의 몫이라 여기서는 주소만 본다.
    const links = parse(body('앞 www.example.com 뒤')).links

    expect(kindsAndLines(links)).toEqual([{ kind: 'autolink', line: 1 }])
    expect(links[0]?.destination).toMatch(/^https?:\/\/www\.example\.com$/u)
  })

  it('이미지와 이미지 참조는 image 이고 이미지 참조의 목적지는 정의의 목적지다', () => {
    const source = body('![그림](p.png) ![참조 그림][그림]', '', '[그림]: q.png')

    expect(parse(source).links).toEqual([
      { kind: 'image', destination: 'p.png', line: 1 },
      { kind: 'image', destination: 'q.png', line: 1 },
    ])
  })

  it('href·src·id 를 담은 raw HTML 은 html 이고 <br> 같은 무관한 HTML 은 링크가 아니다', () => {
    const source = body(
      '<a href="x.md">x</a> <br> <img src="z.png"> <span id="anc">s</span>',
      '',
      '<div id="블록">',
      '본문',
      '</div>',
    )

    expect(kindsAndLines(parse(source).links)).toEqual([
      { kind: 'html', line: 1 },
      { kind: 'html', line: 1 },
      { kind: 'html', line: 1 },
      { kind: 'html', line: 3 },
    ])
  })

  it('인라인·펜스·들여쓰기 코드 안의 [x](y) 는 링크가 아니고 코드 밖 같은 구문은 링크다', () => {
    const source = body(
      '`[인라인](a.md)` 과 [밖](b.md)',
      '',
      '```text',
      '[펜스](c.md)',
      '```',
      '',
      '    [들여쓰기](d.md)',
    )

    expect(parse(source).links).toEqual([{ kind: 'inline', destination: 'b.md', line: 1 }])
  })

  it('빈 본문과 제목·링크가 없는 본문은 빈 결과이고 진단이 없다', () => {
    const empty = { headings: [], links: [], wikilinks: [] }

    expect(parse('')).toEqual(empty)
    expect(parse(body('평범한 문단.'))).toEqual(empty)
    expect(inspect('')).toEqual([])
  })
})

describe('제목 안 이미지·인라인 HTML', () => {
  it('제목 평문은 이미지 대체 글을 담고 같은 이미지는 image 링크로도 잡힌다', () => {
    const parsed = parse(body('## 제목 ![대체 글](그림.png)'))

    expect(parsed.headings).toEqual([
      { depth: 2, text: '제목 대체 글', id: '제목-대체-글', line: 1 },
    ])
    expect(parsed.links).toEqual([{ kind: 'image', destination: '그림.png', line: 1 }])
  })

  it('제목 평문은 인라인 HTML 원문을 담고 같은 태그는 html 링크로도 잡힌다', () => {
    const parsed = parse(body('## 제목 <span id="x">a</span>'))

    expect(parsed.headings).toEqual([
      { depth: 2, text: '제목 <span id="x">a</span>', id: '제목-span-idxaspan', line: 1 },
    ])
    expect(kindsAndLines(parsed.links)).toEqual([{ kind: 'html', line: 1 }])
  })
})

describe('원문 줄 번호', () => {
  const source = body('# 큰 제목', '', '[링크](a.md) [[위키]]', '', '## 소제목')

  it('bodyLineOffset 을 제목·링크·위키링크·진단의 줄에 모두 더한다', () => {
    const parsed = parse(source, 7)

    expect(parsed.headings.map(({ line }) => line)).toEqual([8, 12])
    expect(parsed.links.map(({ line }) => line)).toEqual([10])
    expect(parsed.wikilinks).toEqual([{ line: 10, raw: '[[위키]]' }])
    expect(codesAndLines(inspect(source, 7))).toEqual([
      { code: 'HEADING_H1', line: 8 },
      { code: 'WIKILINK_REMAINS', line: 10 },
    ])
  })

  it('오프셋을 생략하면 0 과 같고 줄은 본문 기준이다', () => {
    expect(parse(source).headings.map(({ line }) => line)).toEqual([1, 5])
    expect(parse(source)).toEqual(parse(source, 0))
  })

  it('CRLF 개행도 LF 와 같은 줄 번호를 낸다', () => {
    const parsed = parse('## 가\r\n\r\n[링크](a.md)\r\n\r\n[[위키]]\r\n')

    expect(parsed.headings).toEqual([{ depth: 2, text: '가', id: '가', line: 1 }])
    expect(parsed.links).toEqual([{ kind: 'inline', destination: 'a.md', line: 3 }])
    expect(parsed.wikilinks).toEqual([{ line: 5, raw: '[[위키]]' }])
  })
})

describe('취소선', () => {
  it('단일 물결은 취소선이 아니라 제목 평문에 남고 이중 물결만 취소선이다', () => {
    expect(parse(body('## 1~3월 ~a~ 와 ~~b~~')).headings).toEqual([
      { depth: 2, text: '1~3월 ~a~ 와 b', id: '13월-a-와-b', line: 1 },
    ])
  })
})

describe('진단의 모양과 순서', () => {
  it('진단은 원문 줄 순서이고 진단마다 한국어 사유 메시지가 있다', () => {
    const diagnostics = inspect(
      body('[[위키]]', '', '# 큰 제목', '', '## 개요', '', '## ★', '', '## 개요'),
    )

    expect(codesAndLines(diagnostics)).toEqual([
      { code: 'WIKILINK_REMAINS', line: 1 },
      { code: 'HEADING_H1', line: 3 },
      { code: 'HEADING_ID_EMPTY', line: 7 },
      { code: 'HEADING_ID_DUPLICATE', line: 9 },
    ])
    for (const { message } of diagnostics) expect(message).toMatch(/\p{Script=Hangul}/u)
  })

  it('직접 만든 파싱 결과도 판정하고 입력을 바꾸지 않는다', () => {
    const parsed = deepFreeze({
      headings: [
        { depth: 2, text: '가', id: '가', line: 4 },
        { depth: 3, text: '가', id: '가', line: 9 },
        { depth: 1, text: '나', id: '나', line: 2 },
      ],
      links: [],
      wikilinks: [{ line: 6, raw: '[[다]]' }],
    })
    const before = structuredClone(parsed)

    expect(codesAndLines(documentMarkdown().inspectDocumentMarkdown(parsed))).toEqual([
      { code: 'HEADING_H1', line: 2 },
      { code: 'WIKILINK_REMAINS', line: 6 },
      { code: 'HEADING_ID_DUPLICATE', line: 9 },
    ])
    expect(parsed).toEqual(before)
  })
})

describe('위치 정보가 없는 노드', () => {
  it('엔티티로 쪼개진 www 주소처럼 파서가 위치 없이 만든 링크도 예외 없이 감싼 블록의 줄로 낸다', () => {
    const source = body('앞 www&#46;example.com 뒤', '', '## 제목', '', '[가](a.md)')

    const parsed = parse(source)

    expect(parsed.headings).toEqual([{ depth: 2, text: '제목', id: '제목', line: 3 }])
    expect(kindsAndLines(parsed.links)).toEqual([
      { kind: 'autolink', line: 1 },
      { kind: 'inline', line: 5 },
    ])
    expect(parsed.links[0]?.destination).toMatch(/^https?:\/\/www\.example\.com$/u)
    expect(parsed.links[1]?.destination).toBe('a.md')
  })
})

describe('UTF-16 코드 단위와 선두 BOM', () => {
  it('이모지가 든 코드 범위를 가려도 뒤쪽 위키링크의 위치가 밀리지 않는다', () => {
    expect(parse(body('`😀` `x`[[가]]')).wikilinks).toEqual([{ line: 1, raw: '[[가]]' }])
  })

  it('선두 BOM 이 있어도 인라인 링크는 inline 이다', () => {
    expect(parse(body('\u{FEFF}[링크](a.md)')).links).toEqual([
      { kind: 'inline', destination: 'a.md', line: 1 },
    ])
  })

  it('선두 BOM 이 있어도 코드 범위 밖의 첫 위키링크를 잡는다', () => {
    expect(parse(body('\u{FEFF}[[밖]]`코드`')).wikilinks).toEqual([{ line: 1, raw: '[[밖]]' }])
  })
})

describe('위키링크 탐색', () => {
  it('이스케이프된 시작 괄호 뒤의 실제 위키링크를 놓치지 않는다', () => {
    const source = body(String.raw`\[[예시 [[실제]]`)

    expect(parse(source).wikilinks).toEqual([{ line: 1, raw: '[[실제]]' }])
  })

  it('닫는 괄호 없이 [ 가 2만 개 이어지는 줄도 위키링크 없이 끝난다', () => {
    const source = body('['.repeat(20_000))

    expect(parse(source).wikilinks).toEqual([])
  })

  it('코드 스팬이 든 위키링크의 raw 는 가린 사본이 아니라 원문 그대로다', () => {
    expect(parse(body('[[앞 `코드` 뒤]]')).wikilinks).toEqual([
      { line: 1, raw: '[[앞 `코드` 뒤]]' },
    ])
  })
})

describe('위치 없는 노드의 줄', () => {
  it('여러 줄 문단 안에서 쪼개진 주소는 문단의 시작 줄을 따른다', () => {
    // 파서는 이 문단의 모든 인라인 노드에서 위치를 지운다. 알 수 있는 가장 가까운 위치는 문단의 시작 줄이다.
    const source = body('## 제목', '', '앞 문장', '둘째 www&#46;example.com 뒤')

    expect(kindsAndLines(parse(source).links)).toEqual([{ kind: 'autolink', line: 3 }])
  })

  it('위치가 있는 강조 노드 안에서 쪼개진 주소는 그 강조의 시작 줄을 따른다', () => {
    // 문단은 1줄에서 시작하지만 위치를 가진 가장 가까운 조상은 2줄에서 시작하는 강조다.
    const source = body('시작 줄', '*강조 www&#46;example.com 끝* 후')

    expect(kindsAndLines(parse(source).links)).toEqual([{ kind: 'autolink', line: 2 }])
  })
})

describe('선두 BOM 이 여럿인 본문', () => {
  const bom = '\u{FEFF}'

  it.each([
    { count: 2, prefix: `${bom}${bom}` },
    { count: 3, prefix: `${bom}${bom}${bom}` },
  ])('BOM $count 개가 앞서도 인라인 링크는 inline 이고 줄은 그대로다', ({ prefix }) => {
    const source = body(`${prefix}[링크](a.md)`, '', '[[위키]]')

    const parsed = parse(source)

    expect(parsed.links).toEqual([{ kind: 'inline', destination: 'a.md', line: 1 }])
    expect(parsed.wikilinks).toEqual([{ line: 3, raw: '[[위키]]' }])
  })

  it('BOM 두 개 뒤 코드 스팬 바로 앞의 위키링크를 잡는다', () => {
    const source = body(`${bom}${bom}[[밖]]\`코드\``)

    expect(parse(source).wikilinks).toEqual([{ line: 1, raw: '[[밖]]' }])
  })
})
