// @vitest-environment node
//
// scripts/lib/parse.ts (순수 파싱 함수)
// 대상: parseFrontmatterYaml · slugifyHeading
// 무변경 포팅 회귀 고정: 알고리즘 개선이 아니라 기존 빌드 파서의 순수 함수를
//   export 가능한 형태로 옮긴 뒤에도 동일 동작을 보장하는 계약.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  derivePathAndBreadcrumb,
  extractFrontmatterField,
  extractHeadingsWithLines,
  extractWikilinks,
  findFrontmatterFieldLine,
  hasReadableFrontmatter,
  parseFrontmatterYaml,
  parseMarkdownFile,
  slugifyHeading,
  upsertFrontmatterField,
} from '../parse.ts'
import { isPlainObject } from '../schemaValidator.ts'

const WIKI_DIR = path.join('/repo', 'wiki')

describe('parseFrontmatterYaml', () => {
  it('스칼라 + flow list + 1단계 중첩(meta) 을 객체로 파싱한다', () => {
    const yaml =
      "title: 삼성전자\ntype: company\nstatus: active\ntags: [반도체]\nmeta:\n  ticker: '005930'"

    const result = parseFrontmatterYaml(yaml, 'wiki/company/samsung.md')

    expect(result).toEqual({
      meta: { ticker: '005930' },
      status: 'active',
      tags: ['반도체'],
      title: '삼성전자',
      type: 'company',
    })
  })

  it('빈 frontmatter 문자열은 빈 객체를 반환한다', () => {
    expect(parseFrontmatterYaml('', 'wiki/x.md')).toEqual({})
  })

  it('meta 미기재 시 meta 키를 만들지 않는다(누락 보존)', () => {
    // 2번째 케이스: 하드코딩 리턴 방지 — 첫 케이스와 다른 키 집합을 요구.
    const result = parseFrontmatterYaml('title: 개념문서\ntype: concept\nstatus: active', 'x.md')

    expect(result).toEqual({ status: 'active', title: '개념문서', type: 'concept' })
    expect('meta' in result).toBe(false)
  })
})

const ownPrototype = (object: object) => {
  const value: unknown = Object.getOwnPropertyDescriptor(object, '__proto__')?.value
  return value
}

function expectDataKey(object: object, value: unknown) {
  expect(Object.getPrototypeOf(object)).toBe(Object.prototype)
  expect(Object.hasOwn(object, '__proto__')).toBe(true)
  expect(ownPrototype(object)).toEqual(value)
}

describe('parseFrontmatterYaml — `__proto__` 는 일반 데이터 키다', () => {
  // `object[key] = value` 는 키가 `__proto__` 면 값을 저장하지 않고 프로토타입을 바꾼다. 값이 객체나
  //   배열이나 null 이면 프로토타입이 교체되고, 문자열이면 키가 조용히 사라진다. 대입 자리마다 값의
  //   모양이 달라서 입력을 자리별로 나눈다. 한 자리만 고쳐서는 이 묶음이 초록이 되지 않는다.

  it('블록 매핑 값: 프로토타입이 그대로이고 `meta` 가 상속되지 않는다', () => {
    const result = parseFrontmatterYaml('__proto__:\n  meta: {secret: inherited}\nstatus: active')

    expectDataKey(result, { meta: { secret: 'inherited' } })
    expect(result.meta).toBeUndefined()
    expect(result.status).toBe('active')
  })

  it('한 줄 값(flow list): 프로토타입을 배열로 바꾸지 않는다', () => {
    const result = parseFrontmatterYaml('__proto__: [a, b]\nstatus: active')

    expectDataKey(result, ['a', 'b'])
    expect(result.length).toBeUndefined()
    expect(result.status).toBe('active')
  })

  it('한 줄 값(문자열): 키를 잃지 않는다', () => {
    const result = parseFrontmatterYaml('__proto__: plain\nstatus: active')

    expectDataKey(result, 'plain')
    expect(result.status).toBe('active')
  })

  it('값 없는 키: 프로토타입을 null 로 지우지 않는다', () => {
    const result = parseFrontmatterYaml('__proto__:\nstatus: active')

    expectDataKey(result, null)
    expect(result.status).toBe('active')
  })

  it('블록 리스트 값: 프로토타입을 배열로 바꾸지 않는다', () => {
    const result = parseFrontmatterYaml('__proto__:\n  - a\n  - b\nstatus: active')

    expectDataKey(result, ['a', 'b'])
    expect(result.length).toBeUndefined()
    expect(result.status).toBe('active')
  })

  it('중첩 매핑 안의 키: `meta` 의 프로토타입을 바꾸지 않는다', () => {
    const { meta } = parseFrontmatterYaml('meta:\n  __proto__: [a]\n  asOf: 2026-01-01')

    if (!isPlainObject(meta)) throw new Error('meta가 객체가 아니다')
    expectDataKey(meta, ['a'])
    expect(meta.length).toBeUndefined()
    expect(meta.asOf).toBe('2026-01-01')
  })

  it('flow 매핑 안의 키: 값 객체의 프로토타입을 바꾸지 않는다', () => {
    const { meta } = parseFrontmatterYaml('meta: {__proto__: [a], asOf: 2026-01-01}')

    if (!isPlainObject(meta)) throw new Error('meta가 객체가 아니다')
    expectDataKey(meta, ['a'])
    expect(meta.length).toBeUndefined()
    expect(meta.asOf).toBe('2026-01-01')
  })
})

