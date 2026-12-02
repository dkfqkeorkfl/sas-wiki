// 이 저장소 ESLint 의 실효 설정이 약해지지 않았는지 공용 lint-effective-config 검사로 집행한다.
//   · 규칙: 제품 코드와 테스트 코드의 대표 파일마다 ESLint 가 실제로 계산한 규칙 값
//     (calculateConfigForFile)을 이 가드가 따로 적은 기대값과 비교한다. 프리셋 판 올림이나 설정 순서
//     변경으로 규칙이 꺼지거나 약해지면 실패하고, 같거나 더 엄격하면 통과한다. API는 최소 심각도를
//     비교하며, 승인 설명과 단언 함수 옵션은 ESLint가 계산한 값으로 따로 확인한다.
//   · 경로: 이 저장소가 소유한 코드 파일은 모두 ESLint 검사 대상이어야 하고(테스트 파일만 빼도 드러난다),
//     sas-devc 설치본과 서브모듈은 ESLint 가 실제로 무시해야 한다. 공용 검사는 기대가 「무시」인 경로를
//     실제로 검사해도 통과시키므로 수집한 관측값을 기대와 직접 비교한다.
//   · 규칙을 끄거나 옵션을 바꾼 기록은 rule-decisions.json 과 repositoryChecks 가드가 본다. 이 가드는
//     기록과 별개로 실제로 적용되는 값을 본다.
import assert from 'node:assert/strict'
import path from 'node:path'
import { collectLintEffectiveConfig } from '@sas/eslint-plugin-common-ts/core'
import { checkLintEffectiveConfig } from '@sas/eslint-plugin-common-ts/core/pure'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { ESLint } from 'eslint'
import { beforeAll, describe, expect, it } from 'vitest'

import eslintConfig, { code, tests } from '#eslint-config'
import {
  foreignPaths,
  indexNotice,
  installedPaths,
  isUnder,
  plantDirectory,
  repositoryLinter,
  repositoryRoot,
  selectOwnedPaths,
  worktreeRepositoryFiles,
} from '#harness/test-utils/repositoryPolicy'

import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type { LintEffectiveConfigCollectionInput } from '@sas/eslint-plugin-common-ts/core'
import type {
  LintEffectiveConfigSelection,
  PathClassSettingSelection,
} from '@sas/eslint-plugin-common-ts/core/pure'
import type { Linter } from 'eslint'

type RuleRequests = NonNullable<LintEffectiveConfigCollectionInput['requests']>
type PathRequest = NonNullable<LintEffectiveConfigCollectionInput['pathClassRequests']>[number]
type Requests = Pick<LintEffectiveConfigCollectionInput, 'requests' | 'pathClassRequests'>

// 저장소 전체 소유 파일의 무시 여부를 묻는다. 느린 마운트에서는 수 초가 걸릴 수 있다.
const COLLECT_TIMEOUT_MS = 60_000

const ownedClass = 'owned'

// 제품 코드(테스트·테스트 지원 코드 제외)의 대표 규칙. 프리셋에서 오는 규칙과 이 저장소가 직접 켠 규칙을
// 함께 둔다. 심각도만 적은 규칙은 심각도만 비교한다.
const productRules: Readonly<Record<string, Linter.RuleEntry>> = {
  // typescript-eslint strictTypeChecked 프리셋
  '@typescript-eslint/no-unsafe-assignment': 'error',
  '@typescript-eslint/no-misused-promises': 'error',
  // 이 저장소가 직접 켠 규칙
  '@typescript-eslint/no-explicit-any': 'error',
  '@typescript-eslint/no-floating-promises': 'error',
  '@typescript-eslint/no-unsafe-type-assertion': 'error',
  'unicorn/no-barrel-files': 'error',
  // 제품 코드의 ts-expect-error 는 승인 표지(id; 사유)를 단 설명이 있어야 쓴다.
  '@typescript-eslint/ban-ts-comment': [
    'error',
    {
      minimumDescriptionLength: 10,
      'ts-ignore': true,
      'ts-nocheck': true,
      'ts-check': false,
      'ts-expect-error': {
        descriptionFormat: String.raw`^\s*(?::\s*)?--[ \t]+[A-Za-z0-9_-]+;[ \t]+(?=\S.{9,}$)\S(?:.*\S)?$`,
      },
    },
  ],
}

