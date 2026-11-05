// @vitest-environment node
//
// P5 · Task 1 — `generatedAt` 재정의 (D-B) — tdd §3.1 (GA1~GA5)
//
// 무엇이 바뀌는가: 아티팩트 `generatedAt` 의 원천이 `max(doc.updated ∪ item.ts)` 에서
//   **`max(doc.updated)`** 로 좁아진다. item ts 를 먹는 현행은 두 가지를 동시에 망가뜨린다.
//   ① **누출**: 억제된 항목의 ts 가 응답에 남는다(B14 실측 · CWE-204 클래스).
//   ② **결합**: 생성기가 `generatedAt` 하나 때문에 커밋 워크를 지불한다(F-15).
//   서빙 시점 재집계(억제 **후** item ts 와의 max)는 `feeds.mjs` 소관이고 **FC7** 이 문다 — 두 층을
//   한 케이스에 섞지 않는다(tdd §7.5).
//
// RED 사유:
//   · GA1 — **RED(오늘 2인자)**. `parse-vault.mjs:60` 이 `deriveGeneratedAt(derived.docs, items)` 로
//     부르고 `:75` 선언도 2인자다. plan Task 1 GOTCHA("인자를 남긴 채 무시하면 다음 사람이 되돌린다")를
//     소스 트립와이어로 물질화한다. **CX 지목 = CX-B**.
//   · GA2 — **RED(flip)**. 아래 픽스처에서 오늘은 item ts(2026)가 이긴다(실측).
//   · GA4 — **RED(시그니처 미축소)**. `deriveGeneratedAt([])` 는 오늘 `items` 가 undefined 라
//     `for (const item of items)` 에서 TypeError 다. tdd §3.1 은 이 행을 `pin` 으로 적었으나 실측상
//     1인자 호출은 지금 성립하지 않는다 — **경계값 계약을 post-GREEN 형태로 적고 red 를 받는다**.
//     (같은 단언의 2인자판은 `build.env-filter.test.mjs:250` 에 이미 있고 §4 원장 ⑤ 가 갱신한다.)
//   · GA5 — **RED(억제된 항목의 ts 가 값에 남는다)**. tdd §3.1 은 "억제하면 값이 변한다" 로 적었으나
//     실측상 `parseVault` 의 items 는 **억제 전**이라 값이 변하지 않는다 → 그 형태로 쓰면 오늘도
//     green 인 **공허 케이스**가 된다. 그래서 D-B 가 실제로 요구하는 속성 둘로 바꿔 문다:
//     (a) 억제 유무와 무관하게 같은 값 (b) 그 값이 **억제된 항목의 ts 가 아니다**. (b)가 오늘 red 다.
//
// 관측 층(tdd §7.5): 순수 함수 반환값(GA1·GA3·GA4) + `parseVault` 반환 wire(GA2·GA5) + 소스 텍스트
//   트립와이어(GA1). 파일·CLI·프로세스는 여기서 보지 않는다.
//
// 규범 A: 기대 시각 문자열·억제 엔트리·문서 id 는 전부 **리터럴**이거나 픽스처가 만든 값에서 유도한다.
//   `SOURCE_DATE_EPOCH` 키 이름조차 프로덕션에서 import 하지 않는다.
// 규범 F: 실 vault 를 건드리지 않는다 — 억제 엔트리는 tmp git vault 에서만 만든다.
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { feeds } from '../../feeds.ts'

import { afterAll, describe, expect, it } from 'vitest'

import { deriveGeneratedAt, parseVault } from '../parseVault.ts'
import { callableArity } from '../../test-utils/sourceSyntax.ts'
import { cleanup, commit, feedCommit, initVault, writeDoc } from '../../test-utils/tmpGitVault.ts' // prettier-ignore

import type { ActiveDoc, SummaryDoc } from '../payloads.ts'

function assertActiveDoc(doc: SummaryDoc): asserts doc is ActiveDoc {
  if (!('excerpt' in doc)) throw new Error('활성 문서가 아닙니다')
}

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SCRIPTS_DIR = path.resolve(HERE, '..', '..')
const PARSE_VAULT_SOURCE = path.join(SCRIPTS_DIR, 'lib', 'parseVault.ts')

/** 문서 id · 경로 · 억제 파일명 · 억제 `when` — 전부 리터럴이다(규범 A). */
const ID_GAMMA = '0192f000-0000-7000-8000-0000000000f1'
const REL_GAMMA = 'company/감마'
const IGNORE_FILE = 'ignore-feeds.json'
const IGNORE_WHEN = '2026-07-28T00:00:00Z'

/** 피드 author-date — 문서 커밋(tick ≈ 2006)보다 **20년 늦다**. 이 비대칭이 GA2·GA5 의 전부다. */
const FEED_TS = '2026-12-31T00:00:00Z'
const FEED_TITLE = '감마 소식'

