// @vitest-environment node
//
// 재시도 대기 계약 중 소스 텍스트를 직접 읽는 트립와이어(AG1)다.
//   · `atomic.ts` 에 `while (Date.now() < until)` 형태의 busy-wait 가 없어야 한다.
// 주입 seam 과 실 git tmp vault 로 거동을 보는 AG2~AG5 는 `atomicGit.errors.test.ts` 에 있다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ATOMIC_SOURCE = path.resolve(HERE, '..', 'atomic.ts')

describe('busy-wait 근치 — 소스 트립와이어 (AG1)', () => {
  it('AG1: `atomic.ts` 에 busy-wait 루프가 없고 `Atomics.wait` 를 쓰며 **의존성이 늘지 않았다**', () => {
    const source = readFileSync(ATOMIC_SOURCE, 'utf8')

    expect(source.matchAll(/while\s*\(\s*Date\.now\(\)\s*</gu).toArray()).toHaveLength(0)
    expect(source).toContain('Atomics.wait')

    // "의존성 0 유지" 를 파일 스코프로 문다 — 이 모듈의 import 는 전부 **내장**이어야 한다.
    //   (`package.json` 전체를 리터럴로 박으면 무관한 의존성 변경에 브리틀해진다.)
    const specifiers = source.matchAll(/^import\s[^'"()]*['"]([^'"]+)['"]/gmu).toArray()
    expect(specifiers.length).toBeGreaterThan(0)
    expect(
      specifiers.map((match) => {
        const [, specifier = ''] = match
        return specifier.startsWith('node:')
      }),
    ).toEqual(specifiers.map(() => true))
  })
})
