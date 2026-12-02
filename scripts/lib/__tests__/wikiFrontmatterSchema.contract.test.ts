// @vitest-environment node
//
// dev/prod 분리를 위한 wiki-frontmatter 스키마 `draft` 필드 계약
//
// `draft` 는 자유 키가 아니다(타입 제한이 없다는 설명은
//   거짓이었다): 착수 시점엔 wiki-frontmatter.schema.json 에 `additionalProperties: true` 뿐이고 `draft` 가
//   properties 에 없으면 **어떤 타입이든 통과**한다(`draft: "yes"` 도 허용). 이 스키마는
//   properties 에 `draft: {type:"boolean", default:false}` 를 추가해 **지금은** `draft` 자신이
//   boolean 타입으로 고정돼 있다 — `draft:"yes"` 는 (`additionalProperties` 가 아니라) 이 타입
//   선언 때문에 거부되고, boolean/미지정은 계속 통과한다.
//
// 결과 계약: boolean 수락 · 비-boolean 거부 · optional(required 아님 → Layer A fail-open: 미지정=유효=공개).
// spec-gaming 가드: 스키마를 `additionalProperties:false` 로 뒤집어 통과시키지 말 것(무관 필드 대량 회귀).
//   draft 만 boolean 으로 핀한다 — 아래 4케이스가 그 경계를 고정한다.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { loadSchema, validateItem } from '../schemaValidator.ts'

const SCHEMA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'schema')
const wikiFrontmatterSchema = loadSchema(path.join(SCHEMA_DIR, 'wiki-frontmatter.schema.json'))

/** 최소 유효 frontmatter — id(UUIDv7 pattern)·title·type·status(모두 required)만 채운다. */
function validFrontmatter(overrides: Record<string, unknown> = {}) {
  return {
    id: '0192f0d0-0000-7000-8000-000000000001',
    status: 'active',
    title: '삼성전자',
    type: 'concept',
    ...overrides,
  }
}

describe('wiki-frontmatter.schema — draft 필드 계약(boolean 핀)', () => {
  it('draft: "yes"(비-boolean)는 위반이다 (draft 가 boolean 으로 타입 고정돼 있어 거부된다)', () => {
    const errors = validateItem(validFrontmatter({ draft: 'yes' }), wikiFrontmatterSchema)

    expect(errors.length).toBeGreaterThan(0)
    expect(errors.join(' ')).toContain('draft')
  })

  it('draft: true 는 통과한다', () => {
    expect(validateItem(validFrontmatter({ draft: true }), wikiFrontmatterSchema)).toEqual([])
  })

  it('draft: false 는 통과한다 (2번째 케이스 — boolean 을 하드코딩 거부하지 않음을 드러낸다)', () => {
    expect(validateItem(validFrontmatter({ draft: false }), wikiFrontmatterSchema)).toEqual([])
  })

  it('draft 미지정은 통과한다 (optional — Layer A fail-open, required 아님)', () => {
    expect(validateItem(validFrontmatter(), wikiFrontmatterSchema)).toEqual([])
  })
})
