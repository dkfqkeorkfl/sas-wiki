// @vitest-environment node
//
// `schemaValidator.ts` 의 `additionalProperties` 지원
//
// 검증기가 JSON Schema **서브셋**이더라도 `additionalProperties` 를 **무시하면 안 된다**.
//   이를 무시하면 산출물의 strict 검증(= 제거된 필드가 정말 없는가)이 불가능하다.
//   → `additionalProperties: false`(잉여 키 거부)와 `additionalProperties: <스키마>`(Record<K,V>)를
//     지원해야 summary·feeds 등 저장소 스키마가 계약을 강제할 수 있다.
//
// 삭제(기능 소멸): `feed-item 스키마` 케이스 — `feed-item.schema.json` 은 `feeds.schema.json` 이
//   대체한다(피드 7필드). 죽은 계약을 두 벌 유지하지 않는다. "안 통과해서" 지우는 것이 아니다.
//
// 회귀 위험: `wiki-frontmatter.schema.json` 은 `additionalProperties: true` 이고 `meta` 하위 자유 키를
//   허용한다. 이걸 깨면 **입력 검증이 전부 죽는다** → 마지막 케이스가 그 가드다.
import { fileURLToPath } from 'node:url'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { describe, expect, it, vi } from 'vitest'

import { runCliWithLoadLog } from '#scripts/test-utils/runtimeLoad'
import { isPlainObject, loadSchema, validateItem } from '../schemaValidator.ts'
import type { JsonSchemaValue } from '../schemaValidator.ts'

// 스키마 타입이 막는 어긋난 입력(스키마가 아닌 값을 가리키는 참조 등)은 JSON 텍스트로 만들어 넘긴다.
function malformedSchema(text: string): JsonSchemaValue {
  const value: unknown = JSON.parse(text)
  if (!isPlainObject(value)) throw new TypeError(`스키마 객체가 아니다: ${text}`)
  return value
}

const locationOf = (message: string) => message.slice(0, message.indexOf(':'))

// 문장이 다른 위치는 오류 자리(첫 `:` 앞)만 비교한다.
const comparable = (messages: readonly string[], byLocation: boolean) =>
  byLocation ? messages.map((message) => locationOf(message)) : messages

it('스키마 검증 모듈을 열기만 하면 Ajv를 로드하지 않는다', () => {
  const { exitCode, loadedUrls, stderr } = runCliWithLoadLog('lib/schemaValidator.ts', [])

  expect(exitCode, stderr).toBe(0)
  expect(loadedUrls.some((url) => url.endsWith('/lib/schemaValidator.ts'))).toBe(true)
  expect(loadedUrls.some((url) => url.includes('/node_modules/ajv/'))).toBe(false)
})

it('다시 읽은 스키마는 컴파일 결과를 재사용하고 내용이 달라지면 새 규칙을 적용한다', () => {
  const compile = vi.spyOn(Ajv2020.prototype, 'compile')
  const original = malformedSchema('{"type":"string","minLength":7}')
  const reloaded = malformedSchema('{"type": "string", "minLength": 7}')
  const changed = malformedSchema('{"type":"string","minLength":8}')

  expect(validateItem('abcdefg', original)).toEqual([])
  const compileCount = compile.mock.calls.length
  expect(compileCount).toBeGreaterThan(0)
  expect(validateItem('abcdefg', reloaded)).toEqual([])
  expect(compile.mock.calls).toHaveLength(compileCount)
  expect(validateItem('abcdefg', changed)).toEqual(['$: minLength 위반(>= 8 필요)'])
  expect(compile.mock.calls.length).toBeGreaterThan(compileCount)
})

it('컴파일한 원본 스키마를 바꿔도 원래 내용의 판정과 허용값은 유지된다', () => {
  const values = ['초안', '게시']
  const original = { enum: values }
  const denied = '$: enum 위반(허용값: ["초안","게시"], 실제: "보관")'
  expect(validateItem('보관', original)).toEqual([denied])
  values[0] = '보관'

  const reloaded = { enum: ['초안', '게시'] }
  expect(validateItem('초안', reloaded)).toEqual([])
  expect(validateItem('보관', reloaded)).toEqual([denied])
  expect(validateItem('보관', original)).toEqual([])
})

// 값 범위(월별 일수·윤년·시분초·오프셋·윤초)는 `rfc3339.test.ts` 가 맡는다. 여기서는 `format: date-time` 이
// 그 검사에 연결돼 있고 어긋난 값의 오류 문구가 유지되는지만 본다.
describe('validateItem — date-time 형식 연결', () => {
  const dateTime = { format: 'date-time', type: 'string' }

  it('유효한 값은 통과한다', () => {
    expect(validateItem('2026-07-25T14:30:00Z', dateTime)).toEqual([])
  })

  it.each([
    ['2026-02-30T00:00:00Z', '존재하지 않는 날짜'],
    ['2016-12-31T24:59:60+01:00', '범위를 벗어난 시의 윤초'],
    ['2016-07-01T23:59:60Z', '윤초가 없는 날의 23:59:60'],
  ])('%s(%s)은 format 위반으로 거부한다', (value) => {
    expect(validateItem(value, dateTime, '$.when')).toEqual([
      `$.when: format 위반(date-time 아님: "${value}")`,
    ])
  })

  it('문자열이 아닌 값에는 형식 검사를 적용하지 않는다', () => {
    expect(validateItem(42, { format: 'date-time' })).toEqual([])
  })
})

