// 품질·시크릿 검사 설정이 승인 없이 약해지지 않았는지 집행한다.
//   · 승인은 harness/enforce/settings.grants.json(공용 grants.schema.json)에 둔다. config 는 설정 값 하나,
//     pathClass 는 도구 묶음이 함께 빼는 경로 분류다. 승인과 실제가 정확히 맞아야 한다. 승인 없는 약화도,
//     쓰이지 않는 승인도 실패다.
//   · 공용 checkSuppressionSettings 가 knip·jscpd·secretlint 설정의 억제 값과 도구별 경로 제외를 승인과
//     대조한다. knip.config.ts 는 import 한 값을, .jscpd.json·.secretlintrc.json 은 파싱한 값을 넘긴다.
//   · 도구가 경로를 빼는지는 glob 을 다시 계산하지 않는다. 임시 작업공간에 실제 설정과 경로마다 카나리를
//     두고 도구가 그 카나리를 보고하는지로 정한다. ESLint 는 공용 수집기로 실제 설정에 묻는다. ESLint·knip·
//     jscpd 는 소유 코드 파일(테스트 포함)마다, secretlint 는 소유 추적 파일마다 같은 자리(같은 이름·확장자)에
//     카나리를 둔다. 확장자·파일 이름·하위 폴더·테스트 파일만 빼는 제외도 드러나게 하기 위해서다.
//   · 승인의 기준 커밋은 HEAD 의 조상이어야 한다. config 승인은 그 커밋에 같은 값이, pathClass 승인은 그
//     경로가(지금 서브모듈이면 그때도 서브모듈로) 있어야 한다. 그 커밋의 도구가 그 경로를 뺐는지는 기준
//     트리의 도구 설정을 돌릴 공용 수집기가 없어 보지 않는다.
//   · 공용 검사가 표현하지 못하는 약화(knip rules·ignoreIssues·exclude·project, jscpd baseline·
//     failOnNewClones·failOnEmpty, secretlint preset 안 규칙 설정)는 같은 작업공간에서 도구가 실제로 실패하는지로
//     보이고, 실제 설정에는 보강 규칙으로 막는다.
//   · prettier·tsc 는 공용 분석기 목록 밖이라, 품질 도구를 모두 빼는 승인 경로를 함께 빼는지 관계로 본다.
// 작업공간에는 .gitignore 를 두지 않는다. 추적 파일은 .gitignore 에 걸리지 않으므로 도구 설정만의 제외를 본다.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { collectSuppressionSettings, listTrackedFiles } from '@sas/eslint-plugin-common-ts/core'
import {
  checkSuppressionSettings,
  selectPaths,
  validateSuppressionGrants,
} from '@sas/eslint-plugin-common-ts/core/pure'
import { ESLint } from 'eslint'
import { getFileInfo } from 'prettier'
import ts from 'typescript'
import { beforeAll, describe, expect, it } from 'vitest'

import eslintConfig, { code, tests } from '#eslint-config'
import {
  distinctSource,
  duplicatedBlock,
  jscpdCatchesEmptyScope,
  jscpdCatchesNewClone,
  jscpdClonedFiles,
  jscpdConfigFile,
  jscpdRefuses,
  reportTotal,
  runJscpd,
} from '#harness/test-utils/jscpdCanary'
import {
  knipCatches,
  knipCleanFiles,
  knipEntryStubs,
  knipIssueKinds,
  knipReportedFiles,
  runKnip,
} from '#harness/test-utils/knipCanary'
import {
  readRepositoryJson,
  repositoryLinter,
  repositoryRoot,
  selectTrackedPaths,
  tsconfigFile,
} from '#harness/test-utils/repositoryPolicy'
import {
  secretlintCatchesToken,
  secretlintConfigFile,
  secretlintIgnoreFile,
  secretlintReportedFiles,
} from '#harness/test-utils/secretlintCanary'
import { TOOL_TIMEOUT_MS, inWorkspaceAsync, stringList } from '#harness/test-utils/toolWorkspace'
import { isPlainObject } from '#scripts/lib/schemaValidator'
import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type { KnipLayout } from '#harness/test-utils/knipCanary'
import type { ToolConfig } from '#harness/test-utils/toolWorkspace'
import type {
  ConfigSettingSelection,
  PathClassSettingSelection,
  SuppressionBaseline,
  SuppressionGrant,
  SuppressionSettingSelection,
} from '@sas/eslint-plugin-common-ts/core/pure'

const grantsFile = 'harness/enforce/settings.grants.json'
const knipFile = 'knip.config.ts'
const prettierIgnoreFile = '.prettierignore'

const CANARY_TIMEOUT_MS = 120_000
const GIT_TIMEOUT_MS = 10_000

const settingTools = ['eslint', 'jscpd', 'knip', 'secretlint'] as const
type SettingTool = (typeof settingTools)[number]
// 이 도구를 모두 빼는 경로 분류는 prettier·tsc 에서도 빠져야 한다.
const qualityTools: readonly SettingTool[] = ['eslint', 'jscpd', 'knip']
const ownedClass = 'owned'

// jscpd 가 승인 없이 뺄 수 있는 최대 범위다. 테스트는 같은 준비 코드를 일부러 되풀이하고 선언 파일은
// 생성물이라 중복 검사에서 뺀다. 벤더 경로는 pathClass 승인으로만 뺀다.
const jscpdTestExclusions = ['**/*.d.ts', '**/__tests__/**', '**/*.test.ts']
// jscpd 문서의 기본 최소 크기다. 이보다 키우면 작은 중복을 놓치므로 승인이 필요하다.
const jscpdDefaultMinimums: Readonly<Record<string, number>> = { minTokens: 50, minLines: 5 }

type PathClassGrant = Extract<SuppressionGrant, { kind: 'pathClass' }>
type BaselineGrant = Extract<SuppressionGrant, { baseline: SuppressionBaseline }>

interface RepositoryConfigs {
  knip: ToolConfig
  jscpd: ToolConfig
  secretlint: ToolConfig
}

interface Target {
  class: string
  /** 공용 검사에 넘기는 경로. 승인 경로, 소유 폴더나 소유 파일이다. */
  path: string
  /** 카나리를 두거나 도구에 묻는 저장소 기준 파일. */
  file: string
  expectedIgnored: boolean
}

interface Observed {
  target: Target
  ignored: boolean
}

type ObservedByTool = ReadonlyMap<SettingTool, readonly Observed[]>

interface TargetSource {
  grants: readonly SuppressionGrant[]
  tracked: readonly string[]
  codeFiles: readonly string[]
  testFiles: readonly string[]
  /** knip·jscpd 가 보는 소유 코드 파일(JavaScript 확장자 포함). */
  scriptFiles: readonly string[]
}

// ── 저장소 입력 ────────────────────────────────────────────────────────────────