// 테스트 코드의 대표 규칙. 테스트는 ts-expect-error 에 설명만 요구한다.
const testRules: Readonly<Record<string, Linter.RuleEntry>> = {
  '@typescript-eslint/no-floating-promises': 'error',
  // @vitest/eslint-plugin recommended 프리셋
  'vitest/no-identical-title': 'error',
  // 이 저장소가 직접 켠 규칙
  'vitest/no-disabled-tests': 'error',
  // assertFunctionNames 는 이 저장소가 정하고, additionalTestBlockFunctions 는 ESLint 가 채운 기본값이다.
  'vitest/expect-expect': [
    'error',
    { assertFunctionNames: ['expect', 'expectSeamPresent'], additionalTestBlockFunctions: [] },
  ],
  '@typescript-eslint/ban-ts-comment': [
    'error',
    {
      minimumDescriptionLength: 10,
      'ts-ignore': true,
      'ts-nocheck': true,
      'ts-check': false,
      'ts-expect-error': 'allow-with-description',
    },
  ],
}

// 소유 코드를 두는 두 루트. 루트마다 대표 파일을 하나씩 고른다.
const ownedRoots = ['scripts', 'harness']

interface Scope {
  tracked: string[]
  /** 이 저장소가 소유한 코드 파일(테스트 포함). */
  owned: string[]
  testFiles: ReadonlySet<string>
  /** ESLint 가 무시해야 하는 설치본·서브모듈 경로. */
  excluded: string[]
}

const absolute = (file: string) => path.join(repositoryRoot, file)

const isTestSupport = (file: string) => file.split('/').includes('test-utils')

async function loadScope(): Promise<Scope> {
  const testFiles = await selectOwnedPaths(tests)
  const owned = [...new Set([...(await selectOwnedPaths(code)), ...testFiles])].toSorted()
  return {
    tracked: await worktreeRepositoryFiles(),
    owned,
    testFiles: new Set(testFiles),
    excluded: foreignPaths(),
  }
}

/** 루트마다 첫 소유 파일. 제품은 테스트·테스트 지원 코드를 뺀다. */
function representatives(scope: Scope, kind: 'product' | 'test'): string[] {
  const candidates = scope.owned.filter((file) =>
    kind === 'test'
      ? scope.testFiles.has(file)
      : !scope.testFiles.has(file) && !isTestSupport(file),
  )
  return ownedRoots.flatMap((root) => candidates.find((file) => isUnder(file, root)) ?? [])
}

function ruleRequests(
  files: readonly string[],
  rules: Readonly<Record<string, Linter.RuleEntry>>,
): RuleRequests {
  return Object.fromEntries(
    files.map((file) => [
      absolute(file),
      Object.entries(rules).map(([rule, value]) => {
        const expectedSeverity = Array.isArray(value) ? value[0] : value
        assert.ok(
          expectedSeverity === 'error' || expectedSeverity === 'warn' || expectedSeverity === 'off',
        )
        return { type: 'eslint' as const, rule, expectedSeverity }
      }),
    ]),
  )
}

/** 옵션을 약하게 바꿔도 심각도는 같을 수 있으므로 실효 옵션을 직접 비교한다. */
async function checkRuleOptions(
  files: readonly string[],
  rules: Readonly<Record<string, Linter.RuleEntry>>,
) {
  const linter = repositoryLinter()
  for (const file of files) {
    const config: unknown = await linter.calculateConfigForFile(absolute(file))
    assertObjectRecord(config)
    assertObjectRecord(config.rules)
    for (const [rule, entry] of Object.entries(rules)) {
      if (!Array.isArray(entry)) continue
      const actual = config.rules[rule]
      assert.ok(Array.isArray(actual), `${file}: ${rule}`)
      expect(actual.slice(1), `${file}: ${rule}`).toEqual(entry.slice(1))
    }
  }
}

