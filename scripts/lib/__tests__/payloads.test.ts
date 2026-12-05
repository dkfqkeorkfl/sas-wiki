// @vitest-environment node
//
// `payloads.ts` 의 summary·feeds 페이로드 조립 — README 의 반환 데이터형 계약
// 조립 함수의 반환값에서 봉투와 필드 투영을 확인한다.
//
// 계약:
//   buildSummary({ docs, tree, tags, sourceCommit, generatedAt, env }) → summary 봉투
//                  (schemaVersion·env·generatedAt·sourceCommit·docs·tree·tags)
//     docs: derive 의 summary 레코드. **잉여 키가 섞여 들어와도 봉투에는 계약 키만 싣는다**
//           (active 10키 / disable 4키) — payloads 가 wire 경계이므로 투영은 여기서 강제한다.
//   buildFeeds({ items, sourceCommit, generatedAt })  → feeds 봉투 4키(schemaVersion·generatedAt·sourceCommit·items).
//                  환경(env)과 nextCursor 를 싣지 않는다 (정렬은 scripts/lib/feed.ts 소관)
//   buildFeedsPage({ items, nextCursor, sourceCommit }) → 페이지 봉투 5키. 호출부가 준 nextCursor(히스토리 끝이면 null)를
//                  항상 4키 봉투에 더하고, generatedAt 은 items 에서 계산한다
//
// 결정성 seam: `generatedAt` 은 **주입**받는다 — payloads 는 시계를 직접 읽지 않는다
//   (SOURCE_DATE_EPOCH 계산은 scripts/lib/parseVault.ts 의 deriveGeneratedAt 소관). 여기서 Date.now() 를 부르면 재빌드가 흔들린다.
import { describe, expect, it } from 'vitest'

import { buildFeeds, buildFeedsPage, buildSummary, latestItemTimestamp } from '../payloads.ts'
import type { SummaryDoc } from '../payloads.ts'
import {
  aDisableStub,
  aDoc,
  aFeedItem,
  DOC_A,
  GENERATED_AT,
  SOURCE_COMMIT,
} from '#scripts/test-utils/payloadBuilders'

const TREE = [{ children: [], docs: [DOC_A.id], path: 'company' }]
const TAGS = { 반도체: [DOC_A.id] }

/** 아티팩트 env 리터럴 — 프로덕션 상수를 import 하지 않는다. 드리프트 감지는 RD10 이 한다. */
const ENV = 'dev'

function summaryOf(docs: readonly SummaryDoc[]) {
  return buildSummary({
    docs,
    env: ENV,
    generatedAt: GENERATED_AT,
    sourceCommit: SOURCE_COMMIT,
    tags: TAGS,
    tree: TREE,
  })
}

describe('buildSummary', () => {
  it('봉투 키 집합이 정확하다 — **정확히 7키**', () => {
    // 파일 = stdout = 응답이 같은 7키다. 개수 단언만 내리지 않고 집합을 계약으로 둔다.
    const summary = summaryOf([aDoc().build()])

    // 발행자 표지·상관 토큰 없이 **7키**다(KY3).
    const keys = Object.keys(summary).toSorted()
    expect(keys).toHaveLength(7) // 개수는 진단, 집합이 계약
    expect(keys).toEqual([
      'docs',
      'env',
      'generatedAt',
      'schemaVersion',
      'sourceCommit',
      'tags',
      'tree',
    ])
  })

  it('`env` 스탬프가 실제 값을 싣는다(키만 있고 undefined 인 상태 배제)', () => {
    // `env` 는 **인자를 그대로** 실어야 한다(하드코딩이면 dev·prod 파일이 같아진다).
    expect(summaryOf([aDoc().build()]).env).toBe(ENV)
    expect(
      buildSummary({
        docs: [],
        env: 'prod',
        generatedAt: GENERATED_AT,
        sourceCommit: SOURCE_COMMIT,
        tags: TAGS,
        tree: TREE,
      }).env,
    ).toBe('prod')
  })

  it('schemaVersion 은 정수 1이다(문자열 "1" 금지)', () => {
    // 내부 wire 계약 번호는 **1**이다. 옛 아티팩트는 "미지 버전" 이
    //   아니라 **구 버전**이라 독자가 stale 로 떨어뜨리고, 빌드 1회로 완전 복원된다(마이그레이션 없음).
    const summary = summaryOf([aDoc().build()])

    expect(summary.schemaVersion).toBe(1)
    expect(
      Number.isFinite(summary.schemaVersion) &&
        Math.trunc(summary.schemaVersion) === summary.schemaVersion,
    ).toBe(true)
  })

  it('active doc 은 정확히 10키다(계약 밖 필드가 새지 않는다)', () => {
    // 오염된 입력을 준다 — 투영이 없으면 html·md 가 summary 로 새어나간다.
    const contaminated = aDoc().with({
      html: '<p>본문</p>',
      md: '# 본문',
      path: 'company/삼성전자',
    })
    const summary = summaryOf([contaminated.build()])
    const [doc] = summary.docs
    if (doc === undefined) throw new Error('summary 문서가 없다')

    expect(Object.keys(doc).toSorted()).toEqual([
      'aliases',
      'breadcrumb',
      'created',
      'excerpt',
      'id',
      'status',
      'tags',
      'title',
      'type',
      'updated',
    ])
  })

  it('disable 은 4키 스텁이다(path 문자열 필드 없음)', () => {
    const summary = summaryOf([aDisableStub().with({ excerpt: '새면 안 된다' }).build()])
    const [doc] = summary.docs
    if (doc === undefined) throw new Error('summary 문서가 없다')

    expect(Object.keys(doc).toSorted()).toEqual(['breadcrumb', 'id', 'status', 'title'])
  })

  it('generatedAt 은 주입값을 그대로 싣는다(시계를 직접 읽지 않는다)', () => {
    const summary = summaryOf([aDoc().build()])

    expect(summary.generatedAt).toBe(GENERATED_AT)
  })
})

