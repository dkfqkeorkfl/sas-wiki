// knip 을 주어진 설정으로 임시 작업공간에서 돌려, 심은 카나리를 보고하는지 관측한다. 설정은
// knip.json 으로, 의존성은 package.json 으로 둔다.
import assert from 'node:assert/strict'
import { selectPaths } from '@sas/eslint-plugin-common-ts/core/pure'

import { isPlainObject } from '#scripts/lib/schemaValidator'
import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import { inWorkspace, runTool, stringList, textOf } from './toolWorkspace.ts'

import type { ToolConfig } from './toolWorkspace.ts'
import type { WorkspaceFiles } from './workspaceFiles.ts'

export const knipIssueKinds = [
  'files',
  'dependencies',
  'devDependencies',
  'unlisted',
  'binaries',
  'unresolved',
  'exports',
  'types',
] as const
export type KnipIssueKind = (typeof knipIssueKinds)[number]

interface KnipRun {
  status: number | null
  /** 이슈 종류별로 보고된 파일. */
  reported: Map<string, Set<string>>
}

export interface KnipLayout {
  /** 설정의 진입 패턴마다 그 패턴에 맞는 실제 추적 파일 자리에 둔 빈 모듈. */
  stubs: WorkspaceFiles
  /** 진입·공유 모듈을 둘 소유 폴더. */
  dir: string
}

/** 승인된 무시 의존성은 선언해 두어 무시 목록의 미사용 힌트가 나지 않게 한다. */
function knipManifest(config: ToolConfig, extra: ToolConfig = {}): string {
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

export function runKnip(config: ToolConfig, files: WorkspaceFiles): KnipRun {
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

/** 파일마다 미선언 의존성 import 를 심고, knip 이 어떤 종류로든 보고한 파일을 돌려준다. */
export function knipReportedFiles(config: ToolConfig, files: readonly string[]): Set<string> {
  const planted = Object.fromEntries(files.map((file) => [file, "import 'knip-canary-unlisted'\n"]))
  const { reported } = runKnip(config, { ...planted, 'package.json': knipManifest(config) })
  return new Set(reported.values().flatMap((set) => set.values()))
}

export function knipEntryStubs(config: ToolConfig, tracked: readonly string[]): WorkspaceFiles {
  const stubs = stringList(config.entry).flatMap((pattern) => {
    const [first] = selectPaths({ paths: [...tracked], include: [pattern] })
    return first === undefined ? [] : [[first, 'export {}\n'] as const]
  })
  return Object.fromEntries(stubs)
}

export function knipCleanFiles(config: ToolConfig, layout: KnipLayout): Record<string, string> {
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
  config: ToolConfig,
  layout: KnipLayout,
): Record<string, string> {
  const clean = knipCleanFiles(config, layout)
  const base = `${layout.dir}/knipCanary`
  const main = clean[`${base}/main.ts`] ?? ''
  const shared = clean[`${base}/shared.ts`] ?? ''
  const manifest = (extra: ToolConfig) =>
    knipManifest(config, { main: `${base}/main.ts`, ...extra })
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
export function knipCatches(kind: KnipIssueKind, config: ToolConfig, layout: KnipLayout): boolean {
  const run = runKnip(config, knipIssueFiles(kind, config, layout))
  return run.status === 1 && (run.reported.get(kind)?.size ?? 0) > 0
}
