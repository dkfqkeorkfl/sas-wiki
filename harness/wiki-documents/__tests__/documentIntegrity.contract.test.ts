import { cpSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

import { cleanup } from '#scripts/test-utils/tmpGitVault'
import { seedCleanVault } from '#scripts/test-utils/pollutedVault'
import { inspectVault } from '../documentIntegrity.ts'
import { loadSchema } from '#scripts/lib/schemaValidator'
import {
  assertSchemaObject,
  assertStringArray,
  readSchemaProperties,
} from '#scripts/test-utils/payloadBuilders'

const schemaDir = fileURLToPath(new URL('../../../scripts/schema/', import.meta.url))
const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

function schemaCopy(name: string, keys: readonly string[]) {
  const dir = mkdtempSync(path.join(tmpdir(), 'wiki-inspector-schema-'))
  tmps.push(dir)
  cpSync(schemaDir, dir, { recursive: true })
  const file = path.join(dir, name)
  const schema = loadSchema(file)
  assertSchemaObject(schema)
  const properties = readSchemaProperties(schema)
  assertStringArray(schema.required)
  for (const key of keys) {
    properties[key] ??= {}
    if (!schema.required.includes(key)) schema.required.push(key)
  }
  writeFileSync(file, JSON.stringify(schema))
  return dir
}

describe('검사기가 실제 조립한 payload와 주입한 스키마의 계약', () => {
  it('제거된 필드를 각각 요구하면 누락을 거부한다', () => {
    const { vault } = seedCleanVault()
    tmps.push(vault)
    const control = inspectVault({
      vault,
      env: 'dev',
      schema: schemaCopy('summary.schema.json', []),
    })
    expect(control.summary.docs.length).toBeGreaterThan(0)
    // 두 필드를 함께 요구하면 하나의 부활을 다른 필드의 누락이 가릴 수 있다.
    for (const key of ['producer', ['inputs', 'Fingerprint'].join('')]) {
      const schema = schemaCopy('summary.schema.json', [key])
      expect(() => inspectVault({ vault, env: 'dev', schema })).toThrow(new RegExp(key))
    }
  })

  it('feeds 봉투의 커서를 필수로 검사하고 환경은 싣지 않는다', () => {
    const { vault } = seedCleanVault()
    tmps.push(vault)
    const schema = schemaCopy('feeds.schema.json', ['nextCursor'])
    const result = inspectVault({ vault, env: 'dev', schema })
    expect(result.feeds).toHaveProperty('nextCursor', null)
    expect(result.feeds).not.toHaveProperty('env')
  })

  it('feeds 봉투가 환경을 다시 요구하는 스키마는 누락으로 거부한다', () => {
    const { vault } = seedCleanVault()
    tmps.push(vault)
    const schema = schemaCopy('feeds.schema.json', ['env'])
    expect(() => inspectVault({ vault, env: 'dev', schema })).toThrow(/env/)
  })
})
