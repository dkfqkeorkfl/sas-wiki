// @vitest-environment node
//
// 저장소 스키마가 쓰는 키워드를 검증기가 모두 처리하는지 확인한다.
//
// 이 검증기는 JSON Schema 의 일부만 구현하고, 모르는 키워드는 오류 없이 지나친다. 그래서 스키마에
// 새 키워드를 적어도 검증기가 처리하지 않으면 그 제약은 보호처럼 보일 뿐 아무것도 막지 않는다.
// 이 가드는 스키마 JSON 을 구조적으로 걸어 키워드를 모으고, 키워드마다 아래 표의 통과·위반 샘플로
// 검증기의 실제 거동을 확인한다. 검증기 내부 목록을 가져오지 않으므로 지원 여부는 행동으로만 판정한다.
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { isPlainObject, loadSchema, validateItem } from '../schemaValidator.ts'
import type { JsonSchemaValue } from '../schemaValidator.ts'

const SCHEMA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'schema')

// 검증 결과에 영향을 주지 않는 주석·식별·정의 보관 키워드다. `definitions`·`$defs` 는 키워드이지만
// 그 자식은 `$ref` 가 가리킬 때만 쓰이므로 아래 순회가 자식을 따로 걷는다.
const ANNOTATION_KEYWORDS = new Set([
  '$schema',
  '$id',
  'title',
  'description',
  'default',
  'definitions',
  '$defs',
])

// 값이 「이름 → 스키마」 맵인 키워드. 맵의 키는 속성·정의 이름이라 키워드가 아니다.
const SCHEMA_MAP_KEYWORDS = new Set(['properties', 'definitions', '$defs'])
// 값이 스키마 하나인 키워드.
const SCHEMA_VALUE_KEYWORDS = new Set(['items', 'additionalProperties', 'if', 'then', 'else'])
// 값이 스키마 배열인 키워드.
const SCHEMA_LIST_KEYWORDS = new Set(['anyOf', 'allOf'])

/**
 * 스키마의 모든 (키워드, 값) 쌍을 방문한다. 하위 스키마 자리만 따라 내려가고 `enum`·`const`·`default`·
 * `required` 의 값이나 `$ref` 의 대상은 걷지 않는다(대상은 정의 맵을 걸을 때 한 번 본다).
 */
function walkSchema(schema: unknown, visit: (keyword: string, value: unknown) => void): void {
  walkSchemaNodes(schema, (node) => {
    for (const [keyword, value] of Object.entries(node)) visit(keyword, value)
  })
}

/** 스키마 노드(키워드 묶음 하나)마다 한 번씩 방문한다. 따라가는 하위 스키마 자리는 `walkSchema` 와 같다. */
function walkSchemaNodes(schema: unknown, visit: (node: Record<string, unknown>) => void): void {
  if (!isPlainObject(schema)) return
  visit(schema)
  for (const [keyword, value] of Object.entries(schema)) {
    if (SCHEMA_MAP_KEYWORDS.has(keyword) && isPlainObject(value)) {
      for (const child of Object.values(value)) walkSchemaNodes(child, visit)
    } else if (SCHEMA_VALUE_KEYWORDS.has(keyword)) {
      walkSchemaNodes(value, visit)
    } else if (SCHEMA_LIST_KEYWORDS.has(keyword) && Array.isArray(value)) {
      for (const child of value) walkSchemaNodes(child, visit)
    }
  }
}

/**
 * 같은 노드에 `$ref` 와 나란히 놓인 검증 키워드. 검증기는 `$ref` 노드를 참조 대상으로 통째로 바꿔
 * 읽으므로(주석성 키워드를 빼고) 곁에 둔 키워드는 오류 없이 무시된다. 같은 효과가 필요하면
 * `allOf: [{ $ref }, { … }]` 로 구성한다.
 */
function refSiblingKeywords(schema: unknown): string[] {
  const found = new Set<string>()
  walkSchemaNodes(schema, (node) => {
    if (typeof node.$ref !== 'string') return
    for (const keyword of Object.keys(node)) {
      if (keyword !== '$ref' && !ANNOTATION_KEYWORDS.has(keyword)) found.add(keyword)
    }
  })
  return [...found].toSorted()
}

