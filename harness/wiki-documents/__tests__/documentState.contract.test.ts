import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { REASON_CODES } from '../documentState.ts'
import { fileURLToPath } from 'node:url'
import { loadSchema } from '#scripts/lib/schemaValidator'
import {
  assertSchemaObject,
  assertStringArray,
  readSchemaProperty,
} from '#scripts/test-utils/payloadBuilders'

describe('문서 검사 계약 회귀', () => {
  it('리포트 스키마가 문서 검사에서 사용하는 사유 코드를 모두 허용한다', () => {
    const reportSchemaPath = new URL(
      '../../../scripts/schema/wiki-validation-report.schema.json',
      import.meta.url,
    )
    expect(existsSync(reportSchemaPath), 'scripts/schema/wiki-validation-report.schema.json').toBe(
      true,
    )

    const reportSchema = loadSchema(fileURLToPath(reportSchemaPath))
    assertSchemaObject(reportSchema)
    const excluded = readSchemaProperty(reportSchema, 'excluded')
    const item = excluded.items
    assertSchemaObject(item)
    const schemaEnum = readSchemaProperty(item, 'reasonCode').enum
    expect(
      Array.isArray(schemaEnum),
      'wiki-validation-report.schema.json 에 reasonCode enum 이 없다',
    ).toBe(true)
    assertStringArray(schemaEnum)
    expect(schemaEnum.toSorted()).toEqual(REASON_CODES.toSorted())
  })
})
