// @vitest-environment node
//
// 저장소 스키마와 검증기가 모르는 선언을 조용히 지나치지 않는지 확인한다.
//
// 검증기가 처리하지 못하는 키워드·형식을 무시하면, 스키마에 적은 제약이 보호처럼 보일 뿐 아무것도
// 막지 않는다. ajv 는 2020-12 스키마를 컴파일할 때 모르는 키워드·형식·잘못된 구조를 오류로 던지므로,
// 이 가드는 두 가지를 본다 — 저장소 스키마가 그 엄격한 컴파일을 모두 통과하는지, 그리고 어긋난
// 선언이 실제로 던져지는지.
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { loadSchema, validateItem } from '../schemaValidator.ts'
import type { JsonSchema } from '../schemaValidator.ts'

// ajv 는 참조되는 하위 스키마만 컴파일한다. 정의(`$defs`·`definitions`)를 모두 `$ref` 로 걸어 두면
// 어디서도 쓰이지 않는 정의의 오타(모르는 키워드·형식)도 컴파일 오류로 드러난다.
const pointerSegment = (name: string) => name.replaceAll('~', '~0').replaceAll('/', '~1')

function referencingEveryDefinition(schema: JsonSchema): JsonSchema {
  const references = [
    ...Object.keys(schema.$defs ?? {}).map((name) => ({ $ref: `#/$defs/${pointerSegment(name)}` })),
    ...Object.keys(schema.definitions ?? {}).map((name) => ({
      $ref: `#/definitions/${pointerSegment(name)}`,
    })),
  ]
  // 빈 `allOf` 는 표준(minItems 1)이 허용하지 않으므로 참조가 있을 때만 붙인다.
  return references.length === 0
    ? schema
    : { ...schema, allOf: [...(schema.allOf ?? []), ...references] }
}

const SCHEMA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'schema')

const SCHEMA_FILES = readdirSync(SCHEMA_DIR)
  .filter((name) => name.endsWith('.schema.json'))
  .toSorted()

describe('저장소 스키마는 strict 컴파일을 통과한다', () => {
  it('scripts/schema 의 JSON 스키마를 읽는다', () => {
    expect(SCHEMA_FILES.length).toBeGreaterThan(0)
  })

  it.each(SCHEMA_FILES)('%s 는 모르는 키워드·형식 없이 컴파일된다', (file) => {
    const schema = loadSchema(path.join(SCHEMA_DIR, file))

    // 컴파일은 첫 검증에서 일어난다. 값은 중요하지 않고 던지지 않는 것만 본다.
    const target = typeof schema === 'boolean' ? schema : referencingEveryDefinition(schema)
    expect(() => validateItem(null, target)).not.toThrow()
  })
})

describe('참조되지 않는 정의도 strict 컴파일 대상이다', () => {
  it('쓰이지 않는 $defs 의 모르는 키워드를 던진다', () => {
    const schema = { $defs: { unused: { notAKeyword: 1 } }, type: 'object' }

    expect(() => validateItem({}, referencingEveryDefinition(schema))).toThrow(/unknown keyword/u)
  })

  it('쓰이지 않는 definitions 의 등록하지 않은 format 을 던진다', () => {
    const schema = { definitions: { unused: { format: 'email', type: 'string' } }, type: 'object' }

    expect(() => validateItem({}, referencingEveryDefinition(schema))).toThrow(/format/u)
  })

  it('이름에 슬래시나 물결표가 있는 정의도 참조한다', () => {
    const schema = { $defs: { 'a/b~c': { notAKeyword: 1 } }, type: 'object' }

    expect(() => validateItem({}, referencingEveryDefinition(schema))).toThrow(/unknown keyword/u)
  })
})

describe('동기 검증 API 는 $async 스키마를 거부한다', () => {
  it('$async 스키마는 Promise 를 성공으로 읽지 않고 던진다', () => {
    expect(() => validateItem(42, { $async: true, type: 'string' })).toThrow(/\$async/u)
  })
})

describe('어긋난 선언은 조용히 지나가지 않고 던져진다', () => {
  it('모르는 키워드를 던진다', () => {
    expect(() => validateItem([], { notAKeyword: 1, type: 'array' })).toThrow(/unknown keyword/u)
  })

  it('등록하지 않은 format(email)을 던진다 — date-time 만 지원한다', () => {
    expect(() => validateItem('a@b.c', { format: 'email', type: 'string' })).toThrow(/format/u)
    expect(validateItem('2026-07-25T14:30:00Z', { format: 'date-time', type: 'string' })).toEqual(
      [],
    )
  })

  it('자체 검증기가 구현하지 않던 표준 키워드(maxItems)도 처리한다', () => {
    expect(validateItem([1, 2, 3], { maxItems: 2, type: 'array' }).join(' ')).toContain('maxItems')
  })
})

describe('$ref 곁의 키워드도 적용한다(2020-12)', () => {
  // 자체 검증기는 `$ref` 노드를 참조 대상으로 통째로 바꿔 읽어 곁의 키워드를 무시했다. 2020-12 는 곁의
  // 키워드를 함께 적용하므로, 이제 `allOf` 로 풀어 쓰지 않아도 같은 제약이 걸린다.
  const schema = {
    $defs: { list: { type: 'array' } },
    properties: { tags: { $ref: '#/$defs/list', minItems: 1 } },
  }

  it('곁에 둔 minItems 가 적용된다', () => {
    expect(validateItem({ tags: [] }, schema).join(' ')).toContain('minItems')
    expect(validateItem({ tags: ['a'] }, schema)).toEqual([])
  })
})
