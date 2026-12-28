// 게이트 스크립트가 실제 도구를 어떤 인자로 돌리는지, 훅·CI 가 그 스크립트를 어떻게 부르는지
// 집행한다. 스크립트 텍스트의 공통 규칙(필수 스크립트 모양·금지 옵션·`|| true`)은 textRequirements 가드가
// 공용 정책으로 본다. 이 가드는 공용 정책이 보지 않는 이 저장소의 계약만 맡는다.
//   · 스크립트 정의: 별칭(`typecheck → typecheck:node`, `jscpd → dup:report`)이 그 스크립트만 부르는지,
//     테스트·뮤테이션 스크립트가 사본 실행기(`common-ts replica sync --run …`) 안에서 `run` 하위 명령으로 도는지,
//     뮤테이션이 Stryker 성공 뒤에만 하한 검사를 하는지, 검사 전에 성공으로 끝내거나 실패를 바꾸는 셸
//     문법·단계가 없는지 본다. 도구별로는 tsc 자신의 파서로 읽은 옵션(철자 변형·잘못된 인자·watch),
//     ESLint 설정 교체·수정 모드·CLI 규칙 덮어쓰기·스테이징 자체 대상, Secretlint 비밀값 가리기의 명시,
//     커버리지 게이트가 고른 설정의 계측을 본다.
//   · 동작: 사본 실행기가 실제 스크립트의 도구 인자와 실패를 그대로 전하는지, 뮤테이션 하한 검사가 Stryker
//     성공 뒤에 보고서를 판정하는지, 실제 ESLint 인자가 경고와 순환 import 에서 실패하는지, 실제 tsc 인자가
//     파일을 쓰지 않고 암묵적 any 를 거부하는지 작은 임시 프로젝트에서 실행해 본다.
//   · 호출 지점: 훅·CI 의 `run` 이 게이트를 `pnpm run <스크립트>` 그대로 부르는지, 뒤의 셸
//     구분자와 감싼 블록이 실패를 전하는지, 분석기를 스크립트 없이 직접 부르지 않는지 본다. 훅을 실제로
//     돌려 보는 검사는 gitHooks 계약 테스트와 prePushHook 통합 테스트가 맡는다.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import ts from 'typescript'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import {
  readRepositoryJson,
  repositoryRoot,
  tsconfigFile,
} from '#harness/test-utils/repositoryPolicy'
import { commandStages, scriptToolStages, type ScriptStage } from '#harness/test-utils/vitestProbe'
import { assertObjectArray, assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

type ScriptTable = Readonly<Record<string, string>>

function repositoryScripts(): ScriptTable {
  const manifest = readRepositoryJson('package.json')
  assertObjectRecord(manifest)
  assertObjectRecord(manifest.scripts)
  return Object.fromEntries(
    Object.entries(manifest.scripts).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  )
}

const scripts = repositoryScripts()

// ── 스크립트 해석 ────────────────────────────────────────────────────────────

type Stage = ScriptStage

type Parsed = { ok: true; stages: Stage[] } | { ok: false; problem: string }

/** 셸과 사본 실행기 문법을 검증하고 실제 도구 단계를 읽는다. */
function parseScript(text: string): Parsed {
  try {
    return { ok: true, stages: commandStages(text) }
  } catch (error) {
    return { ok: false, problem: String(error) }
  }
}

/** 스크립트 하나가 도구에 넘기는 인자. 단계 하나에서 그 도구를 실행해야 한다. */
function toolArguments(name: string, tool: string): string[] {
  const text = scripts[name]
  assert.ok(text !== undefined, `package.json 에 ${name} 스크립트가 없다.`)
  const parsed = definitionStages(scripts, name)
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.problem)
  const runs = parsed.stages.filter(({ words }) => words[0] === tool)
  assert.ok(runs.length > 0, `${name} 는 ${tool} 를 실행해야 한다.`)
  return runs[0]?.words.slice(1) ?? []
}

// ── 도구별 인자 규칙 ─────────────────────────────────────────────────────────

const optionName = (token: string) => token.split('=', 1)[0] ?? token

const forbidden = (argv: readonly string[], names: readonly string[], why: string) =>
  argv.filter((token) => names.includes(optionName(token))).map((token) => `${token}: ${why}`)

/** 값을 받는 ESLint 옵션. 위치 인자(검사 대상)를 가려내려고 옵션 뒤 값을 건너뛴다. */
const eslintValueOptions = new Set([
  '-c',
  '--config',
  '--ext',
  '--global',
  '--parser',
  '--parser-options',
  '--plugin',
  '--rule',
  '--rulesdir',
  '--ignore-pattern',
  '--stdin-filename',
  '--max-warnings',
  '-o',
  '--output-file',
  '-f',
  '--format',
  '--fix-type',
  '--cache-location',
  '--cache-strategy',
  '--report-unused-disable-directives-severity',
  '--report-unused-inline-configs',
  '--suppressions-location',
  '--suppress-rule',
  '--flag',
  '--concurrency',
])

function positionals(argv: readonly string[]): string[] {
  const targets: string[] = []
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index] ?? ''
    if (token === '--') return [...targets, ...argv.slice(index + 1)]
    if (!token.startsWith('-')) targets.push(token)
    else if (!token.includes('=') && eslintValueOptions.has(token)) index++
  }
  return targets
}

/** `--rule 값`·`--rule=값` 의 값. */
function ruleValues(argv: readonly string[]): string[] {
  const values: string[] = []
  for (const [index, token] of argv.entries()) {
    if (token === '--rule') values.push(argv[index + 1] ?? '')
    else if (token.startsWith('--rule=')) values.push(token.slice('--rule='.length))
  }
  return values
}

// ESLint 게이트는 모두 저장소의 루트 설정 파일을 찾아 쓴다. 커밋 단계도 push·CI 와 같은 설정이다.
// `--inspect-config`·`--stdin` 은 파일을 검사하지 않고 끝난다(나머지 조기 종료 옵션은 공용 정책이 본다).
const eslintOverrides = (argv: readonly string[]) => [
  ...forbidden(argv, ['-c', '--config'], '저장소 ESLint 설정을 다른 설정으로 바꾼다.'),
  ...forbidden(argv, ['--inspect-config', '--stdin'], '파일을 검사하지 않고 끝나는 옵션이다.'),
]

// `--fix-dry-run`·`--fix-type` 은 고칠 수 있는 문제를 고친 것으로 치고 보고하지 않는다. 검사 게이트가
// 고친 결과는 커밋되지 않으므로 커밋된 코드의 위반이 통과한다(`--fix` 자체는 공용 정책이 본다).
const eslintCheckOnly = (argv: readonly string[]) =>
  forbidden(argv, ['--fix-dry-run', '--fix-type'], '검사 게이트가 수정 모드로 돌아 위반을 숨긴다.')

/** CLI 로 덮어쓸 수 있는 규칙. 순환 import 검사는 비용이 커서 설정에서 끄고 엄격 게이트에서만 켠다. */
const allowedRuleOverrides: Readonly<Record<string, readonly string[]>> = {
  'lint:strict': ['import-x/no-cycle:error'],
}

const ruleOverrides = (name: string, argv: readonly string[]) =>
  ruleValues(argv)
    .filter((value) => !(allowedRuleOverrides[name] ?? []).includes(value))
    .map((value) => `--rule ${value}: CLI 규칙이 저장소 설정의 규칙을 덮어쓴다.`)

const repositoryTarget = (argv: readonly string[]) => {
  const targets = positionals(argv)
  return targets.length === 1 && targets[0] === '.'
    ? []
    : [`${targets.join(' ') || '(없음)'}: 저장소 전체(.) 하나만 대상으로 받아야 한다.`]
}

// 스테이징 작업은 Lefthook 이 넘긴 파일만 본다. 자체 대상을 더하면 넘겨받지 않은 파일까지 고치거나
// 검사 범위가 스테이징 내용과 어긋난다.
const ownTargets = (argv: readonly string[]) =>
  positionals(argv).map(
    (target) => `${target}: 스테이징 작업은 넘겨받은 파일 외의 대상을 받지 않는다.`,
  )

// tsc 는 옵션 이름의 대소문자와 앞의 `-` 하나·둘을 가리지 않고, 불리언 옵션 뒤의 `true`·`false` 를 값으로
// 읽는다. 공용 정책은 정확한 표기만 보므로 tsc 자신의 파서로 실제 옵션을 본다.
const tscShortCircuit = ['help', 'version', 'all', 'init', 'showConfig', 'listFilesOnly', 'watch']

