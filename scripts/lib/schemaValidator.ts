import fs from 'node:fs'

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

// 저장소가 소유한 정적 스키마 파일만 받는 신뢰 경계다. 최상위 형태만 보고 키워드 값의 구조는
// 검증하지 않으므로, 외부 입력을 스키마로 쓰려면 이 함수로 읽기 전에 구조를 따로 확인해야 한다.
export function loadSchema(schemaPath: string): JsonSchemaValue {
  const schema: unknown = JSON.parse(fs.readFileSync(schemaPath, 'utf8'))
  return typeof schema === 'boolean' ? schema : readSchema(schema)
}

export function validateItem(data: unknown, schema: JsonSchemaValue, label = '$'): string[] {
  const errors: string[] = []
  validateAgainstSchema(data, schema, errors, label, schema)
  return errors
}

function checkType(
  value: unknown,
  typeSpec: string | readonly string[],
  errors: string[],
  fieldPath: string,
) {
  const types = Array.isArray(typeSpec) ? typeSpec : [typeSpec]
  if (types.every((type) => !typeMatches(value, type))) {
    errors.push(`${fieldPath}: 타입 불일치(기대: ${types.join('|')})`)
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * JSON 값의 내용 비교. 객체와 배열을 참조가 아니라 내용으로 본다(JSON Schema core 4.2.2).
 * 프로토타입은 보지 않는다. 문서 레코드는 `Object.create(null)` 로도 만들어지기 때문이다.
 */
function isJsonEqual(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    const rightItems: readonly unknown[] = right
    return (
      left.length === rightItems.length &&
      left.every((item: unknown, index) => isJsonEqual(item, rightItems[index]))
    )
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const keys = Object.keys(left)
    return (
      keys.length === Object.keys(right).length &&
      keys.every((key) => hasOwnField(right, key) && isJsonEqual(left[key], right[key]))
    )
  }
  return left === right
}

function isSchemaObject(value: unknown): value is JsonSchema {
  return typeof value === 'object' && value !== null
}

// 신뢰 경계에서 읽은 값의 기존 처리를 보존한다. 참조 대상의 형태는 resolveRef에서 따로 검증한다.
function readSchema(value: unknown) {
  if (isSchemaObject(value)) return value
  if (value === null) throw new Error('스키마는 null일 수 없습니다')
  return {}
}

/**
 * 프로토타입 체인이 아니라 **자신의** 프로퍼티인지 확인한다.
 *
 * `in` 연산자는 상속 프로퍼티에도 `true` 를 반환한다(MDN `in` 연산자: "in 연산자는 지정한 프로퍼티가
 * 명시된 객체에 존재하면 true 를 반환합니다 — 상속된 프로퍼티를 포함해서요"). `required`/`properties`
 * 판정에 `in` 을 쓰면 `Object.create({...})` 로 만든 입력이 own-enumerable 프로퍼티 없이(즉
 * `JSON.stringify(data)` 가 `{}` 를 낸다) 검증을 통과한다 — 검증은 통과했는데 실제 직렬화 산출물엔
 * 그 필드가 없는 불일치가 생긴다(재현됨·보안). ES2022 의 `Object.hasOwn(obj, prop)` 이 이 판정의
 * 표준 대체제다(MDN `Object.hasOwn()`: "상속된 프로퍼티에 대해서는 false 를 반환합니다").
 */
function hasOwnField(data: object, key: PropertyKey) {
  return Object.hasOwn(data, key)
}

function matchesCondition(
  data: unknown,
  condition: JsonSchemaValue,
  root: JsonSchemaValue,
): boolean {
  const resolved = resolveRef(condition, root)
  if (typeof resolved === 'boolean') return resolved
  const schema = readSchema(resolved)
  if (isPlainObject(data) && schema.properties) {
    for (const [key, propertySchema] of Object.entries(schema.properties)) {
      const property = readSchema(resolveRef(propertySchema, root))
      if (property.const !== undefined && (!hasOwnField(data, key) || data[key] === undefined))
        return false
    }
  }
  const probe: string[] = []
  validateAgainstSchema(data, condition, probe, '$', root)
  return probe.length === 0
}

/**
 * 로컬 `$ref`(`#/definitions/x` · `#/$defs/x`)만 해석한다.
 *
 * 재귀 구조(summary 의 `tree` 노드)는 `$ref` 없이는 표현할 수 없다 — 인라인 몇 단계로 때우면
 * 그 깊이를 넘는 폴더가 무검증이 된다. 외부 URI 는 지원하지 않는다(의존성 0 유지).
 */
function resolveRef(schema: JsonSchemaValue, root: JsonSchemaValue) {
  let current: unknown = schema
  const seen = new Set<string>()
  while (isPlainObject(current) && typeof current.$ref === 'string') {
    const ref = current.$ref
    if (seen.has(ref)) throw new Error(`순환 $ref: ${ref}`)
    seen.add(ref)
    if (!ref.startsWith('#/')) throw new Error(`지원하지 않는 $ref(로컬만 허용): ${ref}`)
    let target: unknown = root
    for (const segment of ref.slice(2).split('/')) {
      target =
        target === null || target === undefined
          ? undefined
          : Reflect.get(
              new Object(target),
              segment.replaceAll('~1', '/').replaceAll('~0', '~'),
              target,
            )
    }
    if (typeof target !== 'boolean' && !isPlainObject(target)) {
      throw new Error(`$ref 를 찾을 수 없습니다: ${ref}`)
    }
    current = target
  }
  return current
}

function typeMatches(value: unknown, type: unknown) {
  if (type === 'null') return value === null
  if (type === 'string') return typeof value === 'string'
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value)
  if (type === 'number') return typeof value === 'number'
  if (type === 'boolean') return typeof value === 'boolean'
  if (type === 'array') return Array.isArray(value)
  if (type === 'object') return isPlainObject(value)
  // 위 7종(JSON Schema 2020-12 의 원시 타입 전부)에 없는 type 문자열은 **지원하지 않는다** — 미지원
  // 타입을 조건 없이 통과시키면(과거: `return true`) 오타·미지원 타입 선언이 검증 없이 새어나간다
  // (fail-open). 선언된 서브셋 밖은 항상 불일치로 처리한다(fail-closed).
  return false
}

