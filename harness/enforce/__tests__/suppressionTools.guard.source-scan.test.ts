// 게이트 스크립트의 인자가 약화되지 않았는지 집행한다.
//   · package.json 의 게이트 스크립트를 공용 suppression-invocations 수집기·검사기에 넘긴다. 스크립트마다
//     지켜야 할 최소 인자(requiredArgv)가 빠지거나 바뀌었는지, 끝의 `|| true` 로 실패를 삼키는지,
//     knip `--no-exit-code` 처럼 공용이 아는 약화 인자가 있는지 본다. 최소 인자는 빠지면 검사가 약해지는
//     인자만 적는다. 수정 모드처럼 빠져도 검사가 약해지지 않는 인자는 적지 않는다.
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
//     인자는 값을 적지 않고 관계로 정한다 — tsc·jscpd 는 설정 약화 가드가 검사하는 파일과 같고, 스테이징
//     린트 두 단계는 같은 비타입 설정을 쓴다. 일반 테스트는 분석기 호출 수집과 그 관계를 본다.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { collectSuppressionInvocations } from '@sas/eslint-plugin-common-ts/core'
import { checkSuppressionInvocations } from '@sas/eslint-plugin-common-ts/core/pure'
import { ESLint } from 'eslint'
import ts from 'typescript'
import tseslint from 'typescript-eslint'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { jscpdConfigFile } from '#harness/test-utils/jscpdCanary'
import {
  readRepositoryJson,
  repositoryLinter,
  repositoryRoot,
  selectTrackedPaths,
  tsconfigFile,
} from '#harness/test-utils/repositoryPolicy'
import { isPlainObject } from '#scripts/lib/schemaValidator'
import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type { Linter } from 'eslint'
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

/** 공용 수집기가 셸 규칙(따옴표 등)으로 나눈 ESLint 스크립트의 인자. 해석하지 못하면 빈 목록이다. */
function eslintScriptArgv(name: string): string[] {
  const collected = collectSuppressionInvocations({
    callers: [
      {
        analyzer: 'eslint',
        gate: 'lint',
        file: 'package.json',
        cwd: '.',
        text: `pnpm run ${name}`,
        scripts: { ...scripts },
        policy: { requiredArgv: [] },
      },
    ],
  })
  return collected.ok ? [...(collected.value.invocations[0]?.argv ?? [])] : []
}

/** 인자 목록에서 `--config <값>` 또는 `--config=<값>` 의 값. */
function configValue(argv: readonly string[]): string | undefined {
  const joined = argv.find((token) => token.startsWith('--config='))
  if (joined !== undefined) return joined.slice('--config='.length)
  const at = argv.indexOf('--config')
  return at === -1 ? undefined : argv[at + 1]
}

// 스테이징 린트의 설정은 lint:staged 가 정한다. 두 단계가 같은 설정이고 그 설정이 타입 인식 설정의 규칙을
// 타입 정보가 필요한 것 말고는 모두 켜는지는 관계 테스트가 본다.
const stagedConfig = configValue(eslintScriptArgv('lint:staged')) ?? ''
const untypedConfig = ['--config', stagedConfig] as const