async function loadKnipConfig(): Promise<ToolConfig> {
  const loaded: unknown = await import(pathToFileURL(path.join(repositoryRoot, knipFile)).href)
  assertObjectRecord(loaded)
  const value = loaded.default
  assertObjectRecord(value)
  return value
}

async function loadRepositoryConfigs(): Promise<RepositoryConfigs> {
  const jscpd = readRepositoryJson(jscpdConfigFile)
  const secretlint = readRepositoryJson(secretlintConfigFile)
  assertObjectRecord(jscpd)
  assertObjectRecord(secretlint)
  return { knip: await loadKnipConfig(), jscpd, secretlint }
}

function loadGrants(): SuppressionGrant[] {
  assert.ok(existsSync(path.join(repositoryRoot, grantsFile)), `${grantsFile} 승인 파일이 없다.`)
  const table = validateSuppressionGrants(readRepositoryJson(grantsFile))
  assert.ok(table.ok, `${grantsFile}: ${JSON.stringify(table)}`)
  return table.value.items
}

const hasBaseline = <T extends SuppressionGrant>(grant: T): grant is T & BaselineGrant =>
  grant.baseline !== undefined

function pathClassGrants(grants: readonly SuppressionGrant[]): PathClassGrant[] {
  return grants.filter((grant): grant is PathClassGrant => grant.kind === 'pathClass')
}

/** 승인의 도구·경로 목록은 집합이다. 적은 순서가 대조 결과를 바꾸지 않게 정렬한다. */
function normalizedGrants(grants: readonly SuppressionGrant[]): SuppressionGrant[] {
  return grants.map((grant) =>
    grant.kind === 'pathClass'
      ? { ...grant, types: grant.types.toSorted(), paths: grant.paths.toSorted() }
      : grant,
  )
}

async function listAllTracked(): Promise<string[]> {
  const listed = await listTrackedFiles({ repoRoot: repositoryRoot })
  assert.ok(listed.ok, JSON.stringify(listed))
  return listed.value
}

function withoutKey(config: ToolConfig, key: string): ToolConfig {
  return Object.fromEntries(Object.entries(config).filter(([name]) => name !== key))
}

// ── 카나리 대상 ────────────────────────────────────────────────────────────────

function isUnder(file: string, root: string): boolean {
  return root === '.' || file === root || file.startsWith(`${root}/`)
}

function firstTrackedUnder(root: string, tracked: readonly string[]): string | undefined {
  return tracked.filter((file) => isUnder(file, root)).toSorted()[0]
}

function plantDirectory(root: string, tracked: readonly string[]): string {
  const first = firstTrackedUnder(root, tracked)
  return first === undefined ? root : path.posix.dirname(first)
}

function vendorPaths(grants: readonly SuppressionGrant[]): string[] {
  return pathClassGrants(grants).flatMap((grant) => grant.paths)
}

/** 승인 경로마다 그 아래 첫 추적 파일의 폴더(추적 파일이 없으면 경로 자체)에 카나리를 둔다. */
function vendorTargets(tool: SettingTool, { grants, tracked }: TargetSource): Target[] {
  const roots = pathClassGrants(grants).flatMap((grant) =>
    grant.paths.map((root) => ({ name: grant.class, root })),
  )
  return roots.map(({ name, root }, index) => ({
    class: name,
    path: root,
    file: path.posix.join(plantDirectory(root, tracked), canaryName(tool, index)),
    expectedIgnored: false,
  }))
}

const outsideVendors = (grants: readonly SuppressionGrant[]) => {
  const vendors = vendorPaths(grants)
  return (file: string) => vendors.every((root) => !isUnder(file, root))
}

/** 승인 경로 밖에서 이 저장소가 소유한 코드(테스트 제외)가 있는 폴더. */
function ownedCodeDirectories({ grants, codeFiles, testFiles }: TargetSource): string[] {
  const testSet = new Set(testFiles)
  const owned = codeFiles.filter((file) => !testSet.has(file) && outsideVendors(grants)(file))
  return [...new Set(owned.map((file) => path.posix.dirname(file)))].toSorted()
}

/** 승인 경로 밖에서 이 저장소가 소유한 코드 파일. 테스트 파일도 포함한다. */
function ownedScanFiles({ grants, codeFiles, testFiles }: TargetSource): string[] {
  return [...new Set([...codeFiles, ...testFiles])].filter(outsideVendors(grants)).toSorted()
}

// secretlint 작업공간이 설정으로 쓰는 자리라 카나리로 덮어쓰지 않는다. 루트는 다른 루트 파일이 대표한다.
const secretlintReserved: ReadonlySet<string> = new Set([
  secretlintConfigFile,
  secretlintIgnoreFile,
])

/** secretlint 는 추적 파일 전체를 본다. 승인 경로 밖의 추적 파일마다 같은 자리에 카나리를 둔다. */
function ownedSecretFiles({ grants, tracked }: TargetSource): string[] {
  return tracked.filter((file) => !secretlintReserved.has(file) && outsideVendors(grants)(file))
}

function canaryName(tool: SettingTool, index: number): string {
  const extension = tool === 'secretlint' ? 'txt' : 'ts'
  return `${tool}Canary${String(index)}.${extension}`
}

// knip 작업공간이 설정으로 읽는 이름이라 카나리로 쓰지 않는다. 같은 폴더의 다른 파일이 그 자리를 대표한다.
const knipConfigName = /(?:^|\/)\.?knip(?:\.config)?\.(?:json|jsonc|[cm]?[jt]s)$/u

// knip·jscpd 가 보는 소유 코드다. ESLint 의 code 범위(.ts)에 JavaScript 확장자를 더한다. 그래야 확장자만
// 좁히는 설정 변경이 드러난다.
const ownedScriptPatterns = ['{scripts,harness}/**/*.{ts,mts,cts,js,mjs,cjs}']

// 이 저장소가 추적하는 JavaScript 파일이 하나도 없어도 jscpd 가 그 확장자를 계속 보는지 확인하도록, 작업공간에만
// 심는 가상 파일이다. 추적 파일에만 기대면 JavaScript 파일이 사라지는 순간 확장자를 좁힌 설정이 드러나지 않는다.
const jscpdScriptCanary = 'scripts/jscpdCanaryScript.mjs'

/** 승인 경로 밖에서 knip·jscpd 가 보는 소유 코드 파일. 테스트 파일도 포함한다. */
function ownedScriptFiles({ grants, scriptFiles, testFiles }: TargetSource): string[] {
  return [...new Set([...scriptFiles, ...testFiles])].filter(outsideVendors(grants)).toSorted()
}

/** 도구가 보는 소유 코드 파일. jscpd 는 가상 JavaScript 카나리를 더한다. */
function ownedCodeFiles(tool: SettingTool, source: TargetSource): string[] {
  if (tool === 'eslint') return ownedScanFiles(source)
  const files = ownedScriptFiles(source)
  return tool === 'jscpd' ? [...files, jscpdScriptCanary] : files
}