function validateAgainstSchema(
  data: unknown,
  rawSchema: JsonSchemaValue,
  errors: string[],
  fieldPath = '$',
  root = rawSchema,
): void {
  const resolved = resolveRef(rawSchema, root)
  // JSON Schema 2020-12 §4.3.2 boolean 스키마: `true` 는 이 위치의 모든 값이 유효하다는 뜻이고(아래
  // 검사들이 boolean 값엔 없는 프로퍼티를 조회해 자연히 통과한다), `false` 는 **어떤 값도 유효하지
  // 않다**는 뜻이다. 이 검증기는 객체 형태 스키마만 순회하므로 `false` 를 여기서 막지 않으면
  // (fail-open) 그 자리는 무조건 조용히 통과한다.
  if (resolved === false) {
    errors.push(`${fieldPath}: 스키마가 false — 이 위치는 어떤 값도 허용하지 않는다`)
    return
  }
  const schema = readSchema(resolved)

  if (schema.type) checkType(data, schema.type, errors, fieldPath)
  validateConst(data, schema, errors, fieldPath)
  validateEnum(data, schema, errors, fieldPath)
  validatePattern(data, schema, errors, fieldPath)
  validateFormat(data, schema, errors, fieldPath)
  validateMinimum(data, schema, errors, fieldPath)
  validateMinLength(data, schema, errors, fieldPath)
  validateMinItems(data, schema, errors, fieldPath)
  validateItems(data, schema, errors, fieldPath, root)

  if (isPlainObject(data)) {
    validateRequired(data, schema, errors, fieldPath)
    validateProperties(data, schema, errors, fieldPath, root)
    validateAdditionalProperties(data, schema, errors, fieldPath, root)
  }

  if (Array.isArray(schema.anyOf)) {
    const alternatives: readonly JsonSchemaValue[] = schema.anyOf
    validateAnyOf(data, alternatives, errors, fieldPath, root)
  }
  validateAllOf(data, schema, errors, fieldPath, root)
  validateConditional(data, schema, errors, fieldPath, root)
}

