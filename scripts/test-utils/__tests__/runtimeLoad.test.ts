// @vitest-environment node
//
// 조회 CLI 의 서드파티 로드 판정 도우미 — 스키마 검증기 밖의 패키지만 걸러내는지 확인한다.
// 이 도우미가 무엇이든 통과시키면 조회 경로의 기동 비용을 지키는 두 관측 테스트가 함께 공허해진다.
import { describe, expect, it } from 'vitest'

import { unexpectedNodeModuleUrls } from '../runtimeLoad.ts'

const url = (relative: string) => `file:///repo/${relative}`

describe('unexpectedNodeModuleUrls', () => {
  it('저장소 소스 모듈은 서드파티가 아니므로 거르지 않는다', () => {
    expect(
      unexpectedNodeModuleUrls([url('scripts/feeds.ts'), url('scripts/lib/ignore.ts')]),
    ).toEqual([])
  })

  it('스키마 검증기와 실제로 로드되는 그 의존성은 허용한다', () => {
    const allowed = [
      'ajv/dist/2020.js',
      'fast-deep-equal/index.js',
      'fast-uri/index.js',
      'json-schema-traverse/index.js',
    ].map((file) => url(`node_modules/${file}`))

    expect(unexpectedNodeModuleUrls(allowed)).toEqual([])
  })

  it('ajv 가 선언했어도 조회 경로에서 로드되지 않는 패키지는 허용하지 않는다', () => {
    const standaloneOnly = url('node_modules/require-from-string/index.js')

    expect(unexpectedNodeModuleUrls([standaloneOnly])).toEqual([standaloneOnly])
  })

  it('검증기 밖의 패키지는 그대로 돌려준다', () => {
    const lodash = url('node_modules/lodash/lodash.js')

    expect(unexpectedNodeModuleUrls([url('scripts/feeds.ts'), lodash])).toEqual([lodash])
  })

  it('이름이 허용 패키지로 시작할 뿐인 다른 패키지는 허용하지 않는다', () => {
    const lookalike = url('node_modules/ajv-keywords/dist/index.js')

    expect(unexpectedNodeModuleUrls([lookalike])).toEqual([lookalike])
  })

  it('스코프 패키지는 스코프와 이름을 함께 패키지로 본다', () => {
    const scoped = url('node_modules/@types/node/index.js')

    expect(unexpectedNodeModuleUrls([scoped])).toEqual([scoped])
  })

  it('중첩된 node_modules 는 가장 안쪽 패키지로 판정한다', () => {
    const nestedOther = url('node_modules/ajv/node_modules/uri-js/dist/index.js')
    const nestedAllowed = url('node_modules/foo/node_modules/ajv/dist/ajv.js')

    expect(unexpectedNodeModuleUrls([nestedOther, nestedAllowed])).toEqual([nestedOther])
  })
})
