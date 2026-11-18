// 품질·시크릿 검사 설정이 승인 없이 약해지지 않았는지 집행한다.
//   · 승인은 harness/enforce/settings.grants.json(공용 grants.schema.json)에 둔다. config 는 설정 값 하나,
//     pathClass 는 도구 묶음이 함께 빼는 경로 분류다. 승인과 실제가 정확히 맞아야 한다. 승인 없는 약화도,
//     쓰이지 않는 승인도 실패다.
//   · 공용 checkSuppressionSettings 가 knip·jscpd·secretlint 설정의 억제 값과 도구별 경로 제외를 승인과
//     대조한다. knip.config.ts 는 import 한 값을, .jscpd.json·.secretlintrc.json 은 파싱한 값을 넘긴다.
//   · 도구가 경로를 빼는지는 glob 을 다시 계산하지 않는다. 임시 작업공간에 실제 설정과 경로마다 카나리를
//     두고 도구가 그 카나리를 보고하는지로 정한다. ESLint 는 공용 수집기로 실제 설정에 묻는다. ESLint 는
//     소유 코드 파일마다, secretlint 는 소유 추적 파일마다 묻고, knip·jscpd 는 코드 파일(테스트 포함)이 있는
//     폴더마다 카나리를 둔다. 확장자·하위 폴더·테스트 파일만 빼는 제외도 드러나게 하기 위해서다.
//   · 승인의 기준 커밋은 HEAD 의 조상이어야 하고, 그 커밋에 같은 예외(config 는 같은 값, pathClass 는 경로)가
//     있어야 한다.
//   · 공용 검사가 표현하지 못하는 약화(knip rules·ignoreIssues·exclude·project, jscpd baseline·
//     failOnNewClones·failOnEmpty, secretlint preset 안 규칙 설정)는 같은 작업공간에서 도구가 실제로 실패하는지로 본다.
//   · prettier·tsc 는 공용 분석기 목록 밖이라, 품질 도구를 모두 빼는 승인 경로를 함께 빼는지 관계로 본다.
// 작업공간에는 .gitignore 를 두지 않는다. 추적 파일은 .gitignore 에 걸리지 않으므로 도구 설정만의 제외를 본다.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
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
  readRepositoryJson,
  repositoryLinter,
  repositoryRoot,
  selectTrackedPaths,
} from '#harness/test-utils/repositoryPolicy'
import { resolveInside, writeWorkspaceFiles } from '#harness/test-utils/workspaceFiles'
import { isPlainObject } from '#scripts/lib/schemaValidator'
import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type { WorkspaceFiles } from '#harness/test-utils/workspaceFiles'
import type {
  ConfigSettingSelection,
  PathClassSettingSelection,
  SuppressionBaseline,
  SuppressionGrant,
  SuppressionSettingSelection,
} from '@sas/eslint-plugin-common-ts/core/pure'

const grantsFile = 'harness/enforce/settings.grants.json'
const knipFile = 'knip.config.ts'
const jscpdFile = '.jscpd.json'
const secretlintFile = '.secretlintrc.json'
const secretlintIgnoreFile = '.secretlintignore'
const prettierIgnoreFile = '.prettierignore'
const tsconfigFile = 'tsconfig.json'

const TOOL_TIMEOUT_MS = 60_000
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

type Config = Record<string, unknown>
type Files = WorkspaceFiles
type PathClassGrant = Extract<SuppressionGrant, { kind: 'pathClass' }>
type BaselineGrant = Extract<SuppressionGrant, { baseline: SuppressionBaseline }>

interface RepositoryConfigs {
  knip: Config
  jscpd: Config
  secretlint: Config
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
}

// ── 저장소 입력 ────────────────────────────────────────────────────────────────

async function loadKnipConfig(): Promise<Config> {
  const loaded: unknown = await import(pathToFileURL(path.join(repositoryRoot, knipFile)).href)
  assertObjectRecord(loaded)
  const value = loaded.default
  assertObjectRecord(value)
  return value
}

