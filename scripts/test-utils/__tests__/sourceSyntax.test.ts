// @vitest-environment node
//
// 구문 추출기의 반례 — 타입 표기가 값 앞에 와도 **런타임 값**을 읽는가.
//
// 각 입력은 텍스트 추출기가 조용히 틀리던 형태다. 타입 블록을 값으로 읽거나, 호출을 놓치거나,
// 타입 인자의 쉼표를 인자 경계로 세었다. 찾지 못한 경우는 빈 값이 아니라 예외여야 부재 단언이 공허해지지
// 않는다.
import { describe, expect, it } from 'vitest'

import { constStringArray, parseArgsOptionKeys } from '../sourceSyntax.ts'

const source = (...lines: readonly string[]) => lines.join('\n')

const RUNTIME_OPTIONS = [
  '  return parseArgs({',
  '    args: argv,',
  '    options: {',
  "      count: { type: 'string' },",
  "      env: { type: 'string' },",
  '    },',
  '  })',
]

describe('parseArgs 옵션 키 — 호출 인자에서만 읽는다', () => {
  it('SX1: 런타임 설정 앞의 `type Shape = { options: … }` 를 값으로 읽지 않는다', () => {
    const text = source(
      'type Shape = {',
      '    options: {',
      "      from: { type: 'string' },",
      '    },',
      '}',
      'function parse(argv) {',
      ...RUNTIME_OPTIONS,
      '}',
    )

    expect(parseArgsOptionKeys(text)).toEqual(['count', 'env'])
  })

  it('SX2: 세미콜론 타입 멤버 뒤에서도 같은 키를 읽는다', () => {
    const text = source(
      'type Shape = { options: { to: boolean } }',
      'function parse(argv) {',
      ...RUNTIME_OPTIONS,
      '}',
    )

    expect(parseArgsOptionKeys(text)).toEqual(['count', 'env'])
  })

  it('SX3: 호출 인자·`options` 의 타입 표기를 벗겨서 읽는다', () => {
    const text = source(
      "parseArgs({ options: { count: { type: 'string' } } as const } satisfies Config)",
    )

    expect(parseArgsOptionKeys(text)).toEqual(['count'])
  })

  it('SX4: 들여쓰기 폭이 달라도 키를 놓치지 않는다', () => {
    const text = source(
      'parseArgs({ options: {',
      "  from: { type: 'string' },",
      '      to: {} } })',
    )

    expect(parseArgsOptionKeys(text)).toEqual(['from', 'to'])
  })

  it('SX5: 호출이나 객체 리터럴을 못 찾으면 빈 목록이 아니라 예외다', () => {
    expect(() => parseArgsOptionKeys('type Shape = { options: { to: boolean } }')).toThrow(
      'parseArgs 호출이 0개다',
    )
    expect(() => parseArgsOptionKeys('parseArgs(config)')).toThrow('객체 리터럴이 아니다')
    expect(() => parseArgsOptionKeys('parseArgs({ options: OPTIONS })')).toThrow(
      'options 가 객체 리터럴이 아니다',
    )
    expect(() => parseArgsOptionKeys('parseArgs({ options: { ...BASE } })')).toThrow(
      '정적으로 읽을 수 없는 속성이다',
    )
  })
})