/** 빈 집합 경계값 — 리터럴(프로덕션에서 유도하지 않는다). */
const EPOCH_ZERO = '1970-01-01T00:00:00.000Z'

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

/**
 * `max(item.ts) > max(doc.updated)` 가 **실재하는** vault.
 *
 * 세 번째 커밋이 핵심이다 — 피드 커밋 **뒤에** 문서를 다시 손대되 author-date 는 tick(2006)이므로
 * `getFileCommitDates` 의 `updated`(= git log 최신 항목의 ts)가 2006 으로 되돌아온다. 그 커밋이
 * 없으면 문서 updated 가 피드 ts 와 같아져 비대칭이 사라지고 GA2 가 공허해진다(실측으로 확인했다).
 */
function seedAsymmetricVault() {
  const vault = initVault()
  tmps.push(vault)
  writeDoc(vault, REL_GAMMA, { body: '## 정의\n\n초판 본문이다.\n', id: ID_GAMMA, title: '감마' })
  commit(vault, 'chore: 감마 생성')

  writeDoc(vault, REL_GAMMA, { body: '## 정의\n\n갱신 본문이다.\n', id: ID_GAMMA, title: '감마' })
  const feedSha = feedCommit(vault, { date: FEED_TS, subject: FEED_TITLE })

  writeDoc(vault, REL_GAMMA, { body: '## 정의\n\n후속 갱신 본문이다.\n', id: ID_GAMMA, title: '감마' }) // prettier-ignore
  commit(vault, 'chore: 감마 후속 갱신')

  return { feedId: feedSha.slice(0, 12), vault }
}

// P5 D-I: deepDocGate 는 근절됐다(무시되는 인자였다).
const parseDeep = (vault: string) => parseVault(vault, 'dev').wire
const maxOf = (values: readonly string[]) => {
  const value = values.toSorted().at(-1)
  if (value === undefined) throw new Error('최댓값을 구할 값이 없습니다')
  return value
}

describe('deriveGeneratedAt 시그니처 — items 는 인자에서 사라진다 (GA1 · 🔴RED 오늘 2인자)', () => {
  it('GA1: arity 1 · `parseVault.ts` 안의 선언과 모든 호출이 인자 1개다', () => {
    const source = readFileSync(PARSE_VAULT_SOURCE, 'utf8')
    const { calls, parameters } = callableArity(source, 'deriveGeneratedAt')

    // 앵커: 호출을 **실제로 찾았다**(0건이면 아래 호출 단언이 공허하다).
    expect(calls.length).toBeGreaterThan(0)
    expect(parameters).toEqual([1])
    expect(calls).toEqual(calls.map(() => 1))
    expect(deriveGeneratedAt).toHaveLength(1)
  })
})

describe('generatedAt 원천 — 문서 updated 만 (GA2 · 🔴RED flip: 오늘 item ts 가 이긴다)', () => {
  it('GA2: `wire.generatedAt` === max(doc.updated) 이고 max(item.ts) 와 **다르다**', () => {
    const { vault } = seedAsymmetricVault()

    const wire = parseDeep(vault)
    const maxDocUpdated = maxOf(
      wire.docs.map((doc) => {
        assertActiveDoc(doc)
        if (doc.updated === null) return new Date(0).toISOString()
        return new Date(doc.updated).toISOString()
      }),
    )
    const maxItemTs = maxOf(wire.items.map((item) => new Date(item.ts).toISOString()))

    // 앵커 ①: 비대칭이 **실재한다** — items 가 비어 있지 않고 그 최대 ts 가 문서 updated 보다 크다.
    expect(wire.items.length).toBeGreaterThan(0)
    expect(maxItemTs > maxDocUpdated).toBe(true)

    // 앵커 ②: 문서 updated 가 실제로 그 값이다(둘 다 undefined 여서 같은 것을 배제).
    expect(maxDocUpdated).toMatch(/^\d{4}-/u)

    expect(wire.generatedAt).toBe(maxDocUpdated)
    expect(wire.generatedAt).not.toBe(maxItemTs)
  })
})

describe('결정성 seam — SOURCE_DATE_EPOCH 가 이긴다 (GA3 · 🟢pin)', () => {
  it('GA3: `SOURCE_DATE_EPOCH` 가 있으면 그 값이 반환된다(벽시계 미사용)', () => {
    // 규범 E 의 근거이기도 하다 — 이 seam 이 있어 재빌드가 흔들리지 않는다.
    const before = process.env.SOURCE_DATE_EPOCH
    try {
      process.env.SOURCE_DATE_EPOCH = '1000000000'

      // 인자 1개로 부른다(post-GREEN 형태). epoch 분기는 items 를 만지기 **전에** 반환하므로
      //   오늘의 2인자 시그니처에서도 성립한다 — 그래서 이 행만 진짜 pin 이다.
      expect(deriveGeneratedAt([{ updated: '2026-01-01T00:00:00Z' }])).toBe(
        '2001-09-09T01:46:40.000Z',
      )
    } finally {
      if (before === undefined) delete process.env.SOURCE_DATE_EPOCH
      else process.env.SOURCE_DATE_EPOCH = before
    }
  })
})

