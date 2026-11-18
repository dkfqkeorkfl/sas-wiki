// 활성 ESLint 제약 규칙(no-restricted-* 등)의 항목마다 안내 문구가 있는지 프로젝트 정책으로 집행한다.
// 프로젝트 정책 파일을 넘기면 공용 기본 목록 전체를 대체하므로, 공용 기본의 규칙이 프로젝트 정책에
// 빠짐없이 들어 있는지도 함께 본다. 이 관계는 공용 하네스가 보장하지 않고 소비자가 지킨다.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as core from '@sas/eslint-plugin-common-ts/core'
import { describe, expect, it } from 'vitest'

import { code } from '#eslint-config'
import {
  formatRepositoryDiagnostics,
  readRepositoryJson,
  repositoryLinter,
  repositoryRoot,
} from '#harness/test-utils/repositoryPolicy'
import { assertObjectArray, assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

const REPOSITORY_SCAN_TIMEOUT_MS = 120_000

const projectPolicyFile = 'harness/enforce/restricted-messages.json'

function sharedPolicy(): unknown {
  const file = fileURLToPath(
    import.meta.resolve('@sas/eslint-plugin-common-ts/restricted-messages.json'),
  )
  return JSON.parse(readFileSync(file, 'utf8'))
}

/** 규칙은 제공 패키지와 규칙 이름으로 가린다. 별칭(namespace)은 프로젝트가 고르는 값이라 보지 않는다. */
function ruleKeys(policy: unknown): string[] {
  assertObjectRecord(policy)
  const { rules } = policy
  assertObjectArray(rules)
  return rules.map(({ provider, rule }) => {
    assert.ok(typeof provider === 'string' && typeof rule === 'string', JSON.stringify(rules))
    return `${provider}/${rule}`
  })
}

/** 공용 기본 목록의 규칙 중 프로젝트 정책에 없는 것. 비어 있어야 프로젝트 정책이 상위집합이다. */
function missingSharedRules(shared: unknown, project: unknown): string[] {
  const projectKeys = new Set(ruleKeys(project))
  return ruleKeys(shared).filter((key) => !projectKeys.has(key))
}

describe('제약 규칙 안내 문구', () => {
  it(
    '프로젝트 정책의 활성 제약 항목마다 안내 문구가 있다',
    async () => {
      const collected = await core.collectRestrictedMessageFacts({
        repoRoot: repositoryRoot,
        basePath: repositoryRoot,
        include: code,
        exclude: [],
        policy: readRepositoryJson(projectPolicyFile),
        eslint: repositoryLinter(),
      })
      assert.ok(collected.ok, formatRepositoryDiagnostics(collected))

      const checked = core.checkRestrictedMessages(collected.value)
      expect(checked.ok, formatRepositoryDiagnostics(checked)).toBe(true)
    },
    REPOSITORY_SCAN_TIMEOUT_MS,
  )

  it('프로젝트 정책이 공용 기본 목록의 규칙을 모두 담는다', () => {
    const shared = sharedPolicy()
    expect(ruleKeys(shared).length).toBeGreaterThan(0)
    expect(missingSharedRules(shared, readRepositoryJson(projectPolicyFile))).toEqual([])
  })

  it('별칭만 다른 규칙은 같은 규칙으로 보고 빠진 규칙만 돌려준다', () => {
    const shared = {
      rules: [
        { provider: 'eslint', rule: 'no-restricted-imports' },
        { provider: 'eslint-plugin-import-x', rule: 'no-restricted-paths' },
      ],
    }
    const aliased = {
      rules: [
        { provider: 'eslint', rule: 'no-restricted-imports' },
        { provider: 'eslint-plugin-import-x', namespace: 'import-x', rule: 'no-restricted-paths' },
      ],
    }
    const narrowed = { rules: [{ provider: 'eslint', rule: 'no-restricted-imports' }] }

    expect(missingSharedRules(shared, aliased)).toEqual([])
    expect(missingSharedRules(shared, narrowed)).toEqual([
      'eslint-plugin-import-x/no-restricted-paths',
    ])
  })
})