function tscFindings(argv: readonly string[]): string[] {
  const parsed = ts.parseCommandLine([...argv])
  const options: ts.CompilerOptions = parsed.options
  return [
    ...parsed.errors.map(
      (error) => `tsc 인자 오류: ${ts.flattenDiagnosticMessageText(error.messageText, ' ')}`,
    ),
    ...(['noCheck', 'skipLibCheck', 'skipDefaultLibCheck'] as const)
      .filter((name) => options[name] === true)
      .map((name) => `--${name}: 타입 검사 범위를 줄인다.`),
    ...(options.strict === false ? ['--strict false: strict 검사를 끈다.'] : []),
    ...(options.noEmit === true ? [] : ['noEmit 이 켜져 있지 않아 tsc 가 파일을 쓴다.']),
    ...tscShortCircuit
      .filter((name) => options[name] === true)
      .map((name) => `--${name}: 검사하지 않고 끝나는 옵션이다.`),
    ...(options.project === tsconfigFile
      ? []
      : [`-p ${String(options.project)}: 설정 가드가 검사하는 ${tsconfigFile} 를 써야 한다.`]),
    ...parsed.fileNames.map((file) => `${file}: 파일 인자는 tsconfig 의 범위를 대신한다.`),
  ]
}

// 공용 정책은 --maskSecrets 를 생략한 모양도 받는다. 출력에 비밀값을 가리지 않으면 CI 로그·터미널에
// 그대로 남으므로 이 저장소는 명시한다.
const maskSecrets = (argv: readonly string[]) =>
  argv.includes('--maskSecrets') ? [] : ['--maskSecrets 가 없어 찾은 비밀값을 가리지 않는다.']

// vitest·stryker 는 첫 단어가 하위 명령이다. vitest 의 `list` 는 수집만 하고, 하위 명령 없는 `vitest` 는
// 터미널에서 감시 모드로 남고, stryker 의 `init` 은 설정을 만든다.
const helpOptions = ['-h', '--help', '-v', '--version']
const runCommand = (argv: readonly string[]) => [
  ...(argv[0] === 'run' ? [] : [`${argv[0] ?? '(없음)'}: run 하위 명령으로 돌지 않는다.`]),
  ...forbidden(argv, helpOptions, '검사하지 않고 끝나는 옵션이다.'),
]

const strykerRun = (argv: readonly string[]) => {
  const config = argv[1]
  const configured =
    config !== undefined && !config.startsWith('-') && existsSync(path.join(repositoryRoot, config))
  return [
    ...runCommand(argv),
    ...(configured ? [] : [`${config ?? '(없음)'}: 저장소의 Stryker 설정 파일을 지정해야 한다.`]),
  ]
}

// ── 게이트 스크립트의 계약 ───────────────────────────────────────────────────

interface ToolContract {
  tool: 'tsc' | 'eslint' | 'secretlint' | 'vitest' | 'stryker' | 'jscpd'
  argv: (argv: readonly string[]) => string[]
  /** 사본 실행기 안에서 돌아야 하는지. */
  copied?: true
  /** 설정이 커버리지 계측을 켜는 게이트인지. */
  coverage?: true
  /** Stryker 실행 뒤 하한 검사 단계를 잇는지. */
  floor?: true
}

type GateContract = ToolContract | { alias: string }

/** 이 가드가 정의를 검사하는 게이트 스크립트. */
const gateContracts: Readonly<Record<string, GateContract>> = {
  // typecheck 는 typecheck:node 를 부르는 이름이다. 훅·CI 는 typecheck 를 부른다.
  typecheck: { alias: 'typecheck:node' },
  'typecheck:node': { tool: 'tsc', argv: tscFindings },
  lint: {
    tool: 'eslint',
    argv: (argv) => [
      ...eslintOverrides(argv),
      ...eslintCheckOnly(argv),
      ...ruleOverrides('lint', argv),
      ...repositoryTarget(argv),
    ],
  },
  'lint:fix': {
    tool: 'eslint',
    argv: (argv) => [
      ...eslintOverrides(argv),
      ...ruleOverrides('lint:fix', argv),
      ...repositoryTarget(argv),
    ],
  },
  'lint:strict': {
    tool: 'eslint',
    argv: (argv) => [
      ...eslintOverrides(argv),
      ...eslintCheckOnly(argv),
      ...ruleOverrides('lint:strict', argv),
      ...repositoryTarget(argv),
    ],
  },
  'lint:staged': {
    tool: 'eslint',
    argv: (argv) => [
      ...eslintOverrides(argv),
      ...ruleOverrides('lint:staged', argv),
      ...ownTargets(argv),
    ],
  },
  'lint:staged:check': {
    tool: 'eslint',
    argv: (argv) => [
      ...eslintOverrides(argv),
      ...eslintCheckOnly(argv),
      ...ruleOverrides('lint:staged:check', argv),
      ...ownTargets(argv),
    ],
  },
  secretlint: { tool: 'secretlint', argv: maskSecrets },
  'secretlint:staged': { tool: 'secretlint', argv: maskSecrets },
  // jscpd 는 dup:report 를 부르는 이름이다. pre-push 는 dup:report 를, CI 는 jscpd 를 부른다.
  jscpd: { alias: 'dup:report' },
  // 두 jscpd 명령은 정확한 문자열 비교(duplicateStageFindings)가 판정하므로 인자 검사는 따로 없다.
  'dup:report': { tool: 'jscpd', argv: () => [] },
  test: { tool: 'vitest', argv: runCommand, copied: true },
  'test:harness': { tool: 'vitest', argv: runCommand, copied: true },
  'test:harness:enforce': { tool: 'vitest', argv: runCommand, copied: true },
  'test:harness:self': { tool: 'vitest', argv: runCommand, copied: true },
  'test:strict': { tool: 'vitest', argv: runCommand, copied: true, coverage: true },
  'test:harness:strict': { tool: 'vitest', argv: runCommand, copied: true, coverage: true },
  'test:mutation': { tool: 'stryker', argv: strykerRun, copied: true, floor: true },
  'test:harness:mutation': { tool: 'stryker', argv: strykerRun, copied: true, floor: true },
  'test:mutation:all': { tool: 'stryker', argv: strykerRun, copied: true, floor: true },
  'test:mutation:force': { tool: 'stryker', argv: strykerRun, copied: true, floor: true },
  'test:harness:mutation:force': { tool: 'stryker', argv: strykerRun, copied: true, floor: true },
  'test:ci': { tool: 'vitest', argv: runCommand, coverage: true },
  'test:mutation:ci': { tool: 'stryker', argv: strykerRun, floor: true },
}

const contractNames = Object.keys(gateContracts)

/**
 * 훅·CI 가 부르지만 정의는 공용 정책의 정확한 모양(knip.scripts.knip `^knip$`,
 * prettier.scripts.*)이 고정하는 게이트.
 */
const sharedShapeGates = ['knip', 'format:check', 'format:staged']

/** 하한 검사 단계는 이 모양만 받는다. 보고서와 점수 JSON 밖의 인자는 판정을 바꿀 수 있다. */
function floorStageFindings(words: readonly string[]): string[] {
  const [command, subcommand, action, reportOption, report, optionsOption, options] = words
  const shaped =
    words.length === 7 &&
    command === 'common-ts' &&
    subcommand === 'mutation-floor' &&
    action === 'check' &&
    reportOption === '--report' &&
    report !== undefined &&
    !report.startsWith('-') &&
    optionsOption === '--options' &&
    options !== undefined
  return shaped
    ? []
    : [
        '뮤테이션 둘째 단계는 common-ts mutation-floor check --report <보고서> --options <JSON> 이어야 한다.',
      ]
}

/** 집행 단계는 계측을 켜지 않은 기본 설정만 사용하고 도구의 실패를 그대로 전한다. */
function enforcementStageFindings(stage: Stage, run: Stage, contract: ToolContract): string[] {
  return [
    ...(stage.copied === run.copied ? [] : ['두 Vitest 단계는 같은 실행 위치에서 돌아야 한다.']),
    ...(stage.words.join(' ') ===
    'vitest run --config vitest.config.ts --project harness-enforce --sequence.shuffle'
      ? []
      : ['둘째 단계는 기본 설정에서 harness-enforce 만 커버리지 없이 순서를 섞어 실행해야 한다.']),
    ...contract.argv(stage.words.slice(1)),
  ]
}

/** 두 중복 검사 모두 정확한 설정을 쓰며 첫 실패에서 멈춘다. */
function duplicateStageFindings(stages: readonly Stage[]): string[] {
  const expected = ['jscpd --config .jscpd.json', 'jscpd --config .jscpd.boundaries.json']
  return stages.length === expected.length &&
    stages.every((stage, index) => !stage.copied && stage.words.join(' ') === expected[index])
    ? []
    : ['중복 검사는 기본 설정과 boundaries 설정을 && 로 차례로 실행해야 한다.']
}