describe('validateItem — minItems (배열 최소 길이)', () => {
  // JSON Schema 2020-12 Validation §6.4.2: 배열 길이가 값 이상이어야 한다. 배열이 아닌 값에는 적용하지 않는다.
  const atLeastTwo = { minItems: 2 }

  it.each([
    { name: '빈 배열', data: [] },
    { name: '원소 1개', data: ['a'] },
  ])('$name 은 minItems 2 를 어긴다(키워드 이름과 경로를 메시지에 담는다)', ({ data }) => {
    const errors = validateItem(data, atLeastTwo)

    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('minItems')
    expect(errors[0]).toMatch(/^\$: /u)
  })

  it.each([
    { name: '원소 2개(경계)', data: ['a', 'b'] },
    { name: '원소 3개', data: ['a', 'b', 'c'] },
  ])('$name 는 minItems 2 를 만족한다', ({ data }) => {
    expect(validateItem(data, atLeastTwo)).toEqual([])
  })

  it.each([
    { name: '문자열', data: 'a' },
    { name: 'length 가 0 인 객체', data: { length: 0 } },
    { name: '숫자', data: 0 },
    { name: 'null', data: null },
  ])('배열이 아닌 값($name)에는 적용하지 않는다', ({ data }) => {
    expect(validateItem(data, atLeastTwo)).toEqual([])
  })

  it('minItems 0 은 빈 배열도 통과시킨다', () => {
    expect(validateItem([], { minItems: 0 })).toEqual([])
  })

  it('배열 타입을 어긴 값은 타입 오류만 보고하고 minItems 오류를 겹치지 않는다', () => {
    expect(validateItem('x', { minItems: 1, type: 'array' })).toEqual([
      '$: 타입 불일치(기대: array)',
    ])
  })

  it('#/definitions 의 $ref 로 가리킨 배열에도 적용한다', () => {
    const schema = {
      definitions: { list: { items: { type: 'string' }, minItems: 2, type: 'array' } },
      properties: { list: { $ref: '#/definitions/list' } },
      type: 'object',
    }

    const errors = validateItem({ list: ['a'] }, schema)

    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('$.list')
    expect(errors[0]).toContain('minItems')
    expect(validateItem({ list: ['a', 'b'] }, schema)).toEqual([])
  })
})

const wikiFrontmatterSchema = loadSchema(
  fileURLToPath(new URL('../../schema/wiki-frontmatter.schema.json', import.meta.url)),
)

const STRICT = {
  additionalProperties: false,
  properties: { a: { type: 'number' } },
  type: 'object',
}

describe('validateItem — 신형 wiki-frontmatter 스키마', () => {
  it('신형(id UUIDv7 · status active) 문서는 위반이 없다', () => {
    const errors = validateItem(
      {
        id: '0192a000-0000-7000-8000-0000000000aa',
        status: 'active',
        title: '삼성전자',
        type: 'concept',
      },
      wikiFrontmatterSchema,
      'doc',
    )

    expect(errors).toEqual([])
  })

  it('구형(UUID id · status seed) 문서는 id pattern·status enum 위반이다', () => {
    // 2번째 케이스 의도: 스키마가 실제 신형인지 노출 — 구형 스키마면 이 문서가 통과해버린다.
    const errors = validateItem(
      {
        id: '123e4567-e89b-42d3-a456-426614174000',
        status: 'seed',
        title: 'X',
        type: 'concept',
      },
      wikiFrontmatterSchema,
      'doc',
    )

    expect(errors.length).toBeGreaterThan(0)
    expect(errors.join(' ')).toMatch(/id|pattern/i)
    expect(errors.join(' ')).toMatch(/status|enum/i)
  })
})

describe('validateItem — additionalProperties: false (strict 쓰기)', () => {
  it('잉여 키를 에러로 보고한다(키 이름과 경로를 메시지에 담는다)', () => {
    const errors = validateItem({ a: 1, zzz: 2 }, STRICT)

    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('zzz')
    expect(errors[0]).toContain('$.zzz')
  })

  it('잉여 키가 없으면 통과한다', () => {
    // 2번째 케이스: "항상 에러" 하드코딩 방지.
    expect(validateItem({ a: 1 }, STRICT)).toEqual([])
  })

  it('중첩 객체의 잉여 키도 잡는다', () => {
    const schema = {
      properties: {
        doc: {
          additionalProperties: false,
          properties: { html: { type: 'string' } },
          type: 'object',
        },
      },
      type: 'object',
    }

    const errors = validateItem({ doc: { html: 'x', md: '# 제거된 필드' } }, schema)

    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('$.doc.md')
  })

  it('배열 items 안 객체의 잉여 키도 잡는다', () => {
    const schema = {
      items: {
        additionalProperties: false,
        properties: { id: { type: 'string' } },
        type: 'object',
      },
      type: 'array',
    }

    const errors = validateItem([{ id: 'a' }, { id: 'b', sentiment: null }], schema)

    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('sentiment')
  })
})