function validateConst(data: unknown, schema: JsonSchema, errors: string[], fieldPath: string) {
  if (schema.const !== undefined && !isJsonEqual(data, schema.const)) {
    errors.push(`${fieldPath}: const 위반(기대값과 일치하지 않는다)`)
  }
}

function validateEnum(data: unknown, schema: JsonSchema, errors: string[], fieldPath: string) {
  if (schema.enum?.every((allowed) => !isJsonEqual(data, allowed))) {
    errors.push(
      `${fieldPath}: enum 위반(허용값: ${JSON.stringify(schema.enum)}, 실제: ${JSON.stringify(data)})`,
    )
  }
}

function validatePattern(data: unknown, schema: JsonSchema, errors: string[], fieldPath: string) {
  if (typeof data === 'string' && schema.pattern && !new RegExp(schema.pattern, 'u').test(data)) {
    errors.push(`${fieldPath}: pattern 위반("${schema.pattern}")`)
  }
}

// RFC 3339 §5.6 의 `date-time` = `full-date "T" full-time`. 소수 초는 선택이고, 오프셋은 `Z` 또는
// `±hh:mm` 이다. 같은 절의 NOTE 에 따라 `T`·`Z` 는 소문자도 허용한다.
const RFC3339_DATE_TIME =
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})t(?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2})(?:\.\d+)?(?:z|(?<sign>[+-])(?<offsetHour>\d{2}):(?<offsetMinute>\d{2}))$/iu

const MINUTES_PER_DAY = 24 * 60
const LAST_MINUTE_OF_DAY = MINUTES_PER_DAY - 1

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return isLeapYear ? 29 : 28
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

interface CalendarDate {
  day: number
  month: number
  year: number
}

// 달력 날짜를 하루 단위로 옮긴다(`dayShift` 는 -1·0·1). 월·연 경계는 `daysInMonth` 로 넘긴다.
function shiftDate({ day, month, year }: CalendarDate, dayShift: number): CalendarDate {
  const shiftedDay = day + dayShift
  if (shiftedDay < 1) {
    const [previousYear, previousMonth] = month === 1 ? [year - 1, 12] : [year, month - 1]
    return {
      day: daysInMonth(previousYear, previousMonth),
      month: previousMonth,
      year: previousYear,
    }
  }
  if (shiftedDay > daysInMonth(year, month)) {
    return month === 12 ? { day: 1, month: 1, year: year + 1 } : { day: 1, month: month + 1, year }
  }
  return { day: shiftedDay, month, year }
}

interface LocalDateTime {
  date: CalendarDate
  hour: number
  minute: number
  offsetMinutes: number
}

// 윤초(초 = 60)는 UTC 로 환산한 시각이 6월 30일 또는 12월 31일의 23:59:60 일 때만 존재할 수 있다
// (RFC 3339 §5.7). 로컬 시각을 UTC 로 환산하면 날짜가 하루 앞뒤로 옮겨질 수 있으므로 날짜도 함께 옮긴다.
// 실제 윤초 이력(어느 해의 6월·12월 말에 있었는가)은 하드코딩하지 않는다.
function isValidLeapSecond({ date, hour, minute, offsetMinutes }: LocalDateTime): boolean {
  const utcMinutesTotal = hour * 60 + minute - offsetMinutes
  const dayShift = Math.floor(utcMinutesTotal / MINUTES_PER_DAY)
  const utcMinutes = utcMinutesTotal - dayShift * MINUTES_PER_DAY
  if (utcMinutes !== LAST_MINUTE_OF_DAY) return false
  const utcDate = shiftDate(date, dayShift)
  return (utcDate.month === 6 && utcDate.day === 30) || (utcDate.month === 12 && utcDate.day === 31)
}