// breadcrumb 은 **문서 슬러그를 포함**한다.
//   현행은 폴더만 낸다(`['company']`) → 신 계약은 `['company','삼성전자']`.
//   경로는 `breadcrumb.join('/')` 로 **유도**한다 — 계약에 문자열 path 필드는 없다(README · 계층).
describe('derivePathAndBreadcrumb (breadcrumb = 폴더들 + 문서 슬러그)', () => {
  it('중첩 문서의 breadcrumb 마지막 원소가 문서 슬러그다', () => {
    const derived = derivePathAndBreadcrumb(path.join(WIKI_DIR, 'company', '삼성전자.md'), WIKI_DIR)

    expect(derived).toEqual({ breadcrumb: ['company', '삼성전자'], path: 'company/삼성전자' })
  })

  it('루트 문서의 breadcrumb 은 ["<슬러그>"] 다(빈 배열이 아니다)', () => {
    // 2번째 케이스: 폴더만 담던 구 구현이면 여기서 `[]` 가 나온다 — 의미 반전의 핵심.
    const derived = derivePathAndBreadcrumb(path.join(WIKI_DIR, 'index.md'), WIKI_DIR)

    expect(derived.breadcrumb).toEqual(['index'])
    expect(derived.path).toBe('index')
  })

  it('breadcrumb.join("/") === path 다(불변식 5 의 전제)', () => {
    const derived = derivePathAndBreadcrumb(path.join(WIKI_DIR, 'a', 'b', 'c.md'), WIKI_DIR)

    expect(derived.breadcrumb).toEqual(['a', 'b', 'c'])
    expect(derived.breadcrumb.join('/')).toBe(derived.path)
  })
})

describe('slugifyHeading', () => {
  it('공백을 하이픈으로, 대문자를 소문자로 정규화한다(한글 보존)', () => {
    expect(slugifyHeading('삼성전자 HBM 공급')).toBe('삼성전자-hbm-공급')
  })

  it('특수문자를 제거하고 연속 하이픈을 접는다', () => {
    // 2번째 케이스: 특수문자 스트립·하이픈 접기 의도를 노출(하드코딩으로 통과 불가).
    expect(slugifyHeading('Q4 2025! Report?')).toBe('q4-2025-report')
  })
})

describe('extractHeadingsWithLines — 앵커 중복 접미사', () => {
  it('중복 heading 은 문서별 카운터로 -2 부터 접미사를 받는다(한글 포함)', () => {
    const body = [
      '## 공급망',
      '',
      '문단 1.',
      '',
      '## 공급망',
      '',
      '문단 2.',
      '',
      '## 삼성전자 HBM',
      '',
      '끝.',
    ].join('\n')

    expect(extractHeadingsWithLines(body).map((heading) => heading.anchor)).toEqual([
      '공급망',
      '공급망-2',
      '삼성전자-hbm',
    ])
  })
})