describe('validateItem — additionalProperties: <스키마> (Record<K, V>)', () => {
  // 키를 열거할 수 없는 `Record<경로, 값>` 형태를 값 스키마로 검증한다.
  const recordSchema = {
    additionalProperties: {
      properties: { html: { type: 'string' } },
      required: ['html'],
      type: 'object',
    },
    type: 'object',
  }

  it('값 스키마를 만족하는 Record 는 통과한다', () => {
    expect(validateItem({ 'company/삼성전자': { html: '<p>x</p>' } }, recordSchema)).toEqual([])
  })

  it('값이 타입을 어기면 위반으로 잡는다', () => {
    // 2번째 케이스: additionalProperties 를 boolean 으로만 처리하면 이 경로가 통째로 무검증이 된다.
    const errors = validateItem({ 'company/삼성전자': { html: 1 } }, recordSchema)

    expect(errors.length).toBeGreaterThan(0)
    expect(errors.join(' ')).toContain('company/삼성전자')
  })
})

describe('validateItem — additionalProperties 회귀 가드', () => {
  it('additionalProperties: true 인 wiki-frontmatter 은 자유 키(meta 하위)를 계속 허용한다', () => {
    // 이걸 깨면 **입력 frontmatter 검증이 전부 죽는다**.
    const errors = validateItem(
      {
        id: '0192a000-0000-7000-8000-0000000000aa',
        meta: { exchange: 'KRX', sector: '반도체', ticker: '005930' },
        status: 'active',
        title: '삼성전자',
        type: 'company',
      },
      wikiFrontmatterSchema,
      'doc',
    )

    expect(errors).toEqual([])
  })
})

describe('validateItem — required·properties 는 own-property 만 인정한다(상속 프로퍼티 우회 봉쇄)', () => {
  // `in` 연산자는 프로토타입 체인의 상속 프로퍼티에도 true 를 반환한다(MDN `in` 연산자). 이 스위트가
  // 이 우회를 잡는 전용 케이스를 둔다 — 아래는
  // 기존 단언 강화가 아니라 **신규 추가**다.
  const REQUIRE_A = { properties: { a: { type: 'number' } }, required: ['a'], type: 'object' }

  it('required — 프로토타입에서만 보이는 프로퍼티는 필수 조건을 만족시키지 않는다(재현)', () => {
    // `Object.create({a:1})` 는 `'a' in data` 가 true 지만 own-enumerable 프로퍼티가 없어
    // `JSON.stringify(data)` 는 `{}` 다 — 검증은 통과했는데 실제 직렬화 산출물엔 필드가 없는
    // 불일치가 생긴다.
    const data: unknown = Object.create({ a: 1 })

    const errors = validateItem(data, REQUIRE_A)

    expect(errors.length).toBeGreaterThan(0)
    expect(errors.join(' ')).toContain('a')
  })

  it('required — own property 로 존재하면 여전히 통과한다(회귀 방지)', () => {
    expect(validateItem({ a: 1 }, REQUIRE_A)).toEqual([])
  })

  it('properties — 상속된 값은 재귀 검증 대상이 아니다(own 아닌 값은 만지지 않는다, 재현)', () => {
    const optionalA = { properties: { a: { type: 'string' } }, type: 'object' }
    // 상속된 a 는 타입도 위반(number, string 아님)이지만 own 이 아니므로 애초에 대상이 아니다.
    const data: unknown = Object.create({ a: 12_345 })

    expect(validateItem(data, optionalA)).toEqual([])
  })

  it('properties — own property 는 계속 재귀 검증된다(회귀 방지)', () => {
    const optionalA = { properties: { a: { type: 'string' } }, type: 'object' }

    expect(validateItem({ a: 123 }, optionalA).length).toBeGreaterThan(0)
  })
})

const inheritedKind = () => {
  const value: unknown = Object.create({ kind: 'x' })
  return value
}