/**
 * 소유 코드 파일마다 같은 자리에 카나리를 둔다. ESLint 는 code 범위, knip·jscpd 는 JavaScript 확장자를 더한
 * 범위다. jscpd 는 정책상 빼는 테스트·선언 파일을 기대 제외로 둔다.
 */
function ownedCodeTargets(tool: SettingTool, source: TargetSource): Target[] {
  const files = ownedCodeFiles(tool, source)
  return files
    .filter((file) => tool !== 'knip' || !knipConfigName.test(file))
    .map((file) => ({
      class: ownedClass,
      path: file,
      file,
      expectedIgnored:
        tool === 'jscpd' && selectPaths({ paths: [file], include: jscpdTestExclusions }).length > 0,
    }))
}

/** secretlint 는 소유 추적 파일마다 같은 자리에 카나리를 둔다. */
function ownedFileTargets(files: readonly string[]): Target[] {
  return files.map((file) => ({ class: ownedClass, path: file, file, expectedIgnored: false }))
}

function targetsFor(tool: SettingTool, source: TargetSource): Target[] {
  const vendors = vendorTargets(tool, source)
  return tool === 'secretlint'
    ? [...vendors, ...ownedFileTargets(ownedSecretFiles(source))]
    : [...vendors, ...ownedCodeTargets(tool, source)]
}

// ── 도구 관측 ──────────────────────────────────────────────────────────────────

/** 도구가 보고하지 않은 카나리 자리는 도구 설정이 뺀 것이다. */
function observe(targets: readonly Target[], reported: ReadonlySet<string>): Observed[] {
  return targets.map((target) => ({ target, ignored: !reported.has(target.file) }))
}

const targetFiles = (targets: readonly Target[]) => targets.map(({ file }) => file)

function knipIgnored(config: ToolConfig, targets: readonly Target[]): Observed[] {
  return observe(targets, knipReportedFiles(config, targetFiles(targets)))
}

function jscpdIgnored(config: ToolConfig, targets: readonly Target[]): Observed[] {
  return observe(targets, jscpdClonedFiles(config, targetFiles(targets)))
}

function secretlintIgnored(
  rc: ToolConfig,
  ignoreText: string,
  targets: readonly Target[],
): Observed[] {
  return observe(targets, secretlintReportedFiles(rc, ignoreText, targetFiles(targets)))
}

// ── ESLint ─────────────────────────────────────────────────────────────────────

async function eslintIgnored(
  targets: readonly Target[],
  eslint: ESLint = repositoryLinter(),
): Promise<Observed[]> {
  const requests = targets.map((target) => ({
    kind: 'pathClass' as const,
    types: ['eslint' as const],
    class: target.class,
    paths: [target.path],
    targetFile: path.join(repositoryRoot, target.file),
    expectedIgnored: false,
    directOverridePaths: [],
  }))
  const collected = await collectSuppressionSettings({ requests, eslint })
  assert.ok(collected.ok, JSON.stringify(collected))
  return targets.map((target, index) => {
    const selection = collected.value.selections[index]
    assert.ok(selection?.kind === 'pathClass', 'ESLint 경로 판정이 비었다.')
    return { target, ignored: selection.nativeIgnored }
  })
}

// ── 공용 검사 입력 ─────────────────────────────────────────────────────────────

function configSelection(
  type: SettingTool,
  file: string,
  setting: string,
  nativeValue: unknown,
  expectedValue: unknown,
): ConfigSettingSelection {
  return { kind: 'config', type, file, setting, nativeValue, expectedValue }
}

function knipSelections(knip: ToolConfig): ConfigSettingSelection[] {
  return ['ignoreDependencies', 'ignoreExportsUsedInFile', 'ignore', 'ignoreFiles'].map((key) =>
    configSelection('knip', knipFile, `/${key}`, knip[key] ?? [], []),
  )
}

/** /ignore 는 정책 범위(테스트·선언 파일과 jscpd 를 빼는 승인 경로) 안의 항목만 기대값으로 둔다. */
function jscpdSelections(jscpd: ToolConfig, grants: readonly SuppressionGrant[]) {
  const vendor = pathClassGrants(grants)
    .filter((grant) => grant.types.includes('jscpd'))
    .flatMap((grant) => grant.paths.map((root) => `${root}/**`))
  const allowed = new Set([...jscpdTestExclusions, ...vendor])
  const ignore = jscpd.ignore ?? []
  const minimums = Object.entries(jscpdDefaultMinimums).map(([key, value]) =>
    configSelection('jscpd', jscpdConfigFile, `/${key}`, jscpd[key] ?? value, value),
  )
  return [
    configSelection(
      'jscpd',
      jscpdConfigFile,
      '/ignore',
      ignore,
      stringList(ignore).filter((item) => allowed.has(item)),
    ),
    configSelection('jscpd', jscpdConfigFile, '/ignorePattern', jscpd.ignorePattern ?? [], []),
    ...minimums,
  ]
}

function secretlintSelections(secretlint: ToolConfig): ConfigSettingSelection[] {
  const rules: unknown[] = Array.isArray(secretlint.rules) ? secretlint.rules : []
  const ruleSelections = rules.flatMap((rule, index) => {
    const value = isPlainObject(rule) ? rule : {}
    const at = `/rules/${String(index)}`
    const select = (key: string, fallback: unknown) =>
      configSelection(
        'secretlint',
        secretlintConfigFile,
        `${at}/${key}`,
        value[key] ?? fallback,
        fallback,
      )
    return [select('allows', []), select('allowMessageIds', []), select('disabled', false)]
  })
  return [
    configSelection('secretlint', secretlintConfigFile, '/ignore', secretlint.ignore ?? [], []),
    ...ruleSelections,
  ]
}

// 공용 대조가 효과를 아는 규칙 항목 키다. options(allows 등)·severity 와 preset 안 rules 의 규칙별 설정은
// 공용이 판정하지 못해 승인으로 둘 수 없다.
const secretlintCommonRuleKeys: ReadonlySet<string> = new Set([
  'id',
  'allows',
  'allowMessageIds',
  'disabled',
])

// 저장소 secretlint 가 쓰는 검출 규칙 묶음이다. 카나리는 대표 토큰 하나만 심으므로 묶음을 다른 규칙으로
// 바꾸면 카나리 밖의 비밀 유형(AWS·개인키 등)이 빠져도 드러나지 않는다.
const recommendedPreset = '@secretlint/secretlint-rule-preset-recommend'