/** 도구 게이트의 단계 구성과 인자 위반. */
function stageFindings(contract: ToolContract, stages: readonly Stage[]): string[] {
  if (contract.tool === 'jscpd') return duplicateStageFindings(stages)
  const expectedStages = contract.floor === true || contract.coverage === true ? 2 : 1
  if (stages.length !== expectedStages) {
    return [`${String(expectedStages)}단계여야 한다(검사 전후에 다른 단계를 두지 않는다).`]
  }
  const [run, floor] = stages
  assert.ok(run)
  const findings: string[] = []
  if (run.words[0] !== contract.tool)
    findings.push(`첫 단계가 ${contract.tool} 를 실행하지 않는다.`)
  if (contract.copied === true && !run.copied) {
    findings.push('사본 실행기(common-ts replica sync --run …) 안에서 돌지 않는다.')
  }
  if (contract.copied !== true && run.copied) findings.push('사본 실행기로 감싸지 않는다.')
  if (floor !== undefined && contract.coverage === true) {
    findings.push(...enforcementStageFindings(floor, run, contract))
  } else if (floor !== undefined) {
    if (floor.copied !== run.copied)
      findings.push('하한 검사는 Stryker 와 같은 실행 위치에서 돈다.')
    findings.push(...floorStageFindings(floor.words))
  }
  return [...findings, ...contract.argv(run.words.slice(1))]
}

/** 스크립트를 단계로 푼다. 없거나 해석할 수 없으면 그 문제를 돌려준다. */
function definitionStages(table: ScriptTable, name: string): Parsed {
  try {
    return { ok: true, stages: scriptToolStages(name, table) }
  } catch (error) {
    return { ok: false, problem: String(error) }
  }
}

function toolDefinitionFindings(
  table: ScriptTable,
  name: string,
  contract: ToolContract,
): string[] {
  const parsed = definitionStages(table, name)
  const findings = parsed.ok ? stageFindings(contract, parsed.stages) : [parsed.problem]
  return findings.map((finding) => `${name}: ${finding}`)
}

/** 게이트 스크립트 정의 하나의 계약 위반. 별칭은 부르는 스크립트의 계약으로 본다. */
function definitionFindings(table: ScriptTable, name: string): string[] {
  const contract = gateContracts[name]
  if (contract === undefined) return [`${name}: 계약이 없는 게이트다.`]
  if (!('alias' in contract)) return toolDefinitionFindings(table, name, contract)
  const parsed = parseScript(table[name] ?? '')
  if (!parsed.ok) return [`${name}: ${parsed.problem}`]
  const { stages } = parsed
  const [stage] = stages
  const call = `pnpm run ${contract.alias}`
  if (stages.length !== 1 || stage?.words.join(' ') !== call || stage.copied) {
    return [`${name}: ${call} 하나만 실행해야 한다.`]
  }
  const target = gateContracts[contract.alias]
  if (target === undefined) return [`${contract.alias}: 계약이 없는 게이트다.`]
  return 'alias' in target
    ? [`${name}: 별칭이 다른 별칭을 부른다.`]
    : toolDefinitionFindings(table, contract.alias, target)
}

/** Vitest 가 받는 설정 파일 인자(`--config x`·`--config=x`·`-c x`). */
function vitestConfigArgument(argv: readonly string[]): string | undefined {
  for (const [index, token] of argv.entries()) {
    if (token === '--config' || token === '-c') return argv[index + 1]
    if (token.startsWith('--config=')) return token.slice('--config='.length)
  }
  return undefined
}

/** 설정 파일을 실제로 불러 `test.coverage.enabled` 가 켜져 있는지 본다. 경로는 저장소 기준이다. */
async function configEnablesCoverage(file: string): Promise<boolean> {
  const loaded: unknown = await import(pathToFileURL(path.resolve(repositoryRoot, file)).href)
  assertObjectRecord(loaded)
  const { default: config } = loaded
  assertObjectRecord(config)
  const { test } = config
  if (test === undefined) return false
  assertObjectRecord(test)
  const { coverage } = test
  if (coverage === undefined) return false
  assertObjectRecord(coverage)
  return coverage.enabled === true
}

/**
 * 커버리지 게이트는 `--config` 로 고른 설정이 계측을 켠다. 설정이 계측을 소유하므로 coverage 관련 CLI
 * 옵션은 켜는 것이든 끄는 것이든 받지 않는다(끄는 표기는 공용 정책도 막는다).
 */
async function coverageFindings(table: ScriptTable, name: string): Promise<string[]> {
  const parsed = definitionStages(table, name)
  if (!parsed.ok) return [parsed.problem]
  const findings = parsed.stages.length === 2 ? [] : [`${name}: 계측과 집행의 두 단계가 필요하다.`]
  for (const [index, stage] of parsed.stages.entries()) {
    const argv = stage.words.slice(1)
    if (argv.some((token) => /^--(?:no-)?coverage(?:[.=]|$)/u.test(token))) {
      findings.push(`${name}: 설정이 계측을 소유하므로 coverage 관련 CLI 옵션을 받지 않는다.`)
    }
    const config = vitestConfigArgument(argv)
    if (config === undefined) {
      findings.push(`${name}: 계측을 켠 --config 설정이 없다.`)
    } else if (index === 0 && !(await configEnablesCoverage(config))) {
      findings.push(`${name}: ${config} 가 coverage.enabled 를 켜지 않는다.`)
    } else if (
      index > 0 &&
      (config !== 'vitest.config.ts' || (await configEnablesCoverage(config)))
    ) {
      findings.push(`${name}: 집행 단계는 커버리지가 꺼진 기본 설정이어야 한다.`)
    }
  }
  return findings
}

const coverageGates = contractNames.filter((name) => {
  const contract = gateContracts[name]
  return contract !== undefined && 'tool' in contract && contract.coverage === true
})

/** 실제 스크립트 표에서 한 스크립트만 바꾼 표. */
const withScript = (name: string, text: string): ScriptTable => ({ ...scripts, [name]: text })

// ── 실제 저장소의 게이트 스크립트 ────────────────────────────────────────────

describe('실제 게이트 스크립트의 정의', () => {
  it(
    '게이트 스크립트마다 프로젝트 계약을 지킨다',
    changeDetectorTest({
      reason:
        '필수(게이트 무력화 방지): 별칭이 다른 스크립트를 부르거나, 사본 실행기·run 하위 명령을 벗어나거나, 검사 전에 성공으로 끝내는 단계·셸 문법, tsc 철자 변형·watch, ESLint 설정 교체·수정 모드·CLI 규칙 덮어쓰기, 비밀값 가리기 생략이 들어가면 pre-push·CI 게이트가 통과한 채 검사가 약해진다. 공용 정책은 이 표기를 보지 않고, 각 도구를 저장소 전체에 돌려 인자의 효과를 확인하는 시험은 일반 테스트 시간 안에 들지 않는다.',
    }),
    () => {
      expect(contractNames.flatMap((name) => definitionFindings(scripts, name))).toEqual([])
    },
  )

  it(
    '커버리지 게이트는 계측을 켠 --config 설정으로만 계측한다',
    changeDetectorTest({
      reason:
        '필수(게이트 무력화 방지): 커버리지 게이트가 고른 설정이 coverage.enabled 를 켜는지 불러서 확인한다. 꺼지면 pre-push·CI 의 커버리지 게이트가 하한 없이 테스트만 돌고 통과한다. 계측을 실제 실행으로 확인하려면 저장소 전체 테스트를 커버리지와 함께 돌려야 해 일반 테스트 시간 안에 들지 않는다.',
    }),
    async () => {
      expect(coverageGates.length).toBeGreaterThan(0)
      const findings = await Promise.all(
        coverageGates.map((name) => coverageFindings(scripts, name)),
      )

      expect(findings.flat()).toEqual([])
    },
  )
})

// ── 합성 입력: 정의의 약화 ──────────────────────────────────────────────────

