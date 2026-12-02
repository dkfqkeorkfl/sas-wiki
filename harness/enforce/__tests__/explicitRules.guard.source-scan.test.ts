// 공용 목록에 오른 규칙 중 실제 파일에 연결된 플러그인의 규칙이 최종 ESLint 설정에 명시돼 있는지
// 집행한다. 설정은 ESLint 공식 탐색으로 찾고 캐시 없이 새 worker 에서 읽으므로 시간이 걸린다.
import assert from 'node:assert/strict'
import { checkExplicitRules, collectExplicitRules } from '@sas/eslint-plugin-common-ts/core'
import { beforeAll, describe, expect, it } from 'vitest'

import { repositoryRoot } from '#harness/test-utils/repositoryPolicy'

import type { ExplicitRuleFacts } from '@sas/eslint-plugin-common-ts/core'

const CONFIG_LOAD_TIMEOUT_MS = 60_000

describe('명시해야 하는 규칙', () => {
  let facts: ExplicitRuleFacts | undefined

  beforeAll(async () => {
    const collected = await collectExplicitRules({ basePath: repositoryRoot })
    assert.ok(collected.ok, JSON.stringify(collected))
    facts = collected.value
  }, CONFIG_LOAD_TIMEOUT_MS)

  it('연결된 플러그인의 공용 목록 규칙이 최종 설정에 있다', () => {
    assert.ok(facts)
    const available = facts.observations.filter((observation) => observation.available)
    expect(available.length).toBeGreaterThan(0)
    expect(checkExplicitRules(facts)).toEqual({ ok: true, value: { checked: available.length } })
  })

  it('최종 설정에서 빠진 규칙이 있으면 위반으로 본다', () => {
    assert.ok(facts)
    const [first, ...rest] = facts.observations.filter(({ available }) => available)
    assert.ok(first)
    const missing = {
      ...facts,
      observations: [
        {
          ...first,
          configured: false,
          missing: [{ file: 'scripts/lib/parse.ts', rule: `${first.plugin}/${first.rule}` }],
        },
        ...rest,
      ],
    }

    expect(checkExplicitRules(missing).ok).toBe(false)
  })
})