describe('validateItem — `if` 조건도 own-property 만 인정한다', () => {
  // 객체는 `null` 타입을 만족하지 못한다. `if` 가 참일 때만 이 `then` 이 위반을 내므로 위반 유무가 곧
  //   조건 판정이다.
  const REJECT_OBJECT = { type: 'null' }
  const conditionMatches = (condition: JsonSchemaValue, data: unknown) =>
    validateItem(data, { allOf: [{ if: condition, then: REJECT_OBJECT }] }).length > 0

  const REQUIRED_ONLY = { required: ['kind'] }
  const CONST_ONLY = { properties: { kind: { const: 'x' } } }
  const REQUIRED_CONST = { properties: { kind: { const: 'x' } }, required: ['kind'] }

  it('앵커: own property 는 세 조건을 모두 만족하고, 빈 객체는 required 가 있는 조건을 만족하지 않는다', () => {
    for (const condition of [REQUIRED_ONLY, CONST_ONLY, REQUIRED_CONST]) {
      expect(conditionMatches(condition, { kind: 'x' })).toBe(true)
    }
    for (const condition of [REQUIRED_ONLY, REQUIRED_CONST]) {
      expect(conditionMatches(condition, {})).toBe(false)
    }
  })

  // JSON Schema 2020-12 의 `properties` 는 있는 속성만 검사하고 존재를 요구하지 않는다. 그래서 `required`
  // 없이 `properties` 만 쓴 조건은 속성이 없는 객체에도 일치한다. 저장소 스키마의 `if` 는 모두 `required`
  // 를 함께 쓴다.
  it('`properties` 만 있는 조건은 속성이 없는 빈 객체에도 일치한다(표준 해석)', () => {
    expect(conditionMatches(CONST_ONLY, {})).toBe(true)
  })

  it('`required` 조건: 상속 프로퍼티와 빈 객체의 판정이 같다', () => {
    expect(conditionMatches(REQUIRED_ONLY, inheritedKind())).toBe(
      conditionMatches(REQUIRED_ONLY, {}),
    )
  })

  it('`properties` 조건: 상속 프로퍼티와 빈 객체의 판정이 같다', () => {
    expect(conditionMatches(CONST_ONLY, inheritedKind())).toBe(conditionMatches(CONST_ONLY, {}))
  })

  it('`required` + `properties` 조건: 상속 프로퍼티와 빈 객체의 판정이 같다', () => {
    expect(conditionMatches(REQUIRED_CONST, inheritedKind())).toBe(
      conditionMatches(REQUIRED_CONST, {}),
    )
  })

  it('`required` 조건: 평범한 객체도 `Object.prototype` 의 이름으로 만족시키지 못한다', () => {
    expect(conditionMatches({ required: ['constructor'] }, {})).toBe(false)
  })

  it('`else` 분기: 상속 프로퍼티는 조건 불일치로 내려간다', () => {
    const schema = { allOf: [{ if: REQUIRED_CONST, then: true, else: REJECT_OBJECT }] }

    expect(validateItem({}, schema).length).toBeGreaterThan(0)
    expect(validateItem(inheritedKind(), schema).length).toBeGreaterThan(0)
  })
})

describe('validateItem — 미지원 type·boolean false 스키마는 fail-open 하지 않는다', () => {
  it('선언되지 않은(미지원) type 문자열은 통과시키지 않고 스키마 오류로 던진다', () => {
    expect(() => validateItem('x', { type: 'unsupported-type' })).toThrow(/type/u)
  })

  it('모르는 키워드도 조용히 무시하지 않고 스키마 오류로 던진다', () => {
    expect(() => validateItem('x', { notAKeyword: 1 })).toThrow(/unknown keyword/u)
  })

  it('boolean false 스키마는 어떤 값도 통과시키지 않는다(JSON Schema 2020-12 §4.3.2)', () => {
    expect(validateItem({ any: 'value' }, false).length).toBeGreaterThan(0)
  })

  it('기존 지원 타입(string)엔 영향이 없다(회귀 방지)', () => {
    expect(validateItem('ok', { type: 'string' })).toEqual([])
  })
})

describe('validateItem — summary 스키마의 status 분기', () => {
  // 회귀: if/then 만 있고 else 가 없으면, 어느 조건에도 안 걸리는 값은 strict 하위 스키마(10키/4키)가
  // **하나도 적용되지 않아** 임의의 잉여 필드까지 조용히 통과했다 — "제거된 필드가 있으면 fail 한다"는
  // 이 검증기의 존재 이유가 바로 그 경우에만 무력화된다.
  const summarySchema = loadSchema(
    fileURLToPath(new URL('../../schema/summary.schema.json', import.meta.url)),
  )
  if (typeof summarySchema === 'boolean') throw new TypeError('summary 스키마가 객체가 아니다')
  const definitions = summarySchema.definitions
  if (definitions === undefined) throw new Error('summary 스키마 정의가 없다')
  const summaryDoc = definitions.summaryDoc
  if (summaryDoc === undefined || typeof summaryDoc === 'boolean')
    throw new Error('문서 스키마가 없다')
  // $ref 해석의 root 가 필요하므로 definitions 를 동봉해 넘긴다(validateItem 은 schema 를 root 로 쓴다).
  const withRoot = (data: unknown) => validateItem(data, { ...summaryDoc, definitions }, 'doc')

  it('알 수 없는 status 는 통과하지 않는다', () => {
    const errors = withRoot({
      breadcrumb: ['company', '삼성전자'],
      id: '0192d000-0000-7000-8000-0000000000dd',
      status: 'weird-value',
      title: '삼성전자',
      totallyUnexpectedField: { leaked: true },
    })

    expect(errors.length).toBeGreaterThan(0)
    expect(errors.join('\n')).toMatch(/enum 위반/u)
  })

  it('정상 분기(disable 스텁)는 그대로 통과한다', () => {
    const errors = withRoot({
      breadcrumb: ['concept', '온디바이스-AI'],
      id: '0192d000-0000-7000-8000-0000000000dd',
      status: 'disable',
      title: '온디바이스 AI',
    })

    expect(errors).toEqual([])
  })
})