function isRfc3339DateTime(value: string): boolean {
  const groups = RFC3339_DATE_TIME.exec(value)?.groups
  if (!groups) return false
  const field = (name: string) => Number(groups[name] ?? 0)
  const [year, month, day] = [field('year'), field('month'), field('day')]
  const [hour, minute, second] = [field('hour'), field('minute'), field('second')]
  const [offsetHour, offsetMinute] = [field('offsetHour'), field('offsetMinute')]
  const isDateValid = month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
  const isTimeValid = hour <= 23 && minute <= 59 && second <= 60
  const isOffsetValid = offsetHour <= 23 && offsetMinute <= 59
  if (!isDateValid || !isTimeValid || !isOffsetValid) return false
  if (second < 60) return true
  const offsetSign = groups.sign === '-' ? -1 : 1
  return isValidLeapSecond({
    date: { day, month, year },
    hour,
    minute,
    offsetMinutes: offsetSign * (offsetHour * 60 + offsetMinute),
  })
}

function validateFormat(data: unknown, schema: JsonSchema, errors: string[], fieldPath: string) {
  // `format` 은 `date-time` **한 값만** 지원한다(범용 포맷 검증기가 아니다 — 다른 format 값은
  // 무시한다). `pattern` 은 자릿수·구분자 같은 **형태**만 보고 각 자리의 값 범위는 보지 않으므로,
  // RFC 3339 구조와 값 범위(월별 일수·윤년·시분초·오프셋·윤초)를 직접 검사한다. `Date.parse` 는
  // 구현 정의 동작이라 RFC 3339 의 값 범위(월별 일수·윤초 등)를 보장하지 않으므로 쓰지 않는다.
  if (typeof data === 'string' && schema.format === 'date-time' && !isRfc3339DateTime(data)) {
    errors.push(`${fieldPath}: format 위반(date-time 아님: "${data}")`)
  }
}

function validateMinimum(data: unknown, schema: JsonSchema, errors: string[], fieldPath: string) {
  if (typeof data === 'number' && schema.minimum !== undefined && data < schema.minimum) {
    errors.push(`${fieldPath}: minimum 위반(>= ${String(schema.minimum)} 필요)`)
  }
}

function validateMinLength(data: unknown, schema: JsonSchema, errors: string[], fieldPath: string) {
  if (
    typeof data === 'string' &&
    schema.minLength !== undefined &&
    data.length < schema.minLength
  ) {
    errors.push(`${fieldPath}: minLength 위반(>= ${String(schema.minLength)} 필요)`)
  }
}

function validateMinItems(data: unknown, schema: JsonSchema, errors: string[], fieldPath: string) {
  if (Array.isArray(data) && schema.minItems !== undefined && data.length < schema.minItems) {
    errors.push(`${fieldPath}: minItems 위반(>= ${String(schema.minItems)} 필요)`)
  }
}

function validateItems(
  data: unknown,
  schema: JsonSchema,
  errors: string[],
  fieldPath: string,
  root: JsonSchemaValue,
) {
  if (schema.items !== undefined && Array.isArray(data)) {
    for (const [index, item] of data.entries())
      validateAgainstSchema(item, schema.items, errors, `${fieldPath}[${String(index)}]`, root)
  }
}

function validateRequired(
  data: Record<string, unknown>,
  schema: JsonSchema,
  errors: string[],
  fieldPath: string,
) {
  if (schema.required) {
    for (const requiredKey of schema.required) {
      if (!hasOwnField(data, requiredKey) || data[requiredKey] === undefined)
        errors.push(`${fieldPath}: 필수 필드 누락 "${requiredKey}"`)
    }
  }
}

