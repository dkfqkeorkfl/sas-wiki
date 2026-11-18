// jscpd 를 주어진 설정으로 임시 작업공간에서 돌려, 심은 중복을 클론으로 보고하는지 관측한다. 설정이
// 가리키는 기준선 파일은 저장소의 같은 자리에서 옮겨 온다.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { isPlainObject } from '#scripts/lib/schemaValidator'
import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import { repositoryRoot } from './repositoryPolicy.ts'
import { inWorkspace, runTool, stringList, textOf } from './toolWorkspace.ts'
import { resolveInside } from './workspaceFiles.ts'

import type { ToolConfig, ToolRun } from './toolWorkspace.ts'
import type { WorkspaceFiles } from './workspaceFiles.ts'

export const jscpdConfigFile = '.jscpd.json'

interface JscpdRun {
  status: number | null
  report: ToolConfig
  /** 실행한 작업공간. 보고서의 파일 이름을 작업공간 기준 경로로 맞출 때 쓴다(실행 뒤 지워진다). */
  root: string
}

/**
 * 한 파일 안에서 같은 블록을 두 번 되풀이한다. 이름에 번호가 있어 파일끼리는 겹치지 않는다. TypeScript 와
 * JavaScript 파일 어느 쪽에 두어도 같은 문법이다.
 */
export function duplicatedBlock(index: number): string {
  const lines = Array.from(
    { length: 10 },
    (_, line) =>
      `const canary${String(index)}Value${String(line)} = (a, b) => a * ${String(line)} + b + ${String(index)}`,
  )
  const block = lines.join('\n')
  return `${block}\n${block}\n`
}

export function distinctSource(): string {
  const lines = Array.from(
    { length: 12 },
    (_, line) =>
      `export const distinct${String(line)} = '${'x'.repeat(line + 1)}'.length * ${String(line)}`,
  )
  return `${lines.join('\n')}\n`
}

/** 기준선 파일을 작업공간의 같은 자리로 옮긴다. 저장소·작업공간 밖을 가리키면 읽기 전에 던진다. */
function jscpdBaselineFiles(config: ToolConfig): Record<string, string> {
  const baseline = config.baseline
  if (typeof baseline !== 'string') return {}
  const relative = path.posix.normalize(
    path.posix.join(path.posix.dirname(jscpdConfigFile), baseline),
  )
  const source = resolveInside(repositoryRoot, relative)
  return existsSync(source) ? { [relative]: readFileSync(source, 'utf8') } : {}
}

function jscpdWorkspace<T>(
  config: ToolConfig,
  files: WorkspaceFiles,
  act: (run: ToolRun, output: string) => T,
): T {
  const workspace = {
    [jscpdConfigFile]: `${JSON.stringify(config)}\n`,
    ...jscpdBaselineFiles(config),
    ...files,
  }
  return inWorkspace(workspace, (root) => {
    // 설정의 검사 경로도 작업공간 밖을 가리키면 만들기 전에 던진다.
    for (const dir of stringList(config.path)) {
      if (path.posix.normalize(dir) !== '.')
        mkdirSync(resolveInside(root, dir), { recursive: true })
    }
    const output = path.join(root, 'jscpd-canary-report')
    // 보고서의 파일 이름은 기본으로 검사 경로(path) 기준이라 경로마다 겹칠 수 있다. 절대 경로로 받는다.
    const args = [
      '--config',
      jscpdConfigFile,
      '--reporters',
      'json',
      '--output',
      output,
      '--absolute',
    ]
    return act(runTool('jscpd', args, root), output)
  })
}

const jscpdReportFile = (output: string) => path.join(output, 'jscpd-report.json')

/**
 * 설정이 jscpd 실행을 거부하는가. jscpd 는 설정 오류도 검출과 같은 종료 코드 1 로 끝내므로 실패하면서
 * 보고서를 쓰지 않았는지로 구분한다.
 */
export function jscpdRefuses(config: ToolConfig, files: WorkspaceFiles): boolean {
  return jscpdWorkspace(
    config,
    files,
    (run, output) => run.status !== 0 && !existsSync(jscpdReportFile(output)),
  )
}

export function runJscpd(config: ToolConfig, files: WorkspaceFiles): JscpdRun {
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
    return { status: run.status, report, root: path.dirname(output) }
  })
}

export function reportTotal(report: ToolConfig, key: string): number | undefined {
  const statistics = report.statistics
  const total = isPlainObject(statistics) ? statistics.total : undefined
  const value = isPlainObject(total) ? total[key] : undefined
  return typeof value === 'number' ? value : undefined
}

/** 클론으로 보고된 파일의 작업공간 기준 POSIX 경로. */
function cloneFiles(report: ToolConfig, root: string): Set<string> {
  const duplicates = report.duplicates
  const clones: unknown[] = Array.isArray(duplicates) ? duplicates : []
  const names = clones.flatMap((clone) =>
    isPlainObject(clone)
      ? [clone.firstFile, clone.secondFile].map((side) =>
          isPlainObject(side) ? textOf(side.name) : '',
        )
      : [],
  )
  const relative = (name: string) =>
    (path.isAbsolute(name) ? path.relative(root, name) : name).split(path.sep).join('/')
  return new Set(names.map((name) => path.posix.normalize(relative(name))))
}

/** 파일마다 서로 다른 중복 블록을 심고, jscpd 가 클론으로 보고한 파일을 돌려준다. */
export function jscpdClonedFiles(config: ToolConfig, files: readonly string[]): Set<string> {
  const planted = Object.fromEntries(files.map((file, index) => [file, duplicatedBlock(index)]))
  const { report, root } = runJscpd(config, planted)
  const cloned = cloneFiles(report, root)
  return new Set(files.filter((file) => cloned.has(file)))
}

/** 소유 폴더에 새 중복 하나를 두면 jscpd 가 새 클론으로 세고 실패하는가. */
export function jscpdCatchesNewClone(config: ToolConfig, dir: string): boolean {
  const run = runJscpd(config, {
    [`${dir}/jscpdCanaryClone.ts`]: duplicatedBlock(0),
    [`${dir}/jscpdCanaryDistinct.ts`]: distinctSource(),
  })
  return run.status === 1 && (reportTotal(run.report, 'newClones') ?? 0) > 0
}

/** 분석할 파일이 없으면 jscpd 가 보고서를 쓰고 실패하는가. */
export function jscpdCatchesEmptyScope(config: ToolConfig): boolean {
  const run = runJscpd(config, {})
  return run.status === 1 && reportTotal(run.report, 'sources') === 0
}