/** 합성 입력도 실제 실행기와 같은 셸·설치 경계를 쓴다. */
const replicaRun = (command: string) => {
  const chain = `pnpm install --offline --frozen-lockfile --ignore-scripts && ${command}`
  const shell = `sh -c '${chain.replaceAll("'", "'\\''")}'`
  return `common-ts replica sync --dest /tmp/sas-wiki/test --run "${shell.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}
const enforcementRun =
  'vitest run --config vitest.config.ts --project harness-enforce --sequence.shuffle'
const mutationRun = (extra = '') => replicaRun(`stryker run stryker.config.ts ${extra}`.trim())
const floorCheck = `common-ts mutation-floor check --report logs/mutation/mutation-report.json --options '{"floor":65,"recommended":75}'`

describe('게이트 스크립트 정의의 약화를 잡는다', () => {
  it.each([
    'jscpd --config .jscpd.json',
    'jscpd --config .jscpd.boundaries.json',
    'jscpd --config .jscpd.boundaries.json && jscpd --config .jscpd.json',
    'jscpd --config .jscpd.json; jscpd --config .jscpd.boundaries.json',
    'jscpd --config .jscpd.json && jscpd --config .jscpd.boundaries.json --exit-code 0',
  ])('중복 검사 연결의 누락·순서 변경·실패 우회 %s 를 거부한다', (command) => {
    const table = withScript('dup:report', command)
    expect(definitionFindings(table, 'dup:report').length).toBeGreaterThan(0)
    expect(definitionFindings(table, 'jscpd').length).toBeGreaterThan(0)
  })

  // 공용 정책이 정확한 표기를 맡는 약화(`--quiet`·`--skipLibCheck`·`--update-baseline`·`|| true` 등)는
  // textRequirements 가드와 공용 정책 자체 테스트가 본다.
  it.each<[string, string, RegExp]>([
    ['lint', 'eslint . --max-warnings=0; true', /셸 문법/u],
    ['lint', 'eslint . --max-warnings=0 || exit 0', /셸 문법/u],
    ['lint', 'eslint . --max-warnings=0 || :', /셸 문법/u],
    ['lint', 'exit 0 && eslint . --max-warnings=0', /1단계여야/u],
    [
      'lint:strict',
      'exit 0 && eslint . --max-warnings=0 --rule import-x/no-cycle:error',
      /1단계여야/u,
    ],
    ['lint', 'eslint . --max-warnings=0 && echo checked', /1단계여야/u],
    ['lint', 'prettier --check .', /eslint 를 실행하지 않는다/u],
    ['typecheck', 'echo tsc', /pnpm run typecheck:node 하나만/u],
    ['typecheck', 'pnpm run typecheck:node && true', /pnpm run typecheck:node 하나만/u],
    ['jscpd', 'pnpm run dup:report || :', /셸 문법/u],
    [
      'typecheck:node',
      'node scripts/typecheck.ts tsc --noEmit -p tsconfig.json',
      /tsc 를 실행하지 않는다/u,
    ],
    ['test', 'node scripts/testSandbox.ts vitest run', /vitest 를 실행하지 않는다/u],
    ['test', 'vitest run --project scripts', /사본 실행기.*안에서 돌지 않는다/u],
    ['test', 'common-ts replica sync --dest /tmp/sas-wiki/test', /--run 명령이 필요하다/u],
    ['test', `${replicaRun('vitest run')} || exit 0`, /셸 문법/u],
    [
      'test:mutation',
      replicaRun('stryker run stryker.config.ts && ' + floorCheck) + '; true',
      /셸 문법/u,
    ],
    ['test:mutation', replicaRun(`stryker run stryker.config.ts && true`), /mutation-floor check/u],
    [
      'test:harness:mutation',
      replicaRun(`stryker run stryker.config.ts && echo checked`),
      /mutation-floor check/u,
    ],
    [
      'test:mutation',
      replicaRun(`stryker run stryker.config.ts && ${floorCheck} && true`),
      /2단계여야/u,
    ],
    [
      'test:harness:mutation',
      replicaRun(`exit 0 && stryker run stryker.config.ts && ${floorCheck}`),
      /2단계여야/u,
    ],
    ['test:mutation', `exit 0 && ${floorCheck}`, /stryker 를 실행하지 않는다/u],
    ['test:mutation', `stryker run stryker.config.ts && ${floorCheck}`, /안에서 돌지 않는다/u],
    [
      'test:mutation',
      replicaRun(`stryker run stryker.config.ts && common-ts mutation-floor check --help`),
      /mutation-floor check/u,
    ],
    ['test:mutation', mutationRun(), /2단계여야/u],
  ])('%s 를 `%s` 로 바꾸면 실패한다', (name, text, problem) => {
    expect(definitionFindings(withScript(name, text), name)).toContainEqual(
      expect.stringMatching(problem),
    )
  })

  it.each<[string, string, RegExp]>([
    ['typecheck:node', 'tsc -p tsconfig.json', /noEmit 이 켜져 있지 않아/u],
    ['typecheck:node', 'tsc --NOEMIT false -p tsconfig.json', /noEmit 이 켜져 있지 않아/u],
    ['typecheck:node', 'tsc --noEmit -p other.json', /-p other\.json/u],
    ['typecheck:node', 'tsc --noEmit -p tsconfig.json scripts/a.ts', /파일 인자/u],
    ['typecheck:node', 'tsc --noEmit -p tsconfig.json --SHOWCONFIG', /--showConfig:/u],
    ['typecheck:node', 'tsc --noEmit -p tsconfig.json -showconfig', /--showConfig:/u],
    ['typecheck:node', 'tsc --noEmit -p tsconfig.json --watch', /--watch:/u],
    ['typecheck:node', 'tsc --noEmit -p tsconfig.json --NOCHECK', /--noCheck:/u],
    ['typecheck:node', 'tsc --noEmit -p tsconfig.json --skiplibcheck', /--skipLibCheck:/u],
    [
      'typecheck:node',
      'tsc --noEmit -p tsconfig.json --skipDefaultLibCheck',
      /--skipDefaultLibCheck:/u,
    ],
    ['typecheck:node', 'tsc --noEmit -p tsconfig.json --STRICT false', /--strict false:/u],
    ['typecheck:node', 'tsc --noEmit -p tsconfig.json --notAnOption', /tsc 인자 오류:/u],
    ['lint', 'eslint . --max-warnings=0 --fix-dry-run', /--fix-dry-run:/u],
    [
      'lint:staged:check',
      'eslint --max-warnings=0 --no-warn-ignored --fix-type layout',
      /--fix-type:/u,
    ],
    ['lint', 'eslint . --config other.config.ts --max-warnings=0', /--config:/u],
    ['lint:staged', 'eslint -c other.config.ts --fix --max-warnings=0 --no-warn-ignored', /-c:/u],
    ['lint', 'eslint . --max-warnings=0 --inspect-config', /--inspect-config:/u],
    ['lint', 'eslint . --max-warnings=0 --stdin', /--stdin:/u],
    ['lint', 'eslint . --max-warnings=0 --rule no-console:off', /--rule no-console:off:/u],
    [
      'lint:strict',
      'eslint . --max-warnings=0 --rule=import-x/no-cycle:warn',
      /--rule import-x\/no-cycle:warn:/u,
    ],
    ['lint', 'eslint scripts --max-warnings=0', /저장소 전체/u],
    ['lint:strict', 'eslint . harness --max-warnings=0', /저장소 전체/u],
    [
      'lint:staged:check',
      'eslint --max-warnings=0 --no-warn-ignored scripts',
      /^lint:staged:check: scripts:/u,
    ],
    ['lint:staged', 'eslint --fix --max-warnings=0 --no-warn-ignored .', /^lint:staged: \.:/u],
    ['secretlint', 'secretlint "**/*"', /--maskSecrets 가 없어/u],
    ['secretlint:staged', 'secretlint --no-glob --no-gitignore', /--maskSecrets 가 없어/u],
    ['test', replicaRun(`vitest list --project scripts`), /list: run 하위 명령/u],
    ['test:harness', replicaRun(`vitest --project harness-self`), /--project: run 하위 명령/u],
    ['test', replicaRun(`vitest run --help`), /--help:/u],
    ['test:mutation', replicaRun(`stryker init && ${floorCheck}`), /init: run 하위 명령/u],
    ['test:mutation', replicaRun(`stryker run && ${floorCheck}`), /Stryker 설정 파일/u],
    [
      'test:mutation',
      replicaRun(`stryker run missing.config.ts && ${floorCheck}`),
      /Stryker 설정 파일/u,
    ],
    [
      'test:mutation',
      replicaRun(`stryker run stryker.config.ts --version && ${floorCheck}`),
      /--version:/u,
    ],
  ])('%s 의 인자를 `%s` 로 바꾸면 실패한다', (name, text, problem) => {
    expect(definitionFindings(withScript(name, text), name)).toContainEqual(
      expect.stringMatching(problem),
    )
  })

  it.each<[string, string]>([
    ['typecheck:node', 'tsc --noEmit -p tsconfig.json'],
    ['typecheck:node', 'tsc -p tsconfig.json --noEmit true'],
    ['lint:fix', 'eslint . --fix --max-warnings=0 --no-inline-config'],
    ['lint:staged', 'eslint --fix --max-warnings 0 --no-warn-ignored'],
    ['lint:strict', 'eslint . --max-warnings=0 --rule import-x/no-cycle:error'],
    [
      'test:strict',
      replicaRun(
        `vitest run --config vitest.config.strict.ts --project scripts && vitest run --config vitest.config.ts --project harness-enforce --sequence.shuffle`,
      ),
    ],
    ['test:mutation', replicaRun(`stryker run stryker.config.ts && ${floorCheck}`)],
  ])('%s 의 `%s` 는 계약을 지킨다', (name, text) => {
    expect(definitionFindings(withScript(name, text), name)).toEqual([])
  })

  it.each([
    '',
    ' && vitest run --project harness-enforce --sequence.shuffle',
    ' && vitest run --config vitest.config.strict.ts --project harness-enforce --sequence.shuffle',
    ' && vitest run --config vitest.config.ts --project harness-enforce',
    ' && vitest run --config vitest.config.ts --project scripts --sequence.shuffle',
    ` && ${enforcementRun} --no-coverage`,
    ` && ${enforcementRun} --coverage.enabled=false`,
    ` && ${enforcementRun} --help`,
  ])('엄격 실행의 집행 단계가 누락되거나 약해진 %s 를 거부한다', (tail) => {
    const command = `vitest run --config vitest.config.strict.ts --project scripts${tail}`
    expect(definitionFindings(withScript('test:ci', command), 'test:ci').length).toBeGreaterThan(0)
  })

  it.each<[string, string, string, string]>([
    ['typecheck', 'pnpm run typecheck:node', 'typecheck:node', 'tsc -p tsconfig.json'],
    [
      'typecheck',
      'pnpm run typecheck:node',
      'typecheck:node',
      'tsc --noEmit -p tsconfig.json; true',
    ],
  ])('별칭 %s 가 부르는 스크립트의 약화도 잡는다', (name, text, target, weakened) => {
    const table = { ...withScript(name, text), [target]: weakened }

    expect(definitionFindings(table, name)).toContainEqual(
      expect.stringMatching(/^typecheck:node: /u),
    )
  })
})

describe('커버리지 게이트가 계측을 켜지 않으면 잡는다', () => {
  let configDirectory = ''

  beforeAll(() => {
    configDirectory = mkdtempSync(path.join(tmpdir(), 'wiki-coverage-gate-'))
    writeFileSync(
      path.join(configDirectory, 'enabled.mjs'),
      'export default { test: { coverage: { enabled: true } } }\n',
    )
    writeFileSync(
      path.join(configDirectory, 'disabled.mjs'),
      'export default { test: { coverage: {} } }\n',
    )
    writeFileSync(path.join(configDirectory, 'bare.mjs'), 'export default {}\n')
  })

  afterAll(() => {
    rmSync(configDirectory, { recursive: true, force: true })
  })

  it.each<[string, (directory: string) => string]>([
    [
      'test:strict',
      (directory) => replicaRun(`vitest run -c ${directory}/enabled.mjs && ${enforcementRun}`),
    ],
    [
      'test:harness:strict',
      (directory) =>
        replicaRun(`vitest run --config=${directory}/enabled.mjs && ${enforcementRun}`),
    ],
  ])('%s 가 계측을 켠 설정을 고르면 통과한다', async (name, text) => {
    const table = withScript(name, text(configDirectory))

    expect(await coverageFindings(table, name)).toEqual([])
  })

  it.each<[string, (directory: string) => string, RegExp]>([
    [
      'test:strict',
      () => replicaRun(`vitest run --project scripts && ${enforcementRun}`),
      /--config 설정이 없다/u,
    ],
    [
      'test:strict',
      (directory) =>
        replicaRun(`vitest run --config ${directory}/disabled.mjs && ${enforcementRun}`),
      /coverage\.enabled 를 켜지 않는다/u,
    ],
    [
      'test:harness:strict',
      (directory) => replicaRun(`vitest run -c ${directory}/bare.mjs && ${enforcementRun}`),
      /coverage\.enabled 를 켜지 않는다/u,
    ],
    // 계측을 켜는 표기도 설정을 덮어쓰므로 받지 않는다(끄는 표기는 공용 정책이 본다).
    ...coverageGates.flatMap((name) =>
      [
        '--coverage',
        '--coverage=true',
        '--coverage.enabled=true',
        '--coverage.include=scripts',
        '--coverage=false',
        '--coverage false',
        '--coverage.enabled=false',
        '--no-coverage',
        '--no-coverage.enabled',
      ].map((option): [string, (directory: string) => string, RegExp] => [
        name,
        (directory) =>
          replicaRun(`vitest run --config ${directory}/enabled.mjs ${option} && ${enforcementRun}`),
        /설정이 계측을 소유하므로/u,
      ]),
    ),
  ])('%s 가 설정의 계측을 벗어나면 실패한다', async (name, text, problem) => {
    const table = withScript(name, text(configDirectory))

    expect(await coverageFindings(table, name)).toContainEqual(expect.stringMatching(problem))
  })

  it.each(coverageGates)('%s 의 집행 단계에서도 CLI 커버리지 변경을 거부한다', async (name) => {
    for (const option of [
      '--no-coverage',
      '--coverage false',
      '--coverage.enabled=false',
      '--coverage',
    ]) {
      const command = `vitest run --config ${configDirectory}/enabled.mjs && ${enforcementRun} ${option}`
      const table = withScript(name, name === 'test:ci' ? command : replicaRun(command))
      expect(await coverageFindings(table, name)).toContainEqual(
        expect.stringMatching(/설정이 계측을 소유하므로/u),
      )
    }
  })
})

// ── 동작: 작은 임시 프로젝트에서 실제 인자로 실행 ─────────────────────────────

const toolTimeout = 30_000

interface Fixture {
  root: string
  bin: string
}

/**
 * 사본 실행기가 쓸 수 있는 빈 Git 작업 트리와 저장소의 `common-ts` 를 연결한 임시 프로젝트에서 실행한다.
 * HEAD·objects·refs 만 두어 사용자의 Git 템플릿 없이 작업 트리가 된다.
 */
function withFixture(run: (fixture: Fixture) => void): void {
  const root = mkdtempSync(path.join(tmpdir(), 'wiki-gate-scripts-'))
  // 사본 실행기는 원본 안의 PATH 항목을 사본의 같은 위치로 옮긴다. 도구 대역을 원본의
  // node_modules/.bin 에 두면 무시 대상이라 사본에 없으므로, 원본 밖에 두어 그대로 PATH 에 남긴다.
  const toolRoot = `${root}-tools`
  try {
    mkdirSync(path.join(root, '.git/objects'), { recursive: true })
    mkdirSync(path.join(root, '.git/refs'))
    writeFileSync(path.join(root, '.git/HEAD'), 'ref: refs/heads/main\n')
    writeFileSync(path.join(root, '.gitignore'), 'replicas/\nlogs/\nnode_modules/\n')
    const bin = path.join(toolRoot, 'bin')
    mkdirSync(bin, { recursive: true })
    symlinkSync(
      path.join(repositoryRoot, 'node_modules/.bin/common-ts'),
      path.join(bin, 'common-ts'),
    )
    writeFixtureFiles(root, { 'package.json': JSON.stringify({ type: 'module', scripts }) })
    writeFileSync(
      path.join(bin, 'pnpm'),
      `#!${process.execPath}\n` +
        `import { readFileSync } from 'node:fs'\nimport { spawnSync } from 'node:child_process'\n` +
        `const args = process.argv.slice(2)\n` +
        // 사본 안에서 먼저 도는 의존성 설치는 대역에서 아무것도 하지 않고 성공한다.
        `if (args[0] === 'install') process.exitCode = 0\n` +
        `if (args[0] === 'exec') process.exitCode = spawnSync(args[1], args.slice(2), { stdio: 'inherit' }).status ?? 1\n` +
        `if (args[0] === 'run') { const pkg = JSON.parse(readFileSync('package.json', 'utf8')); process.exitCode = spawnSync('sh', ['-c', pkg.scripts[args[1]]], { stdio: 'inherit' }).status ?? 1 }\n`,
      { mode: 0o755 },
    )
    run({ root, bin })
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(`${root}-replicas`, { recursive: true, force: true })
    rmSync(toolRoot, { recursive: true, force: true })
  }
}