/** 공용 대조가 판정하지 못하는 secretlint 규칙 설정과 검출 규칙 묶음의 교체. */
function secretlintUnsupportedSettings(secretlint: ToolConfig): string[] {
  const rules: unknown[] = Array.isArray(secretlint.rules) ? secretlint.rules : []
  const hasPreset = rules.some((rule) => isPlainObject(rule) && rule.id === recommendedPreset)
  const keys = rules.flatMap((rule, index) =>
    (isPlainObject(rule) ? Object.keys(rule) : [])
      .filter((key) => !secretlintCommonRuleKeys.has(key))
      .map(
        (key) =>
          `/rules/${String(index)}/${key}: 공용 대조가 효과를 판정하지 못하는 규칙 설정이다.`,
      ),
  )
  return [...(hasPreset ? [] : [`/rules: ${recommendedPreset} 가 없다.`]), ...keys]
}

// 공용 대조가 판정하지 못하는 knip 의 약화 설정이다. 보고할 이슈 종류·경로·이름을 줄인다.
const knipWeakeningKeys = [
  'ignoreIssues',
  'exclude',
  'include',
  'ignoreBinaries',
  'ignoreUnresolved',
  'ignoreMembers',
  'ignoreWorkspaces',
]

// 공용 대조가 최상위에서만 보는 knip 억제 목록이다. workspace 안에 두면 공용 대조를 비켜 간다.
const knipCommonListKeys = [
  'ignore',
  'ignoreFiles',
  'ignoreDependencies',
  'ignoreExportsUsedInFile',
]

/** 빈 목록·빈 객체·false 는 아무것도 줄이지 않는다. */
function isEffective(value: unknown): boolean {
  if (value === undefined || value === false) return false
  if (Array.isArray(value)) return value.length > 0
  return !isPlainObject(value) || Object.keys(value).length > 0
}

function knipLevelFindings(knip: ToolConfig, at: string): string[] {
  const keys = knipWeakeningKeys
    .filter((key) => isEffective(knip[key]))
    .map((key) => `${at}/${key}: 공용 대조가 효과를 판정하지 못하는 knip 약화 설정이다.`)
  const rules = isPlainObject(knip.rules)
    ? Object.entries(knip.rules)
        .filter(([, level]) => level !== 'error')
        .map(([kind]) => `${at}/rules/${kind}: 이슈 종류를 error 아래로 낮춘다.`)
    : []
  return [...keys, ...rules]
}

/**
 * 공용 대조가 판정하지 못하는 knip 약화 설정과 error 아래로 낮춘 이슈 종류. workspace 별 설정은 같은 약화에
 * 더해 공용 대조가 최상위에서만 보는 억제 목록도 본다.
 */
function knipUnsupportedSettings(knip: ToolConfig): string[] {
  const workspaces = isPlainObject(knip.workspaces) ? Object.entries(knip.workspaces) : []
  const nested = workspaces.flatMap(([name, workspace]) => {
    const config = isPlainObject(workspace) ? workspace : {}
    const at = `/workspaces/${name.replaceAll('~', '~0').replaceAll('/', '~1')}`
    const lists = knipCommonListKeys
      .filter((key) => isEffective(config[key]))
      .map((key) => `${at}/${key}: workspace 안의 억제는 공용 대조가 보지 않는다.`)
    return [...knipLevelFindings(config, at), ...lists]
  })
  return [...knipLevelFindings(knip, ''), ...nested]
}

function configSelections(configs: RepositoryConfigs, grants: readonly SuppressionGrant[]) {
  return [
    ...knipSelections(configs.knip),
    ...jscpdSelections(configs.jscpd, grants),
    ...secretlintSelections(configs.secretlint),
  ]
}

function classSelection(
  types: readonly string[],
  name: string,
  paths: readonly string[],
): PathClassSettingSelection {
  return {
    kind: 'pathClass',
    types: [...types].toSorted(),
    class: name,
    paths: [...paths].toSorted(),
    nativeIgnored: true,
    expectedIgnored: false,
    directOverridePaths: [...paths],
  }
}

function isIgnored(observed: ObservedByTool, tool: SettingTool, name: string, root: string) {
  return (observed.get(tool) ?? []).some(
    ({ target, ignored }) => ignored && target.class === name && target.path === root,
  )
}

function ownedSelections(observed: ObservedByTool): PathClassSettingSelection[] {
  return [...observed].flatMap(([tool, results]) =>
    results
      .filter(({ target }) => target.class === ownedClass)
      .map(({ target, ignored }) => ({
        kind: 'pathClass' as const,
        types: [tool],
        class: ownedClass,
        paths: [target.path],
        nativeIgnored: ignored,
        expectedIgnored: target.expectedIgnored,
        directOverridePaths: ignored ? [target.path] : [],
      })),
  )
}

/**
 * 도구별 경로 판정을 승인의 모양으로 모은다. 분류의 모든 경로를 빼는 도구는 한 선택으로 묶고, 일부만 빼면
 * 그 경로를 따로 낸다. 소유 경로는 도구·폴더마다 따로 내며 정책상 빼도 되는 곳만 기대 제외다.
 */
function pathSelections(
  grants: readonly SuppressionGrant[],
  observed: ObservedByTool,
): PathClassSettingSelection[] {
  const selections: PathClassSettingSelection[] = []
  for (const { class: name, paths } of pathClassGrants(grants)) {
    const ignoring = settingTools.filter((tool) =>
      paths.every((root) => isIgnored(observed, tool, name, root)),
    )
    if (ignoring.length > 0) selections.push(classSelection(ignoring, name, paths))
    const others = settingTools.filter((candidate) => !ignoring.includes(candidate))
    for (const tool of others) {
      const partial = paths.filter((root) => isIgnored(observed, tool, name, root))
      selections.push(...partial.map((root) => classSelection([tool], name, [root])))
    }
  }
  return [...selections, ...ownedSelections(observed)]
}

function checkSettings(
  selections: readonly SuppressionSettingSelection[],
  grants: readonly SuppressionGrant[],
) {
  return checkSuppressionSettings({
    selections: [...selections],
    grants: normalizedGrants(grants),
    assignedTypes: [...settingTools],
    completeKinds: ['config', 'pathClass'],
  })
}

async function observeAll(
  configs: RepositoryConfigs,
  secretlintIgnore: string,
  source: TargetSource,
): Promise<ObservedByTool> {
  return new Map<SettingTool, Observed[]>([
    ['eslint', await eslintIgnored(targetsFor('eslint', source))],
    ['jscpd', jscpdIgnored(configs.jscpd, targetsFor('jscpd', source))],
    ['knip', knipIgnored(configs.knip, targetsFor('knip', source))],
    [
      'secretlint',
      secretlintIgnored(configs.secretlint, secretlintIgnore, targetsFor('secretlint', source)),
    ],
  ])
}

function jscpdObserved(config: ToolConfig, source: TargetSource): ObservedByTool {
  return new Map([['jscpd', jscpdIgnored(config, targetsFor('jscpd', source))]])
}

function knipObserved(config: ToolConfig, source: TargetSource): ObservedByTool {
  return new Map([['knip', knipIgnored(config, targetsFor('knip', source))]])
}

