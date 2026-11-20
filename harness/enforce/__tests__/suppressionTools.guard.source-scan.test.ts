// 게이트 스크립트의 인자가 약화되지 않았는지 집행한다.
//   · package.json 의 게이트 스크립트를 공용 suppression-invocations 수집기·검사기에 넘긴다. 스크립트마다
//     지켜야 할 최소 인자(requiredArgv)가 빠지거나 바뀌었는지, 끝의 `|| true` 로 실패를 삼키는지,
//     knip `--no-exit-code` 처럼 공용이 아는 약화 인자가 있는지 본다. 최소 인자는 빠지면 검사가 약해지는
//     인자만 적는다. 수정 모드처럼 빠져도 검사가 약해지지 않는 인자는 적지 않는다.
//   · 테스트·커버리지·뮤테이션 게이트(vitest·stryker)도 같은 검사를 받는다. 공용 수집기는 사본 실행기
//     `common-ts copy run <옵션> -- <도구>` 를 풀어 `--` 뒤의 도구 호출을 검사하고, 설치 준비 명령은 뺀다.
//   · 공용 수집기는 `&&` 로 이은 스크립트 전체를 받으면 해석하지 못한다고 진단한다. 뮤테이션 스크립트는
//     두 뮤테이션 스크립트만 사본 안의 Stryker 실행과 원본의 mutation-floor 검사 두 단계로 나눈다.
//     다른 게이트는 통째로 넘겨 검사 전에 성공 종료하는 명령을 끼워 넣지 못하게 한다. 하한 검사 단계는
//     지정된 명령 형태만 받고 종료 코드를 바꾸는 셸 문법은 허용하지 않는다.
//   · 커버리지 게이트(test:strict·test:harness:strict)는 `--coverage` 인자 대신 `--config` 로 고른 설정이
//     계측을 켠다. 공용 검사는 `--coverage.enabled=false` 만 보므로, 그 설정을 실제로 불러 계측을 켜는지
//     따로 본다. 설정으로 계측하는 호출에는 coverage 관련 CLI 옵션을 허용하지 않는다.
//   · 스크립트마다 분석기 호출이 1건 이상 수집돼야 한다. 분석기를 바꾸거나 수집기가 모르는 래퍼로 감싸면
//     0건이 되고, 공용 검사는 빈 입력을 통과시킨다.
//   · 훅(.husky)·CI(ci.yml)·lint-staged 가 게이트 스크립트를 부르는 지점도 본다. 공용 수집기는 확장자
//     없는 훅과 YAML 을 셸 입력으로 읽지 않아 0건으로 통과시키므로, `pnpm run <스크립트>` 호출을 직접
//     뽑는다. 호출은 `pnpm run <스크립트>` 그대로여야 한다. 인자를 덧붙이거나, 뒤의 `||` 로 실패를 삼키거나
//     (AND 목록 끝의 `||` 는 목록 앞 게이트까지 삼킨다), 바로 뒤 `;`·`|`·`&`·블록 닫기로 실패를 다음 명령에
//     넘기지 않거나, 스크립트를 거치지 않고 분석기를 직접 부르면 실패다. 훅 블록 전체의 실패 처리
//     (`{ … } || { … }`)는 prePushHook 통합 테스트가 훅을 실제로 돌려 본다.
//   · 공용이 아직 못 막는 약화는 이 파일의 보강 규칙이 본다: 도움말·버전처럼 검사하지 않고 끝나는 옵션,
//     tsc 옵션(tsc 자신의 파서로 대소문자·앞 `-` 하나·불리언 값까지 해석), secretlint 설정·ignore 덮어쓰기
//     (kebab 별칭 포함), knip·jscpd 의 설정 밖 인자, ESLint 수정 모드·설정 교체·`--quiet`, prettier 의 모드와
//     대상.
//   · 실제 스크립트가 최소 인자를 지키는지는 값을 다시 적어 대조하므로 잠금 테스트로 따로 둔다. 설정 파일
//     인자는 값을 적지 않고 관계로 정한다 — tsc·jscpd 는 설정 약화 가드가 검사하는 파일과 같다. ESLint 는
//     커밋 단계도 push·CI 와 같은 저장소 설정을 쓰므로 어느 게이트도 다른 설정을 주지 않는다. 일반 테스트는
//     분석기 호출 수집과 그 관계를 본다.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { collectSuppressionInvocations } from '@sas/eslint-plugin-common-ts/core'
import { checkSuppressionInvocations } from '@sas/eslint-plugin-common-ts/core/pure'
import ts from 'typescript'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { jscpdConfigFile } from '#harness/test-utils/jscpdCanary'
import {
  readRepositoryJson,
  repositoryRoot,
  tsconfigFile,
} from '#harness/test-utils/repositoryPolicy'
import { shellWords } from '#harness/test-utils/vitestProbe'
import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type {
  SuppressionAnalyzer,
  SuppressionGate,
  SuppressionInvocation,
} from '@sas/eslint-plugin-common-ts/core/pure'

type ScriptTable = Readonly<Record<string, string>>

interface AnalyzerGate {
  analyzer: SuppressionAnalyzer
  gate: SuppressionGate
  /** 빠지거나 값이 바뀌면 검사가 약해지는 인자. 더 엄격한 추가 인자는 막지 않는다. */
  requiredArgv: readonly string[]
}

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

/** 공용 수집기가 아는 분석기를 부르는 게이트 스크립트. */
const analyzerGates = {
  // typecheck 는 typecheck:node 를 부르는 이름이다. 훅·CI 는 typecheck 를 부르므로 둘 다 본다.
  typecheck: {
    analyzer: 'typescript',
    gate: 'typecheck',
    requiredArgv: ['--noEmit', '-p', tsconfigFile],
  },
  'typecheck:node': {
    analyzer: 'typescript',
    gate: 'typecheck',
    requiredArgv: ['--noEmit', '-p', tsconfigFile],
  },
  lint: { analyzer: 'eslint', gate: 'lint', requiredArgv: ['.', '--max-warnings=0'] },
  'lint:fix': { analyzer: 'eslint', gate: 'lint', requiredArgv: ['.', '--max-warnings=0'] },
  'lint:strict': {
    analyzer: 'eslint',
    gate: 'lint',
    requiredArgv: ['.', '--max-warnings=0', '--rule', 'import-x/no-cycle:error'],
  },
  // 스테이징 린트도 push·CI 와 같은 저장소 설정으로 돈다. 다른 설정은 보강 규칙이 막는다.
  'lint:staged': { analyzer: 'eslint', gate: 'lint', requiredArgv: ['--max-warnings=0'] },
  'lint:staged:check': { analyzer: 'eslint', gate: 'lint', requiredArgv: ['--max-warnings=0'] },
  // 출력에 비밀값을 가리지 않으면 CI 로그·터미널에 그대로 남는다.
  secretlint: { analyzer: 'secretlint', gate: 'lint', requiredArgv: ['--maskSecrets', '**/*'] },
  // 스테이징된 파일은 곧 커밋될 내용이다. `git add -f` 로 넣은 무시 대상과 글롭 문자가 든 파일 이름도
  // 넘겨받은 그대로 검사해야 한다.
  'secretlint:staged': {
    analyzer: 'secretlint',
    gate: 'lint',
    requiredArgv: ['--maskSecrets', '--no-glob'],
  },
  knip: { analyzer: 'knip', gate: 'report', requiredArgv: [] },
  // jscpd 는 dup:report 를 부르는 이름이다. pre-push 는 dup:report 를, CI 는 jscpd 를 부른다.
  jscpd: { analyzer: 'jscpd', gate: 'report', requiredArgv: ['--config', jscpdConfigFile] },
  'dup:report': { analyzer: 'jscpd', gate: 'report', requiredArgv: ['--config', jscpdConfigFile] },
  test: { analyzer: 'vitest', gate: 'test', requiredArgv: [] },
  // 계측은 --config 로 고른 설정이 켠다. 그 설정을 불러 계측을 켜는지는 커버리지 게이트 검사가 본다.
  'test:strict': { analyzer: 'vitest', gate: 'coverage', requiredArgv: [] },
  'test:harness': { analyzer: 'vitest', gate: 'test', requiredArgv: [] },
  'test:harness:enforce': { analyzer: 'vitest', gate: 'test', requiredArgv: [] },
  'test:harness:self': { analyzer: 'vitest', gate: 'test', requiredArgv: [] },
  'test:harness:strict': { analyzer: 'vitest', gate: 'coverage', requiredArgv: [] },
  'test:mutation': { analyzer: 'stryker', gate: 'mutation', requiredArgv: [] },
  'test:harness:mutation': { analyzer: 'stryker', gate: 'mutation', requiredArgv: [] },
} as const satisfies Record<string, AnalyzerGate>

