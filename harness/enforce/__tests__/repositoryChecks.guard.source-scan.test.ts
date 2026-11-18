// 공용 저장소 검사(테스트 대상 소유·사례 ID·규칙 결정 기록·lint 우회)를 실제 저장소에 집행한다.
// 검사 범위와 테스트 이름 규칙은 ESLint 설정이 export 하는 값을 그대로 써서 lint 와 같은 파일을 본다.
// 각 검사는 실제 저장소 통과와 함께, 고의 위반 입력에서 붉어지는지도 같은 판정 함수로 확인한다.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import * as cli from '@sas/eslint-plugin-common-ts/cli'
import * as core from '@sas/eslint-plugin-common-ts/core'
import { beforeAll, describe, expect, it } from 'vitest'

import { code, commonPolicyConfig, testFilenameRules, tests } from '#eslint-config'
import {
  indexNotice,
  readRepositoryJson,
  repositoryLinter,
  repositoryRoot,
} from '#harness/test-utils/repositoryPolicy'
import { assertObjectArray, assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

// 저장소 전체 테스트를 구문 분석한다. 느린 마운트(WSL 9p)에서는 한 번에 수십 초가 걸릴 수 있다.
const REPOSITORY_SCAN_TIMEOUT_MS = 120_000

const caseIdLedgerFile = 'harness/enforce/case-ids.json'
const ruleDecisionLedgerFile = 'harness/enforce/rule-decisions.json'
const eslintConfigFile = 'eslint.config.ts'

// 사례 ID 는 제목 맨 앞의 대문자 1~5자와 숫자(선택적 소문자 꼬리)이고, 뒤에 콜론·공백·끝이 온다.
const caseIdPattern = String.raw`^[A-Z]{1,5}[0-9]+[a-z]?(?=[:\s]|$)`
const caseCallNames = ['describe', 'it', 'test', 'suite']

const testTargetOptions = {
  tests: testFilenameRules,
  sourceExtensions: ['ts'],
  exclude: [],
  e2ePatterns: [],
}

function diagnosticsOf(result: unknown): string {
  return `${JSON.stringify(result)}\n${indexNotice}`
}

async function trackedPaths(include: readonly string[]): Promise<string[]> {
  const tracked = await core.listTrackedFiles({ repoRoot: repositoryRoot })
  assert.ok(tracked.ok, JSON.stringify(tracked))
  return core.selectPaths({ paths: tracked.value, include })
}

function lintCallers(): core.LintCaller[] {
  const manifest = readRepositoryJson('package.json')
  assertObjectRecord(manifest)
  assertObjectRecord(manifest.scripts)
  return Object.entries(manifest.scripts)
    .filter((entry): entry is [string, string] => {
      const [, text] = entry
      return typeof text === 'string' && /\beslint\b/u.test(text)
    })
    .map(([site, text]) => ({ file: 'package.json', text, cwd: '.', site }))
}

function protectedRuleIds(): string[] {
  return [...new Set(commonPolicyConfig.flatMap((block) => Object.keys(block.rules ?? {})))]
}

const protectedRulePrefixes = ['common-ts/', '@eslint-community/eslint-comments/']

function ruleDecisionInput(ledger: unknown) {
  return {
    ledger,
    source: readFileSync(path.join(repositoryRoot, eslintConfigFile), 'utf8'),
    fileName: eslintConfigFile,
  }
}

describe('테스트 대상 소유', () => {
  let selectedTests: string[] = []
  let selectedSources: string[] = []
  let result: cli.TestTargetResult | undefined

  beforeAll(async () => {
    selectedTests = await trackedPaths(tests)
    selectedSources = await trackedPaths(code)
    result = await cli.runTestTargetCheck({
      repoRoot: repositoryRoot,
      basePath: repositoryRoot,
      include: tests,
      exclude: [],
      sourceInclude: code,
      sourceExclude: [],
      options: testTargetOptions,
    })
  }, REPOSITORY_SCAN_TIMEOUT_MS)

  it('대상 소스 후보에 테스트 지원 코드가 들어 있다', () => {
    expect(selectedSources.some((file) => file.includes('/test-utils/'))).toBe(true)
  })

  it('추적 테스트 전부가 대상 소스 옆 __tests__ 에 있다', () => {
    assert.ok(result)
    expect(result.status, diagnosticsOf(result)).toBe('pass')
    expect(result.summary?.checked, indexNotice).toBe(selectedTests.length)
  })

  it('같은 이름의 소스가 다른 폴더에 있으면 테스트 위치를 위반으로 본다', () => {
    const misplaced = core.checkTestTargets({
      testPaths: ['scripts/__tests__/parse.test.ts'],
      sourcePaths: ['scripts/lib/parse.ts'],
      options: testTargetOptions,
    })
    const owned = core.checkTestTargets({
      testPaths: ['scripts/lib/__tests__/parse.test.ts'],
      sourcePaths: ['scripts/lib/parse.ts'],
      options: testTargetOptions,
    })

    expect(misplaced.ok).toBe(false)
    expect(owned.ok, JSON.stringify(owned)).toBe(true)
  })
})

describe('사례 ID 소유', () => {
  it(
    '추적 테스트 제목의 사례 ID 가 원장과 일치한다',
    async () => {
      const ledger = readRepositoryJson(caseIdLedgerFile)
      const collected = await core.collectCaseIds({
        repoRoot: repositoryRoot,
        basePath: repositoryRoot,
        include: tests,
        exclude: [],
        idPattern: caseIdPattern,
        callNames: caseCallNames,
        ledger,
      })
      assert.ok(collected.ok, diagnosticsOf(collected))
      expect(collected.value.occurrences.length).toBeGreaterThan(0)

      const checked = core.checkCaseIds(collected.value)
      expect(checked.ok, diagnosticsOf(checked)).toBe(true)
    },
    REPOSITORY_SCAN_TIMEOUT_MS,
  )

  it('여러 파일이 같은 사례 ID 를 원장 없이 쓰면 위반으로 본다', () => {
    const checked = core.checkCaseIds({
      occurrences: [
        { id: 'ZQ9', file: 'scripts/__tests__/first.contract.test.ts' },
        { id: 'ZQ9', file: 'scripts/__tests__/second.contract.test.ts' },
      ],
      ledger: { $schema: '../common-ts/dist/schemas/case-ids.schema.json', items: [] },
    })

    expect(checked.ok).toBe(false)
  })
})

describe('규칙 결정 기록', () => {
  it('기록한 규칙 설정이 ESLint 설정 원문과 일치한다', async () => {
    const collected = await core.collectRuleDecisions(
      ruleDecisionInput(readRepositoryJson(ruleDecisionLedgerFile)),
    )
    assert.ok(collected.ok, diagnosticsOf(collected))

    const checked = core.checkRuleDecisions(collected.value)
    expect(checked.ok, diagnosticsOf(checked)).toBe(true)
  })

  it('기록과 다른 설정을 적으면 위반으로 본다', async () => {
    const ledger = readRepositoryJson(ruleDecisionLedgerFile)
    assertObjectRecord(ledger)
    const { items } = ledger
    assertObjectArray(items)
    const [first, ...rest] = items
    assert.ok(first, `${ruleDecisionLedgerFile}: 기록이 하나 이상 있어야 고의 위반을 만들 수 있다.`)
    const changed = {
      ...ledger,
      items: [{ ...first, setting: ['warn', { changed: true }] }, ...rest],
    }

    const collected = await core.collectRuleDecisions(ruleDecisionInput(changed))
    const checked = collected.ok ? core.checkRuleDecisions(collected.value) : collected

    expect(checked.ok).toBe(false)
  })
})

describe('lint 우회', () => {
  let callers: core.LintCaller[] = []
  let blockedRuleIds: string[] = []
  let result: cli.CheckResult | undefined

  beforeAll(async () => {
    callers = lintCallers()
    blockedRuleIds = protectedRuleIds()
    result = await cli.runLintBypassCheck({
      repoRoot: repositoryRoot,
      basePath: repositoryRoot,
      include: code,
      exclude: [],
      blockedRuleIds,
      blockedRulePrefixes: protectedRulePrefixes,
      callers,
      eslint: repositoryLinter(),
    })
  }, REPOSITORY_SCAN_TIMEOUT_MS)

  it('공용 규칙을 끄는 주석·설정과 package.json 의 우회 플래그가 없다', () => {
    expect(callers.length).toBeGreaterThan(0)
    expect(blockedRuleIds.length).toBeGreaterThan(0)
    assert.ok(result)
    expect(result.status, diagnosticsOf(result)).toBe('pass')
  })

  it('보호 규칙을 끄는 주석을 위반으로 본다', () => {
    const [rule] = blockedRuleIds
    assert.ok(rule)
    const checked = core.checkLintBypass({
      directives: [{ file: 'scripts/lib/parse.ts', kind: 'disable', rules: [rule] }],
      bulkFiles: [],
      callers: [],
      blockedRuleIds,
      blockedRulePrefixes: protectedRulePrefixes,
    })

    expect(checked.ok).toBe(false)
  })

  it('일괄 억제 플래그를 붙인 lint 호출을 위반으로 본다', () => {
    const checked = core.checkLintBypass({
      directives: [],
      bulkFiles: [],
      callers: [{ file: 'package.json', text: 'eslint . --suppress-all', cwd: '.' }],
      blockedRuleIds,
      blockedRulePrefixes: protectedRulePrefixes,
    })

    expect(checked.ok).toBe(false)
  })
})