/** 소유 코드 파일은 하나하나 검사 대상이어야 한다. */
function ownedRequests(scope: Scope): PathRequest[] {
  return scope.owned.map((file) => ({
    types: ['eslint'],
    class: ownedClass,
    paths: [file],
    targetFile: absolute(file),
    expectedIgnored: false,
  }))
}

/**
 * 설치본·서브모듈은 그 아래 첫 추적 파일의 폴더에 둔 가상 TypeScript 파일로 묻는다. 실제 파일은
 * 확장자가 ESLint 범위 밖이면 설정과 관계없이 무시로 나오므로 쓰지 않는다.
 */
function excludedRequests(scope: Scope): PathRequest[] {
  return scope.excluded.map((root) => ({
    types: ['eslint'],
    class: 'excluded',
    paths: [root],
    targetFile: absolute(path.posix.join(plantDirectory(root, scope.tracked), 'eslintCanary.ts')),
    expectedIgnored: true,
  }))
}

async function collect(requests: Requests, eslint: ESLint = repositoryLinter()) {
  const collected = await collectLintEffectiveConfig({ ...requests, eslint })
  assert.ok(collected.ok, JSON.stringify(collected))
  return collected.value.selections
}

/** 공용 검사가 통과시키는 「무시 기대·실제 검사」까지 드러내도록 경로 관측을 기대와 직접 비교한다. */
function ignoreMismatches(selections: readonly LintEffectiveConfigSelection[]): string[] {
  return selections
    .filter((selection): selection is PathClassSettingSelection => selection.kind === 'pathClass')
    .filter(({ nativeIgnored, expectedIgnored }) => nativeIgnored !== expectedIgnored)
    .map(({ paths, nativeIgnored }) => `${paths.join(',')}: ignored=${String(nativeIgnored)}`)
}

function linterWith(config: Linter.Config[]): ESLint {
  return new ESLint({ cwd: repositoryRoot, overrideConfigFile: true, overrideConfig: config })
}

/** 전역 무시 목록에서 한 항목을 뺀 실제 설정. */
function withoutGlobalIgnore(pattern: string): Linter.Config[] {
  return eslintConfig.map((block) => {
    const keys = Object.keys(block).filter((key) => key !== 'name')
    const isGlobal = keys.length === 1 && keys[0] === 'ignores'
    return isGlobal
      ? { ...block, ignores: (block.ignores ?? []).filter((item) => item !== pattern) }
      : block
  })
}