type AnalyzerGateScript = keyof typeof analyzerGates

/** 공용 수집기가 모르는 prettier 를 부르는 게이트 스크립트. 이 파일의 보강 규칙만 본다. */
const formatGateNames = ['format:check', 'format:staged'] as const
type FormatGateScript = (typeof formatGateNames)[number]
type GateScript = AnalyzerGateScript | FormatGateScript

const isAnalyzerGate = (name: string): name is AnalyzerGateScript =>
  Object.hasOwn(analyzerGates, name)
const analyzerGateNames = Object.keys(analyzerGates).filter(isAnalyzerGate)
const gateNames: ReadonlySet<string> = new Set([...analyzerGateNames, ...formatGateNames])

/** 실제 스크립트 표에서 한 스크립트만 바꾼 표. 합성 입력의 약화가 실제 다른 스크립트와 섞이지 않는다. */
const withScript = (name: GateScript, text: string): ScriptTable => ({ ...scripts, [name]: text })

interface CommonOutcome {
  findings: string[]
  invocations: SuppressionInvocation[]
}

/** 하한 검사 단계에서 앞 단계의 실패를 바꿀 수 있는 셸 문법. */
const stageShellSyntax = /[;&|`$<>\r\n]/u

/** 분석기 호출을 공용 수집기에 넘긴다. 뮤테이션의 하한 검사 단계는 별도로 확인한다. */
function stageOutcome(table: ScriptTable, name: AnalyzerGateScript, stage: string): CommonOutcome {
  const { analyzer, gate, requiredArgv } = analyzerGates[name]
  const collected = collectSuppressionInvocations({
    callers: [
      {
        analyzer,
        gate,
        file: 'package.json',
        cwd: '.',
        text: stage,
        scripts: { ...table },
        policy: { requiredArgv: [...requiredArgv] },
      },
    ],
  })
  return collected.ok
    ? { findings: [], invocations: collected.value.invocations }
    : { findings: collected.diagnostics.map(({ message }) => message), invocations: [] }
}

/**
 * 뮤테이션의 두 단계가 사본 안의 Stryker 실행과 원본의 하한 검사인지 확인한다. 임의의 명령을 허용하면
 * 분석기가 수집돼도 그 전에 성공 종료해 검사를 건너뛸 수 있다.
 */
function mutationStageFindings(run: string, floor: string): string[] {
  const findings: string[] = []
  const words = shellWords(run)
  const prefix = ['common-ts', 'copy', 'run']
  const wrapped = prefix.every((word, index) => {
    const found = words?.[index]
    return found?.text === word && !found.quoted
  })
  const separator = words?.findIndex(({ text, quoted }) => text === '--' && !quoted) ?? -1
  const tool = separator === -1 ? [] : words?.slice(separator + 1).map(({ text }) => text)
  if (
    !wrapped ||
    tool?.length !== 3 ||
    tool[0] !== 'stryker' ||
    tool[1] !== 'run' ||
    !tool[2] ||
    tool[2].startsWith('-')
  ) {
    findings.push('뮤테이션 첫 단계는 사본 실행기 안의 stryker run <설정> 이어야 한다.')
  }
  if (stageShellSyntax.test(floor)) {
    findings.push(`${floor}: 분석기 밖 단계의 셸 문법이 앞 단계의 실패를 바꿀 수 있다.`)
  }
  const floorWords = shellWords(floor)?.map(({ text }) => text)
  if (
    floorWords?.length !== 7 ||
    floorWords[0] !== 'common-ts' ||
    floorWords[1] !== 'mutation-floor' ||
    floorWords[2] !== 'check' ||
    floorWords[3] !== '--report' ||
    !floorWords[4] ||
    floorWords[4].startsWith('-') ||
    floorWords[5] !== '--options' ||
    !floorWords[6]
  ) {
    findings.push(
      '뮤테이션 둘째 단계는 common-ts mutation-floor check --report <보고서> --options <JSON> 이어야 한다.',
    )
  }
  return findings
}

/**
 * 뮤테이션 두 스크립트의 허용된 두 단계만 분리하고 나머지 게이트는 통째로 수집한다. 수집이 0건이면
 * 공용 검사가 빈 입력을 통과시키므로 그것도 문제로 본다. 수집 진단이 있으면 호출 전체를 검사에서 뺀다.
 */
function definitionOutcome(table: ScriptTable, name: AnalyzerGateScript): CommonOutcome {
  const { analyzer } = analyzerGates[name]
  const text = table[name]
  if (text === undefined)
    return { findings: [`package.json 에 ${name} 스크립트가 없다.`], invocations: [] }
  let stage = text
  const diagnostics: string[] = []
  if ((name === 'test:mutation' || name === 'test:harness:mutation') && text.includes('&&')) {
    const stages = text.split('&&').map((part) => part.trim())
    if (stages.length !== 2) {
      return {
        findings: ['뮤테이션은 Stryker 실행과 하한 검사 두 단계만 허용한다.'],
        invocations: [],
      }
    }
    const [run = '', floor = ''] = stages
    diagnostics.push(...mutationStageFindings(run, floor))
    stage = run
  }
  const outcome = stageOutcome(table, name, stage)
  diagnostics.push(...outcome.findings)
  const { invocations } = outcome
  const checked = checkSuppressionInvocations({ invocations })
  const checkedFindings = checked.ok ? [] : checked.diagnostics.map(({ message }) => message)
  if (diagnostics.length > 0)
    return { findings: [...diagnostics, ...checkedFindings], invocations: [] }
  if (invocations.length === 0) {
    return { findings: [`${analyzer} 호출을 찾지 못했다.`], invocations }
  }
  return { findings: checkedFindings, invocations }
}

// ── 공용이 못 막는 약화의 보강 규칙 ──────────────────────────────────────────────

const optionName = (token: string) => token.split('=', 1)[0] ?? token

/** 값을 받는 ESLint·prettier 옵션. 위치 인자(검사 대상)를 가려내려고 옵션 뒤 값을 건너뛴다. */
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
const prettierValueOptions = new Set([
  '--config',
  '--config-precedence',
  '--ignore-path',
  '--plugin',
  '--parser',
  '--log-level',
  '--cache-location',
  '--cache-strategy',
  '--stdin-filepath',
])

function positionals(argv: readonly string[], valueOptions: ReadonlySet<string>): string[] {
  const targets: string[] = []
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index] ?? ''
    if (token === '--') return [...targets, ...argv.slice(index + 1)]
    if (!token.startsWith('-')) targets.push(token)
    else if (!token.includes('=') && valueOptions.has(token)) index++
  }
  return targets
}

const forbidden = (argv: readonly string[], names: readonly string[], why: string) =>
  argv.filter((token) => names.includes(optionName(token))).map((token) => `${token}: ${why}`)

// 도움말·버전·설정 출력처럼 검사하지 않고 0 으로 끝나는 옵션이다. 필수 인자가 모두 있어도 검사가 돌지
// 않는다. knip·jscpd 는 설정 밖 인자를 모두 막고, tsc 는 자신의 파서로 따로 본다.
const helpOptions = ['-h', '--help', '-v', '--version']
const shortCircuitOptions: Readonly<Record<string, readonly string[]>> = {
  eslint: [...helpOptions, '--init', '--env-info', '--print-config', '--inspect-config', '--stdin'],
  secretlint: [...helpOptions, '--init'],
  vitest: helpOptions,
  stryker: helpOptions,
  prettier: [
    ...helpOptions,
    '--find-config-path',
    '--file-info',
    '--support-info',
    '--stdin-filepath',
  ],
}
const shortCircuit = (tool: string, argv: readonly string[]) =>
  forbidden(argv, shortCircuitOptions[tool] ?? [], '검사하지 않고 끝나는 옵션이다.')

// ESLint `--fix`·`--fix-dry-run` 은 고칠 수 있는 문제를 고친 것으로 치고 보고하지 않는다. 검사 게이트가
// 고친 결과는 커밋되지 않으므로 커밋된 코드의 위반이 통과한다.
const eslintFixOptions = ['--fix', '--fix-dry-run', '--fix-type']
const fixMode = (argv: readonly string[]) =>
  forbidden(argv, eslintFixOptions, '검사 게이트가 수정 모드로 돌아 고친 위반을 보고하지 않는다.')
// ESLint 게이트는 모두 저장소의 eslint.config.ts 를 찾아 쓴다. 다른 설정을 주거나 찾기를 끄면 그 설정의
// 규칙만 남는다.
const configOverride = (argv: readonly string[]) =>
  forbidden(
    argv,
    ['-c', '--config', '--no-config-lookup'],
    '저장소 ESLint 설정을 다른 설정으로 바꾼다.',
  )
// ESLint 9 의 `--quiet` 는 warn 규칙을 돌리지 않아 `--max-warnings=0` 이 셀 경고가 사라진다.
const quietMode = (argv: readonly string[]) =>
  forbidden(argv, ['--quiet'], 'warn 규칙을 돌리지 않아 경고 상한이 무력해진다.')
// 스테이징 작업은 lint-staged 가 넘긴 파일만 본다. 자체 대상을 더하면 넘겨받지 않은 파일까지 고치거나
// 검사 범위가 스테이징 내용과 어긋난다.
const ownTargets = (argv: readonly string[], valueOptions: ReadonlySet<string>) =>
  positionals(argv, valueOptions).map(
    (target) => `${target}: 스테이징 작업은 넘겨받은 파일 외의 대상을 받지 않는다.`,
  )
// secretlint 13 의 설정·ignore 파일 옵션. 공용 검사는 옛 이름(--rcfile·--ignore-path)만 안다. secretlint 의
// 인자 해석기(meow)는 kebab 이름(`--no-mask-secrets`)을 camelCase 와 같은 옵션으로 받으므로 `-` 와 대소문자를
// 지운 이름으로 비교한다.
const flagKey = (token: string) => optionName(token).replaceAll('-', '').toLowerCase()
const secretlintOverrideKeys: ReadonlySet<string> = new Set(
  ['--secretlintrc', '--secretlintrcJSON', '--secretlintignore', '--no-maskSecrets'].map((name) =>
    flagKey(name),
  ),
)
const secretlintOverride = (argv: readonly string[]) =>
  argv
    .filter((token) => token.startsWith('-') && secretlintOverrideKeys.has(flagKey(token)))
    .map((token) => `${token}: 저장소 secretlint 설정·ignore·비밀값 가리기를 덮어쓴다.`)

// vitest·stryker 는 첫 단어가 하위 명령이다. vitest 의 `list` 는 수집만 하고, 하위 명령 없는 `vitest` 는
// 터미널에서 감시 모드로 남고, stryker 의 `init` 은 설정을 만든다. 공용 검사는 stryker 의 하위 명령과
// vitest 의 `run`·`watch`·`related` 밖의 첫 단어를 검사 대상으로 읽어 통과시킨다.
const runCommand = (argv: readonly string[]) =>
  argv[0] === 'run' ? [] : [`${argv[0] ?? '(없음)'}: run 하위 명령으로 돌지 않는다.`]

/** 지정한 `옵션 값` 한 쌍만 남기고 나머지 인자를 모두 문제로 본다. */
function onlyPair(argv: readonly string[], option: string, why: string): string[] {
  const at = argv.indexOf(option)
  const rest = at === -1 ? argv : [...argv.slice(0, at), ...argv.slice(at + 2)]
  return rest.map((token) => `${token}: ${why}`)
}

// tsc 는 옵션 이름의 대소문자와 앞의 `-` 하나·둘을 가리지 않고, 불리언 옵션 바로 뒤의 `true`·`false` 를
// 값으로 읽는다. 공용 검사는 글자 그대로 비교하므로 tsc 자신의 파서로 실제 옵션을 본다. 아래 옵션은 검사하지
// 않고 끝나거나(`--watch` 는 끝나지 않는다) 타입 검사 대신 다른 일을 한다.
const tscShortCircuit = ['help', 'version', 'all', 'init', 'showConfig', 'listFilesOnly', 'watch']

// 공용 검사가 약화로 보는 tsc 옵션(타입 검사 생략·라이브러리 검사 생략·strict 끄기)을 파싱한 값으로 본다.
// 공용 검사는 옵션 이름을 글자 그대로 비교해 `--NOCHECK` 같은 표기를 놓친다.
function tscWeakenings(options: ts.CompilerOptions): string[] {
  return [
    ...(['noCheck', 'skipLibCheck', 'skipDefaultLibCheck'] as const)
      .filter((name) => options[name] === true)
      .map((name) => `--${name}: 타입 검사 범위를 줄인다.`),
    ...(options.strict === false ? ['--strict false: strict 검사를 끈다.'] : []),
  ]
}

function tscFindings(argv: readonly string[]): string[] {
  const parsed = ts.parseCommandLine([...argv])
  const options: ts.CompilerOptions = parsed.options
  return [
    ...tscWeakenings(options),
    ...parsed.errors.map(
      (error) => `tsc 인자 오류: ${ts.flattenDiagnosticMessageText(error.messageText, ' ')}`,
    ),
    ...(options.noEmit === true ? [] : ['noEmit 이 켜져 있지 않아 tsc 가 파일을 쓴다.']),
    ...tscShortCircuit
      .filter((name) => options[name] === true)
      .map((name) => `--${name}: 검사하지 않고 끝나는 옵션이다.`),
  ]
}

const jscpdOnlyConfig = (argv: readonly string[]) =>
  onlyPair(argv, '--config', 'jscpd 는 --config .jscpd.json 밖의 인자를 받지 않는다.')

const analyzerSupplements: Record<AnalyzerGateScript, (argv: readonly string[]) => string[]> = {
  typecheck: tscFindings,
  'typecheck:node': tscFindings,
  lint: (argv) => [...fixMode(argv), ...configOverride(argv), ...quietMode(argv)],
  'lint:fix': (argv) => [...configOverride(argv), ...quietMode(argv)],
  'lint:strict': (argv) => [...fixMode(argv), ...configOverride(argv), ...quietMode(argv)],
  'lint:staged': (argv) => [
    ...configOverride(argv),
    ...quietMode(argv),
    ...ownTargets(argv, eslintValueOptions),
  ],
  'lint:staged:check': (argv) => [
    ...fixMode(argv),
    ...configOverride(argv),
    ...quietMode(argv),
    ...ownTargets(argv, eslintValueOptions),
  ],
  secretlint: secretlintOverride,
  'secretlint:staged': secretlintOverride,
  // knip 의 범위·유형·상한은 knip.config.ts 가 정한다. 인자는 그 설정을 좁히거나 덮어쓴다.
  knip: (argv) => argv.map((token) => `${token}: knip 은 knip.config.ts 밖의 인자를 받지 않는다.`),
  // jscpd 의 범위·기준선은 .jscpd.json 이 정한다. `--update-baseline` 은 지금 중복을 기준선에 넣는다.
  jscpd: jscpdOnlyConfig,
  'dup:report': jscpdOnlyConfig,
  test: runCommand,
  'test:strict': runCommand,
  'test:harness': runCommand,
  'test:harness:enforce': runCommand,
  'test:harness:self': runCommand,
  'test:harness:strict': runCommand,
  'test:mutation': runCommand,
  'test:harness:mutation': runCommand,
}

// ── 커버리지 게이트의 계측 ─────────────────────────────────────────────────────

const coverageGateNames = analyzerGateNames.filter(
  (name) => analyzerGates[name].gate === 'coverage',
)

/** Vitest 가 받는 설정 파일 인자(`--config x`·`--config=x`·`-c x`). 없으면 undefined 다. */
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
 * 두 커버리지 게이트는 설정이 계측을 소유하므로 coverage 관련 CLI 옵션을 모두 금지한다.
 * 계측이 꺼지면 게이트가 커버리지 하한 없이 테스트만 돌고 통과한다.
 */
async function coverageFindings(table: ScriptTable, name: AnalyzerGateScript): Promise<string[]> {
  const { invocations } = definitionOutcome(table, name)
  if (invocations.length === 0) return [`${name}: Vitest 호출을 찾지 못해 계측 여부를 알 수 없다.`]
  const findings: string[] = []
  for (const { argv } of invocations) {
    const coverageOptions = argv.filter((token) => /^--(?:no-)?coverage(?:[.=]|$)/u.test(token))
    if (coverageOptions.length > 0) {
      findings.push(`${name}: 설정이 계측을 소유하므로 coverage 관련 CLI 옵션을 받지 않는다.`)
      continue
    }
    const config = vitestConfigArgument(argv)
    if (config === undefined) {
      findings.push(`${name}: 계측을 켠 --config 설정이 없다.`)
    } else if (!(await configEnablesCoverage(config))) {
      findings.push(`${name}: ${config} 가 coverage.enabled 를 켜지 않는다.`)
    }
  }
  return findings
}

/** prettier 직접 호출의 단어. 따옴표·셸 연산자처럼 단순 단어가 아닌 형태는 해석하지 않는다. */
function prettierArgv(text: string): string[] | undefined {
  const words = text.trim().split(/\s+/u)
  const [executable, ...argv] = words
  return executable === 'prettier' && words.every((word) => /^[\w.@=:/,-]+$/u.test(word))
    ? argv
    : undefined
}

const formatOverride = (argv: readonly string[]) =>
  forbidden(
    argv,
    ['--config', '--no-config', '--ignore-path'],
    '저장소 prettier 설정·ignore 를 덮어쓴다.',
  )
const hasOption = (argv: readonly string[], names: readonly string[]) =>
  argv.some((token) => names.includes(optionName(token)))

const formatSupplements: Record<FormatGateScript, (argv: readonly string[]) => string[]> = {
  // 검사 게이트는 저장소 전체(`.`)를 고치지 않고 확인한다. `--write` 를 주면 고친 결과가 커밋되지 않은
  // 채 통과한다.
  'format:check': (argv) => [
    ...(hasOption(argv, ['--check', '-c']) ? [] : ['--check 가 없어 확인 모드로 돌지 않는다.']),
    ...forbidden(argv, ['--write', '-w'], '확인 게이트가 파일을 고쳐 차이를 보고하지 않는다.'),
    ...(positionals(argv, prettierValueOptions).includes('.')
      ? []
      : ['. 가 대상에 없어 저장소 전체를 확인하지 않는다.']),
    ...formatOverride(argv),
  ],
  'format:staged': (argv) => [
    ...(hasOption(argv, ['--write', '-w'])
      ? []
      : ['--write 가 없어 스테이징 파일을 고치지 않는다.']),
    ...ownTargets(argv, prettierValueOptions),
    ...formatOverride(argv),
  ],
}

/** 공용 수집이 펼친 실제 분석기 인자에 보강 규칙을 적용한다. */
function analyzerSupplementFindings(table: ScriptTable, name: AnalyzerGateScript): string[] {
  const { invocations } = definitionOutcome(table, name)
  const { analyzer } = analyzerGates[name]
  return invocations.flatMap(({ argv }) => [
    ...shortCircuit(analyzer, argv),
    ...analyzerSupplements[name](argv),
  ])
}

function formatSupplementFindings(table: ScriptTable, name: FormatGateScript): string[] {
  const text = table[name]
  if (text === undefined) return [`package.json 에 ${name} 스크립트가 없다.`]
  const argv = prettierArgv(text)
  return argv === undefined
    ? [`${text}: prettier 직접 호출로 해석할 수 없다.`]
    : [...shortCircuit('prettier', argv), ...formatSupplements[name](argv)]
}

function supplementFindings(table: ScriptTable, name: GateScript): string[] {
  return isAnalyzerGate(name)
    ? analyzerSupplementFindings(table, name)
    : formatSupplementFindings(table, name)
}

// ── 훅·CI·lint-staged 의 호출 지점 ────────────────────────────────────────────

interface CallSite {
  source: string
  script: string
  /** 호출 명령. 호출이 속한 AND 목록 끝에 `||` 가 오면 그 오른쪽 명령까지 붙인다. */
  text: string
  /** 호출 바로 뒤의 셸 구분자. 본문 끝이면 undefined 다. */
  next: string | undefined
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

/** 호출이 속한 AND 목록의 끝에 `||` 가 오면 그 오른쪽 명령. 목록 앞 게이트의 실패도 그 명령이 받는다. */
function andListFallback(parts: readonly string[], index: number): string {
  let end = index
  while (parts[end + 1] === '&&') end += 2
  return parts[end + 1] === '||' ? ` || ${parts[end + 2]?.trim() ?? ''}` : ''
}

/** 셸 본문에서 게이트 스크립트를 부르는 pnpm 명령을 뽑는다. `pnpm <스크립트>` 줄임 호출도 포함한다. */
const gateScriptOf = (command: string) => {
  const script = /^pnpm\s+(?:run\s+)?(\S+)/u.exec(command)?.[1]
  return script !== undefined && gateNames.has(script) ? script : undefined
}

function gateCalls(source: string, text: string): CallSite[] {
  const parts = shellParts(text)
  const sites: CallSite[] = []
  for (let index = 0; index < parts.length; index += 2) {
    const command = parts[index]?.trim() ?? ''
    const script = gateScriptOf(command)
    if (script === undefined) continue
    const fallback = andListFallback(parts, index)
    sites.push({ source, script, text: `${command}${fallback}`, next: parts[index + 1] })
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

/**
 * 호출 지점 하나를 본다. 호출이 스크립트 이름만 부르는지, 뒤의 구분자가 실패를 다음 명령으로 넘기는지
 * 본다. 스크립트가 무엇을 도는지는 스크립트 정의의 검사가 본다.
 */
function callSiteFindings(site: CallSite): string[] {
  const at = `${site.source}: ${site.text}`
  const shape =
    site.text === `pnpm run ${site.script}`
      ? []
      : [`${at}: 스크립트 이름만 부르지 않는다(덧붙인 인자·뒤의 || ·줄임 호출).`]
  const flow = propagatingSeparators.has(site.next)
    ? []
    : [`${at}: 뒤의 ${JSON.stringify(site.next)} 가 게이트의 실패를 다음 명령으로 넘기지 않는다.`]
  return [...shape, ...flow]
}

const readText = (file: string) => readFileSync(path.join(repositoryRoot, file), 'utf8')

/** CI 워크플로의 모든 `run` 본문. */
function workflowRuns(file: string): string[] {
  const workflow: unknown = parse(readText(file))
  assertObjectRecord(workflow)
  assertObjectRecord(workflow.jobs)
  return Object.values(workflow.jobs).flatMap((job) => {
    assertObjectRecord(job)
    const steps = Array.isArray(job.steps) ? job.steps : []
    return steps
      .map((step: unknown) => {
        assertObjectRecord(step)
        return step.run
      })
      .filter((run): run is string => typeof run === 'string')
  })
}

function lintStagedTasks(): string[] {
  const manifest = readRepositoryJson('package.json')
  assertObjectRecord(manifest)
  const config = manifest['lint-staged']
  assertObjectRecord(config)
  return Object.values(config)
    .flat()
    .filter((task): task is string => typeof task === 'string')
}

const hookFiles = ['.husky/pre-commit', '.husky/pre-push']
const workflowFile = '.github/workflows/ci.yml'

/** 게이트를 부를 수 있는 셸 본문. 출처 이름과 본문의 쌍이다. */
function callerSources(): [string, string][] {
  return [
    ...hookFiles.map((file): [string, string] => [file, readText(file)]),
    ...workflowRuns(workflowFile).map((run): [string, string] => [workflowFile, run]),
    ...lintStagedTasks().map((task): [string, string] => ['package.json lint-staged', task]),
  ]
}

const repositoryCalls = () => callerSources().flatMap(([source, text]) => gateCalls(source, text))

// ── 실제 저장소 ─────────────────────────────────────────────────────────────

describe('실제 게이트 스크립트의 인자', () => {
  it.each(analyzerGateNames)('%s 는 분석기 호출이 수집된다', (name) => {
    expect(typeof scripts[name], `package.json 에 ${name} 스크립트가 없다.`).toBe('string')

    expect(definitionOutcome(scripts, name).invocations.length).toBeGreaterThan(0)
  })

  // 공용 검사는 최소 인자에 없는 `--rule` 같은 덮어쓰기를 약화로 보므로 최소 인자 없이는 돌 수 없다.
  it(
    '게이트 스크립트마다 최소 인자와 함께 공용 인자 검사를 통과한다',
    changeDetectorTest({
      reason:
        '필수(게이트 무력화 방지): 최소 인자(--max-warnings=0, --noEmit, 저장소 전체 대상, 순환 import 규칙, --maskSecrets 와 전체 대상, --no-glob)가 빠지거나 바뀌면 게이트가 통과한 채 검사가 약해진다. 설정 파일 인자는 값을 적지 않고 관계로 정한다. 각 분석기를 저장소 전체에 돌려 인자의 효과를 확인하는 시험은 일반 테스트 시간 안에 들지 않는다.',
    }),
    () => {
      expect(
        analyzerGateNames.flatMap((name) => definitionOutcome(scripts, name).findings),
      ).toEqual([])
    },
  )

  it(
    '커버리지 게이트는 --coverage 인자나 계측을 켠 --config 설정으로 계측한다',
    changeDetectorTest({
      reason:
        '필수(게이트 무력화 방지): 커버리지 게이트의 설정이 coverage.enabled 를 켜는지 값으로 확인한다. 꺼지면 pre-push·CI 의 커버리지 게이트가 커버리지 하한 없이 테스트만 돌고 통과한다. 계측 여부를 실제 실행으로 확인하려면 저장소 전체 테스트를 커버리지와 함께 돌려야 해 일반 테스트 시간 안에 들지 않는다.',
    }),
    async () => {
      expect(coverageGateNames.length).toBeGreaterThan(0)
      const findings = await Promise.all(
        coverageGateNames.map(async (name) => coverageFindings(scripts, name)),
      )

      expect(findings.flat()).toEqual([])
    },
  )
})

describe('실제 훅·CI·lint-staged 의 게이트 호출', () => {
  it('호출 지점마다 스크립트 이름만 부르고 실패를 다음 명령으로 넘긴다', () => {
    const sites = repositoryCalls()

    expect(sites.length).toBeGreaterThan(0)
    expect(sites.flatMap((site) => callSiteFindings(site))).toEqual([])
  })

  it('뽑은 호출 수가 본문에 적힌 `pnpm run <게이트>` 수와 같다', () => {
    for (const [source, text] of callerSources()) {
      const written = text
        .matchAll(/\bpnpm\s+run\s+([\w:-]+)/gu)
        .filter(([, script]) => script !== undefined && gateNames.has(script))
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

// ── 합성 입력: 공용 검사가 막는 약화 ──────────────────────────────────────────

/** 사본 실행기 앞머리. 테스트 계열 게이트의 합성 입력이 이 뒤에 `-- <도구>` 를 붙인다. */
const copyRun =
  'common-ts copy run --dest /tmp/sas-wiki/test --prepare "pnpm install --offline --frozen-lockfile --ignore-scripts" --prepare-when pnpm-lock.yaml --prepare-when "harness/common-ts/**" --map-paths'
/** 사본 실행기 안에서 Stryker 를 돌리는 합성 입력. */
const mutationRun = `${copyRun} --collect "logs/mutation/**" -- stryker run stryker.config.ts`
/** Stryker 실행 뒤 원본에서 보고서를 검사하는 합성 입력. */
const floorCheck = `common-ts mutation-floor check --report logs/mutation/mutation-report.json --options '{"floor":65,"recommended":75,"expectedMutate":["scripts/**/*.ts","!**/*.d.ts"]}'`

describe('게이트 스크립트의 약화를 공용 검사로 잡는다', () => {
  it.each<[AnalyzerGateScript, string, RegExp]>([
    ['lint', 'eslint .', /--max-warnings is absent/u],
    ['lint', 'eslint . --max-warnings=5', /--max-warnings differs/u],
    ['lint:strict', 'eslint . --max-warnings=0', /--rule is absent/u],
    ['lint:strict', 'eslint . --max-warnings=0 --rule import-x/no-cycle:warn', /--rule differs/u],
    ['lint', 'eslint . --max-warnings=0 --rule no-console:off', /--rule differs/u],
    ['lint', 'eslint . --max-warnings=0 --ignore-pattern scripts', /--ignore-pattern weakens/u],
    ['typecheck', 'tsc -p tsconfig.json', /--noEmit is absent/u],
    ['typecheck', 'tsc --noEmit -p tsconfig.json --skipLibCheck', /--skipLibCheck weakens/u],
    ['typecheck', 'tsc --noEmit -p other.json', /--project differs/u],
    ['secretlint', 'secretlint "**/*"', /--maskSecrets is absent/u],
    ['secretlint', 'secretlint --maskSecrets "scripts/**/*"', /target \*\*\/\* is absent/u],
    ['secretlint:staged', 'secretlint --maskSecrets', /--no-glob is absent/u],
    ['knip', 'knip --no-exit-code', /--no-exit-code weakens/u],
    ['knip', 'knip || true', /swallow/u],
    ['jscpd', 'jscpd', /--config is absent/u],
    ['jscpd', 'jscpd --config .jscpd.json --threshold 100 || :', /swallow/u],
    [
      'test:strict',
      'vitest run --config vitest.config.strict.ts --coverage.enabled=false',
      /--coverage\.enabled weakens/u,
    ],
    ['test', 'vitest run --passWithNoTests', /--passWithNoTests weakens/u],
    ['test:harness', 'vitest run --allowOnly', /--allowOnly weakens/u],
    ['test:harness:self', 'vitest run --dangerouslyIgnoreUnhandledErrors', /weakens/u],
    ['test', `${copyRun} -- vitest run || true`, /swallow/u],
    [
      'test:harness:strict',
      `${copyRun} -- vitest run --config vitest.config.strict-harness.ts --coverage.enabled=false`,
      /--coverage\.enabled weakens/u,
    ],
    ['test:mutation', 'stryker run stryker.config.ts --dryRunOnly', /--dryRunOnly weakens/u],
    ['test:mutation', `${copyRun} -- stryker run stryker.config.ts || true`, /swallow/u],
    [
      'test:harness:mutation',
      `${mutationRun} --dryRunOnly && ${floorCheck}`,
      /--dryRunOnly weakens/u,
    ],
    ['test:mutation', `${mutationRun} || true && ${floorCheck}`, /swallow/u],
    ['test:mutation', `${mutationRun} && ${floorCheck} || true`, /분석기 밖 단계의 셸 문법/u],
  ])('%s 를 `%s` 로 바꾸면 실패한다', (name, text, problem) => {
    const { findings } = definitionOutcome(withScript(name, text), name)

    expect(findings).toContainEqual(expect.stringMatching(problem))
  })

  it.each<[AnalyzerGateScript, string]>([
    ['lint', 'eslint . --max-warnings=0; true'],
    ['lint', 'eslint . --max-warnings=0 || exit 0'],
    ['lint', 'exit 0 && eslint . --max-warnings=0'],
    ['lint:strict', 'exit 0 && eslint . --max-warnings=0 --rule import-x/no-cycle:error'],
    ['knip', 'true && knip'],
    ['knip', 'exit 0 && knip'],
    ['secretlint', 'exit 0 && secretlint --maskSecrets "**/*"'],
    ['typecheck', 'node scripts/typecheck.ts tsc --noEmit -p tsconfig.json'],
    ['test', 'node scripts/testSandbox.ts vitest run'],
    ['test', 'common-ts copy run --dest /tmp/sas-wiki/test vitest run'],
    ['test:mutation', `${mutationRun} && ${floorCheck}; true`],
    ['test:mutation', `${mutationRun} && true`],
    ['test:harness:mutation', `${mutationRun} && echo checked`],
    ['test:mutation', `${mutationRun} && ${floorCheck} && true`],
    ['test:harness:mutation', `exit 0 && ${mutationRun} && ${floorCheck}`],
    ['test:mutation', `exit 0 && ${floorCheck}`],
    ['test:mutation', `stryker run stryker.config.ts && ${floorCheck}`],
    ['test:mutation', `${mutationRun} && common-ts mutation-floor check --help`],
  ])('%s 를 해석할 수 없는 `%s` 로 바꾸면 실패한다', (name, text) => {
    expect(definitionOutcome(withScript(name, text), name).findings).not.toEqual([])
  })

  it.each<[AnalyzerGateScript, string]>([
    ['lint', 'prettier --check .'],
    ['typecheck', 'echo tsc'],
  ])('%s 가 `%s` 처럼 분석기를 부르지 않으면 실패한다', (name, text) => {
    expect(definitionOutcome(withScript(name, text), name).findings).toEqual([
      `${analyzerGates[name].analyzer} 호출을 찾지 못했다.`,
    ])
  })

  // 공용 수집기는 `--` 뒤의 도구 호출만 검사하고 `--prepare` 의 설치 명령은 분석기 호출로 세지 않는다.
  it.each<[AnalyzerGateScript, string]>([
    ['test', `${copyRun} -- vitest run --project scripts --project harness-enforce`],
    [
      'test:strict',
      `${copyRun} --collect "logs/coverage/**" -- vitest run --config vitest.config.strict.ts --project scripts`,
    ],
    ['test:harness', `${copyRun} -- vitest run --project harness-enforce --project harness-self`],
    ['test:mutation', mutationRun],
    ['test:mutation', `${mutationRun} && ${floorCheck}`],
    ['test:harness:mutation', `${mutationRun} && ${floorCheck}`],
  ])('사본 실행기로 감싼 %s 의 `%s` 는 공용 검사를 통과한다', (name, text) => {
    const { findings, invocations } = definitionOutcome(withScript(name, text), name)

    expect(findings).toEqual([])
    expect(invocations).toHaveLength(1)
  })

  it('더 엄격한 인자를 더한 스크립트는 통과한다', () => {
    const table = withScript('lint:fix', 'eslint . --fix --max-warnings=0 --no-inline-config')

    expect(definitionOutcome(table, 'lint:fix').findings).toEqual([])
  })

  it.each<[AnalyzerGateScript, string, AnalyzerGateScript, string]>([
    ['typecheck', 'pnpm run typecheck:node', 'typecheck:node', 'tsc --noEmit -p tsconfig.json'],
    ['jscpd', 'pnpm run dup:report', 'dup:report', 'jscpd --config .jscpd.json'],
  ])(
    '다른 게이트를 부르는 이름 %s 는 그 게이트의 분석기 호출로 검사한다',
    (name, text, target, called) => {
      const table = { ...withScript(name, text), [target]: called }
      const { findings, invocations } = definitionOutcome(table, name)

      expect(findings).toEqual([])
      expect(invocations).toHaveLength(1)
    },
  )

  it.each<[AnalyzerGateScript, string, AnalyzerGateScript, string, RegExp]>([
    ['typecheck', 'pnpm run typecheck:node', 'typecheck:node', 'tsc -p tsconfig.json', /--noEmit/u],
    [
      'jscpd',
      'pnpm run dup:report',
      'dup:report',
      'jscpd --config .jscpd.json || true',
      /swallow/u,
    ],
  ])('%s 가 부르는 게이트의 약화도 잡는다', (name, text, target, weakened, problem) => {
    const table = { ...withScript(name, text), [target]: weakened }

    expect(definitionOutcome(table, name).findings).toContainEqual(expect.stringMatching(problem))
  })
})

// ── 합성 입력: 커버리지 게이트의 계측 ──────────────────────────────────────────

describe('커버리지 게이트가 계측을 켜지 않으면 잡는다', () => {
  let configDirectory = ''
  const configFile = (name: string) => path.join(configDirectory, name)
  const coverageDisables = [
    '--no-coverage',
    '--coverage=false',
    '--coverage false',
    '--coverage.enabled=false',
    '--coverage.enabled false',
  ]

  beforeAll(() => {
    configDirectory = mkdtempSync(path.join(tmpdir(), 'wiki-coverage-gate-'))
    writeFileSync(
      configFile('enabled.mjs'),
      'export default { test: { coverage: { enabled: true } } }\n',
    )
    writeFileSync(configFile('disabled.mjs'), 'export default { test: { coverage: {} } }\n')
    writeFileSync(configFile('bare.mjs'), 'export default {}\n')
  })

  afterAll(() => {
    rmSync(configDirectory, { recursive: true, force: true })
  })

  it.each<[AnalyzerGateScript, (directory: string) => string]>([
    [
      'test:strict',
      (directory) => `${copyRun} -- vitest run -c ${directory}/enabled.mjs --project scripts`,
    ],
    [
      'test:strict',
      (directory) => `${copyRun} -- vitest run --config ${directory}/enabled.mjs --project scripts`,
    ],
    ['test:harness:strict', (directory) => `vitest run --config=${directory}/enabled.mjs`],
  ])('%s 가 계측을 켜면 통과한다', async (name, text) => {
    const table = withScript(name, text(configDirectory))

    expect(await coverageFindings(table, name)).toEqual([])
  })

  it.each<[AnalyzerGateScript, (directory: string) => string, RegExp]>([
    ['test:strict', () => `${copyRun} -- vitest run --project scripts`, /--config 설정이 없다/u],
    [
      'test:strict',
      (directory) => `${copyRun} -- vitest run --config ${directory}/disabled.mjs`,
      /coverage\.enabled 를 켜지 않는다/u,
    ],
    [
      'test:harness:strict',
      (directory) => `vitest run -c ${directory}/bare.mjs`,
      /coverage\.enabled 를 켜지 않는다/u,
    ],
    ...coverageGateNames.flatMap((name) =>
      [
        ...coverageDisables,
        '--coverage',
        '--coverage=true',
        '--coverage.enabled=true',
        '--no-coverage.enabled',
        '--no-coverage.enabled=false',
      ].map((option): [AnalyzerGateScript, (directory: string) => string, RegExp] => [
        name,
        (directory) => `${copyRun} -- vitest run --config ${directory}/enabled.mjs ${option}`,
        /설정이 계측을 소유하므로/u,
      ]),
    ),
    ...coverageDisables.map(
      (option): [AnalyzerGateScript, (directory: string) => string, RegExp] => [
        'test:strict',
        () => `${copyRun} -- vitest run --coverage ${option}`,
        /설정이 계측을 소유하므로/u,
      ],
    ),
  ])('%s 가 계측을 켜지 않으면 실패한다', async (name, text, problem) => {
    const table = withScript(name, text(configDirectory))

    expect(await coverageFindings(table, name)).toContainEqual(expect.stringMatching(problem))
  })
})

const syntheticCallFindings = (text: string) =>
  gateCalls('synthetic', text).flatMap((site) => callSiteFindings(site))

describe('호출 지점의 약화를 잡는다', () => {
  it('블록 전체의 실패 처리 `} || {` 는 게이트의 실패를 삼키지 않는다', () => {
    const hook = '{\n  pnpm run typecheck \\\n    && pnpm run knip\n} || {\n  exit 1\n}\n'

    expect(gateCalls('synthetic', hook).map(({ text }) => text)).toEqual([
      'pnpm run typecheck',
      'pnpm run knip',
    ])
    expect(syntheticCallFindings(hook)).toEqual([])
  })

  it.each([
    ['인자를 덧붙인 호출', 'pnpm run lint:strict --fix'],
    ['prettier 게이트에 인자를 덧붙인 호출', 'pnpm run format:check --write'],
    ['바로 뒤에서 실패를 삼키는 호출', 'pnpm run knip || true'],
    ['바로 뒤에서 성공으로 끝내는 호출', 'pnpm run jscpd || exit 0'],
    ['줄임 호출', 'pnpm lint:strict'],
  ])('%s 은 실패한다', (_, text) => {
    expect(syntheticCallFindings(text)).toEqual([
      `synthetic: ${text}: 스크립트 이름만 부르지 않는다(덧붙인 인자·뒤의 || ·줄임 호출).`,
    ])
  })

  it.each([
    ['세미콜론 뒤 명령으로 성공을 만드는 호출', 'pnpm run knip; true'],
    ['파이프로 종료 코드를 바꾸는 호출', 'pnpm run knip | cat'],
    ['백그라운드 호출', 'pnpm run knip &\nwait'],
    ['블록 안에서 끝낸 뒤 블록째 삼키는 호출', '{ pnpm run knip; } || { exit 0; }'],
  ])('%s 은 실패 전달을 끊어 실패한다', (_, text) => {
    expect(syntheticCallFindings(text)).toContainEqual(
      expect.stringMatching(/다음 명령으로 넘기지 않는다/u),
    )
  })

  it.each([
    ['한 줄', 'pnpm run typecheck && pnpm run knip || true'],
    ['줄 끝 `&&` 로 이은', 'pnpm run typecheck &&\n  pnpm run knip || true'],
  ])('%s AND 목록 끝의 `||` 는 목록 앞 게이트의 실패도 삼켜 실패한다', (_, text) => {
    const findings = syntheticCallFindings(text)

    expect(findings).toContainEqual(
      expect.stringMatching(/^synthetic: pnpm run typecheck \|\| true: 스크립트 이름만/u),
    )
    expect(findings).toContainEqual(
      expect.stringMatching(/^synthetic: pnpm run knip \|\| true: 스크립트 이름만/u),
    )
  })

  it('훅·CI 에서 분석기를 직접 부르면 잡는다', () => {
    expect(directAnalyzerCalls('synthetic', 'pnpm exec eslint .\nnode_modules/.bin/knip')).toEqual([
      'synthetic: pnpm exec eslint .',
      'synthetic: node_modules/.bin/knip',
    ])
    expect(
      directAnalyzerCalls('synthetic', 'pnpm exec lint-staged --concurrent false\npnpm run knip'),
    ).toEqual([])
  })
})

// ── 공용이 못 막는 약화의 보강 ──────────────────────────────────────────────

// temporary(condition): 공용 suppression-invocations 가 금지 인자 정책(tsc 불리언 값, secretlint 13 설정
// 옵션, ESLint 수정 모드·설정 교체·--quiet, knip·jscpd 추가 인자, vitest·stryker 하위 명령·도움말)과 prettier
// 분석기를 검사하면 그 정책으로 옮기고 지운다(sas-devc #82).
describe('공용이 못 막는 게이트 스크립트의 약화를 보강 규칙으로 잡는다', () => {
  it(
    '실제 게이트 스크립트는 보강 규칙을 지킨다',
    changeDetectorTest({
      reason:
        '필수(게이트 무력화 방지): 금지 인자가 없음을 확인한다. 들어가면 타입 검사·린트·시크릿·미사용 코드·중복·포맷·테스트·뮤테이션 게이트가 통과한 채 검사를 건너뛴다. 실제 분석기를 저장소 전체에 돌려 확인하는 시험은 일반 테스트 시간 안에 들지 않는다.',
    }),
    () => {
      const gates: GateScript[] = [...analyzerGateNames, ...formatGateNames]

      expect(gates.flatMap((name) => supplementFindings(scripts, name))).toEqual([])
    },
  )

  it.each<[GateScript, string, RegExp]>([
    ['typecheck', 'tsc --noEmit false -p tsconfig.json', /^noEmit 이 켜져 있지 않아/u],
    ['typecheck', 'tsc --NOEMIT false -p tsconfig.json', /^noEmit 이 켜져 있지 않아/u],
    ['typecheck', 'tsc --noEmit -p tsconfig.json --help', /^--help:/u],
    ['typecheck', 'tsc --noEmit -p tsconfig.json --showConfig', /^--showConfig:/u],
    ['typecheck', 'tsc --noEmit -p tsconfig.json --SHOWCONFIG', /^--showConfig:/u],
    ['typecheck', 'tsc --noEmit -p tsconfig.json -showconfig', /^--showConfig:/u],
    ['typecheck', 'tsc --noEmit -p tsconfig.json --watch', /^--watch:/u],
    ['typecheck', 'tsc --noEmit -p tsconfig.json --NOCHECK', /^--noCheck:/u],
    ['typecheck', 'tsc --noEmit -p tsconfig.json --skiplibcheck', /^--skipLibCheck:/u],
    ['typecheck', 'tsc --noEmit -p tsconfig.json --strict false', /^--strict false:/u],
    ['typecheck', 'tsc --noEmit -p tsconfig.json --notAnOption', /^tsc 인자 오류:/u],
    ['lint', 'eslint . --max-warnings=0 --version', /^--version:/u],
    [
      'lint:strict',
      'eslint . --max-warnings=0 --rule import-x/no-cycle:error --print-config x.ts',
      /^--print-config:/u,
    ],
    ['secretlint', 'secretlint --maskSecrets "**/*" --help', /^--help:/u],
    ['format:check', 'prettier --check . --version', /^--version:/u],
    ['lint', 'eslint . --fix --max-warnings=0', /^--fix:/u],
    [
      'lint:strict',
      'eslint . --fix-dry-run --max-warnings=0 --rule import-x/no-cycle:error',
      /^--fix-dry-run:/u,
    ],
    ['lint', 'eslint . --config other.config.ts --max-warnings=0', /^--config:/u],
    ['lint:staged', 'eslint --config other.config.ts --fix --max-warnings=0', /^--config:/u],
    ['lint:staged:check', 'eslint --config other.config.ts --max-warnings=0', /^--config:/u],
    ['lint:fix', 'eslint . --fix --no-config-lookup --max-warnings=0', /^--no-config-lookup:/u],
    ['lint', 'eslint . --max-warnings=0 --quiet', /^--quiet:/u],
    ['lint:staged:check', 'eslint --fix --max-warnings=0', /^--fix:/u],
    ['lint:staged:check', 'eslint --max-warnings=0 scripts', /^scripts:/u],
    ['lint:staged', 'eslint --fix --max-warnings=0 .', /^\.:/u],
    [
      'secretlint',
      'secretlint --maskSecrets --secretlintrc other.json "**/*"',
      /^--secretlintrc:/u,
    ],
    [
      'secretlint',
      'secretlint --maskSecrets --secretlintrcJSON \'{}\' "**/*"',
      /^--secretlintrcJSON:/u,
    ],
    [
      'secretlint:staged',
      'secretlint --maskSecrets --no-glob --secretlintignore x',
      /^--secretlintignore:/u,
    ],
    ['secretlint', 'secretlint --maskSecrets --no-maskSecrets "**/*"', /^--no-maskSecrets:/u],
    ['secretlint', 'secretlint --maskSecrets --no-mask-secrets "**/*"', /^--no-mask-secrets:/u],
    [
      'secretlint',
      'secretlint --maskSecrets --secretlint-rc other.json "**/*"',
      /^--secretlint-rc:/u,
    ],
    ['knip', 'knip --include files', /^--include:/u],
    ['knip', 'knip --production', /^--production:/u],
    ['jscpd', 'jscpd --config .jscpd.json --update-baseline', /^--update-baseline:/u],
    ['jscpd', 'jscpd --config .jscpd.json --min-lines 50', /^--min-lines:/u],
    ['format:check', 'prettier --write .', /^--check 가 없어/u],
    ['format:check', 'prettier --check --write .', /^--write:/u],
    ['format:check', 'prettier --check scripts', /^\. 가 대상에 없어/u],
    ['format:check', 'prettier --check --ignore-path .gitignore .', /^--ignore-path:/u],
    ['format:check', 'prettier --check . || true', /prettier 직접 호출로 해석할 수 없다/u],
    ['format:staged', 'prettier --ignore-unknown', /^--write 가 없어/u],
    ['format:staged', 'prettier --write --ignore-unknown .', /^\.:/u],
    ['test', `${copyRun} -- vitest list --project scripts`, /^list: run 하위 명령/u],
    ['test:harness', `${copyRun} -- vitest --project harness-self`, /^--project: run 하위 명령/u],
    ['test', `${copyRun} -- vitest run --help`, /^--help:/u],
    ['test:mutation', 'stryker init', /^init: run 하위 명령/u],
    ['test:mutation', 'stryker run stryker.config.ts --version', /^--version:/u],
  ])('%s 를 `%s` 로 바꾸면 실패한다', (name, text, problem) => {
    expect(supplementFindings(withScript(name, text), name)).toContainEqual(
      expect.stringMatching(problem),
    )
  })

  it.each<[GateScript, string]>([
    ['typecheck', 'tsc --noEmit -p tsconfig.json'],
    ['lint:fix', 'eslint . --fix --max-warnings=0'],
    ['lint:staged', 'eslint --fix --max-warnings 0 --no-warn-ignored'],
    ['jscpd', 'jscpd --config .jscpd.json'],
    ['format:check', 'prettier --check .'],
    ['format:staged', 'prettier --write --ignore-unknown'],
    ['test:strict', `${copyRun} -- vitest run --config vitest.config.strict.ts --project scripts`],
    ['test:mutation', `${mutationRun} && ${floorCheck}`],
    ['test:mutation', 'stryker run stryker.config.ts'],
  ])('%s 의 `%s` 는 보강 규칙을 지킨다', (name, text) => {
    expect(supplementFindings(withScript(name, text), name)).toEqual([])
  })
})
