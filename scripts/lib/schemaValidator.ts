import fs from 'node:fs'
import { createRequire } from 'node:module'

import { isRfc3339DateTime } from './rfc3339.ts'

import type { Ajv2020, ErrorObject, ValidateFunction } from 'ajv/dist/2020.js'

export interface JsonSchema {
  [keyword: string]: unknown
  $ref?: string | undefined
  $defs?: Record<string, JsonSchemaValue> | undefined
  definitions?: Record<string, JsonSchemaValue> | undefined
  type?: string | readonly string[] | undefined
  const?: unknown
  enum?: readonly unknown[] | undefined
  pattern?: string | undefined
  format?: string | undefined
  minimum?: number | undefined
  minLength?: number | undefined
  minItems?: number | undefined
  items?: JsonSchemaValue | undefined
  required?: readonly string[] | undefined
  properties?: Record<string, JsonSchemaValue> | undefined
  additionalProperties?: JsonSchemaValue | undefined
  anyOf?: readonly JsonSchemaValue[] | undefined
  allOf?: readonly JsonSchemaValue[] | undefined
  if?: JsonSchemaValue | undefined
  then?: JsonSchemaValue | undefined
  else?: JsonSchemaValue | undefined
}

export type JsonSchemaValue = JsonSchema | boolean

// 저장소가 소유한 정적 스키마 파일만 받는 신뢰 경계다. 스키마 문서의 구조는 컴파일할 때 ajv 가
// 2020-12 메타 스키마로 검증하므로, 모르는 키워드·잘못된 type·풀 수 없는 `$ref` 는 읽는 시점이 아니라
// 첫 검증에서 오류로 드러난다.
export function loadSchema(schemaPath: string): JsonSchemaValue {
  return parseSchema(fs.readFileSync(schemaPath, 'utf8'), schemaPath)
}

function parseSchema(json: string, source: string): JsonSchemaValue {
  const schema: unknown = JSON.parse(json)
  if (!isJsonSchemaValue(schema)) {
    throw new TypeError(`스키마는 객체 또는 boolean 이어야 합니다: ${source}`)
  }
  return schema
}

function isJsonSchemaValue(value: unknown): value is JsonSchemaValue {
  return typeof value === 'boolean' || isPlainObject(value)
}