function writeFixtureFiles(root: string, files: Readonly<Record<string, string>>): void {
  for (const [name, contents] of Object.entries(files)) {
    const target = path.join(root, name)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, contents)
  }
}

const invocationFile = (tool: string) => `${tool}.invocation.json`

/**
 * 인자와 작업 폴더를 기록하고 `FIXTURE_TOOL_EXIT`(기본 0)로 끝나는 대역을 설치한다.
 * `FIXTURE_REPORT_PATH` 가 있으면 `FIXTURE_REPORT` 를 그 경로에 쓴다(뮤테이션 보고서).
 */
function writeRecordingTool(bin: string, tool: string): void {
  writeFileSync(
    path.join(bin, tool),
    `#!${process.execPath}\n` +
      `import { mkdirSync, writeFileSync } from 'node:fs'\n` +
      `import path from 'node:path'\n` +
      `writeFileSync(${JSON.stringify(invocationFile(tool))}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }))\n` +
      `for (const dir of ['logs/coverage', 'logs/coverage-harness']) mkdirSync(dir, { recursive: true })\n` +
      `const report = process.env.FIXTURE_REPORT_PATH\n` +
      `if (report) { mkdirSync(path.dirname(report), { recursive: true }); writeFileSync(report, process.env.FIXTURE_REPORT ?? '') }\n` +
      `process.exitCode = Number(process.env.FIXTURE_TOOL_EXIT ?? '0')\n`,
    { mode: 0o755 },
  )
}

