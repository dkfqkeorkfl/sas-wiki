// @vitest-environment node
//
// `payloads.ts` 의 summary·feeds 페이로드 조립 — README 의 반환 데이터형 계약
// 조립 함수의 반환값에서 봉투와 필드 투영을 확인한다.
//
// 계약:
//   buildSummary({ docs, tree, tags, sourceCommit, generatedAt, env }) → §5.1 봉투
//     docs: derive 의 summary 레코드. **잉여 키가 섞여 들어와도 봉투에는 계약 키만 싣는다**
//           (active 10키 / disable 4키) — payloads 가 wire 경계이므로 투영은 여기서 강제한다.
//   buildFeeds({ items, sourceCommit, generatedAt, env })  → §5.2 봉투 (정렬은 scripts/lib/feed.ts 소관)
//
// 결정성 seam: `generatedAt` 은 **주입**받는다 — payloads 는 시계를 직접 읽지 않는다
//   (SOURCE_DATE_EPOCH 계산은 scripts/lib/parseVault.ts 의 deriveGeneratedAt 소관). 여기서 Date.now() 를 부르면 재빌드가 흔들린다.
import { describe, expect, it } from 'vitest'

import { buildFeeds, buildSummary } from '../payloads.ts'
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
  it('KY4(=LZ2): 봉투 키 집합이 정확하고 items 를 그대로 싣는다 (층 ② · **정확히 5키**)', () => {
    const item = aFeedItem().build()
    const feeds = buildFeeds({
      env: 'dev',
      generatedAt: GENERATED_AT,
      items: [item],
      sourceCommit: SOURCE_COMMIT,
    })

    // 층 ②(`buildFeeds()` 반환)는 **5키**다(KY4) —
    //   `env` 가 붙는다. `nextCursor` 는 **호출부가 얹으므로** 이 층에는 없다(층 ①·③ 이 6키다).
    //   ★ "출력 필드 6종" 은 층 ①(wire 실응답)의 수다. 여기서 6을 기대하면 층을 혼동한 것이다.
    //   D22 축자: `SCHEMA_VERSION` 동결로 표지 대조의 구분력이 사라져 `env` 가 유일한 판별축으로 남는다.
    const wireKeys = Object.keys(feeds).toSorted()
    expect(wireKeys).toHaveLength(5) // 개수는 진단, 집합이 계약
    expect(wireKeys).toEqual(['env', 'generatedAt', 'items', 'schemaVersion', 'sourceCommit'])
    expect(feeds.env).toBe('dev')
    expect(feeds.items).toEqual([item])
    // 두 페이로드 **공용** 상수라 feeds 도 1 이다(쪼개지 않는다 · AR7 이 pin).
    expect(feeds.schemaVersion).toBe(1)
  })

  it('`env` 스탬프가 실제 값을 싣는다(하드코딩 배제 — buildSummary 와 같은 이중 확인)', () => {
    // 위 케이스는 입력이 'dev' 하나뿐이라, 구현이 입력을 무시하고 `env: 'dev'` 를 그대로 박아도
    //   우연히 통과한다. 값이 다른 두 번째 입력으로 실제 인자를 실었는지를 확인한다.
    const base = { generatedAt: GENERATED_AT, items: [], sourceCommit: SOURCE_COMMIT }

    expect(buildFeeds({ ...base, env: 'dev' }).env).toBe('dev')
    expect(buildFeeds({ ...base, env: 'prod' }).env).toBe('prod')
  })
})

describe('payloads — sourceCommit 은 두 페이로드 공통(불변식 7 의 생산 측)', () => {
  it('같은 인자를 받으면 두 봉투의 sourceCommit 이 같다', () => {
    const summary = summaryOf([aDoc().build()])
    const feeds = buildFeeds({
      generatedAt: GENERATED_AT,
      env: 'dev',
      items: [],
      sourceCommit: SOURCE_COMMIT,
    })

    expect(new Set([feeds.sourceCommit, summary.sourceCommit])).toEqual(new Set([SOURCE_COMMIT]))
  })
})
