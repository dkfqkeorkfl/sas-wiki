// @vitest-environment node
//
// `feeds` 조회 계약 중 소스 형태를 직접 읽는 재구현 금지 트립와이어(FC5)다.
// 같은 계약을 실제 호출로 결속하는 FC5b 와 나머지 조회 계약은 `feeds.contract.test.ts` 에 있다.
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { stripCodeComments } from '../test-utils/trackedScan.ts'

const FEEDS_SOURCE = new URL('../feeds.ts', import.meta.url)
const FEED_CURSOR_SOURCE = new URL('../lib/feedCursor.ts', import.meta.url)

const count = (text: string, token: string) => text.split(token).length - 1

describe('재구현 금지 트립와이어 (FC5 · 소스 형태)', () => {
  it('FC5: `feeds.ts` 가 억제·페이지 계산을 **재구현하지 않고** `walkCursorPage` 만 문다', () => {
    // `scripts/lib/ignore.ts` 헤더가 금지하는 "두 번째 필터 경로" 의 물질화다. 토큰이 `scripts/feeds.ts` 로 넘어오면
    //   우회가 시작된 것이다. 페이지 계산은 `walkCursorPage` 를 제공하는 `lib/feedCursor.ts`
    //   (`walkCursorPage`)가, 억제 필터는 여전히 `scripts/lib/ignore.ts`(`applyIgnoreFeeds`)가 소유한다.
    //   `pageFeeds` 는 프로덕션에서 사라졌으므로(호출자 0) 그 토큰은 이제 **부재 축**이다.
    const source = readFileSync(FEEDS_SOURCE, 'utf8')
    const owner = readFileSync(FEED_CURSOR_SOURCE, 'utf8')
    // ★ 주석을 걷어낸 텍스트만 센다 — `scripts/lib/feedCursor.ts` 는 git 문서 인용·설계 근거 주석에서
    //   `rev-list`·`--skip=1` 을 반복 언급한다(원시 카운트로는 11건 중 10건이 주석). 주석을 안
    //   걷으면 실제 코드가 그 토큰을 더는 안 써도(재구현·삭제) 카운트가 조용히 그대로 남는다.
    const ownerCode = stripCodeComments(owner, FEED_CURSOR_SOURCE.pathname)
    const sourceCode = stripCodeComments(source, FEEDS_SOURCE.pathname)

    // 앵커: 그 토큰들은 **소유자 쪽 코드에 실제로 있다**(어디에도 없어서 0 인 것을 배제).
    for (const token of ['applyIgnoreFeeds', 'rev-list', '--skip=1']) {
      expect(count(ownerCode, token)).toBeGreaterThan(0)
      expect(count(sourceCode, token)).toBe(0)
    }
    // 전환의 소스 측 증거 — 정적 결합이 사라진다(짝: TR3′). `pageFeeds` 는 개념째 사라졌다.
    expect(count(sourceCode, 'buildWirePayload')).toBe(0)
    expect(count(sourceCode, 'parseVault.ts')).toBe(0)
    expect(count(sourceCode, 'pageFeeds')).toBe(0)
    expect(count(sourceCode, 'walkCursorPage')).toBeGreaterThan(0)
  })
})