describe('parseArgs 옵션 키 — 정적으로 풀 수 없는 설정은 예외다', () => {
  const COUNT_OPTION = "options: { count: { type: 'string' } }"

  it('SX14: 설정 객체의 후행 spread 는 `options` 를 덮을 수 있어 예외다', () => {
    expect(() =>
      parseArgsOptionKeys(`parseArgs({ ${COUNT_OPTION}, ...extra } satisfies Config)`),
    ).toThrow('설정 객체를 정적으로 읽을 수 없다')
  })

  it('SX15: 설정 객체의 선행 spread 도 같은 기준이다', () => {
    expect(() => parseArgsOptionKeys(`parseArgs({ ...extra, ${COUNT_OPTION} })`)).toThrow(
      '설정 객체를 정적으로 읽을 수 없다',
    )
  })

  it('SX16: 계산된 키·접근자도 `options` 를 덮을 수 있어 예외다', () => {
    expect(() => parseArgsOptionKeys(`parseArgs({ ${COUNT_OPTION}, [name]: other })`)).toThrow(
      '설정 객체를 정적으로 읽을 수 없다',
    )
    expect(() =>
      parseArgsOptionKeys(`parseArgs({ ${COUNT_OPTION}, get options() { return other } })`),
    ).toThrow('설정 객체를 정적으로 읽을 수 없다')
  })

  it('SX17: `options` 가 두 번 적히면 뒤의 값이 이기므로 예외다', () => {
    expect(() =>
      parseArgsOptionKeys(`parseArgs({ ${COUNT_OPTION}, options: { from: {} } })`),
    ).toThrow('options 가 2개다')
  })

  it('SX18: `options` 객체 안의 후행 spread 도 같은 기준이다', () => {
    expect(() =>
      parseArgsOptionKeys("parseArgs({ options: { count: { type: 'string' }, ...extra } })"),
    ).toThrow('정적으로 읽을 수 없는 속성이다')
  })

  it('SX19: 따옴표 키와 약식 속성은 정적으로 읽힌다', () => {
    expect(parseArgsOptionKeys("parseArgs({ args, 'options': { count: {} } })")).toEqual(['count'])
  })

  it('SX20: 호출 대상을 타입 표기로 감싸도 `parseArgs` 호출로 센다', () => {
    expect(parseArgsOptionKeys('(parseArgs as Parse)({ options: { count: {} } })')).toEqual([
      'count',
    ])
    expect(parseArgsOptionKeys('parseArgs!({ options: { count: {} } })')).toEqual(['count'])
  })

  it('SX21: 감싼 두 번째 호출을 놓치지 않는다', () => {
    const text = source(
      'const first = parseArgs({ options: { count: {} } })',
      'const second = (parseArgs as Parse)({ options: { from: {} } })',
    )

    expect(() => parseArgsOptionKeys(text)).toThrow('parseArgs 호출이 2개다')
  })
})

describe('문자열 배열 — 값 선언의 초기화식에서만 읽는다', () => {
  it('SX6: 앞선 같은 문자열 유니온이 아니라 초기화식을 읽는다', () => {
    const text = source(
      "type Reason = 'deleted' | 'draft-excluded' | 'invalid-excluded' | 'unresolved'",
      "export const FEED_REF_REASONS = ['deleted', 'unresolved']",
    )

    expect(constStringArray(text, 'FEED_REF_REASONS')).toEqual(['deleted', 'unresolved'])
  })

  it('SX7: 앞 파일 내용과 초기화식의 순서가 달라도 초기화식 순서를 낸다', () => {
    const text = source(
      "const OTHER = ['a', 'b', 'c', 'd']",
      "export const FEED_REF_REASONS = ['z', 'y'] as const satisfies readonly string[]",
    )

    expect(constStringArray(text, 'FEED_REF_REASONS')).toEqual(['z', 'y'])
  })

  it('SX8: 같은 이름의 타입은 값 선언이 아니고, 값이 없으면 예외다', () => {
    expect(() => constStringArray("type NAME = 'a' | 'b'", 'NAME')).toThrow('값 선언이 0개다')
    expect(() => constStringArray('const NAME = build()', 'NAME')).toThrow('배열 리터럴이 아니다')
    expect(() => constStringArray("const NAME = ['a', other]", 'NAME')).toThrow(
      '문자열 리터럴이 아니다',
    )
  })
})

describe('문자열 배열 — 타입 표기를 벗겨 읽는다', () => {
  it('SX22: non-null 단언과 원소의 `as const` 를 벗긴다', () => {
    expect(constStringArray("const NAME = ['a' as const, 'b']!", 'NAME')).toEqual(['a', 'b'])
  })
})