describe('SOURCE_DATE_EPOCH 과도값 — 불투명 RangeError 대신 값·허용범위를 밝힌다', () => {
  it('Date 표현 범위를 넘는 값은 원인이 드러나는 에러를 던진다(불투명 RangeError 아님)', () => {
    const before = process.env.SOURCE_DATE_EPOCH
    try {
      // 자릿수만으로는 형태 검증(`/^\d+$/`)을 통과하지만 *1000 후 Date 표현 범위(±8.64e15ms)를
      //   넘는 값 — 개선 전에는 `new Date(...).toISOString()` 이 값·범위를 말하지 않는
      //   `RangeError: Invalid time value` 를 던진다(불투명).
      process.env.SOURCE_DATE_EPOCH = '99999999999999999'

      expect(() => deriveGeneratedAt([])).toThrow(/99999999999999999/u)
      expect(() => deriveGeneratedAt([])).toThrow(/허용/u)
    } finally {
      if (before === undefined) delete process.env.SOURCE_DATE_EPOCH
      else process.env.SOURCE_DATE_EPOCH = before
    }
  })

  it('숫자가 아닌 값도 원인이 드러나는 에러를 던진다(형태 위반)', () => {
    const before = process.env.SOURCE_DATE_EPOCH
    try {
      process.env.SOURCE_DATE_EPOCH = '1e30'

      expect(() => deriveGeneratedAt([])).toThrow(/1e30/u)
    } finally {
      if (before === undefined) delete process.env.SOURCE_DATE_EPOCH
      else process.env.SOURCE_DATE_EPOCH = before
    }
  })

  it('범위 안의 정상값은 여전히 조용히 통과한다(회귀 방지 — GA3 와 같은 seam)', () => {
    const before = process.env.SOURCE_DATE_EPOCH
    try {
      process.env.SOURCE_DATE_EPOCH = '1700000000'

      expect(() => deriveGeneratedAt([])).not.toThrow()
      expect(deriveGeneratedAt([])).toBe(new Date(1_700_000_000_000).toISOString())
    } finally {
      if (before === undefined) delete process.env.SOURCE_DATE_EPOCH
      else process.env.SOURCE_DATE_EPOCH = before
    }
  })
})

describe('빈 집합 경계값 (GA4 · 🔴RED 시그니처 미축소)', () => {
  it('GA4: `deriveGeneratedAt([])` === epoch 0', () => {
    const before = process.env.SOURCE_DATE_EPOCH
    try {
      // epoch 오버라이드가 남아 있으면 이 경계값이 그 값으로 가려진다 — 명시적으로 걷어낸다.
      delete process.env.SOURCE_DATE_EPOCH

      expect(deriveGeneratedAt([])).toBe(EPOCH_ZERO)
    } finally {
      if (before !== undefined) process.env.SOURCE_DATE_EPOCH = before
    }
  })
})

describe('억제 독립 + 누출 폐쇄 (GA5 · 🔴RED 억제된 항목의 ts 가 값에 남는다)', () => {
  it('GA5: 억제해도 값이 같고, 그 값은 **억제된 항목의 ts 가 아니다**', async () => {
    const { feedId, vault } = seedAsymmetricVault()
    const ignorePath = path.join(vault, IGNORE_FILE)
    const suppressedTs = new Date(FEED_TS).toISOString()

    const withoutIgnore = parseDeep(vault).generatedAt

    writeFileSync(ignorePath, JSON.stringify([{ id: feedId, when: IGNORE_WHEN }]), 'utf8')
    const withIgnore = parseDeep(vault)

    // 같은 vault의 명시적 억제는 실제 피드 페이지에 적용된다. 파서는 억제 파일을 읽지 않는다.
    const page = await feeds(vault, 'dev', { count: 50, ignore: ignorePath })
    expect(page.items.map((item) => item.id)).not.toContain(feedId)
    // 앵커 ②: 억제 대상 항목이 **여전히 아티팩트 재료**에 있다(억제 전 전량 — D-C).
    expect(withIgnore.items.map((item) => item.id)).toContain(feedId)

    // (a) 억제 독립 — R1 채택안이 뒤집히지 않는다.
    expect(withIgnore.generatedAt).toBe(withoutIgnore)
    // (b) 누출 폐쇄 — 억제된 항목의 ts 가 값이 되어서는 안 된다(D-B · CWE-204 클래스).
    expect(withIgnore.generatedAt).not.toBe(suppressedTs)

    rmSync(ignorePath, { force: true })
  })
})