export function validateItem(data: unknown, schema: JsonSchemaValue, label = '$'): string[] {
  const validate = compileSchema(schema)
  return validate(data) ? [] : describeErrors(validate.errors ?? [], data, label)
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const compiledSchemas = new Map<string, ValidateFunction>()
const requireFromHere = createRequire(import.meta.url)

/**
 * 같은 JSON 내용은 다시 읽어도 컴파일 결과를 재사용한다. 같은 `$id`의 스키마가 바뀌면 새 Ajv
 * 인스턴스로 컴파일해 등록 충돌을 피한다.
 *
 * - `strictSchema`(기본 켜짐): 모르는 키워드·형식은 컴파일 오류다. 검증기가 처리하지 않는 제약이
 *   보호처럼 보이기만 하고 아무것도 막지 않는 상태를 만들지 않는다.
 * - `ownProperties`: 상속 프로퍼티는 `required`·`properties` 에서 없는 것으로 본다. `Object.create(...)` 로
 *   만든 입력이 직렬화하면 비는 필드를 검증만 통과하는 우회를 막는다.
 * - `allErrors`·`verbose`: 첫 오류에서 멈추지 않고 모두 모으며, enum·format 오류 메시지에 실제 값을 싣는다.
 * - `strictTypes`·`strictTuples`: 인라인 스키마가 `type` 을 생략해도 컴파일을 거부하지 않는다.
 */
function compileSchema(schema: JsonSchemaValue): ValidateFunction {
  const key = JSON.stringify(schema)
  const cached = compiledSchemas.get(key)
  if (cached) return cached
  // Ajv 오류에도 스키마의 값이 남는다. 컴파일 입력을 캐시 키와 같은 JSON 사본으로 고정한다.
  const validate = buildValidator(parseSchema(key, '검증 입력'))
  compiledSchemas.set(key, validate)
  return validate
}

function isAjvModule(value: unknown): value is { Ajv2020: typeof Ajv2020 } {
  return (
    (typeof value === 'function' || isPlainObject(value)) &&
    'Ajv2020' in value &&
    typeof value.Ajv2020 === 'function'
  )
}

function buildValidator(schema: JsonSchemaValue): ValidateFunction {
  // 동기 검증 API를 유지하면서 검증이 필요한 호출에서만 CommonJS 패키지를 연다.
  const loaded: unknown = requireFromHere('ajv/dist/2020.js')
  if (!isAjvModule(loaded)) throw new TypeError('Ajv2020 생성자를 불러올 수 없습니다')
  const ajv = new loaded.Ajv2020({
    allErrors: true,
    ownProperties: true,
    strictTuples: false,
    strictTypes: false,
    verbose: true,
  })
  // 지원하는 `format` 은 `date-time` 하나다. 등록하지 않은 형식은 strictSchema 가 컴파일 오류로 거부한다.
  ajv.addFormat('date-time', { type: 'string', validate: isRfc3339DateTime })
  const validate = ajv.compile(schema)
  // 이 API 는 동기다. `$async` 스키마의 검증 결과는 Promise 라서 truthy 로 읽혀 항상 통과해 버린다.
  if (Reflect.get(validate, '$async') === true) {
    throw new TypeError('$async 스키마는 지원하지 않는다')
  }
  return validate
}

function describeErrors(errors: readonly ErrorObject[], data: unknown, label: string): string[] {
  // `if` 오류는 고른 분기(then·else)의 오류를 되풀이하는 요약이라 뺀다. 같은 자리에서 같은 문장이
  // 겹치면(`allErrors` 가 분기마다 보고한다) 한 줄로 줄인다.
  const lines = errors
    .filter((error) => error.keyword !== 'if')
    .map((error) => describeError(error, data, label))
  return [...new Set(lines)]
}

function describeError(error: ErrorObject, data: unknown, label: string): string {
  const fieldPath = fieldPathOf(label, error.instancePath, data)
  const parameters: Record<string, unknown> = error.params
  switch (error.keyword) {
    case 'required': {
      return `${fieldPath}: 필수 필드 누락 "${String(parameters.missingProperty)}"`
    }
    case 'additionalProperties': {
      const key = String(parameters.additionalProperty)
      return `${fieldPath}.${key}: 정의되지 않은 필드 "${key}"`
    }
    case 'type': {
      return `${fieldPath}: 타입 불일치(기대: ${[parameters.type].flat().join('|')})`
    }
    case 'enum': {
      return `${fieldPath}: enum 위반(허용값: ${JSON.stringify(parameters.allowedValues)}, 실제: ${JSON.stringify(error.data)})`
    }
    case 'const': {
      return `${fieldPath}: const 위반(기대값과 일치하지 않는다)`
    }
    case 'pattern': {
      return `${fieldPath}: pattern 위반("${String(parameters.pattern)}")`
    }
    case 'format': {
      return `${fieldPath}: format 위반(${String(parameters.format)} 아님: "${String(error.data)}")`
    }
    case 'minimum':
    case 'minLength':
    case 'minItems': {
      return `${fieldPath}: ${error.keyword} 위반(>= ${String(parameters.limit)} 필요)`
    }
    case 'anyOf': {
      return `${fieldPath}: anyOf 분기 어느 것도 만족하지 않는다`
    }
    case 'false schema': {
      return `${fieldPath}: 스키마가 false — 이 위치는 어떤 값도 허용하지 않는다`
    }
    default: {
      return `${fieldPath}: ${error.keyword} 위반(${error.message ?? ''})`
    }
  }
}

/**
 * ajv 의 JSON Pointer(`/a/0/b`)를 `$.a[0].b` 꼴로 바꾼다. 배열 원소는 `[n]`, 객체 키는 `.key` 다 —
 * 숫자처럼 보이는 객체 키와 배열 인덱스는 지나온 값이 배열인지로 가른다.
 */
function fieldPathOf(label: string, instancePath: string, root: unknown): string {
  if (instancePath === '') return label
  let path = label
  let node: unknown = root
  const segments = instancePath.slice(1).split('/')
  for (const [index, encoded] of segments.entries()) {
    const key = encoded.replaceAll('~1', '/').replaceAll('~0', '~')
    path += Array.isArray(node) ? `[${key}]` : `.${key}`
    // 마지막 마디의 값은 쓰지 않는다. getter 를 한 번 더 읽어 예외가 새지 않게 한다.
    if (index < segments.length - 1) {
      node = typeof node === 'object' && node !== null ? Reflect.get(node, key) : undefined
    }
  }
  return path
}