describe('extractWikilinks — `[[대상#앵커|표시]]` 를 세 부분으로 나눈다', () => {
  it.each([
    ['[[삼성전자]]', { targetRaw: '삼성전자', anchorRaw: undefined, display: undefined }],
    [
      '[[company/삼성전자#메모리-로드맵]]',
      { targetRaw: 'company/삼성전자', anchorRaw: '메모리-로드맵', display: undefined },
    ],
    [
      '[[HBM|고대역폭 메모리]]',
      { targetRaw: 'HBM', anchorRaw: undefined, display: '고대역폭 메모리' },
    ],
    ['[[#개요]]', { targetRaw: '', anchorRaw: '개요', display: undefined }],
    [
      '[[ 삼성전자 # 사업 부문 | 사업 ]]',
      { targetRaw: '삼성전자', anchorRaw: '사업 부문', display: '사업' },
    ],
  ])('%s', (raw, parts) => {
    expect(extractWikilinks(`앞 문장 ${raw} 뒤 문장`)).toEqual([{ raw, ...parts }])
  })

  it('본문의 링크를 나온 순서대로 모두 낸다', () => {
    const body = '[[가]] 와 [[나#절]] 을 본다.\n\n다음 줄의 [[다|표시]].\n'

    expect(extractWikilinks(body).map(({ raw }) => raw)).toEqual([
      '[[가]]',
      '[[나#절]]',
      '[[다|표시]]',
    ])
  })

  it('대괄호 하나짜리 링크와 닫히지 않은 링크는 위키링크가 아니다', () => {
    expect(extractWikilinks('[일반 링크](https://example.com) 와 [[닫히지 않음')).toEqual([])
  })
})

// parseMarkdownFile — body 선행 공백 처리. 결함(재현됨): 프론트매터 뒤 남는 공백을 `\s+`(개행·탭·
//   스페이스 전부 포함) 하나로 뭉뚱그려 벗기면, "빈 줄 뒤 들여쓰기 코드로 시작하는 body" 에서
//   그 들여쓰기까지 함께 사라진다 — 마크다운에서 4-space 들여쓰기는 코드블록 의미를 가지므로 그
//   손상은 렌더 결과를 바꾼다. 고친 정규식은 "공백/탭만 있다가 개행으로 끝나는 줄"(빈 줄)만 반복
//   제거하고, 그 뒤 처음 나오는 비-빈 줄의 선행 공백(들여쓰기)은 절대 건드리지 않는다.
describe('parseMarkdownFile — body 선행 공백은 빈 줄만 제거하고 들여쓰기는 보존한다', () => {
  const tmpDirs: string[] = []
  afterEach(() => {
    let dir
    while ((dir = tmpDirs.pop()) !== undefined) {
      rmSync(dir, { force: true, recursive: true })
    }
  })

  function writeTempDoc(raw: string) {
    const dir = mkdtempSync(path.join(tmpdir(), 'parse-body-'))
    tmpDirs.push(dir)
    const filePath = path.join(dir, 'doc.md')
    writeFileSync(filePath, raw, 'utf8')
    return filePath
  }

  it.each([
    {
      name: '빈 줄 하나 뒤 4-space 들여쓰기 코드로 시작하는 body 는 들여쓰기가 보존된다(재현: 예전엔 소실)',
      raw: '---\ntitle: 테스트\ntype: concept\nstatus: active\n---\n\n    const x = 1;\n다음 줄이다.\n',
      firstLine: '    const x = 1;',
    },
    {
      name: '빈 줄이 전혀 없이 들여쓰기 코드로 바로 시작하는 body 도 들여쓰기가 보존된다',
      raw: '---\ntitle: 테스트\ntype: concept\nstatus: active\n---\n    const y = 2;\n다음 줄이다.\n',
      firstLine: '    const y = 2;',
    },
    {
      name: '빈 줄(공백만 있는 줄 포함) 뒤 들여쓰기 없는 본문은 그 빈 줄만 사라진다(회귀 방지 — 실 vault 형태)',
      raw: '---\ntitle: 테스트\ntype: concept\nstatus: active\n---\n   \n## 개요\n\n본문.\n',
      firstLine: '## 개요',
    },
    {
      name: '연속된 빈 줄(공백만 있는 줄 포함)은 전부 제거되고 첫 들여쓰기 콘텐츠 줄만 남는다',
      raw: '---\ntitle: 테스트\ntype: concept\nstatus: active\n---\n\n  \n\n    들여쓰기 본문.\n',
      firstLine: '    들여쓰기 본문.',
    },
  ])('$name', ({ raw, firstLine }) => {
    const parsed = parseMarkdownFile(writeTempDoc(raw))

    if (parsed === null) throw new Error('문서를 파싱하지 못했다')
    expect(parsed.body.startsWith(firstLine)).toBe(true)
    expect(raw.split('\n')[parsed.bodyLineOffset]).toBe(firstLine)
  })
})

// 필드 패턴은 테스트 로컬 리터럴이다(캡처 그룹 1 = 콜론 뒤 원시 값).
const ID_LINE = /^id[ \t]*:(.*)$/u
const TITLE_LINE = /^title[ \t]*:(.*)$/u
const ID = '0192f0c0-8000-7000-8000-0123456789ab'
const OTHER_ID = '0192f0c1-0000-7000-b000-000000000003'

