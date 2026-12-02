// 활성 ESLint 제약 규칙(no-restricted-* 등)의 항목마다 안내 문구가 있는지 공용 검사로 집행한다.
// 정책은 공용 기본 목록에 프로젝트 추가 파일을 병합해 쓴다(additionalFile). 공용 기본을 통째로
// 대체하지 않으므로 공용 규칙이 빠지는 일은 공용 하네스가 막고, 이 테스트는 두 가지를 본다.
//   · 추가 파일은 공용 기본에 없는 규칙만 담는다. 겹치면 공용이 바뀔 때 두 곳을 함께 고쳐야 한다.
//   · 저장소 ESLint 설정에서 활성인 제약 규칙을 실효 정책이 실제로 검사한다. 공용은 플러그인 규칙의
//     별칭을 제공자 이름(meta.name)으로 찾으므로, 별칭 탐색이 놓치는 규칙도 여기서 드러난다.
import assert from 'node:assert/strict'
import path from 'node:path'
import * as core from '@sas/eslint-plugin-common-ts/core'
import { beforeAll, describe, expect, it } from 'vitest'

import { code } from '#eslint-config'
import {
  formatRepositoryDiagnostics,
  readRepositoryJson,
  repositoryLinter,
  repositoryRoot,
} from '#harness/test-utils/repositoryPolicy'
import { assertObjectArray, assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type {
  RestrictedMessageFacts,
  RestrictedMessageFile,
  RestrictedMessagePolicy,
} from '@sas/eslint-plugin-common-ts/core'

const REPOSITORY_SCAN_TIMEOUT_MS = 120_000

const additionalPolicyFile = 'harness/enforce/restricted-messages.project.json'
const policySchemaFile = 'harness/common-ts/dist/schemas/restricted-messages.schema.json'

/** message 를 담을 수 없는 문자열 축약형. 공용 검사는 지원하는 모든 제약 규칙에서 이 형식을 위반으로 본다. */
const restrictionProbe = ['error', 'restriction-probe']
const activeSeverities = new Set<unknown>(['warn', 'error', 1, 2])

function sharedPolicy(): RestrictedMessagePolicy {
  const loaded = core.loadRestrictedMessagePolicy()
  assert.ok(loaded.ok, JSON.stringify(loaded))
  return loaded.value
}

/** 규칙은 제공 패키지와 규칙 이름으로 가린다. 별칭(namespace)은 공용이 제공자로 찾으므로 보지 않는다. */
function ruleKeys(policy: unknown): string[] {
  assertObjectRecord(policy)
  const { rules } = policy
  assertObjectArray(rules)
  return rules.map(({ provider, rule }) => {
    assert.ok(typeof provider === 'string' && typeof rule === 'string', JSON.stringify(rules))
    return `${provider}/${rule}`
  })
}

/** 공용 정책 스키마가 받아 주는 제약 규칙 이름. 정책과 무관하게 저장소 설정의 제약 규칙을 고르는 기준이다. */
function supportedRuleNames(): Set<string> {
  const schema = readRepositoryJson(policySchemaFile)
  assertObjectRecord(schema)
  assertObjectRecord(schema.properties)
  assertObjectRecord(schema.properties.rules)
  assertObjectRecord(schema.properties.rules.items)
  const { oneOf } = schema.properties.rules.items
  assertObjectArray(oneOf)
  return new Set(
    oneOf.flatMap((variant) => {
      assertObjectRecord(variant.properties)
      const { rule } = variant.properties
      assertObjectRecord(rule)
      const names = Array.isArray(rule.enum) ? rule.enum : [rule.const]
      return names.filter((name): name is string => typeof name === 'string')
    }),
  )
}

function isActive(setting: unknown): boolean {
  return activeSeverities.has(Array.isArray(setting) ? setting[0] : setting)
}

/** 파일 하나의 수집 사실과, 그 파일의 최종 설정에서 활성인 제약 규칙 id. */
interface ActiveRestrictions {
  fact: RestrictedMessageFile
  active: readonly string[]
}

/** 규칙에 message 없는 항목을 넣었을 때 정책이 그 규칙의 위반을 보고하는지. */
function isCheckedBy(
  policy: RestrictedMessagePolicy,
  fact: RestrictedMessageFile,
  id: string,
): boolean {
  const probed = { ...fact, rules: { ...fact.rules, [id]: restrictionProbe } }
  const checked = core.checkRestrictedMessages({ policy, files: [probed] })
  return (
    !checked.ok && checked.diagnostics.some((row) => row.path.startsWith(`${fact.file}/${id}/`))
  )
}

/** 감도 검사 대상 하나. 같은 규칙 id 라도 파일이 연결한 제공자가 다르면 따로 센다. */
interface RestrictionTarget {
  id: string
  fact: RestrictedMessageFile
}

/** 규칙 id 의 별칭(namespace)을 이 파일이 연결한 제공자 이름으로 바꾼다. 별칭 없는 코어 규칙은 빈 문자열이다. */
function providerOf(fact: RestrictedMessageFile, id: string): string {
  const slash = id.lastIndexOf('/')
  return slash === -1 ? '' : (fact.providers[id.slice(0, slash)] ?? '')
}

/** 감도 검사는 (규칙 id, 제공자) 조합마다 처음 활성으로 관측한 파일 하나만 쓴다. */
function firstFactsByRule(observations: readonly ActiveRestrictions[]): RestrictionTarget[] {
  const first = new Map<string, RestrictionTarget>()
  for (const { fact, active } of observations) {
    for (const id of active) {
      const key = JSON.stringify([id, providerOf(fact, id)])
      if (!first.has(key)) first.set(key, { id, fact })
    }
  }
  return first.values().toArray()
}

/** 활성 제약 규칙 중 정책이 검사하지 않는 규칙 id. */
function uncoveredRestrictions(
  policy: RestrictedMessagePolicy,
  observations: readonly ActiveRestrictions[],
): string[] {
  const missed = firstFactsByRule(observations)
    .filter(({ id, fact }) => !isCheckedBy(policy, fact, id))
    .map(({ id }) => id)
  return new Set(missed).values().toArray().toSorted()
}

async function observeActiveRestrictions(
  facts: RestrictedMessageFacts,
): Promise<ActiveRestrictions[]> {
  const supported = supportedRuleNames()
  const eslint = repositoryLinter()
  const observations: ActiveRestrictions[] = []
  for (const fact of facts.files) {
    const config: unknown = await eslint.calculateConfigForFile(
      path.join(repositoryRoot, fact.file),
    )
    assertObjectRecord(config)
    const rules = config.rules ?? {}
    assertObjectRecord(rules)
    const active = Object.entries(rules)
      .filter(
        ([id, setting]) => supported.has(id.slice(id.lastIndexOf('/') + 1)) && isActive(setting),
      )
      .map(([id]) => id)
    observations.push({ fact, active })
  }
  return observations
}

function withoutRule(policy: RestrictedMessagePolicy, removed: string): RestrictedMessagePolicy {
  return { rules: policy.rules.filter((target) => ruleKeys({ rules: [target] })[0] !== removed) }
}

describe('제약 규칙 안내 문구', () => {
  let collected: Awaited<ReturnType<typeof core.collectRestrictedMessageFacts>> | undefined
  let observations: ActiveRestrictions[] = []

  beforeAll(async () => {
    collected = await core.collectRestrictedMessageFacts({
      repoRoot: repositoryRoot,
      basePath: repositoryRoot,
      include: code,
      exclude: [],
      additionalFile: additionalPolicyFile,
      eslint: repositoryLinter(),
    })
    if (collected.ok) observations = await observeActiveRestrictions(collected.value)
  }, REPOSITORY_SCAN_TIMEOUT_MS)

  it('공용 기본에 추가 파일을 병합한 정책으로 활성 제약 항목마다 안내 문구가 있다', () => {
    assert.ok(collected)
    assert.ok(collected.ok, formatRepositoryDiagnostics(collected))

    const checked = core.checkRestrictedMessages(collected.value)
    expect(checked.ok, formatRepositoryDiagnostics(checked)).toBe(true)
  })

  it('실효 정책이 공용 기본 목록의 규칙을 모두 담는다', () => {
    assert.ok(collected?.ok, formatRepositoryDiagnostics(collected))
    const effective = new Set(ruleKeys(collected.value.policy))

    expect(ruleKeys(sharedPolicy()).filter((key) => !effective.has(key))).toEqual([])
  })

  it('추가 파일은 공용 기본 목록에 없는 규칙만 담는다', () => {
    const shared = new Set(ruleKeys(sharedPolicy()))
    const additional = ruleKeys(readRepositoryJson(additionalPolicyFile))

    expect(additional.filter((key) => shared.has(key))).toEqual([])
  })

  it('저장소 ESLint 설정에서 활성인 제약 규칙을 실효 정책이 모두 검사한다', () => {
    assert.ok(collected?.ok, formatRepositoryDiagnostics(collected))

    expect(observations.some(({ active }) => active.length > 0)).toBe(true)
    expect(uncoveredRestrictions(collected.value.policy, observations)).toEqual([])
  })

  it('추가 파일의 규칙을 하나라도 빼면 저장소의 활성 제약 규칙을 놓친다', () => {
    assert.ok(collected?.ok, formatRepositoryDiagnostics(collected))
    const effective = collected.value.policy
    const additional = ruleKeys(readRepositoryJson(additionalPolicyFile))

    const unneeded = additional.filter(
      (key) => uncoveredRestrictions(withoutRule(effective, key), observations).length === 0,
    )
    expect(unneeded).toEqual([])
  })
})

describe('활성 제약 규칙 검사 여부 판정', () => {
  const file = 'scripts/lib/parse.ts'
  const settings = {
    'no-restricted-properties': [
      'error',
      { object: 'process', property: 'env', message: '경계 모듈에서만 읽는다.' },
    ],
    'import-x/no-restricted-paths': [
      'error',
      {
        zones: [
          { target: './scripts', from: './harness', message: '하네스를 import 하지 않는다.' },
        ],
      },
    ],
  }
  const active = Object.keys(settings)
  const propertiesPolicy = {
    rules: [{ provider: 'eslint', rule: 'no-restricted-properties' }],
  }

  function observed(providers: Record<string, string>): ActiveRestrictions[] {
    return [{ fact: { file, rules: settings, providers }, active }]
  }

  it('공용 기본만으로는 추가 규칙을 놓치고, 추가 항목을 병합하면 모두 검사한다', () => {
    const shared = sharedPolicy()
    const merged = { rules: [...shared.rules, ...propertiesPolicy.rules] }
    const providers = { 'import-x': 'eslint-plugin-import-x' }

    expect(uncoveredRestrictions(shared, observed(providers))).toEqual(['no-restricted-properties'])
    expect(uncoveredRestrictions(merged, observed(providers))).toEqual([])
  })

  it('같은 규칙 id 가 파일마다 다른 제공자에 연결되면 관측 순서와 무관하게 놓친 제공자를 잡는다', () => {
    const merged = { rules: [...sharedPolicy().rules, ...propertiesPolicy.rules] }
    const covered = {
      fact: {
        file: 'scripts/a.ts',
        rules: settings,
        providers: { 'import-x': 'eslint-plugin-import-x' },
      },
      active,
    }
    const missed = {
      fact: { file: 'scripts/b.ts', rules: settings, providers: { 'import-x': 'other-plugin' } },
      active,
    }

    expect(uncoveredRestrictions(merged, [covered, missed])).toEqual([
      'import-x/no-restricted-paths',
    ])
    expect(uncoveredRestrictions(merged, [missed, covered])).toEqual([
      'import-x/no-restricted-paths',
    ])
  })

  it('별칭의 제공자 이름이 정책과 다르면 그 플러그인 규칙을 놓친 것으로 본다', () => {
    const merged = { rules: [...sharedPolicy().rules, ...propertiesPolicy.rules] }

    expect(uncoveredRestrictions(merged, observed({ 'import-x': 'other-plugin' }))).toEqual([
      'import-x/no-restricted-paths',
    ])
  })
})