function configGrantsOnly(grants: readonly SuppressionGrant[]): SuppressionGrant[] {
  return grants.filter((grant) => grant.kind === 'config')
}

/** 도구 하나의 판정만 대조할 때 쓰는 승인. pathClass 의 도구를 그 도구 하나로 줄인다. */
function toolOnly(grants: readonly SuppressionGrant[], tool: SettingTool): SuppressionGrant[] {
  return pathClassGrants(grants)
    .filter((grant) => grant.types.includes(tool))
    .map((grant) => ({ ...grant, types: [tool] }))
}

function secretlintObserved(
  rc: ToolConfig,
  ignoreText: string,
  source: TargetSource,
): ObservedByTool {
  return new Map([
    ['secretlint', secretlintIgnored(rc, ignoreText, targetsFor('secretlint', source))],
  ])
}

async function eslintObserved(eslint: ESLint, source: TargetSource): Promise<ObservedByTool> {
  return new Map([['eslint', await eslintIgnored(targetsFor('eslint', source), eslint)]])
}

/** 도구 하나의 경로 판정을 그 도구만 남긴 승인에 대조한다. */
function toolPathCheck(
  grants: readonly SuppressionGrant[],
  tool: SettingTool,
  observed: ObservedByTool,
) {
  const approvals = toolOnly(grants, tool)
  return checkSettings(pathSelections(approvals, observed), approvals)
}

function firstRule(secretlint: ToolConfig): ToolConfig {
  const rules: unknown[] = Array.isArray(secretlint.rules) ? secretlint.rules : []
  const [rule] = rules
  assertObjectRecord(rule)
  return rule
}

// ── prettier·tsc 관계 ─────────────────────────────────────────────────────────

function qualityClassPaths(grants: readonly SuppressionGrant[]): string[] {
  return pathClassGrants(grants)
    .filter((grant) => qualityTools.every((tool) => grant.types.includes(tool)))
    .flatMap((grant) => grant.paths)
}

/**
 * 품질 제외 경로 안의 대표 자리는 prettier 가 빼고, 소유 코드 폴더의 대표 파일은 검사한다. 벤더 쪽은
 * 내용을 읽지 않도록 첫 추적 파일의 폴더에 둔 가상 파일 이름으로 묻는다. 무시 여부만 보므로 설정을 찾지
 * 않는다(찾으면 벤더 폴더의 prettier 설정이 이 저장소에 없는 플러그인을 불러오다 실패한다).
 */
async function prettierProblems(source: TargetSource, ignoreFile: string): Promise<string[]> {
  const vendor = qualityClassPaths(source.grants).map((root) => ({
    file: path.posix.join(plantDirectory(root, source.tracked), 'prettierCanary.ts'),
    ignored: true,
  }))
  const owned = ownedCodeDirectories(source).map((dir) => ({
    file: source.codeFiles.filter((file) => path.posix.dirname(file) === dir).toSorted()[0] ?? dir,
    ignored: false,
  }))
  const problems: string[] = []
  for (const { file, ignored } of [...vendor, ...owned]) {
    const info = await getFileInfo(path.join(repositoryRoot, file), {
      ignorePath: ignoreFile,
      resolveConfig: false,
    })
    if (info.ignored !== ignored) problems.push(`${file}: prettier ignored=${String(info.ignored)}`)
  }
  return problems
}

function readTsconfig(): ToolConfig {
  const text = readFileSync(path.join(repositoryRoot, tsconfigFile), 'utf8')
  const parsed = ts.parseConfigFileTextToJson(tsconfigFile, text)
  assert.equal(parsed.error, undefined, 'tsconfig.json 을 읽지 못했다.')
  const config: unknown = parsed.config
  assertObjectRecord(config)
  return config
}

function tscFileNames(tsconfig: ToolConfig): Set<string> {
  const parsed = ts.parseJsonConfigFileContent(tsconfig, ts.sys, repositoryRoot)
  assert.equal(parsed.errors.length, 0, 'tsconfig 를 해석하지 못했다.')
  return new Set(
    parsed.fileNames.map((file) => path.relative(repositoryRoot, file).split(path.sep).join('/')),
  )
}

/** 품질 제외 경로의 추적 파일은 tsc 검사 대상 밖이고, 그 밖의 코드 범위 파일은 모두 검사 대상이다. */
function tscProblems(source: TargetSource, tsconfig: ToolConfig): string[] {
  const program = tscFileNames(tsconfig)
  const vendors = qualityClassPaths(source.grants)
  const isVendor = (file: string) => vendors.some((root) => isUnder(file, root))
  const included = source.tracked.filter((file) => isVendor(file) && program.has(file))
  const missing = source.codeFiles.filter((file) => !isVendor(file) && !program.has(file))
  return [
    ...included.map((file) => `${file}: tsc 검사 대상이다.`),
    ...missing.map((file) => `${file}: tsc 검사 대상이 아니다.`),
  ]
}

function runGit(args: readonly string[]) {
  return spawnSync('git', ['-c', 'core.quotepath=false', ...args], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: GIT_TIMEOUT_MS,
  })
}

function gitlinkPaths(): Set<string> {
  const result = runGit(['ls-files', '--stage', '-z'])
  assert.equal(result.status, 0, result.stderr)
  const entries = result.stdout.split('\0').filter(Boolean)
  return new Set(
    entries
      .filter((entry) => entry.startsWith('160000 '))
      .map((entry) => entry.split('\t', 2)[1] ?? ''),
  )
}

// ── 기준 커밋 ─────────────────────────────────────────────────────────────────

/** JSON Pointer 가 가리키는 값. 중간에 객체·배열이 아니면 undefined 다. */
function pointerValue(value: unknown, pointer: string): unknown {
  const tokens = pointer
    .split('/')
    .slice(1)
    .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'))
  let node = value
  for (const token of tokens) {
    if (Array.isArray(node)) node = node[Number(token)]
    else if (isPlainObject(node)) node = node[token]
    else return undefined
  }
  return node
}

/** 기준 커밋의 설정 파일을 읽는다. knip.config.ts 는 임시 작업공간에 두고 import 한다. */
async function configAt(commit: string, file: string): Promise<unknown> {
  const shown = runGit(['show', `${commit}:${file}`])
  if (shown.status !== 0) return undefined
  if (file !== knipFile) return JSON.parse(shown.stdout)
  return inWorkspaceAsync({ [file]: shown.stdout }, async (root) => {
    const loaded: unknown = await import(pathToFileURL(path.join(root, file)).href)
    return isPlainObject(loaded) ? loaded.default : undefined
  })
}

