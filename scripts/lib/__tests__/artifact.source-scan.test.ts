// @vitest-environment node
//
// 발행 아티팩트 계약 중 소스 텍스트를 직접 읽는 경로 소유권 트립와이어(AR2)다.
//   · 방지하는 동작: `summary.ts` 가 `path.join(vaultDir, 'cache', 'summary.json')` 으로 경로를
//     **직접 조립**한다 → 경로 리터럴의 거처가 생성기다.
// 공개 표면과 공용 버전(AR5·AR7)은 `artifact.test.ts` 에 있다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const HERE = path.dirname(fileURLToPath(import.meta.url))
/** 트립와이어(AR2) 전용 — 소스를 **읽기만** 한다. */
const SUMMARY_SOURCE = path.resolve(HERE, '..', '..', 'summary.ts')
const ARTIFACT_SOURCE = path.resolve(HERE, '..', 'artifact.ts')

/** 아티팩트가 사는 디렉토리명 — **리터럴**. AR2 트립와이어의 관측 대상이다. */
const CACHE_DIR = 'cache'
/** env 무관 단일 슬롯 시절의 파일명 — 이 리터럴이 `scripts/summary.ts` 에 남아 있으면 D-D (c) 위반이다. */
const LEGACY_FILENAME = 'summary.json'

describe('경로 소유권 트립와이어 (AR2)', () => {
  it('AR2: `summary.ts` 는 경로 리터럴을 재기입하지 않고 `artifact.ts` 가 소유한다', () => {
    // ★ D-D (c). 경로 리터럴이 **두 곳**(생성기·소비자, 나아가 두 리포)에 생기면 파일명이 바뀔 때
    //   한쪽만 따라가고, 소비자는 옛 경로를 "부재" 로 읽어 매 요청 18초 재생성을 돈다.
    //   소비자 쪽 짝은 webfront `PS6`(`dev/wiki-backend/**` 에 경로 리터럴 0회)이다.
    const summarySource = readFileSync(SUMMARY_SOURCE, 'utf8')

    expect(countLiteral(summarySource, CACHE_DIR)).toBe(0)
    expect(countLiteral(summarySource, LEGACY_FILENAME)).toBe(0)

    // 앵커: 소유자 쪽에는 디렉토리 리터럴이 **있다** — "아무 데도 없어서" 통과하는 것을 배제.
    //   경로 헬퍼의 반환값뿐 아니라 소유자 소스의 리터럴도 확인한다.
    //   지금 그 리터럴을 소유하는 것은 살아남은 `feedsArtifactPath`·`reportPath` 이고, 파일명이 env
    //   로 조립된다는 성질은 **PL9** 가 정확 형태로 문다.
    expect(countLiteral(readFileSync(ARTIFACT_SOURCE, 'utf8'), CACHE_DIR)).toBeGreaterThan(0)
  })
})

/** 소스 텍스트의 **문자열 리터럴** 등장 횟수(작은따옴표·큰따옴표). 산문 주석은 세지 않는다. */
function countLiteral(source: string, value: string) {
  let count = 0
  for (const quote of ["'", '"']) {
    const needle = `${quote}${value}${quote}`
    let index = source.indexOf(needle)
    while (index !== -1) {
      count += 1
      index = source.indexOf(needle, index + needle.length)
    }
  }
  return count
}
