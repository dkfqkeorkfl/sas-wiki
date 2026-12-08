import { describe, expect, it } from 'vitest'

import { derive } from '../derive.ts'
import { assertActiveDoc } from '#scripts/test-utils/payloadBuilders'

import type { Frontmatter } from '../parse.ts'

const ID = '0192a000-0000-7000-8000-0000000000aa'

function document(relPath: string, extra: Frontmatter = {}) {
  return {
    body: '## 개요\n\n기준 시점의 분석이다.\n',
    breadcrumb: relPath.split('/'),
    frontmatter: { id: ID, status: 'active', type: 'concept', ...extra },
    relPath,
  }
}

function generate(docs: Parameters<typeof derive>[0]) {
  return derive(
    docs,
    (args) =>
      [`${'a'.repeat(40)}\t2026-08-28T00:00:00Z`, '', `A\t${String(args.at(-1))}`].join('\n'),
    { wikiPrefix: 'wiki/' },
  )
}

function excerptOf(body: string) {
  const [doc] = generate([{ ...document('concept/예제'), body }]).docs
  assertActiveDoc(doc)
  return doc.excerpt
}

describe('표준 마크다운 링크의 excerpt', () => {
  it.each([
    ['상대 경로와 fragment', '[표시](../a.md#id)', '표시'],
    ['이스케이프된 파이프와 닫는 대괄호', '[a\\|b\\]c](x.md)', 'a|b]c'],
    ['한 줄에 나란히 있는 링크', '[하나](a.md), [둘](b.md)과 [셋](c.md)', '하나, 둘과 셋'],
    ['괄호와 인코딩한 공백이 든 경로', '[시장](../시장%20전망(2026).md)', '시장'],
    ['쿼리와 fragment가 있는 외부 URL', '[글](https://example.com/a?b#c)', '글'],
    ['큰따옴표로 감싼 제목', '[글](a.md "설명")', '글'],
    ['작은따옴표로 감싼 제목', "[글](a.md '설명')", '글'],
    ['괄호로 감싼 제목', '[글](a.md (설명))', '글'],
    ['꺾쇠로 감싼 공백 경로', '[글](<a b.md>)', '글'],
    ['대괄호를 포함한 표시문', '[[속보] 제목](https://example.com/a)', '[속보] 제목'],
  ])('표시문만 남긴다(%s)', (_name, input, expected) => {
    expect(excerptOf(input)).toBe(expected)
  })

  it('텍스트 링크를 줄이고 이미지 구문은 보존한다', () => {
    expect(excerptOf('[글](x) ![alt](x)')).toBe('글 ![alt](x)')
  })

  it('인라인 코드의 링크 구문은 남기고 코드 밖 링크만 줄인다', () => {
    expect(excerptOf('`[글](a.md)`와 [참고](b.md)')).toBe('[글](a.md)와 참고')
  })

  it('표시문 안에 링크가 있으면 안쪽 링크만 줄인다', () => {
    expect(excerptOf('[outer *[inner](a.md)* text](b.md)')).toBe('[outer inner text](b.md)')
  })

  it.each([
    ['링크 경계처럼 보이는 코드', '[보기 `](a.md)`](b.md)', '보기 ](a.md)'],
    ['일반 코드', '[보기 `a.md`](b.md)', '보기 a.md'],
  ])('표시문 속 인라인 코드에서 백틱만 벗긴다(%s)', (_name, input, expected) => {
    expect(excerptOf(input)).toBe(expected)
  })

  it.each([
    ['꺾쇠 목적지와 제목', '[x]( <a b.md> "설명")', 'x'],
    ['목적지 없는 따옴표 문자열', '[x]( "a b")', '[x]( "a b")'],
  ])('여는 괄호 다음에 공백이 있는 링크 모양을 구분한다(%s)', (_name, input, expected) => {
    expect(excerptOf(input)).toBe(expected)
  })

  it('꺾쇠 목적지에서 백슬래시 뒤에 줄바꿈이 오면 링크 모양을 보존한다', () => {
    expect(excerptOf('[x](<a b\\\nc.md>)')).toBe('[x](<a b\\ c.md>)')
  })

  it('꺾쇠 목적지와 제목 사이가 줄 바꿈 없는 공백이면 링크 모양을 보존한다', () => {
    expect(excerptOf('[x](<x.md>\u{A0}"설명")')).toBe('[x](<x.md> "설명")')
  })

  it.each([
    ['각주', '`[^a](a.md)`와 참고[^a]', '[^a](a.md)와 참고'],
    ['별표 한 개', '`*하나*`와 *둘*', '*하나*와 둘'],
    ['별표 두 개', '`**하나**`와 **둘**', '**하나**와 둘'],
    ['백틱 한 개', '앞 ``a`b`` 뒤', '앞 a`b 뒤'],
  ])('인라인 코드를 평문으로 만들 때 구분자만 벗긴다(%s)', (_name, input, expected) => {
    expect(excerptOf(input)).toBe(expected)
  })

  it('이스케이프를 가려 백슬래시 수에 따라 링크와 이미지·일반 문자를 구분한다', () => {
    expect(excerptOf('\\![글](x) \\\\[둘](y) \\\\![alt](z) \\[셋](w)')).toBe(
      '\\!글 \\\\둘 \\\\![alt](z) \\[셋](w)',
    )
  })

  it('대괄호 글자 바로 뒤의 링크도 표시문만 남긴다', () => {
    expect(excerptOf('\\[[글](a.md) [[둘](b.md)')).toBe('\\[글 [둘')
  })

  it('표준 링크의 표시문은 남기고 위키링크 구문은 해석하지 않는다', () => {
    expect(excerptOf('[표시](a.md) [[문서#절|별칭]]')).toBe('표시 [[문서#절|별칭]]')
  })

  it('표준 링크, 불릿, 강조와 각주가 섞인 첫 문단을 평문으로 만든다', () => {
    expect(
      excerptOf('## 개요\n\n- **메모리**와 [고대역폭](hbm.md#시장)[^1]\n- [파운드리](fab.md)'),
    ).toBe('메모리와 고대역폭 파운드리')
  })
})