async function evidenceProblems(grant: SuppressionGrant, commit: string): Promise<string[]> {
  if (grant.kind === 'config') {
    const value = pointerValue(await configAt(commit, grant.file), grant.setting)
    return isDeepStrictEqual(value, grant.value)
      ? []
      : [`${grant.id}: ${commit} 의 ${grant.file}${grant.setting} 이 승인 값과 다르다.`]
  }
  // 서브모듈(gitlink)의 커밋 객체는 이 저장소에 없으므로 트리 항목과 그 모드로 본다.
  const paths = grant.kind === 'pathClass' ? grant.paths : []
  const links = gitlinkPaths()
  const problems: string[] = []
  for (const root of paths) {
    const entry = runGit(['ls-tree', commit, '--', root]).stdout.trim()
    if (entry === '') problems.push(`${grant.id}: ${commit} 에 ${root} 가 없다.`)
    else if (links.has(root) && !entry.startsWith('160000 '))
      problems.push(`${grant.id}: ${commit} 의 ${root} 가 서브모듈이 아니었다.`)
  }
  return problems
}

/** 승인마다 기준 커밋이 HEAD 의 조상이고 그 커밋에 같은 예외가 있었는지 본다. */
async function baselineProblems(grants: readonly SuppressionGrant[]): Promise<string[]> {
  const problems: string[] = []
  for (const grant of grants) {
    const commit = grant.baseline?.commit
    if (commit === undefined) problems.push(`${grant.id}: 기준 커밋이 없다.`)
    else if (runGit(['merge-base', '--is-ancestor', commit, 'HEAD']).status === 0)
      problems.push(...(await evidenceProblems(grant, commit)))
    else problems.push(`${grant.id}: ${commit} 이 HEAD 의 조상이 아니다.`)
  }
  return problems
}

// ── 테스트 ─────────────────────────────────────────────────────────────────────

type ConfigWeakening = (value: RepositoryConfigs) => RepositoryConfigs

const awsRule = '@secretlint/secretlint-rule-aws'
const githubRule = '@secretlint/secretlint-rule-github'

const knipUnsupportedCases: [string, ToolConfig][] = [
  ['경로별 이슈 억제(ignoreIssues)', { ignoreIssues: { 'scripts/lib/**': ['exports', 'types'] } }],
  ['보고 종류 축소(include)', { include: ['files'] }],
  ['rules 하향', { rules: { exports: 'warn' } }],
  [
    'workspace 안 경로별 이슈 억제',
    { workspaces: { '.': { ignoreIssues: { 'scripts/lib/**': ['exports'] } } } },
  ],
  ['workspace 안 ignore', { workspaces: { '.': { ignore: ['scripts/lib/**'] } } }],
]

const secretlintUnsupportedCases: [string, ToolConfig][] = [
  ['options.allows', { options: { allows: ['/canary/'] } }],
  ['severity 하향', { severity: 'info' }],
  [
    'preset 안 규칙의 allowMessageIds',
    { rules: [{ id: awsRule, allowMessageIds: ['AWSAccessKeyID'] }] },
  ],
]

/** 첫 규칙 항목에 설정을 더한 secretlint 설정. */
function secretlintRuleWith(secretlint: ToolConfig, extra: ToolConfig): ToolConfig {
  return { ...secretlint, rules: [{ ...firstRule(secretlint), ...extra }] }
}

const withSecretlintRule =
  (extra: ToolConfig): ConfigWeakening =>
  (value) => ({ ...value, secretlint: secretlintRuleWith(value.secretlint, extra) })

const configWeakenings: [string, ConfigWeakening][] = [
  [
    'knip ignore 추가',
    (value) => ({ ...value, knip: { ...value.knip, ignore: ['scripts/lib/**'] } }),
  ],
  [
    'knip ignoreDependencies 추가',
    (value) => ({
      ...value,
      knip: {
        ...value.knip,
        ignoreDependencies: [...stringList(value.knip.ignoreDependencies), 'yaml'],
      },
    }),
  ],
  [
    'jscpd ignore 에 소유 경로 추가',
    (value) => ({
      ...value,
      jscpd: { ...value.jscpd, ignore: [...stringList(value.jscpd.ignore), 'scripts/lib/**'] },
    }),
  ],
  ['jscpd minTokens 상향', (value) => ({ ...value, jscpd: { ...value.jscpd, minTokens: 500 } })],
  ['secretlint allowMessageIds 추가', withSecretlintRule({ allowMessageIds: ['AWSAccessKeyID'] })],
  ['secretlint 규칙 끄기', withSecretlintRule({ disabled: true })],
]