async function loadRepositoryConfigs(): Promise<RepositoryConfigs> {
  const jscpd = readRepositoryJson(jscpdFile)
  const secretlint = readRepositoryJson(secretlintFile)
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

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function withoutKey(config: Config, key: string): Config {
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
const secretlintReserved: ReadonlySet<string> = new Set([secretlintFile, secretlintIgnoreFile])

/** secretlint 는 추적 파일 전체를 본다. 승인 경로 밖의 추적 파일마다 같은 자리에 카나리를 둔다. */
function ownedSecretFiles({ grants, tracked }: TargetSource): string[] {
  return tracked.filter((file) => !secretlintReserved.has(file) && outsideVendors(grants)(file))
}

function canaryName(tool: SettingTool, index: number): string {
  const extension = tool === 'secretlint' ? 'txt' : 'ts'
  return `${tool}Canary${String(index)}.${extension}`
}

/** 한 번 실행에 카나리를 모두 두는 knip·jscpd 는 코드 파일(테스트 포함)이 있는 폴더마다 하나를 둔다. */
function ownedDirectoryTargets(tool: SettingTool, source: TargetSource, offset: number): Target[] {
  const dirs = new Set(ownedScanFiles(source).map((file) => path.posix.dirname(file)))
  return [...dirs].toSorted().map((dir, index) => {
    const file = path.posix.join(dir, canaryName(tool, offset + index))
    const isPolicyExcluded =
      tool === 'jscpd' && selectPaths({ paths: [file], include: jscpdTestExclusions }).length > 0
    // 공용 검사는 경로를 상대 POSIX 패턴으로 받으므로 루트는 카나리 파일 이름으로 가리킨다.
    return {
      class: ownedClass,
      path: dir === '.' ? file : dir,
      file,
      expectedIgnored: isPolicyExcluded,
    }
  })
}

/** ESLint 는 소유 코드 파일마다 묻고 secretlint 는 소유 추적 파일마다 카나리를 둔다. */
function ownedFileTargets(files: readonly string[]): Target[] {
  return files.map((file) => ({ class: ownedClass, path: file, file, expectedIgnored: false }))
}

function targetsFor(tool: SettingTool, source: TargetSource): Target[] {
  const vendors = vendorTargets(tool, source)
  if (tool === 'eslint') return [...vendors, ...ownedFileTargets(ownedScanFiles(source))]
  if (tool === 'secretlint') return [...vendors, ...ownedFileTargets(ownedSecretFiles(source))]
  return [...vendors, ...ownedDirectoryTargets(tool, source, vendors.length)]
}

// ── 작업공간과 도구 실행 ──────────────────────────────────────────────────────

interface ToolRun {
  status: number | null
  stdout: string
  stderr: string
}

function runTool(name: string, args: readonly string[], cwd: string): ToolRun {
  const result = spawnSync(path.join(repositoryRoot, 'node_modules/.bin', name), args, {
    cwd,
    encoding: 'utf8',
    timeout: TOOL_TIMEOUT_MS,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  })
  assert.equal(result.error, undefined, `${name} 를 실행하지 못했다: ${String(result.error)}`)
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

function inWorkspace<T>(files: Files, act: (root: string) => T): T {
  const root = mkdtempSync(path.join(tmpdir(), 'wiki-settings-'))
  try {
    writeWorkspaceFiles(root, files)
    return act(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

async function inWorkspaceAsync<T>(files: Files, act: (root: string) => Promise<T>): Promise<T> {
  const root = mkdtempSync(path.join(tmpdir(), 'wiki-settings-'))
  try {
    writeWorkspaceFiles(root, files)
    return await act(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// ── knip ───────────────────────────────────────────────────────────────────────

const knipIssueKinds = [
  'files',
  'dependencies',
  'devDependencies',
  'unlisted',
  'binaries',
  'unresolved',
  'exports',
  'types',
] as const
type KnipIssueKind = (typeof knipIssueKinds)[number]

interface KnipRun {
  status: number | null
  /** 이슈 종류별로 보고된 파일. */
  reported: Map<string, Set<string>>
}

interface KnipLayout {
  /** 설정의 진입 패턴마다 그 패턴에 맞는 실제 추적 파일 자리에 둔 빈 모듈. */
  stubs: Files
  /** 진입·공유 모듈을 둘 소유 폴더. */
  dir: string
}

/** 승인된 무시 의존성은 선언해 두어 무시 목록의 미사용 힌트가 나지 않게 한다. */
function knipManifest(config: Config, extra: Config = {}): string {
  const ignored = Object.fromEntries(
    stringList(config.ignoreDependencies).map((name) => [name, '1.0.0']),
  )
  const added = isPlainObject(extra.devDependencies) ? extra.devDependencies : {}
  const manifest = {
    name: 'knip-canary',
    private: true,
    type: 'module',
    ...extra,
    devDependencies: { ...ignored, ...added },
  }
  return `${JSON.stringify(manifest)}\n`
}

function knipReported(stdout: string): Map<string, Set<string>> {
  const parsed: unknown = JSON.parse(stdout)
  assertObjectRecord(parsed)
  assert.ok(Array.isArray(parsed.issues), 'knip JSON 출력에 issues 가 없다.')
  const reported = new Map<string, Set<string>>()
  for (const issue of parsed.issues) {
    assertObjectRecord(issue)
    for (const [kind, entries] of Object.entries(issue)) {
      if (!Array.isArray(entries) || entries.length === 0) continue
      const files = reported.get(kind) ?? new Set<string>()
      files.add(textOf(issue.file))
      reported.set(kind, files)
    }
  }
  return reported
}

function runKnip(config: Config, files: Files): KnipRun {
  const workspace = { 'knip.json': `${JSON.stringify(config)}\n`, ...files }
  return inWorkspace(workspace, (root) => {
    const run = runTool('knip', ['--reporter', 'json', '--no-progress'], root)
    assert.ok(
      run.status === 0 || run.status === 1,
      `knip 실행 오류(${String(run.status)}): ${run.stderr}`,
    )
    return { status: run.status, reported: knipReported(run.stdout) }
  })
}

function knipIgnored(config: Config, targets: readonly Target[]): Observed[] {
  const probes = targets.map(({ file }) => file)
  const files = Object.fromEntries(probes.map((file) => [file, "import 'knip-canary-unlisted'\n"]))
  const { reported } = runKnip(config, { ...files, 'package.json': knipManifest(config) })
  const seen = new Set(reported.values().flatMap((set) => set.values()))
  return targets.map((target, index) => ({ target, ignored: !seen.has(probes[index] ?? '') }))
}

function knipEntryStubs(config: Config, tracked: readonly string[]): Record<string, string> {
  const stubs = stringList(config.entry).flatMap((pattern) => {
    const [first] = selectPaths({ paths: [...tracked], include: [pattern] })
    return first === undefined ? [] : [[first, 'export {}\n'] as const]
  })
  return Object.fromEntries(stubs)
}

function knipCleanFiles(config: Config, layout: KnipLayout): Record<string, string> {
  const base = `${layout.dir}/knipCanary`
  return {
    ...layout.stubs,
    'package.json': knipManifest(config, { main: `${base}/main.ts` }),
    [`${base}/main.ts`]: "import { used } from './shared.ts'\n\nconsole.log(used)\n",
    [`${base}/shared.ts`]: 'export const used = 1\n',
  }
}

function knipIssueFiles(
  kind: KnipIssueKind,
  config: Config,
  layout: KnipLayout,
): Record<string, string> {
  const clean = knipCleanFiles(config, layout)
  const base = `${layout.dir}/knipCanary`
  const main = clean[`${base}/main.ts`] ?? ''
  const shared = clean[`${base}/shared.ts`] ?? ''
  const manifest = (extra: Config) => knipManifest(config, { main: `${base}/main.ts`, ...extra })
  const variants: Record<KnipIssueKind, Record<string, string>> = {
    files: { [`${base}/orphan.ts`]: 'export const orphan = 1\n' },
    dependencies: { 'package.json': manifest({ dependencies: { 'knip-canary-unused': '1.0.0' } }) },
    devDependencies: {
      'package.json': manifest({ devDependencies: { 'knip-canary-unused': '1.0.0' } }),
    },
    unlisted: { [`${base}/main.ts`]: `import 'knip-canary-unlisted'\n${main}` },
    binaries: { 'package.json': manifest({ scripts: { canary: 'knip-canary-missing-binary' } }) },
    unresolved: { [`${base}/main.ts`]: `import './missing.ts'\n${main}` },
    exports: { [`${base}/shared.ts`]: `${shared}export const unusedValue = 2\n` },
    types: { [`${base}/shared.ts`]: `${shared}export type UnusedType = number\n` },
  }
  return { ...clean, ...variants[kind] }
}

/** 한 종류만 심은 작업공간에서 knip 이 그 종류를 보고하고 실패로 끝나는가. */
function knipCatches(kind: KnipIssueKind, config: Config, layout: KnipLayout): boolean {
  const run = runKnip(config, knipIssueFiles(kind, config, layout))
  return run.status === 1 && (run.reported.get(kind)?.size ?? 0) > 0
}

// ── jscpd ──────────────────────────────────────────────────────────────────────

interface JscpdRun {
  status: number | null
  report: Config
}

/** 한 파일 안에서 같은 블록을 두 번 되풀이한다. 이름에 번호가 있어 파일끼리는 겹치지 않는다. */
function duplicatedBlock(index: number): string {
  const lines = Array.from(
    { length: 10 },
    (_, line) =>
      `const canary${String(index)}Value${String(line)} = (a: number, b: number): number => a * ${String(line)} + b`,
  )
  const block = lines.join('\n')
  return `${block}\n${block}\n`
}

function distinctSource(): string {
  const lines = Array.from(
    { length: 12 },
    (_, line) =>
      `export const distinct${String(line)} = '${'x'.repeat(line + 1)}'.length * ${String(line)}`,
  )
  return `${lines.join('\n')}\n`
}

/** 기준선 파일을 작업공간의 같은 자리로 옮긴다. 저장소·작업공간 밖을 가리키면 읽기 전에 던진다. */
function jscpdBaselineFiles(config: Config): Record<string, string> {
  const baseline = config.baseline
  if (typeof baseline !== 'string') return {}
  const relative = path.posix.normalize(path.posix.join(path.posix.dirname(jscpdFile), baseline))
  const source = resolveInside(repositoryRoot, relative)
  return existsSync(source) ? { [relative]: readFileSync(source, 'utf8') } : {}
}

function jscpdWorkspace<T>(
  config: Config,
  files: Files,
  act: (run: ToolRun, output: string) => T,
): T {
  const workspace = {
    [jscpdFile]: `${JSON.stringify(config)}\n`,
    ...jscpdBaselineFiles(config),
    ...files,
  }
  return inWorkspace(workspace, (root) => {
    for (const dir of stringList(config.path)) mkdirSync(path.join(root, dir), { recursive: true })
    const output = path.join(root, 'jscpd-canary-report')
    const args = ['--config', jscpdFile, '--reporters', 'json', '--output', output]
    return act(runTool('jscpd', args, root), output)
  })
}

const jscpdReportFile = (output: string) => path.join(output, 'jscpd-report.json')

/**
 * 설정이 jscpd 실행을 거부하는가. jscpd 는 설정 오류도 검출과 같은 종료 코드 1 로 끝내므로 실패하면서
 * 보고서를 쓰지 않았는지로 구분한다.
 */
function jscpdRefuses(config: Config, files: Files): boolean {
  return jscpdWorkspace(
    config,
    files,
    (run, output) => run.status !== 0 && !existsSync(jscpdReportFile(output)),
  )
}

function runJscpd(config: Config, files: Files): JscpdRun {
  return jscpdWorkspace(config, files, (run, output) => {
    // 실행 오류·보고서 부재를 「검출하지 못함」으로 세지 않는다. 약화 사례도 정상 분석을 마쳐야 한다.
    // 설정 오류도 종료 코드 1 이므로 보고서가 있어야 분석을 마친 것이다.
    assert.ok(
      run.status === 0 || run.status === 1,
      `jscpd 실행 오류(${String(run.status)}): ${run.stderr}`,
    )
    const reportFile = jscpdReportFile(output)
    assert.ok(existsSync(reportFile), `jscpd 가 보고서를 쓰지 않았다: ${run.stderr}`)
    const report: unknown = JSON.parse(readFileSync(reportFile, 'utf8'))
    assertObjectRecord(report)
    return { status: run.status, report }
  })
}

function reportTotal(report: Config, key: string): number | undefined {
  const statistics = report.statistics
  const total = isPlainObject(statistics) ? statistics.total : undefined
  const value = isPlainObject(total) ? total[key] : undefined
  return typeof value === 'number' ? value : undefined
}

function cloneFileNames(report: Config): Set<string> {
  const duplicates = report.duplicates
  const clones: unknown[] = Array.isArray(duplicates) ? duplicates : []
  const names = clones.flatMap((clone) =>
    isPlainObject(clone)
      ? [clone.firstFile, clone.secondFile].map((side) =>
          isPlainObject(side) ? textOf(side.name) : '',
        )
      : [],
  )
  return new Set(names.map((name) => path.posix.basename(name)))
}

function jscpdIgnored(config: Config, targets: readonly Target[]): Observed[] {
  const probes = targets.map(({ file }) => file)
  const files = Object.fromEntries(probes.map((file, index) => [file, duplicatedBlock(index)]))
  const run = runJscpd(config, files)
  const scanned = cloneFileNames(run.report)
  return targets.map((target, index) => ({
    target,
    ignored: !scanned.has(path.posix.basename(probes[index] ?? '')),
  }))
}

/** 소유 폴더에 새 중복 하나를 두면 jscpd 가 새 클론으로 세고 실패하는가. */
function jscpdCatchesNewClone(config: Config, dir: string): boolean {
  const run = runJscpd(config, {
    [`${dir}/jscpdCanaryClone.ts`]: duplicatedBlock(0),
    [`${dir}/jscpdCanaryDistinct.ts`]: distinctSource(),
  })
  return run.status === 1 && (reportTotal(run.report, 'newClones') ?? 0) > 0
}

/** 분석할 파일이 없으면 jscpd 가 보고서를 쓰고 실패하는가. */
function jscpdCatchesEmptyScope(config: Config): boolean {
  const run = runJscpd(config, {})
  return run.status === 1 && reportTotal(run.report, 'sources') === 0
}

// ── secretlint ─────────────────────────────────────────────────────────────────

/** 저장소에 비밀 모양 문자열을 남기지 않도록 실행할 때 조립한다. */
function syntheticToken(): string {
  return `${['gh', 'p_'].join('')}0123456789abcdefghijklmnopqrstuvwxyz`
}

function hasMessages(entry: Config): boolean {
  return Array.isArray(entry.messages) && entry.messages.length > 0
}

function secretlintReported(root: string, stdout: string): Set<string> {
  const parsed: unknown = JSON.parse(stdout)
  assert.ok(Array.isArray(parsed), 'secretlint JSON 출력이 배열이 아니다.')
  const entries: unknown[] = parsed
  const files = entries
    .filter((entry): entry is Config => isPlainObject(entry) && hasMessages(entry))
    .map((entry) => path.relative(root, textOf(entry.filePath)).split(path.sep).join('/'))
  return new Set(files)
}

function runSecretlint(rc: Config, ignoreText: string, files: Files) {
  const workspace = {
    [secretlintFile]: `${JSON.stringify(rc)}\n`,
    [secretlintIgnoreFile]: ignoreText,
    ...files,
  }
  return inWorkspace(workspace, (root) => {
    // preset 규칙 패키지를 설정 파일 위치에서 찾으므로 저장소의 의존성을 잇는다.
    symlinkSync(path.join(repositoryRoot, 'node_modules'), path.join(root, 'node_modules'), 'dir')
    const run = runTool('secretlint', ['--format', 'json', '--maskSecrets', '**/*'], root)
    assert.ok(run.status === 0 || run.status === 1, `secretlint 실행 오류(${String(run.status)})`)
    return { status: run.status, reported: secretlintReported(root, run.stdout) }
  })
}

function secretlintIgnored(rc: Config, ignoreText: string, targets: readonly Target[]): Observed[] {
  const probes = targets.map(({ file }) => file)
  const files = Object.fromEntries(probes.map((file) => [file, `canary=${syntheticToken()}\n`]))
  const { reported } = runSecretlint(rc, ignoreText, files)
  return targets.map((target, index) => ({ target, ignored: !reported.has(probes[index] ?? '') }))
}

function secretlintCatchesToken(rc: Config, ignoreText: string, dir: string): boolean {
  const file = path.posix.join(dir, 'secretlintCanaryToken.txt')
  const run = runSecretlint(rc, ignoreText, { [file]: `canary=${syntheticToken()}\n` })
  return run.status === 1 && run.reported.has(file)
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

function knipSelections(knip: Config): ConfigSettingSelection[] {
  return ['ignoreDependencies', 'ignoreExportsUsedInFile', 'ignore', 'ignoreFiles'].map((key) =>
    configSelection('knip', knipFile, `/${key}`, knip[key] ?? [], []),
  )
}

/** /ignore 는 정책 범위(테스트·선언 파일과 jscpd 를 빼는 승인 경로) 안의 항목만 기대값으로 둔다. */
function jscpdSelections(jscpd: Config, grants: readonly SuppressionGrant[]) {
  const vendor = pathClassGrants(grants)
    .filter((grant) => grant.types.includes('jscpd'))
    .flatMap((grant) => grant.paths.map((root) => `${root}/**`))
  const allowed = new Set([...jscpdTestExclusions, ...vendor])
  const ignore = jscpd.ignore ?? []
  const minimums = Object.entries(jscpdDefaultMinimums).map(([key, value]) =>
    configSelection('jscpd', jscpdFile, `/${key}`, jscpd[key] ?? value, value),
  )
  return [
    configSelection(
      'jscpd',
      jscpdFile,
      '/ignore',
      ignore,
      stringList(ignore).filter((item) => allowed.has(item)),
    ),
    configSelection('jscpd', jscpdFile, '/ignorePattern', jscpd.ignorePattern ?? [], []),
    ...minimums,
  ]
}

function secretlintSelections(secretlint: Config): ConfigSettingSelection[] {
  const rules: unknown[] = Array.isArray(secretlint.rules) ? secretlint.rules : []
  const ruleSelections = rules.flatMap((rule, index) => {
    const value = isPlainObject(rule) ? rule : {}
    const at = `/rules/${String(index)}`
    const select = (key: string, fallback: unknown) =>
      configSelection(
        'secretlint',
        secretlintFile,
        `${at}/${key}`,
        value[key] ?? fallback,
        fallback,
      )
    return [select('allows', []), select('allowMessageIds', []), select('disabled', false)]
  })
  return [
    configSelection('secretlint', secretlintFile, '/ignore', secretlint.ignore ?? [], []),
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

/** 공용 대조가 판정하지 못하는 secretlint 규칙 설정. */
function secretlintUnsupportedSettings(secretlint: Config): string[] {
  const rules: unknown[] = Array.isArray(secretlint.rules) ? secretlint.rules : []
  return rules.flatMap((rule, index) =>
    (isPlainObject(rule) ? Object.keys(rule) : [])
      .filter((key) => !secretlintCommonRuleKeys.has(key))
      .map(
        (key) =>
          `/rules/${String(index)}/${key}: 공용 대조가 효과를 판정하지 못하는 규칙 설정이다.`,
      ),
  )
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

function knipObserved(config: Config, source: TargetSource): ObservedByTool {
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

function secretlintObserved(rc: Config, ignoreText: string, source: TargetSource): ObservedByTool {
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

function firstRule(secretlint: Config): Config {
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
 * 내용을 읽지 않도록 첫 추적 파일의 폴더에 둔 가상 파일 이름으로 묻는다.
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
    const info = await getFileInfo(path.join(repositoryRoot, file), { ignorePath: ignoreFile })
    if (info.ignored !== ignored) problems.push(`${file}: prettier ignored=${String(info.ignored)}`)
  }
  return problems
}

function readTsconfig(): Config {
  const text = readFileSync(path.join(repositoryRoot, tsconfigFile), 'utf8')
  const parsed = ts.parseConfigFileTextToJson(tsconfigFile, text)
  assert.equal(parsed.error, undefined, 'tsconfig.json 을 읽지 못했다.')
  const config: unknown = parsed.config
  assertObjectRecord(config)
  return config
}

function tscFileNames(tsconfig: Config): Set<string> {
  const parsed = ts.parseJsonConfigFileContent(tsconfig, ts.sys, repositoryRoot)
  assert.equal(parsed.errors.length, 0, 'tsconfig 를 해석하지 못했다.')
  return new Set(
    parsed.fileNames.map((file) => path.relative(repositoryRoot, file).split(path.sep).join('/')),
  )
}

/** 품질 제외 경로의 추적 파일은 tsc 검사 대상 밖이고, 그 밖의 코드 범위 파일은 모두 검사 대상이다. */
function tscProblems(source: TargetSource, tsconfig: Config): string[] {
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
  // 서브모듈(gitlink)의 커밋 객체는 이 저장소에 없으므로 트리 항목이 있는지로 본다.
  const paths = grant.kind === 'pathClass' ? grant.paths : []
  return paths
    .filter((root) => runGit(['ls-tree', commit, '--', root]).stdout.trim() === '')
    .map((root) => `${grant.id}: ${commit} 에 ${root} 가 없다.`)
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

const secretlintUnsupportedCases: [string, Config][] = [
  ['options.allows', { options: { allows: ['/canary/'] } }],
  ['severity 하향', { severity: 'info' }],
  [
    'preset 안 규칙의 allowMessageIds',
    { rules: [{ id: awsRule, allowMessageIds: ['AWSAccessKeyID'] }] },
  ],
]

/** 첫 규칙 항목에 설정을 더한 secretlint 설정. */
function secretlintRuleWith(secretlint: Config, extra: Config): Config {
  return { ...secretlint, rules: [{ ...firstRule(secretlint), ...extra }] }
}

const withSecretlintRule =
  (extra: Config): ConfigWeakening =>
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

  // temporary(condition): 공용 checkSuppressionSettings 가 secretlint 규칙 항목의 options·severity 와 preset 안
  // rules 를 판정하면 그 항목을 공용 대조의 선택으로 옮기고 이 블록을 지운다.
  describe('공용이 판정하지 못하는 secretlint 규칙 설정', () => {
    it(
      '실제 설정에는 공용이 판정하지 못하는 규칙 설정이 없다',
      changeDetectorTest({
        reason:
          '필수(게이트 무력화 방지): preset 안 규칙의 allowMessageIds·options 는 그 규칙의 검출을 끈다(카나리로 확인). 공용 대조가 효과를 판정하지 못해 승인으로 둘 수 없으므로 들어가면 승인 없이 검출이 사라진다.',
      }),
      () => {
        expect(secretlintUnsupportedSettings(configs.secretlint)).toEqual([])
      },
    )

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
      ['failOnNewClones 제거', (config: Config) => withoutKey(config, 'failOnNewClones')],
      ['failOnNewClones 완화', (config: Config) => ({ ...config, failOnNewClones: 1 })],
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

    it('jscpd 기준선은 승인 파일과 같은 보호 폴더에 있다', () => {
      const baseline = configs.jscpd.baseline
      assert.ok(typeof baseline === 'string', `${jscpdFile} 에 baseline 이 없다.`)
      const resolved = path.posix.normalize(
        path.posix.join(path.posix.dirname(jscpdFile), baseline),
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
