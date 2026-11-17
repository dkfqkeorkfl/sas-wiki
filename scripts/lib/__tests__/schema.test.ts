// @vitest-environment node
//
// `scripts/schema/` 의 summary·feeds·body 스키마 (strict 계약)
//   경로 `scripts/wiki/schema/` 는 이관(`scripts/wiki` 빌드 파이프라인을
//   sas-wiki 로 이관) 이전의 잔재다. 이관 후 이 리포 안에서는 스키마가 `scripts/schema/` 에 있다
//   (아래 `SCHEMA_DIR` 이 그 실제 경로를 유도한다) — `scripts/wiki/schema/` 는 오늘 존재하지 않는다.
// 스키마 3종 중 파일이 없으면 loadSchema 의 readFileSync 에서 명시적으로 실패한다.
//
// **이 스키마의 존재 이유는 "제거된 필드가 산출물에 있으면 fail" 이다.**
//   전부 `additionalProperties: false` 로 잉여 필드를 거부한다.
//   `body.docs` 는 `Record<path, WikiDocBody>` → `additionalProperties: <스키마>` 로 표현한다.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { loadSchema, validateItem } from '../schemaValidator.ts'
import {
  aBody,
  aBodyDoc,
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
const bodySchema = loadSchema(path.join(SCHEMA_DIR, 'body.schema.json'))

/** doc 한 건만 담은 summary(위반 주입용). */
function summaryWithDoc(doc: Parameters<ReturnType<typeof aSummary>['withDoc']>[0]) {
  return aSummary().withDoc(doc).build()
}

describe('스키마 3종 — 정상 페이로드', () => {
  it('정상 3 페이로드는 각 스키마를 통과한다', () => {
    const { body, feeds, summary } = aWorld()

    expect(validateItem(summary, summarySchema)).toEqual([])
    expect(validateItem(feeds, feedsSchema)).toEqual([])
    expect(validateItem(body, bodySchema)).toEqual([])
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

describe('body.schema — Record<path, WikiDocBody>', () => {
  it.each(['md', 'links', 'footnotes', 'excerpt', 'id', 'title'])(
    'body doc 에 `%s` 가 있으면 위반이다',
    (field) => {
      const body = aBody()
        .withDoc(DOC_A.path, aBodyDoc().with({ [field]: 'x' }))
        .build()
      const errors = validateItem(body, bodySchema)

      expect(errors.length).toBeGreaterThan(0)
      expect(errors.join(' ')).toContain(field)
    },
  )

  it('Record 값의 타입을 검증한다(html 이 숫자면 fail)', () => {
    const body = aBody()
      .withDoc(DOC_A.path, aBodyDoc().with({ html: 1 }))
      .build()

    expect(validateItem(body, bodySchema).length).toBeGreaterThan(0)
  })

  it('body 봉투에 generatedAt 이 있으면 fail 한다(§5.3 — 봉투 3키)', () => {
    const body = aBody()
      .withDoc(DOC_A.path, aBodyDoc())
      .with({ generatedAt: '2026-01-01T00:00:00.000Z' })
      .build()

    expect(validateItem(body, bodySchema).length).toBeGreaterThan(0)
  })
})