describe('extractFrontmatterField — 패턴으로 지정한 frontmatter 필드 한 개의 값', () => {
  it('일치한 정규식에 값 캡처 그룹이 없으면 TypeError를 던진다', () => {
    const md = `---\nid: '${ID}'\n---\n`

    expect(() => extractFrontmatterField(md, /^id:/mu)).toThrow(TypeError)
    expect(() => extractFrontmatterField(md, /^id:/mu)).toThrow(
      'frontmatter 필드 정규식에 값 캡처 그룹이 필요합니다',
    )
  })

  it('parseFrontmatterYaml 과 같은 스칼라 규칙으로 값을 해석한다(따옴표 제거)', () => {
    const md = `---\nid: '${ID}'\ntitle: "삼성전자"\n---\n\n본문\n`

    expect(extractFrontmatterField(md, ID_LINE)).toBe(ID)
    expect(extractFrontmatterField(md, TITLE_LINE)).toBe('삼성전자')
  })

  it('따옴표 모양만 다른 같은 값은 같은 값으로 읽힌다', () => {
    const single = extractFrontmatterField(`---\nid: '${ID}'\n---\n`, ID_LINE)
    const double = extractFrontmatterField(`---\nid: "${ID}"\n---\n`, ID_LINE)
    const bare = extractFrontmatterField(`---\nid: ${ID}\n---\n`, ID_LINE)

    expect(new Set([single, double, bare])).toEqual(new Set([ID]))
  })

  it('값이 비었거나 null 표기면 null 이다', () => {
    expect(extractFrontmatterField('---\nid:\ntitle: x\n---\n', ID_LINE)).toBeNull()
    expect(extractFrontmatterField("---\nid: ''\n---\n", ID_LINE)).toBe('')
    expect(extractFrontmatterField('---\nid: ~\n---\n', ID_LINE)).toBeNull()
  })

  it('필드 줄이 없거나 frontmatter 자체가 없으면 undefined 다', () => {
    expect(extractFrontmatterField('---\ntitle: x\n---\n', ID_LINE)).toBeUndefined()
    expect(extractFrontmatterField(`id: ${ID}\n\n본문\n`, ID_LINE)).toBeUndefined()
  })

  it('본문의 같은 모양 줄은 무시한다(frontmatter 블록 안만 본다)', () => {
    const md = `---\ntitle: x\n---\n\nid: ${ID}\n`

    expect(extractFrontmatterField(md, ID_LINE)).toBeUndefined()
  })

  it('같은 키가 두 번 나오면 뒤의 값을 쓴다(parseFrontmatterYaml 의 덮어쓰기 규칙)', () => {
    const md = `---\nid: ${ID}\ntitle: x\nid: ${OTHER_ID}\n---\n`

    expect(extractFrontmatterField(md, ID_LINE)).toBe(OTHER_ID)
    expect(parseFrontmatterYaml(`id: ${ID}\ntitle: x\nid: ${OTHER_ID}`).id).toBe(OTHER_ID)
  })

  it('CRLF 줄끝도 읽는다', () => {
    expect(extractFrontmatterField(`---\r\nid: '${ID}'\r\ntitle: x\r\n---\r\n`, ID_LINE)).toBe(ID)
  })

  it('frontmatter 가 parseFrontmatterYaml 로 해석되지 않으면 필드를 읽지 않는다(throw 하지 않는다)', () => {
    // 검증기가 문서로 인정하지 않는 frontmatter 에서 뽑은 값은 그 문서의 값이 아니다.
    const md = `---\nid: ${ID}\n  broken-indent: 1\n콜론 없는 줄\n---\n`

    expect(() => parseFrontmatterYaml(`id: ${ID}\n  broken-indent: 1\n콜론 없는 줄`)).toThrow()
    expect(extractFrontmatterField(md, ID_LINE)).toBeUndefined()
  })

  it('닫는 --- 가 빠진 문서에서 본문의 id: 예시를 frontmatter 값으로 읽지 않는다', () => {
    // 블록 끝을 본문의 가로줄(---)로 잘못 잡으면 본문 코드 예시가 frontmatter 안으로 들어온다.
    const md = `---\ntitle: x\n\n## 예시\n\n\`\`\`yaml\nid: ${OTHER_ID}\n\`\`\`\n\n---\n\n본문\n`

    expect(extractFrontmatterField(md, ID_LINE)).toBeUndefined()
  })
})

