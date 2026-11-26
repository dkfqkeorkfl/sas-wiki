// @vitest-environment node
//
// 발행 아티팩트 스키마 계약 (PL8)
//
// 이 파일이 무는 것: `summary.schema.json` 이 봉투 표지(`env` 포함)와 문서 `status` 를 **실제로
//   강제하는가**다.
//   PL8 — 정상 봉투는 수용하고, 표지를 빼거나 선언하지 않은 키·알 수 없는 `env` 를 넣으면 거절한다.
//
// 왜 스키마를 따로 무는가: 이 스키마는 `additionalProperties: false` 다. 생성기가 페이로드에 키를
//   더하면서 스키마를 안 넓히면 **산출물이 자기 검증에 걸려 죽고**, 스키마만 넓히고 required 를
//   빠뜨리면 반대로 표지 없는 파일이 통과한다. JSON 스키마와 산출물의 정합성은 타입 검사만으로
//   보장되지 않는다.
//
// 입력은 **리터럴 봉투**다 — `scripts/lib/payloads.ts` 의 상수를 import 하면 스키마와 코드가 함께
//   틀려도 통과하는 자기참조가 된다. 스키마의 `required`·`properties` 목록은 다시 적지 않고 검증기의
//   수용·거절 결과로 확인한다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { describe, expect, it } from 'vitest'

import { loadSchema, validateItem } from '../lib/schemaValidator.ts'
import { assertObjectRecord, parseObjectJson } from '../test-utils/payloadBuilders.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SCHEMA_DIR = path.resolve(HERE, '..', 'schema')

const readJson = (file: string) => parseObjectJson(readFileSync(file, 'utf8'))

describe('배관 — 발행 아티팩트 스키마', () => {
  // **선언이 아니라 거동을 문다.** 스키마 키워드의 모양을 단언하면 검증기가 그 키워드를 해석하지
  //   않을 때 강제되지 않는 선언을 고정하게 된다. 그래서 어떤 키워드를 쓰든 **검증기가 실제로
  //   수용·거절하는가**를 묻는다.
  it('PL8: 검증기가 표지가 빠진 봉투와 선언되지 않은 키·알 수 없는 `env` 를 **실제로 거부한다**', () => {
    const schema = loadSchema(path.join(SCHEMA_DIR, 'summary.schema.json'))
    // 리터럴 봉투 — 프로덕션 상수에서 만들지 않는다.
    const valid = {
      docs: [],
      env: 'dev',
      generatedAt: '2026-01-01T00:00:00Z',
      schemaVersion: 2,
      sourceCommit: 'a'.repeat(40),
      tags: {},
      tree: [],
    }

    // 앵커: 정상 봉투는 통과한다 — 아래 거부가 **다른 이유**로 난 것이 아님을 못박는다.
    expect(validateItem(valid, schema, '$')).toEqual([])

    expect(validateItem({ ...valid, extraKey: 'evil/forged' }, schema, '$')).not.toEqual([])
    expect(validateItem({ ...valid, env: 'staging' }, schema, '$')).not.toEqual([])
    expect(validateItem({ ...valid, env: 'prod' }, schema, '$')).toEqual([])

    // 봉투의 어느 키를 빼도 거절한다 — 표지(`env`·`sourceCommit` 등)가 선택이 아니라 필수다.
    for (const key of Object.keys(valid)) {
      const rest = Object.fromEntries(Object.entries(valid).filter(([name]) => name !== key))
      expect(validateItem(rest, schema, '$'), `${key} 누락`).not.toEqual([])
    }
  })

  it(
    'summaryDoc 의 status 가 표준 type·enum 으로 선언되고 자체 판별 키워드에 기대지 않는다',
    changeDetectorTest({
      reason:
        '표준 JSON Schema 검증기는 조건부 분기 두 if 가 모두 거짓이면 어떤 분기도 적용하지 않는다. status 의 enum 선언이 빠지거나 표준에 없는 판별 키워드에 의존하면 외부 소비자가 알 수 없는 status 와 추가 필드를 통과시킨다. 표준 검증기를 의존성에 두지 않아 선언 자체를 고정한다.',
    }),
    () => {
      const schema = readJson(path.join(SCHEMA_DIR, 'summary.schema.json'))
      assertObjectRecord(schema.definitions)
      const summaryDoc = schema.definitions.summaryDoc
      assertObjectRecord(summaryDoc)
      assertObjectRecord(summaryDoc.properties)
      assertObjectRecord(summaryDoc.properties.status)

      expect(summaryDoc.properties.status.type).toBe('string')
      expect(summaryDoc.properties.status.enum).toEqual(['active', 'disable'])
      expect(summaryDoc).not.toHaveProperty('discriminator')

      for (const name of ['activeDoc', 'disableStub']) {
        const branch = schema.definitions[name]
        assertObjectRecord(branch)
        expect(branch.additionalProperties).toBe(false)
      }
    },
  )
})
