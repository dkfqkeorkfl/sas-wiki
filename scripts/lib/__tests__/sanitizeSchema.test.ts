// @vitest-environment node
//
// rehype-sanitize 허용 목록(`createSanitizeSchema`)의 계약.
//
// 스키마는 GitHub 기본 스키마(`defaultSchema`)를 위키링크·heading id 계약에 필요한 만큼만 넓힌다.
//   · `<a>` 는 기본 허용 속성을 모두 유지하고, class 는 기본 허용 값(각주 되돌림 링크)에 `wiki-link`·
//     `wiki-link-dead` 를 더한 것만, data 속성은 `data-path`·`data-anchor` 만 더 허용한다.
//   · heading `id` 는 접두 없이 그대로 둔다(본문 앵커와 목차 앵커가 같은 문자열이어야 한다).
//     `name`·`aria-describedby`·`aria-labelledby` 의 접두(clobber) 방어는 유지한다.
//   · 그 밖의 항목(허용 태그·프로토콜·제거 태그 등)은 기본 스키마를 그대로 따른다.
//
// 스키마는 모듈 상수가 아니라 부를 때마다 새로 만든다. 한 호출의 결과를 고쳐도 다음 호출과 렌더에
//   새지 않아야 하고, 렌더는 렌더할 때마다 스키마를 만든다. 모듈을 읽을 때 한 번만 계산되는 값은
//   뮤테이션 도구(perTest·ignoreStatic)가 테스트별로 판정하지 못해 측정에서 빠진다.
//
// 관측 층: 스키마를 rehype-sanitize 에 넣어 직접 만든 HAST 를 정리하고 HTML 로 본다. 렌더 경로의
//   위험 제거·필요 속성 보존은 `render.security.test.ts` 가 본다.
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypeStringify from 'rehype-stringify'
import { unified } from 'unified'
import { describe, expect, it, vi } from 'vitest'

import type { Element, ElementContent, Properties, Root } from 'hast'
import type { Options } from 'rehype-sanitize'

import { renderMarkdownToHtml } from '../render.ts'
import { createSanitizeSchema } from '../sanitizeSchema.ts'

import type { ResolveWikiLink } from '../wikilinkPlugin.ts'

vi.mock('../sanitizeSchema.ts', { spy: true })

const resolve: ResolveWikiLink = (target) => ({ exists: target === 'HBM', path: target })

function element(tagName: string, properties: Properties, text: string): Element {
  return { children: [{ type: 'text', value: text }], properties, tagName, type: 'element' }
}

/** 스키마로 HAST 를 정리한 HTML. */
function sanitizeToHtml(schema: Options, ...children: ElementContent[]) {
  const processor = unified().use(rehypeSanitize, schema).use(rehypeStringify)
  const tree: Root = { children, type: 'root' }
  return processor.stringify(processor.runSync(tree))
}

/** `keys` 를 뺀 나머지 항목. */
function omitKeys(value: object, keys: readonly string[]) {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)))
}

/** 스키마에 있어야 하는 배열. 없으면 시험 전제가 깨진 것이다. */
function requiredArray<T>(value: T[] | null | undefined, name: string): T[] {
  if (!Array.isArray(value)) throw new TypeError(`스키마에 ${name} 배열이 없다`)
  return value
}

/** 배열 내용을 스냅샷으로 제자리 복원한다(다른 곳이 같은 배열을 붙잡고 있어도 되돌아간다). */
function restoreArray<T>(target: T[] | null | undefined, snapshot: T[] | null | undefined) {
  if (Array.isArray(target) && Array.isArray(snapshot)) target.splice(0, target.length, ...snapshot)
}

describe('createSanitizeSchema — <a> 허용 범위', () => {
  it('위키링크 class 두 개와 data-path·data-anchor 를 남기고, 그 밖의 class·data 속성은 지운다', () => {
    const html = sanitizeToHtml(
      createSanitizeSchema(),
      element(
        'a',
        {
          className: ['wiki-link', 'wiki-link-dead', 'evil'],
          dataAnchor: '공급망',
          dataEvil: 'x',
          dataPath: 'HBM',
          href: 'HBM#공급망',
        },
        'HBM',
      ),
    )

    expect(html).toContain('class="wiki-link wiki-link-dead"')
    expect(html).toContain('data-path="HBM"')
    expect(html).toContain('data-anchor="공급망"')
    expect(html).toContain('href="HBM#공급망"')
    expect(html).not.toContain('evil')
  })

  it('기본 스키마가 허용하는 각주 되돌림 링크 class 는 위키링크 class 와 함께 계속 허용한다', () => {
    const html = sanitizeToHtml(
      createSanitizeSchema(),
      element(
        'a',
        { className: ['data-footnote-backref', 'evil'], dataFootnoteBackref: '', href: '#fnref-1' },
        '↩',
      ),
    )

    expect(html).toContain('class="data-footnote-backref"')
    expect(html).toContain('href="#fnref-1"')
    expect(html).not.toContain('evil')
  })

  it('기본 스키마가 <a> 에 허용하는 다른 속성(href·aria-label)은 그대로 둔다', () => {
    const schema = createSanitizeSchema()
    const defaultA = defaultSchema.attributes?.a ?? []
    const nonClassDefaults = defaultA.filter(
      (entry) => !(Array.isArray(entry) && entry[0] === 'className'),
    )

    expect(schema.attributes?.a).toEqual(expect.arrayContaining(nonClassDefaults))
    const html = sanitizeToHtml(
      schema,
      element('a', { ariaLabel: '설명', href: 'https://ex.com' }, '링크'),
    )
    expect(html).toContain('aria-label="설명"')
    expect(html).toContain('href="https://ex.com"')
  })
})

