// @vitest-environment node
//
// 얕은 티어 근절 게이트 (TR6) — 프로덕션 소스 텍스트를 직접 읽는다.
//
// 당시 프로덕션 소스에 남아 있던 세 심볼의 제거를 확인했다. 현재도 부재를 회귀로 지킨다.
// 조회 경로의 비용·로드는 실행에서 관측하며 `servingCostProfile.invariant.test.ts` 에 있다.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SCRIPTS_DIR = path.resolve(HERE, '..')

/** 프로덕션에서 사용하지 않는 얕은 티어 심볼 — 리터럴이다. `ctx.runGit`(티어 개념)은 **남는다**(TR6 경계). */
const SHALLOW_TIER_SYMBOLS = ['deepDocGate', 'walkFeeds', 'buildWirePayload']

const count = (text: string, token: string) => text.split(token).length - 1

/** 프로덕션 소스만 읽어 붙인다 — 트립와이어가 자기 자신을 물지 않게.
 *  테스트 파일은 `__tests__/`, 공용 테스트 도우미는 `scripts/test-utils/` 에 있으므로 둘만 제외한다.
 *  `helpers` 같은 일반 디렉터리 이름은 제외하지 않아 프로덕션 코드가 조용히 빠지는 일을 막는다. */
function productionSources() {
  const chunks = []
  const stack = [SCRIPTS_DIR]
  while (stack.length > 0) {
    const current = stack.pop()
    if (current === undefined) throw new Error('탐색할 디렉터리가 필요하다')
    const entries = readdirSync(current, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name === '__tests__' || (current === SCRIPTS_DIR && entry.name === 'test-utils'))
        continue
      const child = path.join(current, entry.name)
      if (entry.isDirectory()) stack.push(child)
      else if (entry.isFile() && entry.name.endsWith('.ts'))
        chunks.push(readFileSync(child, 'utf8'))
    }
  }
  return chunks.join('\n')
}

function testSources() {
  const chunks = []
  const stack = [path.join(SCRIPTS_DIR, '__tests__'), path.join(SCRIPTS_DIR, 'lib', '__tests__')]
  while (stack.length > 0) {
    const current = stack.pop()
    if (current === undefined) throw new Error('탐색할 디렉터리가 필요하다')
    if (!statSync(current, { throwIfNoEntry: false })?.isDirectory()) continue
    const entries = readdirSync(current, { withFileTypes: true })
    for (const entry of entries) {
      const child = path.join(current, entry.name)
      if (entry.isDirectory()) stack.push(child)
      else if (entry.isFile() && entry.name.endsWith('.ts'))
        chunks.push(readFileSync(child, 'utf8'))
    }
  }
  return chunks.join('\n')
}

describe('얕은 티어 근절 게이트 (TR6)', () => {
  it('TR6: 프로덕션 소스에 `deepDocGate`·`walkFeeds`·`buildWirePayload` 가 **각 0회**다', () => {
    // ★ "호출자 0" 을 grep 스냅샷이 아니라 **소스 전수 스캔 게이트**로 결속한다(R4-4 조건 ②).
    //   경계: 검사 대상은 위에서 열거한 세 심볼이다. `ctx.runGit` 같은 다른 이름의 생존 여부는
    //   이 가드의 판정 범위에 포함하지 않는다.
    //   ※ §4.5 ㉔ 가 "심볼 자체를 지울지 / 테스트 전용 참조 구현으로 남길지" 를 §4.4 실측 후에
    //     확정한다. 남기기로 하면 이 케이스의 대상에서 **명시적으로 제외**하고 사유를 여기 남긴다.
    const production = productionSources()
    const tests = testSources()

    // 앵커: `__tests__` 에는 `walkFeeds` 가 **여전히 있다**(심볼 자체는 살아 있고, 스캐너도 살아 있다).
    expect(count(tests, 'walkFeeds')).toBeGreaterThan(0)
    expect(production.length).toBeGreaterThan(1000)

    expect(SHALLOW_TIER_SYMBOLS.map((symbol) => count(production, symbol))).toEqual([0, 0, 0])
  })
})