describe('hasReadableFrontmatter — 검증기가 문서로 인정하는 frontmatter 가 있는가', () => {
  it.each([
    ['정상', `---\ntitle: x\nid: ${ID}\n---\n\n본문\n`, true],
    ['필드가 없어도 블록이 해석되면 참', '---\ntitle: x\n---\n', true],
    ['frontmatter 없음', '# 제목\n', false],
    ['최상위 들여쓰기', '---\ntitle: x\n type: t\n---\n', false],
    ['BOM 으로 시작', '\u{FEFF}---\ntitle: x\n---\n', false],
  ])('%s → %s', (_label, markdown, expected) => {
    expect(hasReadableFrontmatter(markdown)).toBe(expected)
  })
})

describe('findFrontmatterFieldLine — 필드 줄의 1 부터 세는 줄 번호', () => {
  // git blame `-L <n>,<n>` 에 그대로 넘기는 값이다. git 은 `\n` 만 줄 끝으로 센다.
  it('extractFrontmatterField 가 읽는 줄(반복되면 마지막 줄)의 번호다', () => {
    const md = `---\ntitle: x\nid: ${ID}\ntype: t\nid: ${OTHER_ID}\n---\n\n본문\n`

    expect(findFrontmatterFieldLine(md, ID_LINE)).toBe(5)
    expect(findFrontmatterFieldLine(md, TITLE_LINE)).toBe(2)
  })

  it('CRLF 문서도 `\\n` 기준으로 센다', () => {
    expect(findFrontmatterFieldLine(`---\r\ntitle: x\r\nid: ${ID}\r\n---\r\n`, ID_LINE)).toBe(3)
  })

  it('필드 줄이 없거나 frontmatter 가 해석되지 않으면 undefined 다', () => {
    expect(findFrontmatterFieldLine('---\ntitle: x\n---\n', ID_LINE)).toBeUndefined()
    expect(
      findFrontmatterFieldLine(`---\nid: ${ID}\n  broken: 1\n콜론 없음\n---\n`, ID_LINE),
    ).toBeUndefined()
    expect(findFrontmatterFieldLine(`id: ${ID}\n`, ID_LINE)).toBeUndefined()
  })
})

describe('upsertFrontmatterField — frontmatter 필드 한 줄을 바꾸거나 넣는다', () => {
  it('필드 줄이 없으면 frontmatter 첫 줄로 넣고 나머지는 바이트 그대로 둔다', () => {
    const md = '---\ntitle: x\ntype: concept\n---\n\n본문\n'

    expect(upsertFrontmatterField(md, ID_LINE, `id: '${ID}'`)).toBe(
      `---\nid: '${ID}'\ntitle: x\ntype: concept\n---\n\n본문\n`,
    )
  })

  it('필드 줄이 있으면 그 줄만 바꾼다', () => {
    const md = "---\ntitle: x\nid: ''\ntype: concept\n---\n\n본문\n"

    expect(upsertFrontmatterField(md, ID_LINE, `id: '${ID}'`)).toBe(
      `---\ntitle: x\nid: '${ID}'\ntype: concept\n---\n\n본문\n`,
    )
  })

  it('같은 키가 여러 줄이면 읽을 때 쓰이는 마지막 줄을 바꾼다', () => {
    const md = '---\nid: a\nid: b\n---\n'
    const next = upsertFrontmatterField(md, ID_LINE, `id: '${ID}'`)

    expect(next).toBe(`---\nid: a\nid: '${ID}'\n---\n`)
    if (next === null) throw new Error('수정된 문서가 없다')
    expect(extractFrontmatterField(next, ID_LINE)).toBe(ID)
  })

  it('CRLF 파일에는 CRLF 로 넣는다', () => {
    const md = '---\r\ntitle: x\r\n---\r\n'

    expect(upsertFrontmatterField(md, ID_LINE, `id: '${ID}'`)).toBe(
      `---\r\nid: '${ID}'\r\ntitle: x\r\n---\r\n`,
    )
  })

  it('frontmatter 가 없으면 null 이다(쓸 자리가 없다)', () => {
    expect(upsertFrontmatterField('# 제목\n\n본문\n', ID_LINE, `id: '${ID}'`)).toBeNull()
  })

  it('frontmatter 가 해석되지 않으면 null 이다(깨진 블록에 쓰지 않는다)', () => {
    const md = '---\ntitle: x\n  broken-indent: 1\n---\n'

    expect(upsertFrontmatterField(md, ID_LINE, `id: '${ID}'`)).toBeNull()
  })
})