describe('createSanitizeSchema — clobber 방어', () => {
  it('heading id 는 접두 없이 그대로 둔다', () => {
    const html = sanitizeToHtml(createSanitizeSchema(), element('h2', { id: '공급망' }, '공급망'))

    expect(html).toBe('<h2 id="공급망">공급망</h2>')
  })

  it('name·aria-describedby·aria-labelledby 는 기본 접두를 붙여 문서의 다른 id 를 덮지 못하게 한다', () => {
    const prefix = defaultSchema.clobberPrefix ?? ''
    const html = sanitizeToHtml(
      createSanitizeSchema(),
      element(
        'a',
        { ariaDescribedBy: ['설명'], ariaLabelledBy: ['제목'], href: '#x', name: '앵커' },
        '링크',
      ),
    )

    expect(prefix).not.toBe('')
    expect(html).toContain(`name="${prefix}앵커"`)
    expect(html).toContain(`aria-describedby="${prefix}설명"`)
    expect(html).toContain(`aria-labelledby="${prefix}제목"`)
  })
})

describe('createSanitizeSchema — 기본 스키마의 나머지 항목', () => {
  it('<a> 를 뺀 태그별 허용 속성과 그 밖의 항목은 기본 스키마와 같다', () => {
    const schema = createSanitizeSchema()

    expect(omitKeys(schema.attributes ?? {}, ['a'])).toEqual(
      omitKeys(defaultSchema.attributes ?? {}, ['a']),
    )
    expect(omitKeys(schema, ['attributes', 'clobber'])).toEqual(
      omitKeys(defaultSchema, ['attributes', 'clobber']),
    )
  })
})

describe('createSanitizeSchema — 부를 때마다 새로 만든다', () => {
  it('두 번 부르면 내용이 같은 서로 다른 객체이고, 한 결과를 고쳐도 다음 호출과 렌더에 새지 않는다', () => {
    const first = createSanitizeSchema()
    const second = createSanitizeSchema()
    expect(second).not.toBe(first)
    expect(second).toEqual(first)

    first.attributes = {}
    first.clobber = ['id']

    expect(createSanitizeSchema()).toEqual(second)
    const html = renderMarkdownToHtml('## 공급망\n\n[[HBM#공급망]]', resolve)
    expect(html).toContain('<h2 id="공급망">')
    expect(html).toContain('class="wiki-link"')
  })

  it('한 결과의 중첩 배열(허용 프로토콜·다른 태그의 허용 속성)을 고쳐도 기본 스키마·다음 호출·렌더에 새지 않는다', () => {
    const defaultBefore = structuredClone(defaultSchema)
    const schemaBefore = structuredClone(createSanitizeSchema())
    const first = createSanitizeSchema()
    try {
      requiredArray(first.protocols?.href, 'protocols.href').push('javascript')
      requiredArray(first.attributes?.['*'], "attributes['*']").push('onClick')

      expect.soft(defaultSchema).toEqual(defaultBefore)
      expect.soft(createSanitizeSchema()).toEqual(schemaBefore)
      const html = renderMarkdownToHtml('[클릭](javascript:alert(1))', resolve)
      expect.soft(html).not.toContain('javascript:')
    } finally {
      // 공유된 배열을 고쳤다면 기본 스키마가 같은 워커의 다른 테스트에 오염된 채 남는다. 제자리에서 되돌린다.
      restoreArray(defaultSchema.protocols?.href, defaultBefore.protocols?.href)
      restoreArray(defaultSchema.attributes?.['*'], defaultBefore.attributes?.['*'])
    }
  })

  it(
    '렌더는 렌더할 때마다 스키마를 새로 만든다',
    changeDetectorTest({
      reason:
        '뮤테이션 측정 가능성 고정. 스키마를 모듈 상수나 메모한 값으로 되돌려도 렌더 결과는 같지만, Stryker(perTest·ignoreStatic)가 스키마 뮤턴트를 테스트별로 판정하지 못해 그 파일 점수가 0 이 된다. 뮤테이션은 PR 직전에만 돌아 늦게 드러나므로 일반 테스트에서 붙잡는다.',
    }),
    () => {
      vi.mocked(createSanitizeSchema).mockClear()

      renderMarkdownToHtml('## 첫째', resolve)
      renderMarkdownToHtml('## 둘째', resolve)

      expect(createSanitizeSchema).toHaveBeenCalledTimes(2)
    },
  )
})