describe('validateItem — boolean과 참조 대상의 스키마 계약', () => {
  // 스키마가 아닌 값을 가리키는 참조와 풀 수 없는 참조는 통과가 아니라 스키마 오류다.
  const THROWS = 'throws'
  interface SchemaCase {
    name: string
    schema: Parameters<typeof validateItem>[1]
    expected: readonly string[] | typeof THROWS
  }

  const cases: readonly SchemaCase[] = [
    {
      name: '직접 false는 검증 오류를 낸다',
      schema: false,
      expected: ['$: 스키마가 false — 이 위치는 어떤 값도 허용하지 않는다'],
    },
    {
      name: 'false 참조는 직접 false와 같은 검증 오류를 낸다',
      schema: { $defs: { target: false }, $ref: '#/$defs/target' },
      expected: ['$: 스키마가 false — 이 위치는 어떤 값도 허용하지 않는다'],
    },
    {
      name: 'true 참조는 통과한다',
      schema: { $defs: { target: true }, $ref: '#/$defs/target' },
      expected: [],
    },
    {
      name: '문자열 참조는 스키마 오류를 던진다',
      schema: malformedSchema('{ "$defs": { "target": "text" }, "$ref": "#/$defs/target" }'),
      expected: THROWS,
    },
    {
      name: '숫자 참조는 스키마 오류를 던진다',
      schema: malformedSchema('{ "$defs": { "target": 42 }, "$ref": "#/$defs/target" }'),
      expected: THROWS,
    },
    {
      name: '배열 참조는 스키마 오류를 던진다',
      schema: malformedSchema('{ "$defs": { "target": [] }, "$ref": "#/$defs/target" }'),
      expected: THROWS,
    },
    {
      name: '문자열 인덱스 참조는 스키마 오류를 던진다',
      schema: malformedSchema('{ "$defs": { "target": "text" }, "$ref": "#/$defs/target/0" }'),
      expected: THROWS,
    },
    {
      name: 'null 참조는 스키마 오류를 던진다',
      schema: malformedSchema('{ "$defs": { "target": null }, "$ref": "#/$defs/target" }'),
      expected: THROWS,
    },
    {
      name: '없는 경로는 참조 오류를 던진다',
      schema: { $ref: '#/missing' },
      expected: THROWS,
    },
    {
      name: '외부 URI 참조는 해석하지 않고 오류를 던진다',
      schema: { $ref: 'https://example.com/other.schema.json' },
      expected: THROWS,
    },
  ]

  it.each(cases.filter((entry) => entry.expected === THROWS))('$name', ({ schema }) => {
    expect(() => validateItem({}, schema)).toThrow(Error)
  })

  it.each(cases.filter((entry) => entry.expected !== THROWS))('$name', ({ schema, expected }) => {
    expect(validateItem({}, schema)).toEqual(expected)
  })
})

describe('validateItem — 참조를 사용하는 분기도 대상 스키마를 검증한다', () => {
  it('연쇄 참조의 false는 중첩 위치에서도 위반이다', () => {
    const schema = {
      $defs: { first: { $ref: '#/$defs/last' }, last: false },
      properties: { value: { $ref: '#/$defs/first' } },
    }
    expect(validateItem({ value: 1 }, schema)).toEqual([
      '$.value: 스키마가 false — 이 위치는 어떤 값도 허용하지 않는다',
    ])
  })

  it('anyOf와 allOf의 false 참조는 직접 false와 같은 위반이다', () => {
    expect(
      validateItem({}, { $defs: { reject: false }, allOf: [{ $ref: '#/$defs/reject' }] }),
    ).toEqual(validateItem({}, { allOf: [false] }))
    expect(
      validateItem({}, { $defs: { reject: false }, anyOf: [{ $ref: '#/$defs/reject' }] }),
    ).toEqual(validateItem({}, { anyOf: [false] }))
  })

  it('조건의 false 참조는 then을 선택하지 않는다', () => {
    expect(
      validateItem(
        {},
        {
          $defs: { reject: false },
          allOf: [{ if: { $ref: '#/$defs/reject' }, then: { required: ['missing'] } }],
        },
      ),
    ).toEqual([])
  })

  it('조건의 잘못된 참조도 스키마 오류를 던진다', () => {
    expect(() =>
      validateItem(
        {},
        malformedSchema(
          '{ "$defs": { "target": [] }, "allOf": [{ "if": { "$ref": "#/$defs/target" }, "then": true }] }',
        ),
      ),
    ).toThrow(Error)
    // `then` 이 항상 참이면 ajv 는 `if` 를 효과 없는 선언으로 보고 컴파일하지 않으므로, 실제로 분기가
    // 갈리는 `then` 으로 참조를 해석하게 만든다.
    expect(() =>
      validateItem({}, { allOf: [{ if: { $ref: '#/$defs/missing' }, then: false }] }),
    ).toThrow(/\$defs\/missing/u)
  })
})