/** 스키마에 쓰인 키워드 이름. */
function collectKeywords(schema: unknown): Set<string> {
  const found = new Set<string>()
  walkSchema(schema, (keyword) => found.add(keyword))
  return found
}

/** 스키마에 쓰인 `format` 값. 검증기는 표에 샘플이 있는 형식만 검사하고 나머지는 지나친다. */
function collectFormats(schema: unknown): Set<unknown> {
  const found = new Set<unknown>()
  walkSchema(schema, (keyword, value) => {
    if (keyword === 'format') found.add(value)
  })
  return found
}

// 객체 리터럴에 `then` 키를 쓰면 린트(unicorn/no-thenable)가 thenable 객체로 본다(계산된 키·변수 키도
// 같다). `then` 이 들어가는 조건부 스키마는 스키마 파일처럼 JSON 텍스트로 적어 읽는다.
function schemaFromJson(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text)
  if (!isPlainObject(value)) throw new TypeError(`스키마 객체가 아니다: ${text}`)
  return value
}

// 샘플 목록이 비면 반복문이 한 번도 돌지 않아 키워드를 확인 없이 지원으로 등록하게 되므로, 통과·위반
//   샘플은 각각 하나 이상이어야 한다.
type NonEmptySamples = readonly [unknown, ...unknown[]]

interface KeywordSample {
  keyword: string
  schema: Record<string, unknown>
  valid: NonEmptySamples
  invalid: NonEmptySamples
}

/** 검증기가 처리한다고 확인할 키워드와 그 통과·위반 샘플. 각 위반 샘플은 그 키워드만 어긴다. */
const KEYWORD_SAMPLES: readonly KeywordSample[] = [
  {
    keyword: '$ref',
    schema: { $defs: { text: { type: 'string' } }, $ref: '#/$defs/text' },
    valid: ['a'],
    invalid: [1],
  },
  {
    keyword: 'additionalProperties',
    schema: { additionalProperties: false, properties: { a: true } },
    valid: [{ a: 1 }],
    invalid: [{ a: 1, b: 2 }],
  },
  {
    keyword: 'allOf',
    schema: { allOf: [{ type: 'string' }, { minLength: 2 }] },
    valid: ['ab'],
    invalid: ['a', 1],
  },
  {
    keyword: 'anyOf',
    schema: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    valid: ['a', null],
    invalid: [1],
  },
  { keyword: 'const', schema: { const: 'a' }, valid: ['a'], invalid: ['b'] },
  { keyword: 'else', schema: { else: { const: 'a' }, if: false }, valid: ['a'], invalid: ['b'] },
  { keyword: 'enum', schema: { enum: ['a', 'b'] }, valid: ['b'], invalid: ['c'] },
  {
    keyword: 'format',
    schema: { format: 'date-time' },
    valid: ['2026-07-25T14:30:00Z', '2026-07-25T14:30:00+09:00'],
    // 형태가 틀린 값뿐 아니라 형태는 맞지만 달력에 없는 값도 거부해야 date-time 검사다.
    invalid: ['2026-07-25', '2026-02-30T00:00:00Z', 'not-a-date'],
  },
  {
    keyword: 'if',
    schema: schemaFromJson('{ "if": { "const": "a" }, "then": false, "else": true }'),
    valid: ['b'],
    invalid: ['a'],
  },
  { keyword: 'items', schema: { items: { type: 'string' } }, valid: [['a']], invalid: [[1]] },
  { keyword: 'minimum', schema: { minimum: 1 }, valid: [1, 2], invalid: [0] },
  { keyword: 'minItems', schema: { minItems: 1 }, valid: [['a'], ['a', 'b']], invalid: [[]] },
  { keyword: 'minLength', schema: { minLength: 2 }, valid: ['ab'], invalid: ['a'] },
  { keyword: 'pattern', schema: { pattern: '^a+$' }, valid: ['aa'], invalid: ['ab'] },
  {
    keyword: 'properties',
    schema: { properties: { a: { type: 'string' } } },
    valid: [{ a: 'x' }],
    invalid: [{ a: 1 }],
  },
  { keyword: 'required', schema: { required: ['a'] }, valid: [{ a: 1 }], invalid: [{}] },
  {
    keyword: 'then',
    schema: schemaFromJson('{ "if": true, "then": { "const": "a" } }'),
    valid: ['a'],
    invalid: ['b'],
  },
  { keyword: 'type', schema: { type: 'string' }, valid: ['a'], invalid: [1] },
]

