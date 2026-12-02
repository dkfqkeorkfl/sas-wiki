// @vitest-environment node
//
// `summary` 생성기(`runSummaryGenerator`) 계약 중 소스 시그니처를 직접 읽는 검사(RG3b)다.
// 반환 객체와 파일을 보는 나머지 계약은 `summaryGenerator.build.test.ts` 에 있다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { objectParameterKeys } from '../test-utils/sourceSyntax.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))

describe('항상 생성한다 (RG1~RG3)', () => {
  it('RG3b: 생성기 시그니처에 `force` 파라미터가 없다 (⑥ · 거짓 인상 금지)', () => {
    // 본문에서 안 쓰는 구조분해 인자를 남기면 "이 함수가
    //   임계를 강제한다" 는 **거짓 인상**만 준다. 스킵 블록이 사라지면 `force` 가 정확히 그 형태가 된다.
    const source = readFileSync(path.resolve(HERE, '..', 'lib', 'generator.ts'), 'utf8')
    const keys = objectParameterKeys(source, 'runSummaryGenerator')

    // 실제 입력 키가 있어야 부재 단언이 빈 결과로 통과하지 않는다.
    expect(keys.length).toBeGreaterThan(0)
    expect(keys).toContain('vault')
    expect(keys).toContain('env')

    expect(keys).not.toContain('force')
  })
})