describe('excerpt의 링크 구문 인식 한도', () => {
  it('표시문 256자는 인식하고 257자는 여는 대괄호부터 보존한다', () => {
    expect([
      excerptOf('[' + '가'.repeat(256) + '](a.md)'),
      excerptOf('[' + '가'.repeat(257) + '](a.md)'),
    ]).toEqual(['가'.repeat(160), '[' + '가'.repeat(159)])
  })

  it('목적지가 수천 자인 링크는 원문으로 보존한다', () => {
    expect(excerptOf('[글](https://example.com/' + 'a'.repeat(4096) + ')')).toBe(
      '[글](https://example.com/' + 'a'.repeat(136),
    )
  })

  it('괄호 안 목적지·공백·제목이 합계 상한이면 줄이고 한 글자 더 길면 원문을 보존한다', () => {
    const destination = 'a'.repeat(2041)
    const title = ' "설명" '

    expect(excerptOf(`[글]( ${destination}${title})`)).toBe('글')
    expect(excerptOf(`[글]( ${destination}a${title})`)).toBe(`[글]( ${'a'.repeat(155)}`)
    expect(excerptOf(`[글](${'a'.repeat(2048)})`)).toBe('글')
    expect(excerptOf(`[글](${'a'.repeat(2049)})`)).toBe(`[글](${'a'.repeat(156)}`)
  })

  it('정상 링크 뒤에 닫히지 않은 긴 목적지가 와도 그 원문을 보존한다', () => {
    expect(excerptOf('[앞](a.md) [글](' + 'x'.repeat(257))).toBe('앞 [글](' + 'x'.repeat(154))
  })

  it.each([
    ['[앞](a.md) [글](a.md "닫히지 않은 제목)', '앞 [글](a.md "닫히지 않은 제목)'],
    ['[앞](a.md) [글](<a b.md)', '앞 [글](<a b.md)'],
  ])('닫히지 않은 목적지를 이어 붙여도 해당 원문을 보존한다(%s)', (input, expected) => {
    expect(excerptOf(input)).toBe(expected)
  })
})

describe('파일명이 표시 제목의 유일한 출처다', () => {
  it.each(['active', 'disable'])('%s 문서는 기존 title 대신 파일명 전체를 표시한다', (status) => {
    const { docs } = generate([
      document('TREND/2026-08/28. 원화 강세', {
        status,
        title: '옛 제목',
      }),
    ])
    const [doc] = docs
    if (doc === undefined) throw new Error('파생 문서가 없습니다')
    expect(doc.title).toBe('28. 원화 강세')
  })

  it.each(['삼성전자', 'AI사업과-우주개발', 'v2.0 분석'])(
    '파일명 %s의 공백·하이픈·마침표를 보존한다',
    (name) => {
      const [doc] = generate([document(`concept/${name}`)]).docs
      if (doc === undefined) throw new Error('파생 문서가 없습니다')
      expect(doc.title).toBe(name)
    },
  )

  it('날짜가 붙은 파일명으로 월별 트리를 정렬한다', () => {
    const later = document('REPORT/2026-08/28. 가 분석')
    const earlier = document('REPORT/2026-08/04. 나 분석', {
      id: '0192a000-0000-7000-8000-0000000000bb',
    })
    const { tree } = generate([later, earlier])
    const [report] = tree
    if (report === undefined) throw new Error('최상위 폴더가 없습니다')
    const [month] = report.children
    if (month === undefined) throw new Error('월별 폴더가 없습니다')
    expect(month.docs).toEqual([earlier.frontmatter.id, later.frontmatter.id])
  })
})
