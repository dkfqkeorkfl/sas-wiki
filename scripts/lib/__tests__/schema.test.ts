// @vitest-environment node
//
// `scripts/schema/` 의 summary·feeds 스키마 (strict 계약)
//   경로 `scripts/wiki/schema/` 는 이관(`scripts/wiki` 빌드 파이프라인을
//   sas-wiki 로 이관) 이전의 잔재다. 이관 후 이 리포 안에서는 스키마가 `scripts/schema/` 에 있다
//   (아래 `SCHEMA_DIR` 이 그 실제 경로를 유도한다) — `scripts/wiki/schema/` 는 오늘 존재하지 않는다.
// 스키마 파일이 없으면 loadSchema 의 readFileSync 에서 명시적으로 실패한다.
//
// **이 스키마의 존재 이유는 "제거된 필드가 산출물에 있으면 fail" 이다.**
//   전부 `additionalProperties: false` 로 잉여 필드를 거부한다.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { loadSchema, validateItem } from '../schemaValidator.ts'
import {
  aDisableStub,
  aDoc,
  aFeedItem,
  aFeeds,
  aSummary,
  aWorld,
  DOC_A,
} from '#scripts/test-utils/payloadBuilders'

const SCHEMA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'schema')

const summarySchema = loadSchema(path.join(SCHEMA_DIR, 'summary.schema.json'))
const feedsSchema = loadSchema(path.join(SCHEMA_DIR, 'feeds.schema.json'))

/** doc 한 건만 담은 summary(위반 주입용). */
function summaryWithDoc(doc: Parameters<ReturnType<typeof aSummary>['withDoc']>[0]) {
  return aSummary().withDoc(doc).build()
}

describe('summary·feeds 스키마 — 정상 페이로드', () => {
  it('정상 summary·feeds 페이로드는 각 스키마를 통과한다', () => {
    const { feeds, summary } = aWorld()

    expect(validateItem(summary, summarySchema)).toEqual([])
    expect(validateItem(feeds, feedsSchema)).toEqual([])
  })
})

describe('summary.schema — 제거된 필드가 있으면 fail', () => {
  it.each(['md', 'path', 'html', 'backlinks', 'links', 'footnotes', 'headings', 'meta', 'sources'])(
    'active doc 에 `%s` 가 있으면 위반이다',
    (field) => {
      const errors = validateItem(
        summaryWithDoc(
          aDoc()
            .with({ [field]: 'x' })
            .build(),
        ),
        summarySchema,
      )

      expect(errors.length).toBeGreaterThan(0)
      expect(errors.join(' ')).toContain(field)
    },
  )

  it.each(['excerpt', 'type', 'tags', 'created'])(
    'disable 스텁에 `%s` 가 있으면 위반이다(4키 초과)',
    (field) => {
      const errors = validateItem(
        summaryWithDoc(
          aDisableStub()
            .with({ [field]: 'x' })
            .build(),
        ),
        summarySchema,
      )

      expect(errors.length).toBeGreaterThan(0)
      expect(errors.join(' ')).toContain(field)
    },
  )

  it('schemaVersion 이 문자열이면 fail 한다(type: integer)', () => {
    const summary = aSummary().withDoc(aDoc()).with({ schemaVersion: '1' }).build()

    expect(validateItem(summary, summarySchema).length).toBeGreaterThan(0)
  })
})

describe('feeds.schema — 제거된 필드가 있으면 fail', () => {
  it.each(['sentiment', 'link', 'source', 'bodyHtml', 'tags', 'refs', 'path', 'breadcrumb'])(
    'FeedItem 에 `%s` 가 있으면 위반이다',
    (field) => {
      const feeds = aFeeds()
        .withItem(aFeedItem().with({ [field]: 'x' }))
        .build()
      const errors = validateItem(feeds, feedsSchema)

      expect(errors.length).toBeGreaterThan(0)
      expect(errors.join(' ')).toContain(field)
    },
  )

  it('docs[] 는 id 만 허용한다', () => {
    const feeds = aFeeds()
      .withItem(aFeedItem().refs([{ id: DOC_A.id }]))
      .build()

    expect(validateItem(feeds, feedsSchema)).toEqual([])
  })

  it('docs 가 빈 항목은 minItems 위반 하나로 fail 한다(카드에는 문서가 1개 이상)', () => {
    // 문서 0건 피드는 생성 단계에서 드랍된다. 그런 항목이 산출물에 새면 strict 검증이 잡아야 한다.
    const valid = aFeeds()
      .withItem(aFeedItem())
      .withItem(aFeedItem().with({ id: 'f2f2f2f2f2f2' }))
    const emptied = aFeeds()
      .withItem(aFeedItem())
      .withItem(aFeedItem().with({ id: 'f2f2f2f2f2f2' }).refs([]))
      .build()

    expect(validateItem(valid.build(), feedsSchema)).toEqual([])
    const errors = validateItem(emptied, feedsSchema)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('$.items[1].docs')
    expect(errors[0]).toContain('minItems')
  })

  it('docs[].anchor 가 남아 있으면 fail 한다', () => {
    const feeds = aFeeds()
      .withItem(aFeedItem().refs([{ anchor: null, id: DOC_A.id }]))
      .build()

    expect(validateItem(feeds, feedsSchema).length).toBeGreaterThan(0)
  })

  it('docs[].anchorText 가 남아 있으면 fail 한다', () => {
    const feeds = aFeeds()
      .withItem(aFeedItem().refs([{ anchorText: null, id: DOC_A.id }]))
      .build()

    expect(validateItem(feeds, feedsSchema).length).toBeGreaterThan(0)
  })

  it('docs[].id 가 없으면 fail 한다', () => {
    const feeds = aFeeds()
      .withItem(aFeedItem().refs([{}]))
      .build()
    const errors = validateItem(feeds, feedsSchema)

    expect(errors.length).toBeGreaterThan(0)
    expect(errors.join(' ')).toContain('id')
  })
})
