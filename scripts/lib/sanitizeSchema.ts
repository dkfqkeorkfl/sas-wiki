import { defaultSchema } from 'rehype-sanitize'

import type { Options } from 'rehype-sanitize'

/**
 * rehype-sanitize allowlist — GitHub 기본 스키마를 **위키링크·heading id 계약 보존**에 필요한
 * 최소한으로만 확장한다(그 이상 열지 않는다 — defense-in-depth).
 *
 * - `<a>` 에 `wiki-link`/`wiki-link-dead` class 와 `data-path`/`data-anchor` 속성 허용.
 * - heading `id` 는 기본 스키마가 `user-content-` 접두로 clobber 하므로 그 clobber 를 끈다
 *   (slugifyHeading 앵커와 byte-identical 해야 lockstep 이 유지된다).
 *
 * 그 외 위험(raw `<script>`·`javascript:` href 등)은 기본 스키마가 그대로 차단한다.
 *
 * 스키마는 모듈 수준에서 계산하지 않고 부를 때마다 새로 만든다. 모듈을 읽을 때 한 번 계산한
 * 값은 뮤테이션 측정(perTest·ignoreStatic)이 제대로 잴 수 없어, 메모하지 않고 렌더할 때마다 만든다.
 */
export function createSanitizeSchema(): Options {
  type AAttributeEntry = NonNullable<NonNullable<Options['attributes']>['a']>[number]
  type ClassNameAttribute = Exclude<AAttributeEntry, string> & { 0: 'className' }

  // 기본 스키마와 호출 결과끼리 중첩 객체(protocols·tagNames·속성 배열 등)를 공유하지 않도록 깊게 복사한다.
  const base = structuredClone(defaultSchema)
  const defaultAttributes = base.attributes ?? {}
  const defaultAAttributes = defaultAttributes.a ?? []
  // 기본 스키마의 `a` 속성에는 이미 `['className', 'data-footnote-backref']` 제약이 들어 있다.
  // className 항목이 둘이면 첫(제약) 항목이 이겨 wiki-link 가 걸러진다 → 하나로 **병합**한다.
  const aWithoutClassName = defaultAAttributes.filter(
    (entry) => !(Array.isArray(entry) && entry[0] === 'className'),
  )
  const defaultAClassNames = (
    defaultAAttributes.find(
      (entry): entry is ClassNameAttribute => Array.isArray(entry) && entry[0] === 'className',
    ) ?? ['className']
  ).slice(1)

  return {
    ...base,
    attributes: {
      ...defaultAttributes,
      a: [
        ...aWithoutClassName,
        ['className', ...defaultAClassNames, 'wiki-link', 'wiki-link-dead'],
        'dataPath',
        'dataAnchor',
      ],
    },
    // heading id 만 원문 slug 그대로 보존한다(기본값 clobber 는 id 를 user-content- 로 접두 → lockstep 파손).
    // name·aria-* 의 clobber 방어는 유지한다(id 만 제외 — 불필요한 defense-in-depth 해제 금지).
    clobber: ['ariaDescribedBy', 'ariaLabelledBy', 'name'],
  }
}