function validateProperties(
  data: Record<string, unknown>,
  schema: JsonSchema,
  errors: string[],
  fieldPath: string,
  root: JsonSchemaValue,
) {
  if (schema.properties) {
    for (const [key, propertySchema] of Object.entries(schema.properties)) {
      if (!hasOwnField(data, key) || data[key] === undefined) continue
      validateAgainstSchema(data[key], propertySchema, errors, `${fieldPath}.${key}`, root)
    }
  }
}

function validateAdditionalProperties(
  data: Record<string, unknown>,
  schema: JsonSchema,
  errors: string[],
  fieldPath: string,
  root: JsonSchemaValue,
) {
  // strict 쓰기(README · 불변식 6종): 모르는 필드 = 빌드 버그. 제거된 필드가 산출물에 남아 있으면
  // 여기서 죽는다 — 그것이 summary·feeds 스키마의 존재 이유다. `additionalProperties` 가 스키마 객체면
  // `Record<K, V>`(예: summary 의 tags) 로 취급해 잉여 키의 **값**을 그 스키마로 검증한다.
  const extra = schema.additionalProperties
  if (extra !== undefined && extra !== true) {
    validateExtraPropertyValues(data, schema, extra, errors, fieldPath, root)
  }
}

function validateExtraPropertyValues(
  data: Record<string, unknown>,
  schema: JsonSchema,
  extra: JsonSchemaValue,
  errors: string[],
  fieldPath: string,
  root: JsonSchemaValue,
) {
  const known = new Set(Object.keys(schema.properties ?? {}))
  for (const [key, value] of Object.entries(data)) {
    if (known.has(key)) continue
    const subPath = `${fieldPath}.${key}`
    if (resolveRef(extra, root) === false) errors.push(`${subPath}: 정의되지 않은 필드 "${key}"`)
    else validateAgainstSchema(value, extra, errors, subPath, root)
  }
}

function validateAnyOf(
  data: unknown,
  alternatives: readonly JsonSchemaValue[],
  errors: string[],
  fieldPath: string,
  root: JsonSchemaValue,
) {
  // `anyOf` — 분기 중 **하나라도** 통과하면 통과다. 각 분기를 **버려지는 오류 버퍼**로 시험하고,
  //   전부 실패했을 때만 한 줄로 보고한다(분기별 오류를 그대로 흘리면 "정상값인데 오류 N건" 이 된다).
  //   ★ 이 갈래가 없으면 `anyOf` 를 쓴 필드가 **무검증으로 통과**한다 — 선언은 있는데 거동이 없는
  //   상태이고, 그것은 스키마 계층의 결속을 조용히 비운다(feeds 의 `nextCursor` 가 그 자리다).
  const branchErrors = alternatives.map((branch) => {
    const probe: string[] = []
    validateAgainstSchema(data, branch, probe, fieldPath, root)
    return probe
  })
  if (branchErrors.every((probe) => probe.length > 0)) {
    errors.push(
      `${fieldPath}: anyOf 분기 어느 것도 만족하지 않는다 — ${branchErrors.flat().join(' / ')}`,
    )
  }
}

function validateAllOf(
  data: unknown,
  schema: JsonSchema,
  errors: string[],
  fieldPath: string,
  root: JsonSchemaValue,
) {
  if (schema.allOf) {
    for (const rule of schema.allOf) {
      validateAgainstSchema(data, rule, errors, fieldPath, root)
    }
  }
}

function validateConditional(
  data: unknown,
  schema: JsonSchema,
  errors: string[],
  fieldPath: string,
  root: JsonSchemaValue,
) {
  if (schema.if !== undefined) {
    if (matchesCondition(data, schema.if, root)) {
      if (schema.then !== undefined)
        validateAgainstSchema(data, schema.then, errors, fieldPath, root)
    } else if (schema.else !== undefined) {
      validateAgainstSchema(data, schema.else, errors, fieldPath, root)
    }
  }
}