function recordedInvocation(root: string, tool: string): { argv: string[]; cwd: string } {
  const file = path.join(root, invocationFile(tool))
  const recorded: unknown = JSON.parse(readFileSync(file, 'utf8'))
  assertObjectRecord(recorded)
  const { argv, cwd } = recorded
  assert.ok(Array.isArray(argv) && argv.every((word) => typeof word === 'string'))
  assert.ok(typeof cwd === 'string')
  return { argv, cwd }
}

/** 훅이 상속한 GIT_DIR 등이 임시 저장소 대신 이 저장소를 가리키지 않게 GIT_* 를 뺀다. */
function fixtureEnvironment(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  )
  return { ...inherited, NODE_V8_COVERAGE: '', ...environment }
}

/** pnpm run 처럼 node_modules/.bin 을 PATH 앞에 두고 스크립트 텍스트를 sh 로 실행한다. */
function runScript(fixture: Fixture, text: string, environment: NodeJS.ProcessEnv = {}) {
  const replicaText = text.replaceAll(
    path.join(tmpdir(), 'sas-wiki') + '/',
    () => `${fixture.root}-replicas/`,
  )
  const result = spawnSync('sh', ['-c', replicaText], {
    cwd: fixture.root,
    encoding: 'utf8',
    timeout: toolTimeout,
    env: fixtureEnvironment({
      ...environment,
      PATH: `${fixture.bin}${path.delimiter}${process.env.PATH ?? ''}`,
    }),
  })
  assert.ifError(result.error)
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` }
}

/** 저장소에 설치된 도구의 실행 파일을 임시 프로젝트에서 실행한다. */
function runTool(root: string, packageName: string, command: string, argv: readonly string[]) {
  const manifestFile = path.join(repositoryRoot, 'node_modules', packageName, 'package.json')
  const manifest: unknown = JSON.parse(readFileSync(manifestFile, 'utf8'))
  assertObjectRecord(manifest)
  const { bin } = manifest
  let executable = bin
  if (typeof bin !== 'string') {
    assertObjectRecord(bin)
    executable = bin[command]
  }
  assert.ok(typeof executable === 'string')
  const entry = fileURLToPath(new URL(executable, pathToFileURL(manifestFile)))
  const result = spawnSync(process.execPath, [entry, ...argv], {
    cwd: root,
    encoding: 'utf8',
    timeout: toolTimeout,
    maxBuffer: 8 * 1024 * 1024,
    env: fixtureEnvironment({}),
  })
  assert.ifError(result.error)
  assert.ok(typeof result.status === 'number', result.stdout + result.stderr)
  return result
}

function eslintMessages(output: string): Record<string, unknown>[] {
  const parsed: unknown = JSON.parse(output)
  assertObjectArray(parsed)
  return parsed.flatMap((entry) => {
    assertObjectArray(entry.messages)
    return entry.messages
  })
}

const vitestGates = contractNames.filter((name) => {
  const contract = gateContracts[name]
  return contract !== undefined && 'tool' in contract && contract.tool === 'vitest'
})
const mutationGates = contractNames.filter((name) => {
  const contract = gateContracts[name]
  return contract !== undefined && 'tool' in contract && contract.floor === true
})

/** 한 파일에 뮤턴트 하나를 둔 Stryker JSON 보고서(schemaVersion 1.0). */
const mutationReport = (status: 'Killed' | 'Survived') =>
  JSON.stringify({
    schemaVersion: '1.0',
    thresholds: { high: 80, low: 60 },
    files: {
      'scripts/a.ts': {
        language: 'typescript',
        source: 'export const a = 1\n',
        mutants: [
          {
            id: '1',
            mutatorName: 'NumberLiteral',
            replacement: '0',
            location: { start: { line: 1, column: 18 }, end: { line: 1, column: 19 } },
            status,
          },
        ],
      },
    },
  })

/** 뮤테이션 스크립트의 하한 검사가 읽는 보고서 경로. */
function floorReport(name: string): string {
  const text = scripts[name]
  assert.ok(text !== undefined)
  const parsed = definitionStages(scripts, name)
  assert.ok(parsed.ok)
  const report = parsed.stages[1]?.words[4]
  assert.ok(report !== undefined, `${name} 에 하한 검사 단계가 없다.`)
  return report
}

const cleanSource = 'export const clean = true\n'

function writeEslintFixture(root: string): void {
  writeFixtureFiles(root, {
    'eslint.config.mjs': `
      import imports from ${JSON.stringify(import.meta.resolve('eslint-plugin-import-x'))}
      export default [
        { ignores: ['eslint.config.mjs'] },
        { plugins: { 'import-x': imports }, rules: { 'no-console': 'warn' } },
      ]
    `,
    'scripts/clean.js': cleanSource,
    'harness/clean.js': cleanSource,
  })
}

describe('실제 게이트 스크립트의 동작', () => {
  it.each(vitestGates)(
    '%s 는 사본 실행기를 거쳐 도구 인자와 결과를 그대로 전한다',
    { timeout: 3 * toolTimeout },
    (name) => {
      const text = scripts[name]
      assert.ok(text !== undefined)
      withFixture((fixture) => {
        writeRecordingTool(fixture.bin, 'vitest')

        const passing = runScript(fixture, text)
        expect(passing.status, passing.output).toBe(0)
        expect(passing.output.includes('common-ts/replica: pass')).toBe(!name.endsWith(':ci'))
        const executionRoot = name.endsWith(':ci')
          ? fixture.root
          : path.join(`${fixture.root}-replicas`, 'test')
        const recorded = recordedInvocation(executionRoot, 'vitest')
        const lastRun = scriptToolStages(name, scripts).findLast(
          ({ words }) => words[0] === 'vitest',
        )
        expect(recorded.argv).toEqual(lastRun?.words.slice(1))
        expect(recorded.cwd).toBe(executionRoot)

        const failing = runScript(fixture, text, { FIXTURE_TOOL_EXIT: '3' })
        expect(failing.status, failing.output).not.toBe(0)
        expect(failing.output.includes('common-ts/replica: violation')).toBe(!name.endsWith(':ci'))
      })
    },
  )

  it.each(mutationGates)(
    '%s 는 Stryker 가 성공한 뒤에만 하한 검사로 보고서를 판정한다',
    { timeout: 3 * toolTimeout },
    (name) => {
      const text = scripts[name]
      assert.ok(text !== undefined)
      const report = { FIXTURE_REPORT_PATH: floorReport(name) }
      withFixture((fixture) => {
        writeRecordingTool(fixture.bin, 'stryker')

        const killed = runScript(fixture, text, {
          ...report,
          FIXTURE_REPORT: mutationReport('Killed'),
        })
        expect(killed.status, killed.output).toBe(0)
        expect(killed.output).toMatch(/^common-ts\/mutation-floor: pass$/mu)
        const scope = path.posix.basename(path.posix.dirname(floorReport(name)))
        const executionRoot = name.endsWith(':ci')
          ? fixture.root
          : path.join(`${fixture.root}-replicas`, scope)
        expect(recordedInvocation(executionRoot, 'stryker').argv).toEqual(
          toolArguments(name, 'stryker'),
        )

        const survived = runScript(fixture, text, {
          ...report,
          FIXTURE_REPORT: mutationReport('Survived'),
        })
        expect(survived.status, survived.output).not.toBe(0)
        expect(survived.output).toMatch(/below-floor/u)

        const failed = runScript(fixture, text, {
          ...report,
          FIXTURE_REPORT: mutationReport('Killed'),
          FIXTURE_TOOL_EXIT: '3',
        })
        expect(failed.status, failed.output).not.toBe(0)
        expect(failed.output).not.toMatch(/common-ts\/mutation-floor/u)
      })
    },
  )

  it.each(['lint', 'lint:strict'])(
    '실제 %s 인자는 scripts·harness 의 ESLint 경고 하나로 실패한다',
    { timeout: 4 * toolTimeout },
    (name) => {
      withFixture(({ root }) => {
        writeEslintFixture(root)
        const argv = [...toolArguments(name, 'eslint'), '--format', 'json']
        const control = runTool(root, 'eslint', 'eslint', argv)
        expect(control.status, control.stdout + control.stderr).toBe(0)
        for (const file of ['scripts/clean.js', 'harness/clean.js']) {
          writeFixtureFiles(root, { [file]: "console.log('warning')\n" })
          const warning = runTool(root, 'eslint', 'eslint', argv)

          expect(
            eslintMessages(warning.stdout).some(
              (message) => message.ruleId === 'no-console' && message.severity === 1,
            ),
          ).toBe(true)
          expect(warning.status).not.toBe(0)
          writeFixtureFiles(root, { [file]: cleanSource })
        }
      })
    },
  )

  it('실제 lint:strict 인자는 순환 import 를 오류로 잡는다', { timeout: 3 * toolTimeout }, () => {
    withFixture(({ root }) => {
      writeEslintFixture(root)
      writeFixtureFiles(root, {
        'scripts/a.js': "import { b } from './b.js'\nexport function a() { return b() }\n",
        'scripts/b.js': 'export function b() { return 1 }\n',
      })
      const argv = [...toolArguments('lint:strict', 'eslint'), '--format', 'json']
      const control = runTool(root, 'eslint', 'eslint', argv)
      expect(control.status, control.stdout + control.stderr).toBe(0)
      writeFixtureFiles(root, {
        'scripts/b.js': "import { a } from './a.js'\nexport function b() { return a() }\n",
      })
      const cycle = runTool(root, 'eslint', 'eslint', argv)

      expect(
        eslintMessages(cycle.stdout).some(
          (message) => message.ruleId === 'import-x/no-cycle' && message.severity === 2,
        ),
      ).toBe(true)
      expect(cycle.status).not.toBe(0)
    })
  })

  it(
    '실제 typecheck 인자는 파일을 쓰지 않고 암묵적 any 를 거부한다',
    { timeout: 3 * toolTimeout },
    () => {
      withFixture(({ root }) => {
        const argv = toolArguments('typecheck:node', 'tsc')
        const projectIndex = argv.findIndex((token) => token === '-p' || token === '--project')
        assert.ok(projectIndex !== -1 && argv[projectIndex + 1] !== undefined)
        const project = path.resolve(repositoryRoot, argv[projectIndex + 1] ?? '')
        argv[projectIndex + 1] = 'tsconfig.json'
        writeFixtureFiles(root, {
          // 실제 설정을 상속하고 범위만 시험 파일로 좁힌다. 설정이 파일을 쓰게 해도 인자가 막아야 한다.
          'tsconfig.json': JSON.stringify({
            extends: project,
            compilerOptions: { types: [], noEmit: false, outDir: '.emitted', rootDir: 'src' },
            files: ['src/probe.ts'],
            include: [],
            exclude: [],
          }),
          'src/probe.ts': 'export const value = 1\n',
          // 실제 설정의 module 은 nodenext 라 저장소처럼 ES 모듈 패키지로 둔다.
          'package.json': '{"type":"module"}\n',
        })
        const control = runTool(root, 'typescript', 'tsc', argv)
        expect(control.status, control.stdout + control.stderr).toBe(0)
        expect(existsSync(path.join(root, '.emitted'))).toBe(false)
        writeFixtureFiles(root, {
          'src/probe.ts': 'export function implicit(value) { return value }\n',
        })
        const invalid = runTool(root, 'typescript', 'tsc', argv)

        expect(invalid.status).not.toBe(0)
        expect(invalid.stdout + invalid.stderr).toMatch(/TS7006/u)
      })
    },
  )
})

// ── 훅·CI 의 호출 지점 ────────────────────────────────────────────

interface CallSite {
  source: string
  script: string
  /** 호출 명령. 호출이 속한 AND 목록 끝에 `||` 가 오면 그 오른쪽 명령까지 붙인다. */
  text: string
  /** 호출 바로 뒤의 셸 구분자. 본문 끝이면 undefined 다. */
  next: string | undefined
  /** AND 목록 중간의 호출이면 그 실패를 받는 처리가 있는지. 마지막 호출이면 undefined 다. */
  caught: boolean | undefined
}

const shellSeparator = /(\|\||&&|[;|&\n{}()])/u

/**
 * 줄 잇기를 풀고 주석 줄을 뺀 뒤 셸 구분자로 나눈다. 홀수 칸은 구분자다. 줄 끝의 `&&`·`||` 는 셸이 다음
 * 줄로 목록을 이어 가므로 줄바꿈을 지운다.
 */
function shellParts(text: string): string[] {
  return text
    .replaceAll('\\\n', ' ')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n')
    .replaceAll(/(&&|\|\|)[ \t]*\n/gu, '$1 ')
    .split(shellSeparator)
}

/** 호출이 속한 AND 목록의 마지막 명령 위치. */
function andListEnd(parts: readonly string[], index: number): number {
  let end = index
  while (parts[end + 1] === '&&') end += 2
  return end
}

/** 호출이 속한 AND 목록의 끝에 `||` 가 오면 그 오른쪽 명령. 목록 앞 게이트의 실패도 그 명령이 받는다. */
function andListFallback(parts: readonly string[], index: number): string {
  const end = andListEnd(parts, index)
  return parts[end + 1] === '||' ? ` || ${parts[end + 2]?.trim() ?? ''}` : ''
}

/** 구분자 위치에서 빈 명령과 줄바꿈을 건너뛴 다음 구분자 위치. */
function nextSeparator(parts: readonly string[], from: number): number {
  let at = from
  while (parts[at] === '\n' && (parts[at + 1]?.trim() ?? '') === '') at += 2
  return at
}

const failingExit = /^exit\s+[1-9]\d*$/u

/**
 * `sh -e` 는 AND 목록 중간 명령의 실패로 멈추지 않는다. 그 실패는 목록을 감싼 블록 뒤
 * `|| { … exit <0 아닌 값> … }` 가 받거나, 목록이 본문 끝의 명령이어서 본문의 종료 상태가 돼야 한다.
 */
function middleFailureCaught(parts: readonly string[], end: number): boolean {
  let at = nextSeparator(parts, end + 1)
  if (at >= parts.length) return true
  if (parts[at] !== '}' || (parts[at + 1]?.trim() ?? '') !== '') return false
  at = nextSeparator(parts, at + 2)
  if (parts[at] !== '||' || (parts[at + 1]?.trim() ?? '') !== '' || parts[at + 2] !== '{') {
    return false
  }
  for (let index = at + 3; index < parts.length; index += 2) {
    if (failingExit.test(parts[index]?.trim() ?? '')) return true
    if (parts[index + 1] === '}') return false
  }
  return false
}

const callableGates: ReadonlySet<string> = new Set([...contractNames, ...sharedShapeGates])

/** 셸 본문에서 게이트 스크립트를 부르는 pnpm 명령을 뽑는다. `pnpm <스크립트>` 줄임 호출도 포함한다. */
const gateScriptOf = (command: string) => {
  const script = /^pnpm\s+(?:run\s+)?(\S+)/u.exec(command)?.[1]
  return script !== undefined && callableGates.has(script) ? script : undefined
}

function gateCalls(source: string, text: string): CallSite[] {
  const parts = shellParts(text)
  const sites: CallSite[] = []
  for (let index = 0; index < parts.length; index += 2) {
    const command = parts[index]?.trim() ?? ''
    const script = gateScriptOf(command)
    if (script === undefined) continue
    const end = andListEnd(parts, index)
    sites.push({
      source,
      script,
      text: `${command}${andListFallback(parts, index)}`,
      next: parts[index + 1],
      caught: end === index ? undefined : middleFailureCaught(parts, end),
    })
  }
  return sites
}

const directExecutables = new Set([
  'eslint',
  'tsc',
  'secretlint',
  'knip',
  'jscpd',
  'prettier',
  'vitest',
  'stryker',
])

/**
 * 셸 본문에서 게이트 분석기를 스크립트 없이 직접 부르는 명령을 뽑는다. 게이트 스크립트 이름이 분석기
 * 이름과 같을 수 있으므로(`pnpm run knip`) 게이트 스크립트 호출은 뺀다.
 */
function directAnalyzerCalls(source: string, text: string): string[] {
  return shellParts(text)
    .filter((_, index) => index % 2 === 0)
    .map((command) => command.trim())
    .filter((command) => gateScriptOf(command) === undefined)
    .filter((command) =>
      command
        .split(/\s+/u)
        .some((word) =>
          directExecutables.has(word.replaceAll(/["']/gu, '').split('/').at(-1) ?? ''),
        ),
    )
    .map((command) => `${source}: ${command}`)
}

// 게이트 호출 바로 뒤에 올 수 있는 구분자다. `&&` 는 실패에서 목록을 멈추고, 줄바꿈과 본문 끝은 훅의
// `sh -e`·CI 의 `bash -e` 가 실패에서 멈춘다. `||` 는 오른쪽 명령이 호출에 붙어 모양 검사에서 걸린다.
const propagatingSeparators: ReadonlySet<string | undefined> = new Set([
  '&&',
  '||',
  '\n',
  undefined,
])

/** 호출 지점 하나를 본다. 스크립트 정의는 정의 검사와 공용 정책이 본다. */
function callSiteFindings(site: CallSite): string[] {
  const at = `${site.source}: ${site.text}`
  const expected = `pnpm run ${site.script}`
  const shape =
    site.text === expected
      ? []
      : [`${at}: ${expected} 그대로 부르지 않는다(인자·뒤의 ||·줄임 호출).`]
  const flow = propagatingSeparators.has(site.next)
    ? []
    : [`${at}: 뒤의 ${JSON.stringify(site.next)} 가 게이트의 실패를 다음 명령으로 넘기지 않는다.`]
  const middle =
    site.caught === false ? [`${at}: AND 목록 중간 게이트의 실패를 받는 처리가 없다.`] : []
  return [...shape, ...flow, ...middle]
}

const readText = (file: string) => readFileSync(path.join(repositoryRoot, file), 'utf8')

/** CI 워크플로의 모든 `run` 본문. */
function workflowRuns(file: string): string[] {
  const workflow: unknown = parse(readText(file))
  assertObjectRecord(workflow)
  assertObjectRecord(workflow.jobs)
  return Object.values(workflow.jobs).flatMap((job) => {
    assertObjectRecord(job)
    const steps: unknown = job.steps ?? []
    assertObjectArray(steps)
    return steps.map(({ run }) => run).filter((run): run is string => typeof run === 'string')
  })
}

const hookScripts = ['.lefthook/pre-push/verify.sh']
const hookConfigFile = 'lefthook.yml'
const workflowFile = '.github/workflows/ci.yml'

/** Lefthook 설정의 모든 작업 `run` 본문. */
function lefthookRuns(file: string): string[] {
  const config: unknown = parse(readText(file))
  assertObjectRecord(config)
  return Object.values(config).flatMap((hook) => {
    if (typeof hook !== 'object' || hook === null || !('jobs' in hook)) return []
    const jobs: unknown = hook.jobs
    assertObjectArray(jobs)
    // 스테이징 파일 목록 자리 표시자는 셸 구분자로 오해되므로 뺀다. 인덱스에서 목록을 받아 secretlint 를
    // 돌리는 작업은 한 줄 셸이 아니라서 호출 모양을 읽지 않는다. 그 작업의 존재와 모양은 textRequirements 가 본다.
    return jobs
      .map(({ run }) => run)
      .filter((run): run is string => typeof run === 'string')
      .filter((run) => !run.startsWith('bash -o pipefail -c'))
      .map((run) => run.replaceAll(/(?:[ \t]+--)?[ \t]+\{staged_files\}/gu, ''))
  })
}

/** 게이트를 부를 수 있는 셸 본문. 출처 이름과 본문의 쌍이다. */
function callerSources(): [string, string][] {
  return [
    // `</dev/null` 은 pnpm 이 훅의 표준 입력을 읽지 않게 하는 리다이렉션이라 호출 모양에서 뺀다.
    ...hookScripts.map((file): [string, string] => [
      file,
      readText(file).replaceAll(' </dev/null', ''),
    ]),
    ...lefthookRuns(hookConfigFile).map((run): [string, string] => [hookConfigFile, run]),
    ...workflowRuns(workflowFile).map((run): [string, string] => [workflowFile, run]),
  ]
}

describe('실제 훅·CI 의 게이트 호출', () => {
  it('호출 지점마다 스크립트를 정해진 모양으로 부르고 실패를 전한다', () => {
    const sites = callerSources().flatMap(([source, text]) => gateCalls(source, text))

    expect(sites.length).toBeGreaterThan(0)
    expect(sites.flatMap((site) => callSiteFindings(site))).toEqual([])
  })

  it('뽑은 호출 수가 본문에 적힌 `pnpm run <게이트>` 수와 같다', () => {
    for (const [source, text] of callerSources()) {
      const written = text
        .matchAll(/\bpnpm\s+run\s+([\w:-]+)/gu)
        .filter(([, script]) => script !== undefined && callableGates.has(script))
        .toArray()

      expect(gateCalls(source, text), `${source}: ${text}`).toHaveLength(written.length)
    }
  })

  it('게이트 분석기를 스크립트 없이 직접 부르지 않는다', () => {
    expect(callerSources().flatMap(([source, text]) => directAnalyzerCalls(source, text))).toEqual(
      [],
    )
  })
})

const syntheticCallFindings = (text: string) =>
  gateCalls('synthetic', text).flatMap((site) => callSiteFindings(site))

describe('호출 지점의 약화를 잡는다', () => {
  it('블록째 실패로 끝내는 `} || { … exit 1 }` 는 AND 목록 중간 게이트의 실패를 받는다', () => {
    const hook =
      "{\n  pnpm run typecheck \\\n    && pnpm run knip\n} || {\n  echo 'failed' >&2\n  exit 1\n}\n"

    expect(gateCalls('synthetic', hook).map(({ text }) => text)).toEqual([
      'pnpm run typecheck',
      'pnpm run knip',
    ])
    expect(syntheticCallFindings(hook)).toEqual([])
  })

  it('본문 끝의 AND 목록은 목록의 종료 상태가 본문의 종료 상태가 된다', () => {
    expect(syntheticCallFindings('pnpm run typecheck && pnpm run knip\n')).toEqual([])
  })

  it.each([
    ['인자를 덧붙인 호출', 'pnpm run lint:strict --fix'],
    ['prettier 게이트에 인자를 덧붙인 호출', 'pnpm run format:check --write'],
    ['바로 뒤에서 실패를 삼키는 호출', 'pnpm run knip || :'],
    ['바로 뒤에서 성공으로 끝내는 호출', 'pnpm run jscpd || exit 0'],
    ['줄임 호출', 'pnpm lint:strict'],
  ])('%s 은 실패한다', (_label, text) => {
    expect(syntheticCallFindings(text)).toEqual([expect.stringMatching(/그대로 부르지 않는다/u)])
  })

  it.each([
    ['세미콜론 뒤 명령으로 성공을 만드는 호출', 'pnpm run knip; true'],
    ['파이프로 종료 코드를 바꾸는 호출', 'pnpm run knip | cat'],
    ['백그라운드 호출', 'pnpm run knip &\nwait'],
    ['블록 안에서 끝낸 뒤 블록째 삼키는 호출', '{ pnpm run knip; } || { exit 0; }'],
  ])('%s 은 실패 전달을 끊어 실패한다', (_label, text) => {
    expect(syntheticCallFindings(text)).toContainEqual(
      expect.stringMatching(/다음 명령으로 넘기지 않는다/u),
    )
  })

  it.each([
    ['다음 줄에 명령이 이어지는', 'pnpm run typecheck && pnpm run knip\necho done\n'],
    [
      '블록 뒤 처리 없이 명령이 이어지는',
      '{\n  pnpm run typecheck && pnpm run knip\n}\necho done\n',
    ],
    [
      '블록 뒤 처리가 성공으로 끝나는',
      '{\n  pnpm run typecheck && pnpm run knip\n} || {\n  exit 0\n}\n',
    ],
  ])('%s AND 목록은 중간 게이트의 실패를 놓쳐 실패한다', (_label, text) => {
    expect(syntheticCallFindings(text)).toEqual([
      expect.stringMatching(/^synthetic: pnpm run typecheck: AND 목록 중간/u),
    ])
  })

  it.each([
    ['한 줄', 'pnpm run typecheck && pnpm run knip || :'],
    ['줄 끝 `&&` 로 이은', 'pnpm run typecheck &&\n  pnpm run knip || exit 0'],
  ])('%s AND 목록 끝의 `||` 는 목록 앞 게이트의 실패도 삼켜 실패한다', (_label, text) => {
    const findings = syntheticCallFindings(text)

    expect(findings).toContainEqual(
      expect.stringMatching(/^synthetic: pnpm run typecheck \|\| .*그대로 부르지 않는다/u),
    )
    expect(findings).toContainEqual(
      expect.stringMatching(/^synthetic: pnpm run knip \|\| .*그대로 부르지 않는다/u),
    )
  })

  it('훅·CI 에서 분석기를 직접 부르면 잡는다', () => {
    expect(directAnalyzerCalls('synthetic', 'pnpm exec eslint .\nnode_modules/.bin/knip')).toEqual([
      'synthetic: pnpm exec eslint .',
      'synthetic: node_modules/.bin/knip',
    ])
    expect(
      directAnalyzerCalls('synthetic', 'pnpm run lint:staged -- {staged_files}\npnpm run knip'),
    ).toEqual([])
  })
})