const SAMPLED_KEYWORDS = new Set(KEYWORD_SAMPLES.map(({ keyword }) => keyword))
const SAMPLED_FORMATS = new Set(
  KEYWORD_SAMPLES.filter(({ keyword }) => keyword === 'format').flatMap(({ schema }) => [
    ...collectFormats(schema),
  ]),
)

/**
 * 표에 없는(= 검증기가 처리한다고 확인하지 않은) 키워드를 돌려준다. `format` 은 키워드가 표에 있어도
 * 값마다 따로 본다 — 샘플이 없는 형식은 `format: <값>` 으로 보고한다.
 */
function unsupportedKeywords(schema: unknown): string[] {
  const keywords = [...collectKeywords(schema)].filter(
    (keyword) => !ANNOTATION_KEYWORDS.has(keyword) && !SAMPLED_KEYWORDS.has(keyword),
  )
  const formats = [...collectFormats(schema)]
    .filter((format) => !SAMPLED_FORMATS.has(format))
    .map((format) => `format: ${JSON.stringify(format)}`)
  return [...keywords, ...formats].toSorted()
}

const SCHEMA_FILES = readdirSync(SCHEMA_DIR)
  .filter((name) => name.endsWith('.json'))
  .toSorted()

describe('스키마 키워드 순회', () => {
  it('속성·정의 이름은 키워드로 세지 않는다', () => {
    const schema = {
      definitions: { minItems: { type: 'string' } },
      properties: { items: { type: 'string' }, maxItems: { minLength: 1 } },
      type: 'object',
    }

    expect([...collectKeywords(schema)].toSorted()).toEqual([
      'definitions',
      'minLength',
      'properties',
      'type',
    ])
  })

  it('하위 스키마 자리(items·additionalProperties·anyOf·allOf·if·then·else)로 내려간다', () => {
    const schema = {
      additionalProperties: { minimum: 0 },
      allOf: [
        schemaFromJson(
          '{ "if": { "pattern": "a" }, "then": { "const": 1 }, "else": { "enum": [2] } }',
        ),
      ],
      anyOf: [{ minLength: 1 }],
      items: { format: 'date-time' },
    }

    expect([...collectKeywords(schema)].toSorted()).toEqual([
      'additionalProperties',
      'allOf',
      'anyOf',
      'const',
      'else',
      'enum',
      'format',
      'if',
      'items',
      'minLength',
      'minimum',
      'pattern',
      'then',
    ])
  })
})

describe('저장소 스키마가 쓰는 키워드는 검증기가 모두 처리한다', () => {
  it('scripts/schema 의 JSON 스키마를 읽는다', () => {
    expect(SCHEMA_FILES.length).toBeGreaterThan(0)
  })

  it.each(SCHEMA_FILES)('%s 의 키워드는 모두 샘플 표에 있다', (file) => {
    const schema = loadSchema(path.join(SCHEMA_DIR, file))

    // 앵커: 순회가 실제로 키워드를 모았다(빈 집합으로 통과하는 것을 막는다).
    expect(collectKeywords(schema).size).toBeGreaterThan(0)
    expect(
      unsupportedKeywords(schema),
      `${file} 가 쓰는 키워드를 검증기가 처리하는지 확인하는 샘플이 없다 — 검증기에 구현하고 표에 통과·위반 샘플을 더하라`,
    ).toEqual([])
  })
})