describe('ESLint 실효 설정', () => {
  let scope: Scope
  let products: string[] = []
  let testTargets: string[] = []
  let ruleCollection: Awaited<ReturnType<typeof collectLintEffectiveConfig>> | undefined

  // 수집 실패(대표 파일이 무시돼 규칙 값이 없음 등)는 이 규칙 시험만 실패시키도록 결과를 그대로 둔다.
  beforeAll(async () => {
    scope = await loadScope()
    products = representatives(scope, 'product')
    testTargets = representatives(scope, 'test')
    ruleCollection = await collectLintEffectiveConfig({
      requests: {
        ...ruleRequests(products, productRules),
        ...ruleRequests(testTargets, testRules),
      },
      eslint: repositoryLinter(),
    })
  }, COLLECT_TIMEOUT_MS)

  it.each([
    ['-- sample; 타입 오류를 재현하는 입력을 검증한다.', true],
    ['sample; 타입 오류를 재현하는 입력을 검증한다.', false],
    ['-- sample; 짧음', false],
  ])('제품 TypeScript 억제 설명 %s 의 승인 형식을 판정한다', async (description, valid) => {
    const file = products[0]
    assert.ok(file)
    const results = await repositoryLinter().lintText(
      `// @ts-expect-error ${description}\nexport const probe: string = 1\n`,
      { filePath: absolute(file) },
    )
    const messages = results.flatMap(({ messages }) => messages)
    expect(messages.filter(({ fatal }) => fatal)).toEqual([])
    const violations = messages.filter(
      ({ ruleId }) => ruleId === '@typescript-eslint/ban-ts-comment',
    )
    expect(violations.length === 0).toBe(valid)
  })

  it('소유 코드 루트마다 제품·테스트 대표 파일이 있다', () => {
    expect(products, indexNotice).toHaveLength(ownedRoots.length)
    expect(testTargets, indexNotice).toHaveLength(ownedRoots.length)
  })

  it(
    '제품 코드와 테스트 코드의 대표 규칙이 기대보다 약하지 않다',
    changeDetectorTest({
      reason:
        '필수(파급력이 큰 값): 프리셋 판 올림·설정 순서 변경으로 타입 안전·비동기·테스트 규칙이 꺼지거나 약해지면 lint 는 조용히 통과하고 다른 수단으로 드러나지 않는다. 공용 lint-effective-config 설계대로 실제 계산값을 독립 기대값과 비교하며, 더 엄격한 값은 통과한다.',
    }),
    async () => {
      await checkRuleOptions(products, productRules)
      await checkRuleOptions(testTargets, testRules)
      assert.ok(ruleCollection?.ok, JSON.stringify(ruleCollection))
      const result = checkLintEffectiveConfig({ selections: ruleCollection.value.selections })

      expect(result.ok, JSON.stringify(result)).toBe(true)
    },
  )

  it(
    '소유 코드 파일은 모두 검사하고 설치본·서브모듈은 실제로 무시한다',
    async () => {
      const owned = ownedRequests(scope)
      const selections = await collect({
        pathClassRequests: [...owned, ...excludedRequests(scope)],
      })
      const result = checkLintEffectiveConfig({ selections })

      expect(owned.length, indexNotice).toBeGreaterThan(0)
      expect(scope.excluded.length).toBeGreaterThan(installedPaths.length)
      expect(result.ok, JSON.stringify(result)).toBe(true)
      expect(ignoreMismatches(selections)).toEqual([])
    },
    COLLECT_TIMEOUT_MS,
  )

  it(
    '테스트 파일만 빼는 ESLint 설정은 그 파일들이 무시됐다고 실패한다',
    async () => {
      const narrowed = linterWith([...eslintConfig, { ignores: ['**/__tests__/**'] }])
      const selections = await collect({ pathClassRequests: ownedRequests(scope) }, narrowed)
      const result = checkLintEffectiveConfig({ selections })
      assert.ok(!result.ok)
      const ignoredFiles = result.diagnostics.map(({ path: at }) => {
        const index = Number(at.split('/').at(-1))
        const selection = selections[index]
        return selection?.kind === 'pathClass' ? (selection.paths[0] ?? '') : ''
      })

      expect(result.diagnostics.every(({ code: id }) => id.endsWith('/ignored'))).toBe(true)
      expect(ignoredFiles.toSorted()).toEqual(
        scope.owned.filter((file) => scope.testFiles.has(file)),
      )
    },
    COLLECT_TIMEOUT_MS,
  )

  it(
    '제품 코드의 규칙 하나를 끈 설정은 약화로 실패한다',
    async () => {
      const relaxed = linterWith([
        ...eslintConfig,
        { files: ['**/*.ts'], rules: { '@typescript-eslint/no-floating-promises': 'off' } },
      ])
      const selections = await collect({ requests: ruleRequests(products, productRules) }, relaxed)
      const result = checkLintEffectiveConfig({ selections })
      assert.ok(!result.ok)

      expect(result.diagnostics).toHaveLength(products.length)
      expect(result.diagnostics.every(({ code: id }) => id.endsWith('/weakened'))).toBe(true)
    },
    COLLECT_TIMEOUT_MS,
  )

  it(
    '설치본 폴더를 전역 무시에서 뺀 설정은 직접 비교에서 드러난다',
    async () => {
      const widened = linterWith(withoutGlobalIgnore('harness/common-ts/'))
      const selections = await collect({ pathClassRequests: excludedRequests(scope) }, widened)

      // 공용 검사는 기대가 「무시」면 실제 결과와 관계없이 통과시킨다.
      expect(checkLintEffectiveConfig({ selections }).ok).toBe(true)
      expect(ignoreMismatches(selections)).toEqual([
        expect.stringMatching(/^harness\/common-ts: ignored=false$/u),
      ])
    },
    COLLECT_TIMEOUT_MS,
  )
})