describe('validateItem — boolean 조건과 분기를 생략하지 않는다', () => {
  it.each([
    { name: 'then false', schema: { allOf: [{ if: {}, then: false }] } },
    { name: 'else false', schema: { allOf: [{ if: { required: ['missing'] }, else: false }] } },
    { name: 'if false의 else', schema: { allOf: [{ if: false, else: false }] } },
    {
      name: 'false 참조의 else',
      schema: {
        $defs: { reject: false },
        allOf: [{ if: { $ref: '#/$defs/reject' }, else: false }],
      },
    },
  ])('$name는 위반이다', ({ schema }) => {
    expect(validateItem({}, schema)).toEqual([
      '$: 스키마가 false — 이 위치는 어떤 값도 허용하지 않는다',
    ])
  })

  it.each([{ data: null }, { data: 42 }, { data: 'text' }, { data: [] }])(
    'boolean true 조건은 객체가 아닌 값 $data에도 적용된다',
    ({ data }) => {
      expect(validateItem(data, { allOf: [{ if: true, then: false }] })).toHaveLength(1)
    },
  )

  it('false 조건의 then과 true 조건의 else는 적용하지 않는다', () => {
    expect(validateItem({}, { allOf: [{ if: false, then: false, else: true }] })).toEqual([])
    expect(validateItem({}, { allOf: [{ if: true, then: true, else: false }] })).toEqual([])
    expect(validateItem({}, { allOf: [{}] })).toEqual([])
  })
})

describe('validateItem — 저장소 스키마의 정상·비정상 입력', () => {
  const envelope = { schemaVersion: 1, sourceCommit: 'a'.repeat(40) }
  const page = { ...envelope, generatedAt: '2026-01-01T00:00:00Z' }
  const cases = [
    // summary 는 환경을 싣고 feeds 는 싣지 않는다.
    { file: 'summary.schema.json', data: { ...page, env: 'dev', docs: [], tree: [], tags: {} } },
    { file: 'feeds.schema.json', data: { ...page, items: [], nextCursor: null } },
    {
      file: 'wiki-frontmatter.schema.json',
      data: { id: '0192a000-0000-7000-8000-0000000000aa', status: 'active', type: 'concept' },
    },
    {
      file: 'wiki-validation-report.schema.json',
      data: {
        ...page,
        env: 'dev',
        summary: { total: 0, included: 0, excluded: 0 },
        excluded: [],
      },
    },
    { file: 'ignore-feeds.schema.json', data: [{ id: 'a'.repeat(12), when: page.generatedAt }] },
  ]

  it.each(cases)('$file은 정상 입력을 허용하고 null은 거절한다', ({ file, data }) => {
    const schema = loadSchema(fileURLToPath(new URL(`../../schema/${file}`, import.meta.url)))
    expect(validateItem(data, schema)).toEqual([])
    expect(validateItem(null, schema).length).toBeGreaterThan(0)
  })
})

describe('validateItem — 조건과 형제 키워드는 독립적으로 검증한다', () => {
  const conditions = [
    { name: 'false', condition: false },
    { name: 'true', condition: true },
    { name: '객체', condition: { required: ['flag'] } },
  ]

  it.each(conditions)('$name 조건이어도 형제 type을 검증한다', ({ condition }) => {
    const schema = { allOf: [{ if: condition, type: 'string', then: true, else: true }] }
    expect(validateItem(42, schema)).toEqual(['$: 타입 불일치(기대: string)'])
    expect(validateItem('valid', schema)).toEqual([])
  })

  it.each(conditions)('$name 조건이어도 형제 required를 검증한다', ({ condition }) => {
    const schema = { allOf: [{ if: condition, required: ['name'], then: true, else: true }] }
    expect(validateItem({}, schema)).toEqual(['$: 필수 필드 누락 "name"'])
    expect(validateItem({ name: 'valid' }, schema)).toEqual([])
  })

  it('형제 required와 선택된 분기를 함께 검사하고 다른 분기는 적용하지 않는다', () => {
    const schema = {
      allOf: [
        {
          if: { required: ['flag'] },
          required: ['common'],
          then: { required: ['matched'] },
          else: { required: ['unmatched'] },
        },
      ],
    }
    // 오류가 나열되는 순서는 ajv 의 키워드 평가 순서라 계약이 아니다. 같은 오류 집합인지만 본다.
    expect(validateItem({ flag: true }, schema).toSorted()).toEqual([
      '$: 필수 필드 누락 "common"',
      '$: 필수 필드 누락 "matched"',
    ])
    expect(validateItem({}, schema).toSorted()).toEqual([
      '$: 필수 필드 누락 "common"',
      '$: 필수 필드 누락 "unmatched"',
    ])
  })
})

describe('validateItem — items의 직접 boolean과 참조는 같다', () => {
  it.each([
    { name: 'true와 빈 배열', value: true, data: [], expected: [] },
    { name: 'true와 원소 배열', value: true, data: [1, 'text'], expected: [] },
    { name: 'false와 빈 배열', value: false, data: [], expected: [] },
    {
      name: 'false와 원소 배열',
      value: false,
      data: [1, 'text'],
      expected: [
        '$[0]: 스키마가 false — 이 위치는 어떤 값도 허용하지 않는다',
        '$[1]: 스키마가 false — 이 위치는 어떤 값도 허용하지 않는다',
      ],
    },
  ])('$name', ({ value, data, expected }) => {
    const direct = validateItem(data, { items: value })
    const referenced = validateItem(data, { $defs: { value }, items: { $ref: '#/$defs/value' } })
    expect(direct).toEqual(expected)
    expect(referenced).toEqual(expected)
    expect(direct).toEqual(referenced)
  })
})