describe('$ref 노드는 곁의 검증 키워드를 무시한다', () => {
  it.each(SCHEMA_FILES)('%s 는 $ref 곁에 검증 키워드를 두지 않는다', (file) => {
    const schema = loadSchema(path.join(SCHEMA_DIR, file))

    expect(
      refSiblingKeywords(schema),
      `${file}: $ref 와 같은 노드의 키워드는 검증기가 무시한다 — allOf: [{ $ref }, { … }] 로 구성하라`,
    ).toEqual([])
  })

  it('$ref 곁에 둔 검증 키워드를 찾는다(음성 대조군)', () => {
    const schema = {
      $defs: { list: { type: 'array' } },
      properties: { tags: { $ref: '#/$defs/list', minItems: 1 } },
    }

    expect(refSiblingKeywords(schema)).toEqual(['minItems'])
    // 찾은 키워드가 실제로 무시된다: 빈 배열이 minItems 위반 없이 통과한다.
    expect(validateItem({ tags: [] }, schema)).toEqual([])
  })

  it('$ref 곁의 주석성 키워드는 허용한다', () => {
    const schema = {
      $defs: { text: { type: 'string' } },
      properties: { name: { $ref: '#/$defs/text', description: '이름' } },
    }

    expect(refSiblingKeywords(schema)).toEqual([])
  })

  it('allOf 로 구성하면 같은 효과를 병치 없이 얻고 검증기가 적용한다', () => {
    const schema = {
      $defs: { list: { type: 'array' } },
      properties: { tags: { allOf: [{ $ref: '#/$defs/list' }, { minItems: 1 }] } },
    }

    expect(refSiblingKeywords(schema)).toEqual([])
    expect(validateItem({ tags: ['a'] }, schema)).toEqual([])
    expect(validateItem({ tags: [] }, schema).join(' ')).toContain('minItems')
  })
})

describe('샘플 표의 키워드를 검증기가 실제로 처리한다', () => {
  it.each(KEYWORD_SAMPLES)(
    '$keyword: 위반 샘플을 거부하고 통과 샘플을 받아들인다',
    ({ keyword, schema, valid, invalid }) => {
      // 표의 스키마가 그 키워드를 실제로 쓴다.
      expect(collectKeywords(schema).has(keyword)).toBe(true)
      // 타입이 보장하는 비어 있지 않은 샘플 목록을 실행 시점에도 확인한다.
      expect(valid.length, `${keyword} 통과 샘플이 없다`).toBeGreaterThan(0)
      expect(invalid.length, `${keyword} 위반 샘플이 없다`).toBeGreaterThan(0)

      for (const data of valid) {
        const shown = JSON.stringify(data)
        expect(validateItem(data, schema), `${keyword} 통과 샘플 ${shown}`).toEqual([])
      }
      for (const data of invalid) {
        const shown = JSON.stringify(data)
        expect(
          validateItem(data, schema).length,
          `${keyword} 위반 샘플 ${shown} 을 거부하지 않았다`,
        ).toBeGreaterThan(0)
      }
    },
  )

  it.each(KEYWORD_SAMPLES)(
    '$keyword: 위반 샘플은 그 키워드를 빼면 통과한다(다른 키워드가 대신 거부하지 않는다)',
    ({ keyword, schema, invalid }) => {
      // 빼려는 키워드가 표의 스키마 최상위에 실제로 있어야 이 검증이 의미가 있다.
      expect(Object.hasOwn(schema, keyword), `${keyword} 가 샘플 스키마 최상위에 없다`).toBe(true)
      const withoutKeyword: JsonSchemaValue = Object.fromEntries(
        Object.entries(schema).filter(([name]) => name !== keyword),
      )

      for (const data of invalid) {
        const shown = JSON.stringify(data)
        expect(validateItem(data, withoutKeyword), `${keyword} 없이 ${shown}`).toEqual([])
      }
    },
  )
})

describe('표에 없는 키워드는 미지원으로 판정한다', () => {
  it('최상위에 쓴 표 밖 키워드(maxItems)를 미지원으로 보고한다', () => {
    expect(unsupportedKeywords({ maxItems: 1, type: 'array' })).toEqual(['maxItems'])
  })

  it('정의 안 하위 스키마에 쓴 표 밖 키워드도 찾는다', () => {
    const schema = {
      definitions: { list: { anyOf: [{ items: { maxItems: 1 } }] } },
      properties: { list: { $ref: '#/definitions/list' } },
    }

    expect(unsupportedKeywords(schema)).toEqual(['maxItems'])
  })

  it('샘플이 없는 format 값(email)을 미지원으로 보고하고 샘플이 있는 date-time 은 받아들인다', () => {
    expect(unsupportedKeywords({ format: 'email', type: 'string' })).toEqual(['format: "email"'])
    expect(unsupportedKeywords({ format: 'date-time', type: 'string' })).toEqual([])
  })

  it('표 밖 키워드와 같은 이름의 속성은 미지원으로 보지 않는다', () => {
    expect(unsupportedKeywords({ properties: { maxItems: { type: 'string' } } })).toEqual([])
  })
})