describe('검사 설정 약화 승인', () => {
  let configs: RepositoryConfigs
  let grants: SuppressionGrant[]
  let source: TargetSource
  let secretlintIgnore = ''
  let knipLayout: KnipLayout
  let ownedDir = ''

  beforeAll(async () => {
    configs = await loadRepositoryConfigs()
    grants = loadGrants()
    const tracked = await listAllTracked()
    source = {
      grants,
      tracked,
      codeFiles: await selectTrackedPaths(code),
      testFiles: await selectTrackedPaths(tests),
      scriptFiles: await selectTrackedPaths(ownedScriptPatterns),
    }
    secretlintIgnore = readFileSync(path.join(repositoryRoot, secretlintIgnoreFile), 'utf8')
    ownedDir = ownedCodeDirectories(source).at(-1) ?? ''
    knipLayout = { stubs: knipEntryStubs(configs.knip, tracked), dir: ownedDir }
  }, TOOL_TIMEOUT_MS)

  describe('공용 대조', () => {
    it('승인 파일에 config·pathClass 승인이 있고 소유 코드 폴더를 찾는다', () => {
      expect(configGrantsOnly(grants).length).toBeGreaterThan(0)
      expect(pathClassGrants(grants).length).toBeGreaterThan(0)
      expect(ownedDir).not.toBe('')
    })

    it(
      '설정의 억제 값과 도구별 경로 제외가 승인과 정확히 맞는다',
      async () => {
        const observed = await observeAll(configs, secretlintIgnore, source)
        const selections = [
          ...configSelections(configs, grants),
          ...pathSelections(grants, observed),
        ]
        const result = checkSettings(selections, grants)
        expect(result.ok, JSON.stringify(result)).toBe(true)
      },
      CANARY_TIMEOUT_MS,
    )

    it('secretlint 제외는 서브모듈(gitlink)에만 승인한다', () => {
      const links = gitlinkPaths()
      const secretPaths = pathClassGrants(grants)
        .filter((grant) => grant.types.includes('secretlint'))
        .flatMap((grant) => grant.paths)

      expect(secretPaths.length).toBeGreaterThan(0)
      expect(secretPaths.filter((root) => !links.has(root))).toEqual([])
    })

    it(
      '승인의 기준 커밋은 HEAD 의 조상이고 그 커밋에 같은 예외가 있었다',
      async () => {
        expect(await baselineProblems(grants)).toEqual([])
      },
      TOOL_TIMEOUT_MS,
    )

    it(
      '이력에 없는 기준 커밋, 그 커밋과 다른 값, 그 커밋에 없던 경로는 실패한다',
      async () => {
        const config = configGrantsOnly(grants).find(hasBaseline)
        const pathClass = pathClassGrants(grants).find(hasBaseline)
        assert.ok(config !== undefined && pathClass !== undefined)
        const unknownCommit = { ...config, baseline: { commit: '0'.repeat(40) } }
        const otherValue = { ...config, value: ['knip-canary-not-at-baseline'] }
        const newPath = { ...pathClass, paths: ['knip-canary-not-at-baseline'] }

        expect(await baselineProblems([unknownCommit])).toEqual([
          expect.stringMatching(/HEAD 의 조상이 아니다/u),
        ])
        expect(await baselineProblems([otherValue])).toEqual([
          expect.stringMatching(/승인 값과 다르다/u),
        ])
        expect(await baselineProblems([newPath])).toEqual([expect.stringMatching(/가 없다/u)])
      },
      TOOL_TIMEOUT_MS,
    )

    it.each(configWeakenings)('%s 는 승인이 없어 실패한다', (_label, weaken) => {
      const approvals = configGrantsOnly(grants)
      const real = checkSettings(configSelections(configs, grants), approvals)
      const weakened = checkSettings(configSelections(weaken(configs), grants), approvals)

      expect(real.ok, JSON.stringify(real)).toBe(true)
      expect(weakened.ok).toBe(false)
    })

    it('쓰이지 않는 config 승인은 실패한다', () => {
      const cleared = { ...configs, knip: { ...configs.knip, ignoreDependencies: [] } }
      const result = checkSettings(configSelections(cleared, grants), configGrantsOnly(grants))
      expect(result.ok).toBe(false)
    })

    it('승인 없는 경로 제외와 쓰이지 않는 경로 승인은 실패한다', () => {
      const [grant] = pathClassGrants(grants)
      assert.ok(grant !== undefined)
      const approved = classSelection(grant.types, grant.class, grant.paths)
      const widened = classSelection(grant.types, grant.class, [...grant.paths, 'docs'])

      expect(checkSettings([approved], [grant]).ok).toBe(true)
      expect(checkSettings([widened], [grant]).ok).toBe(false)
      expect(checkSettings([], [grant]).ok).toBe(false)
    })

    it(
      '추적 파일 일부(확장자)만 빼는 secretlint 무시 규칙도 경로 승인 대조에서 실패한다',
      () => {
        const real = secretlintObserved(configs.secretlint, secretlintIgnore, source)
        const narrowed = secretlintObserved(
          configs.secretlint,
          `${secretlintIgnore}\n*.json\n`,
          source,
        )

        expect(toolPathCheck(grants, 'secretlint', real).ok).toBe(true)
        expect(toolPathCheck(grants, 'secretlint', narrowed).ok).toBe(false)
      },
      CANARY_TIMEOUT_MS,
    )

    it(
      '테스트 파일만 빼는 ESLint 설정도 경로 승인 대조에서 실패한다',
      async () => {
        const narrowed = new ESLint({
          cwd: repositoryRoot,
          overrideConfigFile: true,
          overrideConfig: [...eslintConfig, { ignores: ['**/__tests__/**'] }],
        })
        const real = await eslintObserved(repositoryLinter(), source)

        expect(toolPathCheck(grants, 'eslint', real).ok).toBe(true)
        expect(toolPathCheck(grants, 'eslint', await eslintObserved(narrowed, source)).ok).toBe(
          false,
        )
      },
      CANARY_TIMEOUT_MS,
    )
  })

  // temporary(condition): 공용 checkSuppressionSettings 가 secretlint 규칙 항목의 options·severity·preset 안
  // rules·규칙 묶음 식별자와 knip 의 ignoreIssues·include·exclude·rules 등을 판정하면 그 항목을 공용 대조의
  // 선택으로 옮기고 이 블록을 지운다(sas-devc #83).
  describe('공용이 판정하지 못하는 설정', () => {
    it(
      '실제 설정에는 공용이 판정하지 못하는 약화 설정이 없다',
      changeDetectorTest({
        reason:
          '필수(게이트 무력화 방지): preset 안 규칙의 allowMessageIds·options, 규칙 묶음 교체, knip 의 경로별 이슈 억제·종류 축소·rules 하향은 검출을 끈다(카나리로 확인). 공용 대조가 효과를 판정하지 못해 승인으로 둘 수 없으므로 들어가면 승인 없이 검출이 사라진다.',
      }),
      () => {
        expect(secretlintUnsupportedSettings(configs.secretlint)).toEqual([])
        expect(knipUnsupportedSettings(configs.knip)).toEqual([])
      },
    )

    it('추천 preset 을 다른 규칙으로 바꾼 secretlint 설정은 실패한다', () => {
      const swapped = { ...configs.secretlint, rules: [{ id: githubRule }] }
      expect(secretlintUnsupportedSettings(swapped)).toEqual([
        `/rules: ${recommendedPreset} 가 없다.`,
      ])
    })

    it.each(knipUnsupportedCases)('knip 에 %s 를 더한 설정은 실패한다', (_label, extra) => {
      expect(knipUnsupportedSettings({ ...configs.knip, ...extra })).toHaveLength(1)
    })

    it('효과가 없는 빈 knip 설정 값은 막지 않는다', () => {
      const empty = { ...configs.knip, ignoreIssues: {}, exclude: [], workspaces: { '.': {} } }
      expect(knipUnsupportedSettings(empty)).toEqual([])
    })

    it.each(secretlintUnsupportedCases)('%s 를 더한 규칙 항목은 실패한다', (_label, extra) => {
      const weakened = secretlintRuleWith(configs.secretlint, extra)
      expect(secretlintUnsupportedSettings(weakened)).toEqual([
        expect.stringMatching(/^\/rules\/0\/\w+: /u),
      ])
    })
  })

  describe('knip 카나리', () => {
    it('심은 이슈가 없으면 실제 설정의 knip 이 통과한다', () => {
      expect(runKnip(configs.knip, knipCleanFiles(configs.knip, knipLayout)).status).toBe(0)
    })

    it.each(knipIssueKinds)(
      '%s 를 심으면 실제 설정의 knip 이 보고하고 실패한다',
      (kind) => {
        expect(knipCatches(kind, configs.knip, knipLayout)).toBe(true)
      },
      TOOL_TIMEOUT_MS,
    )

    it.each([
      ['rules 하향', { rules: { exports: 'warn' } }],
      ['ignoreIssues', { ignoreIssues: { '**/*.ts': ['exports'] } }],
      ['exclude', { exclude: ['exports'] }],
    ])(
      '%s 로 낮춘 설정은 미사용 export 를 놓친다',
      (_label, weakening) => {
        expect(knipCatches('exports', { ...configs.knip, ...weakening }, knipLayout)).toBe(false)
      },
      TOOL_TIMEOUT_MS,
    )

    it(
      'project 에서 소유 폴더를 뺀 설정은 경로 승인 대조에서 실패한다',
      () => {
        const approvals = toolOnly(grants, 'knip')
        const narrowed = {
          ...configs.knip,
          project: [...stringList(configs.knip.project), `!${ownedDir}/**`],
        }
        const real = pathSelections(approvals, knipObserved(configs.knip, source))
        const weakened = pathSelections(approvals, knipObserved(narrowed, source))

        expect(checkSettings(real, approvals).ok).toBe(true)
        expect(checkSettings(weakened, approvals).ok).toBe(false)
      },
      TOOL_TIMEOUT_MS,
    )
  })

  describe('jscpd 카나리', () => {
    it('중복이 없으면 실제 설정의 jscpd 가 통과한다', () => {
      const run = runJscpd(configs.jscpd, {
        [`${ownedDir}/jscpdCanaryDistinct.ts`]: distinctSource(),
      })
      expect(run.status).toBe(0)
      expect(reportTotal(run.report, 'sources')).toBeGreaterThan(0)
    })

    it('소유 폴더의 새 중복을 실제 설정의 jscpd 가 새 클론으로 막는다', () => {
      expect(jscpdCatchesNewClone(configs.jscpd, ownedDir)).toBe(true)
    })

    it(
      '검사 패턴을 .ts 로 좁힌 설정은 경로 승인 대조에서 실패한다',
      () => {
        const narrowed = { ...configs.jscpd, pattern: '**/*.ts' }
        const real = jscpdObserved(configs.jscpd, source)

        expect(toolPathCheck(grants, 'jscpd', real).ok).toBe(true)
        expect(toolPathCheck(grants, 'jscpd', jscpdObserved(narrowed, source)).ok).toBe(false)
      },
      CANARY_TIMEOUT_MS,
    )

    it('분석할 파일이 없으면 실제 설정의 jscpd 가 실패한다', () => {
      expect(jscpdCatchesEmptyScope(configs.jscpd)).toBe(true)
    })

    it('기준선만 지운 설정은 jscpd 가 실행을 거부해 게이트가 멈춘다', () => {
      const files = {
        [`${ownedDir}/jscpdCanaryClone.ts`]: duplicatedBlock(0),
        [`${ownedDir}/jscpdCanaryDistinct.ts`]: distinctSource(),
      }
      expect(jscpdRefuses(configs.jscpd, files)).toBe(false)
      expect(jscpdRefuses(withoutKey(configs.jscpd, 'baseline'), files)).toBe(true)
    })

    it.each([
      ['failOnNewClones 제거', (config: ToolConfig) => withoutKey(config, 'failOnNewClones')],
      ['failOnNewClones 완화', (config: ToolConfig) => ({ ...config, failOnNewClones: 1 })],
    ])('%s 는 새 중복을 놓친다', (_label, weaken) => {
      expect(jscpdCatchesNewClone(weaken(configs.jscpd), ownedDir)).toBe(false)
    })

    it('failOnEmpty 를 뺀 설정은 빈 범위를 놓친다', () => {
      expect(jscpdCatchesEmptyScope(withoutKey(configs.jscpd, 'failOnEmpty'))).toBe(false)
    })

    it('작업공간 밖을 가리키는 기준선 경로는 아무것도 읽거나 쓰지 않고 실패한다', () => {
      const escaping = { ...configs.jscpd, baseline: '../jscpd-canary-outside.json' }
      expect(() => runJscpd(escaping, {})).toThrow(/밖을 가리키는 경로다/u)
    })

    it('작업공간 밖을 가리키는 검사 경로는 폴더를 만들기 전에 실패한다', () => {
      // 다른 실행과 겹치지 않게 이 실행만의 이름을 쓰고, 혹시 만들어지면 지운다.
      const outside = path.join(
        tmpdir(),
        `jscpd-canary-escaped-${String(process.pid)}-${randomUUID()}`,
      )
      const escaping = { ...configs.jscpd, path: [`../${path.basename(outside)}`] }
      try {
        expect(() => runJscpd(escaping, {})).toThrow(/밖을 가리키는 경로다/u)
        expect(existsSync(outside)).toBe(false)
      } finally {
        rmSync(outside, { recursive: true, force: true })
      }
    })

    it('jscpd 기준선은 승인 파일과 같은 보호 폴더에 있다', () => {
      const baseline = configs.jscpd.baseline
      assert.ok(typeof baseline === 'string', `${jscpdConfigFile} 에 baseline 이 없다.`)
      const resolved = path.posix.normalize(
        path.posix.join(path.posix.dirname(jscpdConfigFile), baseline),
      )

      expect(path.posix.dirname(resolved)).toBe(path.posix.dirname(grantsFile))
      expect(existsSync(path.join(repositoryRoot, resolved))).toBe(true)
    })
  })

  describe('secretlint 카나리', () => {
    it('실제 설정의 secretlint 가 소유 폴더의 합성 토큰을 잡는다', () => {
      expect(secretlintCatchesToken(configs.secretlint, secretlintIgnore, ownedDir)).toBe(true)
    })

    it('preset 을 뺀 설정은 합성 토큰을 놓친다', () => {
      const withoutPreset = { ...configs.secretlint, rules: [] }
      expect(secretlintCatchesToken(withoutPreset, secretlintIgnore, ownedDir)).toBe(false)
    })

    it('preset 안 GitHub 규칙의 메시지를 허용한 설정은 합성 토큰을 놓친다', () => {
      const nested = secretlintRuleWith(configs.secretlint, {
        rules: [{ id: githubRule, allowMessageIds: ['GITHUB_TOKEN'] }],
      })
      expect(secretlintCatchesToken(nested, secretlintIgnore, ownedDir)).toBe(false)
    })
  })

  describe('prettier·tsc 범위', () => {
    it('품질 제외 승인 경로를 prettier 도 빼고 소유 코드는 검사한다', async () => {
      const ignoreFile = path.join(repositoryRoot, prettierIgnoreFile)
      expect(await prettierProblems(source, ignoreFile)).toEqual([])
    })

    it('승인 경로를 지운 prettier 무시 파일은 관계 단언에서 실패한다', async () => {
      const problems = await inWorkspaceAsync({ prettierignore: '' }, (root) =>
        prettierProblems(source, path.join(root, 'prettierignore')),
      )
      expect(problems).not.toEqual([])
    })

    it('품질 제외 승인 경로를 tsc 도 빼고 소유 코드는 모두 검사한다', () => {
      expect(tscProblems(source, readTsconfig())).toEqual([])
    })

    it('exclude 를 지운 tsconfig 는 관계 단언에서 실패한다', () => {
      const weakened = withoutKey(readTsconfig(), 'exclude')
      expect(tscProblems(source, weakened)).not.toEqual([])
    })
  })
})