/** 공용 수집기가 아는 분석기를 부르는 게이트 스크립트. */
const analyzerGates = {
  typecheck: {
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
  // 스테이징 린트는 비타입 설정으로 돈다. 다른 설정으로 바꾸면 그 설정이 켠 규칙만 남는다.
  'lint:staged': {
    analyzer: 'eslint',
    gate: 'lint',
    requiredArgv: [...untypedConfig, '--max-warnings=0'],
  },
  'lint:staged:check': {
    analyzer: 'eslint',
    gate: 'lint',
    requiredArgv: [...untypedConfig, '--max-warnings=0'],
  },
  // 출력에 비밀값을 가리지 않으면 CI 로그·터미널에 그대로 남는다.
  secretlint: { analyzer: 'secretlint', gate: 'lint', requiredArgv: ['--maskSecrets', '**/*'] },
  // 스테이징된 파일은 곧 커밋될 내용이다. `git add -f` 로 넣은 무시 대상과 글롭 문자가 든 파일 이름도
  // 넘겨받은 그대로 검사해야 한다.
  'secretlint:staged': {
    analyzer: 'secretlint',
    gate: 'lint',
    requiredArgv: ['--maskSecrets', '--no-glob', '--no-gitignore'],
  },
  knip: { analyzer: 'knip', gate: 'report', requiredArgv: [] },
  jscpd: { analyzer: 'jscpd', gate: 'report', requiredArgv: ['--config', jscpdConfigFile] },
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

/**
 * 표에 적힌 게이트 스크립트 정의를 최소 인자와 함께 공용 수집기·검사기에 넘긴다. 수집이 0건이면 공용 검사가
 * 빈 입력을 통과시키므로 그것도 문제로 본다.
 */
function definitionOutcome(table: ScriptTable, name: AnalyzerGateScript): CommonOutcome {
  const { analyzer, gate, requiredArgv } = analyzerGates[name]
  const collected = collectSuppressionInvocations({
    callers: [
      {
        analyzer,
        gate,
        file: 'package.json',
        cwd: '.',
        text: `pnpm run ${name}`,
        scripts: { ...table },
        policy: { requiredArgv: [...requiredArgv] },
      },
    ],
  })
  if (!collected.ok) {
    return { findings: collected.diagnostics.map(({ message }) => message), invocations: [] }
  }
  const { invocations } = collected.value
  if (invocations.length === 0) {
    return { findings: [`${analyzer} 호출을 찾지 못했다.`], invocations }
  }
  const checked = checkSuppressionInvocations({ invocations })
  return {
    findings: checked.ok ? [] : checked.diagnostics.map(({ message }) => message),
    invocations,
  }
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
// 타입 인식 린트는 저장소의 eslint.config.ts 를 찾아 쓴다. 다른 설정을 주거나 찾기를 끄면 그 설정의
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

const analyzerSupplements: Record<AnalyzerGateScript, (argv: readonly string[]) => string[]> = {
  typecheck: tscFindings,
  lint: (argv) => [...fixMode(argv), ...configOverride(argv), ...quietMode(argv)],
  'lint:fix': (argv) => [...configOverride(argv), ...quietMode(argv)],
  'lint:strict': (argv) => [...fixMode(argv), ...configOverride(argv), ...quietMode(argv)],
  'lint:staged': (argv) => [...quietMode(argv), ...ownTargets(argv, eslintValueOptions)],
  'lint:staged:check': (argv) => [
    ...fixMode(argv),
    ...quietMode(argv),
    ...ownTargets(argv, eslintValueOptions),
  ],
  secretlint: secretlintOverride,
  'secretlint:staged': secretlintOverride,
  // knip 의 범위·유형·상한은 knip.config.ts 가 정한다. 인자는 그 설정을 좁히거나 덮어쓴다.
  knip: (argv) => argv.map((token) => `${token}: knip 은 knip.config.ts 밖의 인자를 받지 않는다.`),
  // jscpd 의 범위·기준선은 .jscpd.json 이 정한다. `--update-baseline` 은 지금 중복을 기준선에 넣는다.
  jscpd: (argv) =>
    onlyPair(argv, '--config', 'jscpd 는 --config .jscpd.json 밖의 인자를 받지 않는다.'),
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

const directExecutables = new Set(['eslint', 'tsc', 'secretlint', 'knip', 'jscpd', 'prettier'])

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

// ── 스테이징 설정의 규칙 ─────────────────────────────────────────────────────

const STAGED_CONFIG_TIMEOUT_MS = 60_000
// 비타입 설정이 끈 것으로 보아도 되는 블록 이름이다. 타입 정보가 없으면 판정이 달라지는 규칙만 끄고 줄마다
// 이유를 적는다.
const untypedBlockName = 'sas-wiki/untyped'

type FlatConfig = Linter.Config

async function loadStagedConfig(): Promise<FlatConfig[]> {
  const loaded: unknown = await import(pathToFileURL(path.join(repositoryRoot, stagedConfig)).href)
  assertObjectRecord(loaded)
  const entries: unknown = loaded.default
  assert.ok(Array.isArray(entries), `${stagedConfig} 가 설정 배열을 내보내지 않는다.`)
  return entries.filter((entry: unknown): entry is FlatConfig => isPlainObject(entry))
}

const severityLevels: Readonly<Record<string, number>> = { off: 0, warn: 1, error: 2 }

function severityOf(level: unknown): number {
  if (typeof level === 'number') return level
  return typeof level === 'string' ? (severityLevels[level] ?? 0) : 0
}

const isUnknownArray = (value: unknown): value is readonly unknown[] => Array.isArray(value)

/** 계산된 설정의 켜진 규칙과 그 유효 설정(심각도 숫자 + 옵션). 파일을 다루지 않으면 빈 표다. */
function effectiveRules(config: unknown): Map<string, string> {
  const rules = isPlainObject(config) && isPlainObject(config.rules) ? config.rules : {}
  const entries = Object.entries(rules).flatMap(([rule, entry]): [string, string][] => {
    const parts: unknown[] = isUnknownArray(entry) ? [...entry] : [entry]
    const [level, ...options] = parts
    const severity = severityOf(level)
    return severity === 0 ? [] : [[rule, JSON.stringify([severity, ...options])]]
  })
  return new Map(entries)
}

/** 비타입 설정이 꺼도 되는 규칙: typescript-eslint 의 타입 정보 규칙과 비타입 블록이 끈 규칙. */
function untypedAllowance(staged: readonly FlatConfig[]): Set<string> {
  const block = staged.find((config) => config.name === untypedBlockName)
  return new Set([
    ...Object.keys(tseslint.configs.disableTypeChecked.rules ?? {}),
    ...Object.keys(block?.rules ?? {}),
  ])
}

/**
 * 타입 인식 설정과 스테이징 설정의 차이. 파일마다 스테이징 설정만 그 파일을 빼는지, 타입 인식 설정이 켠 규칙을
 * 허용 목록 밖에서 끄거나 옵션을 바꾸는지 본다.
 */
async function stagedRuleGaps(
  staged: readonly FlatConfig[],
  files: readonly string[],
): Promise<string[]> {
  const typedLinter = repositoryLinter()
  const stagedLinter = new ESLint({
    cwd: repositoryRoot,
    overrideConfigFile: true,
    overrideConfig: [...staged],
  })
  const allowed = untypedAllowance(staged)
  const gaps: string[] = []
  for (const file of files) {
    const full = path.join(repositoryRoot, file)
    if (await typedLinter.isPathIgnored(full)) continue
    if (await stagedLinter.isPathIgnored(full)) {
      gaps.push(`${file}: 스테이징 설정이 이 파일을 뺀다.`)
      continue
    }
    const typed = effectiveRules(await typedLinter.calculateConfigForFile(full))
    const stagedRules = effectiveRules(await stagedLinter.calculateConfigForFile(full))
    for (const [rule, entry] of typed) {
      if (!allowed.has(rule) && stagedRules.get(rule) !== entry) gaps.push(`${file}: ${rule}`)
    }
  }
  return gaps
}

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
        '필수(게이트 무력화 방지): 최소 인자(--max-warnings=0, --noEmit, 저장소 전체 대상, 순환 import 규칙, --maskSecrets 와 전체 대상, --no-glob·--no-gitignore)가 빠지거나 바뀌면 게이트가 통과한 채 검사가 약해진다. 설정 파일 인자는 값을 적지 않고 관계로 정한다. 각 분석기를 저장소 전체에 돌려 인자의 효과를 확인하는 시험은 일반 테스트 시간 안에 들지 않는다.',
    }),
    () => {
      expect(
        analyzerGateNames.flatMap((name) => definitionOutcome(scripts, name).findings),
      ).toEqual([])
    },
  )

  it('스테이징 린트 두 단계는 저장소에 있는 같은 비타입 설정을 쓴다', () => {
    const typedConfig = path.basename(fileURLToPath(import.meta.resolve('#eslint-config')))

    expect(stagedConfig).not.toBe('')
    expect(configValue(eslintScriptArgv('lint:staged:check'))).toBe(stagedConfig)
    expect(existsSync(path.join(repositoryRoot, stagedConfig))).toBe(true)
    expect(stagedConfig).not.toBe(typedConfig)
  })

  it(
    '스테이징 설정은 타입 정보가 필요한 규칙 말고는 타입 인식 설정의 규칙을 모두 켠다',
    async () => {
      const staged = await loadStagedConfig()
      const files = await selectTrackedPaths(['**/*.{js,mjs,ts}'])

      expect(files.length).toBeGreaterThan(0)
      expect(await stagedRuleGaps(staged, files)).toEqual([])
    },
    STAGED_CONFIG_TIMEOUT_MS,
  )

  it.each<[string, FlatConfig[], string]>([
    ['빈 설정', [], 'scripts/lib/cliEntry.ts: 스테이징 설정이 이 파일을 뺀다.'],
    [
      '샘플 밖 파일 하나만 뺀 설정',
      [{ ignores: ['scripts/lib/git.ts'] }],
      'scripts/lib/git.ts: 스테이징 설정이 이 파일을 뺀다.',
    ],
    [
      '규칙은 켠 채 옵션을 약하게 바꾼 설정',
      [
        {
          files: ['**/*.ts'],
          rules: { '@typescript-eslint/no-unused-vars': ['error', { args: 'none' }] },
        },
      ],
      'scripts/lib/git.ts: @typescript-eslint/no-unused-vars',
    ],
  ])(
    '%s 은 스테이징 설정 대조에서 실패한다',
    async (_label, extra, gap) => {
      const staged = extra.length === 0 ? [] : [...(await loadStagedConfig()), ...extra]
      const files = ['scripts/lib/cliEntry.ts', 'scripts/lib/git.ts']

      expect(await stagedRuleGaps(staged, files)).toContain(gap)
    },
    STAGED_CONFIG_TIMEOUT_MS,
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

describe('게이트 스크립트의 약화를 공용 검사로 잡는다', () => {
  it.each<[AnalyzerGateScript, string, RegExp]>([
    ['lint', 'eslint .', /--max-warnings is absent/u],
    ['lint', 'eslint . --max-warnings=5', /--max-warnings differs/u],
    ['lint:strict', 'eslint . --max-warnings=0', /--rule is absent/u],
    ['lint:strict', 'eslint . --max-warnings=0 --rule import-x/no-cycle:warn', /--rule differs/u],
    ['lint', 'eslint . --max-warnings=0 --rule no-console:off', /--rule differs/u],
    ['lint', 'eslint . --max-warnings=0 --ignore-pattern scripts', /--ignore-pattern weakens/u],
    ['lint:staged:check', 'eslint --config other.config.ts --max-warnings=0', /--config differs/u],
    ['typecheck', 'tsc -p tsconfig.json', /--noEmit is absent/u],
    ['typecheck', 'tsc --noEmit -p tsconfig.json --skipLibCheck', /--skipLibCheck weakens/u],
    ['typecheck', 'tsc --noEmit -p other.json', /--project differs/u],
    ['secretlint', 'secretlint "**/*"', /--maskSecrets is absent/u],
    ['secretlint', 'secretlint --maskSecrets "scripts/**/*"', /target \*\*\/\* is absent/u],
    ['secretlint:staged', 'secretlint --maskSecrets --no-glob', /--no-gitignore is absent/u],
    ['knip', 'knip --no-exit-code', /--no-exit-code weakens/u],
    ['knip', 'knip || true', /swallow/u],
    ['jscpd', 'jscpd', /--config is absent/u],
    ['jscpd', 'jscpd --config .jscpd.json --threshold 100 || :', /swallow/u],
  ])('%s 를 `%s` 로 바꾸면 실패한다', (name, text, problem) => {
    const { findings } = definitionOutcome(withScript(name, text), name)

    expect(findings).toContainEqual(expect.stringMatching(problem))
  })

  it.each<[AnalyzerGateScript, string]>([
    ['lint', 'eslint . --max-warnings=0; true'],
    ['lint', 'eslint . --max-warnings=0 || exit 0'],
    ['typecheck', 'node scripts/typecheck.ts tsc --noEmit -p tsconfig.json'],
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

  it('더 엄격한 인자를 더한 스크립트는 통과한다', () => {
    const table = withScript('lint:fix', 'eslint . --fix --max-warnings=0 --no-inline-config')

    expect(definitionOutcome(table, 'lint:fix').findings).toEqual([])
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
// 옵션, ESLint 수정 모드·설정 교체·--quiet, knip·jscpd 추가 인자)과 prettier 분석기를 검사하면 그 정책으로
// 옮기고 지운다.
describe('공용이 못 막는 게이트 스크립트의 약화를 보강 규칙으로 잡는다', () => {
  it(
    '실제 게이트 스크립트는 보강 규칙을 지킨다',
    changeDetectorTest({
      reason:
        '필수(게이트 무력화 방지): 금지 인자가 없음을 확인한다. 들어가면 타입 검사·린트·시크릿·미사용 코드·중복·포맷 게이트가 통과한 채 검사를 건너뛴다. 실제 분석기를 저장소 전체에 돌려 확인하는 시험은 일반 테스트 시간 안에 들지 않는다.',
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
    ['lint', 'eslint . --config eslint.untyped.config.ts --max-warnings=0', /^--config:/u],
    ['lint:fix', 'eslint . --fix --no-config-lookup --max-warnings=0', /^--no-config-lookup:/u],
    ['lint', 'eslint . --max-warnings=0 --quiet', /^--quiet:/u],
    [
      'lint:staged:check',
      'eslint --config eslint.untyped.config.ts --fix --max-warnings=0',
      /^--fix:/u,
    ],
    [
      'lint:staged:check',
      'eslint --config eslint.untyped.config.ts --max-warnings=0 scripts',
      /^scripts:/u,
    ],
    ['lint:staged', 'eslint --config eslint.untyped.config.ts --fix --max-warnings=0 .', /^\.:/u],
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
      'secretlint --maskSecrets --no-glob --no-gitignore --secretlintignore x',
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
  ])('%s 를 `%s` 로 바꾸면 실패한다', (name, text, problem) => {
    expect(supplementFindings(withScript(name, text), name)).toContainEqual(
      expect.stringMatching(problem),
    )
  })

  it.each<[GateScript, string]>([
    ['typecheck', 'tsc --noEmit -p tsconfig.json'],
    ['lint:fix', 'eslint . --fix --max-warnings=0'],
    [
      'lint:staged',
      'eslint --config eslint.untyped.config.ts --fix --max-warnings 0 --no-warn-ignored',
    ],
    ['jscpd', 'jscpd --config .jscpd.json'],
    ['format:check', 'prettier --check .'],
    ['format:staged', 'prettier --write --ignore-unknown'],
  ])('%s 의 `%s` 는 보강 규칙을 지킨다', (name, text) => {
    expect(supplementFindings(withScript(name, text), name)).toEqual([])
  })
})