describe('buildFeeds', () => {
  it('KY4(=LZ2): 봉투 키 집합이 정확하고 items 를 그대로 싣는다 (층 ② · **정확히 4키**)', () => {
    const item = aFeedItem().build()
    const feeds = buildFeeds({
      generatedAt: GENERATED_AT,
      items: [item],
      sourceCommit: SOURCE_COMMIT,
    })

    // 층 ②(`buildFeeds()` 반환)는 **4키**다(KY4) — feeds 는 환경을 모르므로 `env` 가 없다.
    //   `nextCursor` 는 **호출부가 얹으므로** 이 층에는 없다(층 ①·③ 이 5키다).
    //   ★ "출력 필드 5종" 은 층 ①(wire 실응답)의 수다. 여기서 5를 기대하면 층을 혼동한 것이다.
    const wireKeys = Object.keys(feeds).toSorted()
    expect(wireKeys).toHaveLength(4) // 개수는 진단, 집합이 계약
    expect(wireKeys).toEqual(['generatedAt', 'items', 'schemaVersion', 'sourceCommit'])
    expect(feeds.items).toEqual([item])
    // 두 페이로드 **공용** 상수라 feeds 도 1 이다(쪼개지 않는다 · AR7 이 pin).
    expect(feeds.schemaVersion).toBe(1)
  })

  it('입력에 잉여 `env` 가 섞여 들어와도 봉투에 싣지 않는다', () => {
    // 타입이 막지 못하는 경로(비리터럴 객체·JS 호출자)의 잉여 입력이 wire 로 새지 않는지 본다.
    const input = {
      env: 'prod',
      generatedAt: GENERATED_AT,
      items: [],
      sourceCommit: SOURCE_COMMIT,
    }

    expect(buildFeeds(input)).not.toHaveProperty('env')
  })
})

describe('buildFeedsPage', () => {
  it('봉투 5키를 싣고 `generatedAt` 을 받은 items 의 가장 늦은 ts 에서 계산한다', () => {
    const items = [
      aFeedItem().with({ ts: '2026-05-01T00:00:00Z' }).build(),
      aFeedItem().with({ ts: '2026-06-01T00:00:00Z' }).build(),
    ]

    const page = buildFeedsPage({ items, nextCursor: 'abcdef012345', sourceCommit: SOURCE_COMMIT })

    expect(Object.keys(page).toSorted()).toEqual([
      'generatedAt',
      'items',
      'nextCursor',
      'schemaVersion',
      'sourceCommit',
    ])
    expect(page.generatedAt).toBe('2026-06-01T00:00:00.000Z')
    expect(page.items).toEqual(items)
    expect(page.nextCursor).toBe('abcdef012345')
    expect(page.sourceCommit).toBe(SOURCE_COMMIT)
  })

  it('항목이 없으면 epoch 이고 히스토리 끝(`null`) 커서를 그대로 싣는다', () => {
    const page = buildFeedsPage({ items: [], nextCursor: null, sourceCommit: SOURCE_COMMIT })

    expect(page.generatedAt).toBe('1970-01-01T00:00:00.000Z')
    expect(page.nextCursor).toBeNull()
  })
})

const EPOCH = '1970-01-01T00:00:00.000Z'
const itemAt = (ts: string) => aFeedItem().with({ ts }).build()

describe('latestItemTimestamp', () => {
  it('항목이 없으면 1970 epoch 다(벽시계를 읽지 않는다)', () => {
    expect(latestItemTimestamp([])).toBe(EPOCH)
  })

  it('입력 순서와 무관하게 가장 늦은 ts 를 밀리초 형식 UTC 로 낸다', () => {
    const items = [
      itemAt('2026-05-01T00:00:00Z'),
      itemAt('2026-06-01T09:00:00+09:00'),
      itemAt('2026-05-20T00:00:00Z'),
    ]

    expect(latestItemTimestamp(items)).toBe('2026-06-01T00:00:00.000Z')
    expect(latestItemTimestamp(items.toReversed())).toBe('2026-06-01T00:00:00.000Z')
  })

  it('해석할 수 없는 ts 는 무시한다', () => {
    expect(latestItemTimestamp([itemAt('not-a-date'), itemAt('2026-05-01T00:00:00Z')])).toBe(
      '2026-05-01T00:00:00.000Z',
    )
    expect(latestItemTimestamp([itemAt('not-a-date')])).toBe(EPOCH)
  })

  it('epoch 보다 이른 ts 만 있으면 epoch 가 아니라 그 중 가장 늦은 ts 를 낸다', () => {
    const items = [itemAt('1969-06-01T00:00:00Z'), itemAt('1969-12-31T00:00:00Z')]

    expect(latestItemTimestamp(items)).toBe('1969-12-31T00:00:00.000Z')
    expect(latestItemTimestamp(items.toReversed())).toBe('1969-12-31T00:00:00.000Z')
  })
})

describe('payloads — sourceCommit 은 두 페이로드 공통(불변식 7 의 생산 측)', () => {
  it('같은 인자를 받으면 두 봉투의 sourceCommit 이 같다', () => {
    const summary = summaryOf([aDoc().build()])
    const feeds = buildFeeds({
      generatedAt: GENERATED_AT,
      items: [],
      sourceCommit: SOURCE_COMMIT,
    })

    expect(new Set([feeds.sourceCommit, summary.sourceCommit])).toEqual(new Set([SOURCE_COMMIT]))
  })
})