describe('validateItem — 스키마 값의 위치별 boolean과 참조 일관성', () => {
  interface Position {
    name: string
    data: unknown
    wrap: (value: JsonSchemaValue) => JsonSchemaValue
    inverted?: boolean | undefined
    vacuous?: boolean | undefined
    // 직접 선언과 참조가 같은 자리를 거부하지만 문장은 다른 위치. 개수와 자리만 같게 본다.
    distinctMessages?: boolean | undefined
  }

  interface Form {
    name: string
    value: boolean
    schema: JsonSchemaValue
  }

  const forms: readonly Form[] = [
    { name: '직접 true', value: true, schema: true },
    { name: '직접 false', value: false, schema: false },
    { name: '참조 true', value: true, schema: { $ref: '#/$defs/allow' } },
    { name: '참조 false', value: false, schema: { $ref: '#/$defs/reject' } },
  ]
  const positions: readonly Position[] = [
    { name: '루트', data: 42, wrap: (value) => value },
    { name: 'properties 존재', data: { value: 1 }, wrap: (value) => ({ properties: { value } }) },
    {
      name: 'properties 부재',
      data: {},
      wrap: (value) => ({ properties: { value } }),
      vacuous: true,
    },
    {
      // 직접 `false` 는 "정의되지 않은 필드", `$ref` 로 가리킨 false 는 값에 적용된 "스키마가 false" 로
      // 보고된다. 둘 다 `$.value` 를 거부한다.
      name: 'additionalProperties 존재',
      data: { value: 1 },
      wrap: (value) => ({ additionalProperties: value }),
      distinctMessages: true,
    },
    {
      name: 'additionalProperties 부재',
      data: {},
      wrap: (value) => ({ additionalProperties: value }),
      vacuous: true,
    },
    { name: 'items 원소 존재', data: [1], wrap: (value) => ({ items: value }) },
    { name: 'items 빈 배열', data: [], wrap: (value) => ({ items: value }), vacuous: true },
    { name: 'anyOf', data: {}, wrap: (value) => ({ anyOf: [value] }) },
    { name: 'allOf', data: {}, wrap: (value) => ({ allOf: [value] }) },
    {
      name: 'if',
      data: {},
      wrap: (value) => ({ if: value, then: false, else: true }),
      inverted: true,
    },
    { name: 'then', data: {}, wrap: (value) => ({ if: true, then: value }) },
    { name: 'else', data: {}, wrap: (value) => ({ if: false, else: value }) },
    {
      name: '선택되지 않은 then',
      data: {},
      wrap: (value) => ({ if: false, then: value }),
      vacuous: true,
    },
    {
      name: '선택되지 않은 else',
      data: {},
      wrap: (value) => ({ if: true, else: value }),
      vacuous: true,
    },
    {
      name: 'if 안의 properties',
      data: { value: 1 },
      wrap: (value) => ({ if: { properties: { value } }, then: false, else: true }),
      inverted: true,
    },
    {
      name: 'if 안의 additionalProperties',
      data: { value: 1 },
      wrap: (value) => ({ if: { additionalProperties: value }, then: false, else: true }),
      inverted: true,
    },
    {
      name: 'if 안의 items',
      data: [1],
      wrap: (value) => ({ if: { items: value }, then: false, else: true }),
      inverted: true,
    },
    {
      name: 'if 안의 anyOf',
      data: {},
      wrap: (value) => ({ if: { anyOf: [value] }, then: false, else: true }),
      inverted: true,
    },
    {
      name: 'if 안의 allOf',
      data: {},
      wrap: (value) => ({ if: { allOf: [value] }, then: false, else: true }),
      inverted: true,
    },
    {
      name: 'if 안의 then',
      data: {},
      wrap: (value) => ({ if: { if: true, then: value }, then: false, else: true }),
      inverted: true,
    },
    {
      name: 'if 안의 else',
      data: {},
      wrap: (value) => ({ if: { if: false, else: value }, then: false, else: true }),
      inverted: true,
    },
  ]

  function withDefinitions(schema: JsonSchemaValue) {
    return typeof schema === 'boolean'
      ? schema
      : { $defs: { allow: true, reject: false }, ...schema }
  }

  describe.each(positions)('$name', ({ data, wrap, inverted, vacuous, distinctMessages }) => {
    it.each(forms)('$name는 직접 선언과 오류 배열까지 같다', ({ value, schema }) => {
      const direct = validateItem(data, withDefinitions(wrap(value)))
      const actual = validateItem(data, withDefinitions(wrap(schema)))
      const accepted = vacuous === true || (inverted === true ? !value : value)
      expect(direct.length === 0).toBe(accepted)
      const byLocation = distinctMessages === true
      expect(comparable(actual, byLocation)).toEqual(comparable(direct, byLocation))
    })
  })

  // `if` 없는 `then`·`else` 는 어떤 값에도 적용되지 않는 죽은 선언이다. 검증기가 조용히 지나치면
  // 그 제약은 보호처럼 보일 뿐 아무것도 막지 않으므로, 컴파일 오류로 거부한다.
  it.each([
    { name: 'then', schema: { then: false } },
    { name: 'else', schema: { else: false } },
  ])('if 없는 $name 은 스키마 오류로 거부한다', ({ schema }) => {
    expect(() => validateItem({}, schema)).toThrow(/without "if"/u)
  })

  it('조건의 속성 const는 참조를 거쳐도 같은 분기를 선택한다', () => {
    for (const data of [{ kind: 'x' }, { kind: 'other' }, {}]) {
      const direct = validateItem(data, {
        if: { properties: { kind: { const: 'x' } } },
        then: false,
        else: true,
      })
      const referenced = validateItem(data, {
        $defs: { kind: { const: 'x' } },
        if: { properties: { kind: { $ref: '#/$defs/kind' } } },
        then: false,
        else: true,
      })
      expect(referenced).toEqual(direct)
    }
  })
})

describe('validateItem — const를 공통 검증 경로에서 검사한다', () => {
  interface ConstCase {
    name: string
    schema: JsonSchemaValue
  }

  const conditions: readonly ConstCase[] = [
    { name: '루트', schema: { const: 1 } },
    { name: 'allOf', schema: { allOf: [{ const: 1 }] } },
    { name: 'anyOf', schema: { anyOf: [{ const: 1 }, { const: 3 }] } },
    { name: '참조', schema: { $ref: '#/$defs/expected' } },
  ]

  it.each(conditions)('$name const는 일치를 허용하고 불일치를 거절한다', ({ schema }) => {
    const root =
      typeof schema === 'boolean' ? schema : { $defs: { expected: { const: 1 } }, ...schema }
    expect(validateItem(1, root)).toEqual([])
    expect(validateItem(2, root).join(' ')).toContain('const 위반')
  })

  it.each(conditions)('$name 조건의 const는 일치할 때만 then을 선택한다', ({ schema }) => {
    const root = { $defs: { expected: { const: 1 } }, if: schema, then: false, else: true }
    expect(validateItem(1, root)).toEqual([
      '$: 스키마가 false — 이 위치는 어떤 값도 허용하지 않는다',
    ])
    expect(validateItem(2, root)).toEqual([])
  })

  it.each([
    { name: '0', value: 0, different: '0' },
    { name: 'false', value: false, different: 'false' },
    { name: '빈 문자열', value: '', different: false },
    { name: 'null', value: null, different: false },
  ])('$name const도 값 변환 없이 비교한다', ({ value, different }) => {
    expect(validateItem(value, { const: value })).toEqual([])
    expect(validateItem(different, { const: value }).join(' ')).toContain('const 위반')
  })

  // 프로토타입 없는 객체(`Object.create(null)`)와 객체 const 의 비교는 확인 대상이 아니다. ajv 의 깊은
  // 비교는 `constructor` 까지 보므로 둘을 다르게 읽는다. 저장소 스키마의 const 는 문자열 값뿐이다.
  it('객체와 배열의 const 는 참조가 아니라 내용으로 비교한다', () => {
    expect(validateItem({ value: 1 }, { const: { value: 1 } })).toEqual([])
    expect(validateItem({ b: [1], a: 2 }, { const: { a: 2, b: [1] } })).toEqual([])
    expect(validateItem([1], { const: [1] })).toEqual([])
    expect(validateItem({ value: 2 }, { const: { value: 1 } }).join(' ')).toContain('const 위반')
    expect(validateItem({ value: 1, more: 2 }, { const: { value: 1 } })).toHaveLength(1)
    expect(validateItem([1, 2], { const: [1] }).join(' ')).toContain('const 위반')
    expect(validateItem([1], { const: { 0: 1 } }).join(' ')).toContain('const 위반')
  })

  it('조건의 const 와 enum 도 객체와 배열을 내용으로 비교한다', () => {
    expect(
      validateItem({ a: 1 }, { if: { const: { a: 1 } }, then: false, else: true }),
    ).toHaveLength(1)
    expect(validateItem({ a: 2 }, { if: { const: { a: 1 } }, then: false, else: true })).toEqual([])
    expect(validateItem([1], { enum: [[1], 'x'] })).toEqual([])
    expect(validateItem({ a: 1 }, { enum: [{ a: 1 }] })).toEqual([])
    expect(validateItem({ a: 2 }, { enum: [{ a: 1 }] }).join(' ')).toContain('enum 위반')
  })

  it('조건의 const 속성은 누락·undefined·상속 값을 일치로 읽지 않는다', () => {
    const inherited: unknown = Object.create({ kind: 'x' })
    // 저장소 스키마의 `if` 와 같은 형태다: 속성 일치와 존재(`required`)를 함께 요구한다.
    const schema = {
      if: { properties: { kind: { const: 'x' } }, required: ['kind'] },
      then: false,
      else: true,
    }
    expect(validateItem({}, schema)).toEqual([])
    expect(validateItem({ kind: undefined }, schema)).toEqual([])
    expect(validateItem(inherited, schema)).toEqual([])
    expect(validateItem({ kind: 'other' }, schema)).toEqual([])
    expect(validateItem({ kind: 'x' }, schema)).toHaveLength(1)
  })
})
