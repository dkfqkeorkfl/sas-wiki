// 설정 파일과 package.json·Git 훅에 적힌 표현을 공용 텍스트 요구 조건 정책에 대조한다.
//   · 공용 정책(sas-devc common-ts 의 text-requirements 기본 정책)이 정하는 규칙마다 이 저장소의 어느
//     파일 어느 위치를 볼지(requests)를 연결한다. 요청이 빠진 활성 규칙은 공용 검사가 uncollected 로
//     실패시키므로, 공용 규칙이 늘면 이 가드가 요청을 더하기 전까지 실패한다.
//   · 이 저장소는 Stylelint 를 쓰지 않으므로 그 subject 는 끈다.
//   · 뮤테이션 점수 두 규칙은 공용 CLI 의 `--options` JSON 형태에 맞춰 프로젝트 정책
//     (harness/enforce/text-requirements.project.json)이 대체한다. 값 조건은 공용 규칙과 같다.
//   · jscpd 의 공용 단일 명령 규칙에는 첫 명령을 넘긴다. 두 설정의 연결 전체는 gateScripts 가 강제한다.
//   · 오류는 테스트 실패이고, 권장 위반(경고)은 출력만 한다.
//   · 공용 검사가 보지 않는 별칭 실행·사본 실행기의 실패 전달·도구의 실제 동작·훅과 CI 의 호출 지점은
//     gateScripts 가드가 본다.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { inspectTextRequirements } from '@sas/eslint-plugin-common-ts/core'
import { summarizeTextRequirements } from '@sas/eslint-plugin-common-ts/core/pure'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { expect, it } from 'vitest'
import { parse } from 'yaml'

import { readRepositoryJson, repositoryRoot } from '#harness/test-utils/repositoryPolicy'
import { assertObjectArray, assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type {
  TextRequirementEntry,
  TextRequirementFinding,
  TextRequirementRequest,
  TextRequirementResult,
  TextRequirementSummary,
  TextRequirementsInput,
} from '@sas/eslint-plugin-common-ts/core/pure'

const repositoryFile = (name: string) => path.join(repositoryRoot, name)

/** 공용 규칙을 대체하거나 더하는 이 저장소의 정책 파일. */
const projectPolicyFile = 'harness/enforce/text-requirements.project.json'
/** 공용 패키지 스크립트 정책. 프로젝트 정책이 대체한 규칙의 원래 조건을 읽는다. */
const sharedPackagePolicyFile =
  'harness/common-ts/dist/schemas/text-requirements.package.default.json'

// 한 줄에 적힌 설정 값을 잡는다. 뒤의 주석(위치 표식)까지 일치 범위에 넣는다.
const settingKey = (key: string) =>
  new RegExp(
    String.raw`^[ \t]*(?<quote>["']?)${key}\k<quote>[ \t]*:[ \t]*(?<value>[^,\r\n]+?)[ \t]*,?[ \t]*(?://[^\r\n]*)?$`,
    'mu',
  )

// 스크립트 하나의 JSON 원문(이스케이프 포함)을 잡는다. 뒤돌아보기가 일치를 서식화한 `scripts` 객체
// 안으로 한정하므로 같은 이름의 의존성은 잡지 않는다.
const packageScript = (key: string, firstCommand = false) =>
  new RegExp(
    String.raw`(?<=^[ \t]*"scripts"[ \t]*:[ \t]*\{(?:\r?\n[ \t]{4}[^\r\n]*)*\r?\n)[ \t]*"${key}"[ \t]*:[ \t]*"` +
      (firstCommand
        ? String.raw`(?<value>[^"&\r\n]+)(?= && |")`
        : String.raw`(?<value>(?:[^"\\\r\n]|\\.)*)"`),
    'mu',
  )

// 명령에 패턴이 든 모든 스크립트의 JSON 원문을 잡는다. 스크립트 이름과 관계없이 규칙이 판정한다.
const scriptsContaining = (pattern: string) =>
  new RegExp(
    String.raw`(?<=^[ \t]*"scripts"[ \t]*:[ \t]*\{(?:\r?\n[ \t]{4}[^\r\n]*)*\r?\n)[ \t]*"(?:[^"\\\r\n]|\\.)*"[ \t]*:[ \t]*"(?<value>(?:[^"\\\r\n]|\\.)*?${pattern}(?:[^"\\\r\n]|\\.)*)"`,
    'mu',
  )

// 명령을 독립된 단어로 실행하는 스크립트를 찾는다. 직접 실행이든 `pnpm exec`·`common-ts replica sync --run`
// 뒤든 같다. `vitest.config.ts`·`tsconfig.json` 같은 파일 이름은 세지 않는다.
const scriptsRunning = (command: string) =>
  scriptsContaining(String.raw`(?<![\w.-])${command}(?![\w.-])`)

// 명령을 `||` 로 이어 실패를 성공으로 바꿀 수 있는 스크립트와 주석이 아닌 훅 줄을 찾는다.
const scriptsWithFallback = scriptsContaining(String.raw`\|\|`)
const hookLinesWithFallback = /^(?![ \t]*#)(?<value>[^|\r\n]*(?:\|[^|\r\n]+)*\|\|[^\r\n]*)$/mu

// 설정 어디에서든 따옴표가 있든 없든 `key:` 선언을 찾는다. 한 줄 객체와 주석 안의 일치도 센다.
const anyDeclaration = (key: string) =>
  new RegExp(String.raw`(?<![\w$])(?<quote>["']?)${key}\k<quote>[ \t]*:`, 'u')

// 뮤테이션 스크립트의 하한 검사가 `--options` JSON 으로 넘기는 점수 하나를 잡는다. 수집기는 요청마다
// 일치 한 곳을 기대하므로 스크립트마다 요청을 따로 둔다. package.json 원문에서 JSON 의 따옴표는
// `\"` 로 이스케이프돼 있다.
const mutationScore = (script: string, name: string) =>
  new RegExp(
    String.raw`^[ \t]*"${script}"[ \t]*:[ \t]*"(?:[^"\\\r\n]|\\.)*?[ \t]--options[^\r\n]*?\\+"${name}\\+"[ \t]*:[ \t]*(?<value>[^,}\s\\'"]+)`,
    'mu',
  )

const hookConfig = 'lefthook.yml'
const pushScript = '.lefthook/pre-push/verify.sh'
const preCommitExecutionId = 'lefthook.pre-commit.execution'
const inlineSuppressionScript = 'secretlint:inline-suppression:staged'
const inlineSuppressionHookId = 'lefthook.commit-msg.secretlint-inline-suppression'

// 공용 규칙이 훅 작업과 훅 설정을 함께 판정하도록 훅 구역 전체를 잡는다.
const lefthookSection = (hook: 'pre-commit' | 'commit-msg') =>
  new RegExp(String.raw`^(?<value>${hook}:[^\r\n]*(?:\r?\n(?:[ \t#][^\r\n]*|(?=\r?\n)))*)`, 'mu')

const pnpmWorkspace = 'pnpm-workspace.yaml'
const packageManager = {
  id: 'pnpm.packageManager',
  regex: /^ {2}"packageManager"[ \t]*:[ \t]*"(?<value>[^"\r\n]*)"/mu,
}
const allowBuildsStart =
  /^(?:allowBuilds|"allowBuilds"|'allowBuilds')[ \t]*:[ \t]*(?:#[^\r\n]*)?\r?\n/mu
const allowBuildsEntry = / {2}[^ \t#\r\n][^\r\n]*/u
const yamlBlankOrComment = /[ \t]*(?:#[^\r\n]*)?/u
const allowBuildsLines = String.raw`(?:(?:${allowBuildsEntry.source}|${yamlBlankOrComment.source})\r?\n)*`
const lefthookBuildLine =
  / {2}(?:lefthook|"lefthook"|'lefthook')[ \t]*:[ \t]*(?<value>[^ \t#\r\n]+)(?:[ \t]+(?:#[^\r\n]*)?)?$/mu
// allowBuilds 의 직계 항목만 읽고 따옴표를 남겨, YAML 문자열이 true 로 통과하지 못하게 한다.
const lefthookBuild = {
  id: 'pnpm.allowBuilds.lefthook',
  regex: new RegExp(
    `(?<=${allowBuildsStart.source}${allowBuildsLines})${lefthookBuildLine.source}`,
    'mu',
  ),
}

// 루트 매니페스트의 형식을 갖춘 devDependencies 객체 안의 선언만 잡는다.
const developmentDependencyRequests = (subject: string, keys: readonly string[]) =>
  keys.map((key): TextRequirementRequest => ({
    id: `${subject}.devDependencies.${key}`,
    regex: new RegExp(
      String.raw`(?<=^ {2}"devDependencies"[ \t]*:[ \t]*\{(?:\r?\n {4}[^\r\n]*)*\r?\n) {4}"${key.replaceAll('.', '\\.')}"[ \t]*:[ \t]*"`,
      'mu',
    ),
  }))

// 줄 앞머리의 `key:` 선언을 찾는다. 제외 규칙은 선언의 존재만 보므로 콜론에서 멈춘다.
const declarationKey = (key: string) =>
  new RegExp(String.raw`^[ \t]*(?<quote>["']?)${key}\k<quote>[ \t]*:`, 'mu')

// `exclude:` 키와 그 다음 줄까지 잡는다. Prettier 가 여는 괄호 뒤의 주석을 다음 줄로 옮겨도 위치
// 표식이 일치 범위에 든다.
const excludeDeclaration = /^[ \t]*exclude[ \t]*:[^\r\n]*(?:\r?\n[^\r\n]*)?/mu

// ignore 파일에서 정확히 `node_modules/` 인 줄을 찾는다.
const nodeModulesLine = /^node_modules\/(?=\r?$)/mu

// Secretlint JSON 설정의 모든 `"disabled": 값` 쌍을 잡는다. 한 줄로 쓴 규칙 객체도 포함한다.
const disabledSwitch = /"disabled"\s*:\s*(?<value>[^,\s}\]]+)/u

// ESLint 설정 파일에 직접 적은 `no-use` 규칙의 값(심각도와 허용 목록)을 잡는다. 여러 줄로 나뉜
// 중첩 배열도 한 값으로 읽는다. 팩터리 호출이나 스프레드로 조합하면 일치하지 않는다.
const eslintNoUseKey =
  /^[ \t]*(?<quote>['"])@eslint-community\/eslint-comments\/no-use\k<quote>\s*:/mu
const eslintRuleValue = /(?<value>(?:\s*\[(?:[^[\]]|\[[^[\]]*\])*\])?[^,}\r\n]*)/u
const eslintNoUseSetting = new RegExp(eslintNoUseKey.source + eslintRuleValue.source, 'mu')

type GuardRequests = TextRequirementsInput['requests']

const settingRequests = (ids: Readonly<Record<string, string>>): TextRequirementRequest[] =>
  Object.entries(ids).map(([id, key]) => ({ id, regex: settingKey(key) }))

const declarationRequests = (ids: Readonly<Record<string, string>>): TextRequirementRequest[] =>
  Object.entries(ids).map(([id, key]) => ({ id, regex: declarationKey(key) }))

const ignoreFileRequest = (id: string): TextRequirementRequest => ({ id, regex: nodeModulesLine })

const scriptRequests = (subject: string, keys: readonly string[]): TextRequirementRequest[] =>
  keys.map((key) => ({ id: `${subject}.scripts.${key}`, regex: packageScript(key) }))

const forbiddenDeclarationRequests = (
  ids: Readonly<Record<string, string>>,
): TextRequirementRequest[] =>
  Object.entries(ids).map(([id, key]) => ({ id, regex: anyDeclaration(key) }))

const mutationExclusionRequests = (): TextRequirementRequest[] =>
  forbiddenDeclarationRequests({
    'stryker.excludedMutations': 'excludedMutations',
    'stryker.ignorers': 'ignorers',
  })

// pnpm-workspace.yaml 의 packages 가 고르는 매니페스트. 이 저장소는 루트('.') 하나다. 설치본
// harness/common-ts/package.json 은 workspace 패키지가 아니라 상류가 소유하는 파일 의존성이다.
const rootManifest = 'package.json'
const workspaceManifests = [rootManifest]

// 도구를 실행하는 package.json 스크립트를 이름과 관계없이 도구의 금지 옵션 규칙에 넘긴다.
const forbiddenOptionRequest = (subject: string, command: string): TextRequirementRequest => ({
  id: `${subject}.scripts.forbiddenOptions`,
  regex: scriptsRunning(command),
})

const strykerRequests = (): TextRequirementRequest[] =>
  settingRequests({
    'stryker.ignoreStatic': 'ignoreStatic',
    'stryker.coverageAnalysis': 'coverageAnalysis',
  })

const failureSwallowing = (regex: RegExp): TextRequirementRequest => ({
  id: 'scripts.failureSwallowing',
  regex,
})

const mutationScripts = [
  'test:mutation:ci',
  'test:mutation:force',
  'test:harness:mutation',
  'test:harness:mutation:force',
  'test:mutation:all',
]

const ciZizmorStep = {
  id: 'ci.run.zizmor',
  regex: /^[ \t]*(?:-[ \t]+)?run:[^#\r\n]*[ \t]zizmor(?=[ \t]|$)[^\r\n]*$/mu,
}
const ciActionlintStep = {
  id: 'ci.run.actionlint',
  regex: /^[ \t]*(?:-[ \t]+)?run:[^#\r\n]*[ \t]actionlint(?=[ \t]|$)[^\r\n]*$/mu,
}
const ciWorkflowLintStepStart =
  /^(?<indent> *)- name: Workflow (?:security \(zizmor\)|syntax \(actionlint\))[ \t]*\r?\n/u.source
// 단계 본문에는 빈 줄이나 더 들여 쓴 줄이 올 수 있다. 다른 목록 항목이 오면 끝난다.
const ciWorkflowLintStepBody = String.raw`(?: *\r?\n|\k<indent> +\S.*\r?\n)*?`
const ciWorkflowLintContinueOnError = {
  id: 'ci.workflowLint.continueOnError',
  regex: new RegExp(
    ciWorkflowLintStepStart +
      ciWorkflowLintStepBody +
      String.raw`\k<indent> {2}continue-on-error[ \t]*:[^\r\n]*`,
    'mu',
  ),
}

// 이 저장소가 쓰는 공용 subject 와 그 규칙을 수집하는 요청. 요청은 읽을 파일 아래에 적는다.
const requestsBySubject = {
  ci: (): GuardRequests => ({
    [repositoryFile('.github/workflows/ci.yml')]: [
      {
        id: 'ci.run.test:ci',
        regex: /^[ \t]*run:[ \t]*(?<value>pnpm run test:ci)(?:[ \t]*#[^\r\n]*)?$/mu,
      },
      {
        id: 'ci.env.VITEST_MAX_WORKERS',
        regex: /^[ \t]*VITEST_MAX_WORKERS:[ \t]*(?<value>[^#\s]+)[ \t]*(?:#[^\r\n]*)?$/mu,
      },
      ciZizmorStep,
      ciActionlintStep,
      ciWorkflowLintContinueOnError,
    ],
  }),
  unicorn: (): GuardRequests => ({
    [repositoryFile('eslint.config.ts')]: [
      { id: 'unicorn.preset', regex: /^[ \t]*unicorn\.configs\.(?<value>\w+)/mu },
    ],
  }),
  vitest: (): GuardRequests => ({
    [repositoryFile('vitest.config.ts')]: [
      ...settingRequests({
        'vitest.maxWorkers': 'maxWorkers',
        'vitest.restoreMocks': 'restoreMocks',
        'vitest.unstubEnvs': 'unstubEnvs',
        'vitest.unstubGlobals': 'unstubGlobals',
        // 엄격 실행은 기본 설정의 coverage 를 펼쳐 쓰므로 하한은 기본 설정 파일에 있다.
        'vitest.strict.coverage.thresholds.lines': 'lines',
        'vitest.strict.coverage.thresholds.functions': 'functions',
        'vitest.strict.coverage.thresholds.branches': 'branches',
        'vitest.strict.coverage.thresholds.statements': 'statements',
        // 파일별 하한은 같은 키 이름을 쓴다. 설정 줄의 위치 표식이 전체 하한과 구분한다.
        'vitest.strict.coverage.thresholds.perFile.lines': 'lines',
        'vitest.strict.coverage.thresholds.perFile.functions': 'functions',
        'vitest.strict.coverage.thresholds.perFile.branches': 'branches',
        'vitest.strict.coverage.thresholds.perFile.statements': 'statements',
      }),
      // vitest.config.ts 는 exclude 를 여러 곳에 선언한다. 위치 표식이 scripts 프로젝트의 테스트
      // exclude 와 coverage exclude 를 고른다.
      ...['vitest.exclude', 'vitest.coverage.exclude'].map((id) => ({
        id,
        regex: excludeDeclaration,
      })),
    ],
    ...Object.fromEntries(
      [
        'vitest.config.ts',
        'vitest.config.strict.ts',
        'vitest.config.strict-harness.ts',
        'vitest.config.mutation.ts',
        'vitest.config.mutation-harness.ts',
        'vitest.config.mutation-all.ts',
      ]
        .filter((file) => file !== 'vitest.config.ts' && file !== 'vitest.config.strict.ts')
        .map((file) => [
          repositoryFile(file),
          settingRequests({ 'vitest.maxWorkers': 'maxWorkers' }),
        ]),
    ),
    [repositoryFile('vitest.config.strict.ts')]: settingRequests({
      'vitest.maxWorkers': 'maxWorkers',
      'vitest.strict.coverage.enabled': 'enabled',
      'vitest.strict.sequence.shuffle.files': 'files',
      'vitest.strict.sequence.shuffle.tests': 'tests',
    }),
    [repositoryFile(rootManifest)]: [
      ...scriptRequests('vitest', [
        'test',
        'test:watch',
        'test:ci',
        'test:strict',
        'test:harness',
        'test:harness:enforce',
        'test:harness:self',
        'test:harness:strict',
      ]),
      forbiddenOptionRequest('vitest', 'vitest'),
      { id: 'vitest.scripts.fixedWorkers', regex: scriptsContaining('vitest') },
    ],
  }),
  stryker: (): GuardRequests => ({
    [repositoryFile('stryker.config.ts')]: [
      ...strykerRequests(),
      { id: 'stryker.concurrency', regex: settingKey('concurrency') },
      ...declarationRequests({ 'stryker.ignorePatterns': 'ignorePatterns' }),
      ...mutationExclusionRequests(),
    ],
    ...Object.fromEntries(
      ['stryker.config.harness.ts', 'stryker.config.all.ts'].map((file) => [
        repositoryFile(file),
        [
          ...mutationExclusionRequests(),
          ...settingRequests({ 'stryker.concurrency': 'concurrency' }),
        ],
      ]),
    ),
    [repositoryFile(rootManifest)]: [
      ...scriptRequests('stryker', [
        'test:mutation',
        'test:harness:mutation',
        'test:mutation:all',
        'test:mutation:ci',
        'test:mutation:force',
        'test:harness:mutation:force',
      ]),
      forbiddenOptionRequest('stryker', 'stryker'),
      { id: 'stryker.scripts.fixedConcurrency', regex: scriptsContaining('stryker') },
      ...mutationScripts.flatMap((script) =>
        ['floor', 'recommended'].map((name) => ({
          id: `stryker.${name}`,
          regex: mutationScore(script, name),
        })),
      ),
    ],
  }),
  typescript: (): GuardRequests => ({
    [repositoryFile('tsconfig.json')]: [
      ...settingRequests({ 'typescript.strict': 'strict' }),
      ...declarationRequests({ 'typescript.exclude': 'exclude' }),
    ],
    [repositoryFile(rootManifest)]: [
      ...scriptRequests('typescript', ['typecheck']),
      forbiddenOptionRequest('typescript', 'tsc'),
    ],
  }),
  prettier: (): GuardRequests => ({
    [repositoryFile('.prettierrc.json')]: settingRequests({ 'prettier.endOfLine': 'endOfLine' }),
    [repositoryFile('.prettierignore')]: [ignoreFileRequest('prettier.ignoreFile')],
    [repositoryFile(rootManifest)]: [
      ...scriptRequests('prettier', ['format', 'format:check', 'format:staged']),
      ...developmentDependencyRequests('prettier', ['prettier', 'eslint-config-prettier']),
    ],
  }),
  eslint: (): GuardRequests => ({
    [repositoryFile('eslint.config.ts')]: [
      { id: 'eslint.globalIgnores', regex: /^[ \t]*globalIgnores\(/mu },
      { id: 'eslint.comments.no-use', regex: eslintNoUseSetting },
    ],
    [repositoryFile(rootManifest)]: [
      ...developmentDependencyRequests('eslint', [
        'eslint',
        '@eslint/markdown',
        'eslint-plugin-jsonc',
      ]),
      ...scriptRequests('eslint', [
        'lint',
        'lint:strict',
        'lint:fix',
        'lint:staged',
        'lint:staged:check',
      ]),
      forbiddenOptionRequest('eslint', 'eslint'),
      { id: 'eslint.scripts.forbiddenRuleSeverity', regex: scriptsRunning('eslint') },
    ],
  }),
  knip: (): GuardRequests => ({
    [repositoryFile(rootManifest)]: [
      ...scriptRequests('knip', ['knip']),
      forbiddenOptionRequest('knip', 'knip'),
    ],
    [repositoryFile('knip.config.ts')]: forbiddenDeclarationRequests({
      'knip.rules': 'rules',
      'knip.include': 'include',
      'knip.exclude': 'exclude',
    }),
  }),
  jscpd: (): GuardRequests => ({
    ...Object.fromEntries(
      ['.jscpd.json', '.jscpd.boundaries.json'].map((file) => [
        repositoryFile(file),
        [
          ...declarationRequests({ 'jscpd.ignore': 'ignore' }),
          ...settingRequests({
            'jscpd.minTokens': 'minTokens',
            'jscpd.minLines': 'minLines',
            'jscpd.exitCode': 'exitCode',
          }),
          ...forbiddenDeclarationRequests({
            'jscpd.baseline': 'baseline',
            'jscpd.failOnNewClones': 'failOnNewClones',
            'jscpd.baselineFromRef': 'baselineFromRef',
          }),
        ],
      ]),
    ),
    [repositoryFile(rootManifest)]: [
      // 공용 고정 규칙은 첫 중복 검사만 본다. gateScripts 가 두 명령 모두와 && 연결을 검사한다.
      { id: 'jscpd.scripts.dup:report', regex: packageScript('dup:report', true) },
      forbiddenOptionRequest('jscpd', 'jscpd'),
    ],
  }),
  secretlint: (): GuardRequests => ({
    [repositoryFile('.secretlintignore')]: [ignoreFileRequest('secretlint.ignoreFile')],
    [repositoryFile('.secretlintrc.json')]: [
      { id: 'secretlint.rules.disabled', regex: disabledSwitch },
    ],
    [repositoryFile(rootManifest)]: [
      ...developmentDependencyRequests('secretlint', ['secretlint']),
      ...scriptRequests('secretlint', [
        'secretlint',
        'secretlint:staged',
        'secretlint:inline-suppression:staged',
      ]),
      forbiddenOptionRequest('secretlint', 'secretlint'),
    ],
  }),
  lefthook: (): GuardRequests => ({
    [repositoryFile(hookConfig)]: [
      {
        id: 'lefthook.assert_lefthook_installed',
        regex: /^assert_lefthook_installed[ \t]*:[ \t]*(?<value>[^ \t#\r\n]+)/mu,
      },
      { id: preCommitExecutionId, regex: lefthookSection('pre-commit') },
      { id: 'lefthook.pre-commit.markdown', regex: lefthookSection('pre-commit') },
      { id: inlineSuppressionHookId, regex: lefthookSection('commit-msg') },
    ],
    [repositoryFile(rootManifest)]: developmentDependencyRequests('lefthook', ['lefthook']),
  }),
  pnpm: (): GuardRequests => ({
    [repositoryFile(rootManifest)]: [packageManager],
    [repositoryFile(pnpmWorkspace)]: [lefthookBuild],
  }),
  scripts: (): GuardRequests => ({
    [repositoryFile(rootManifest)]: [failureSwallowing(scriptsWithFallback)],
    [repositoryFile(hookConfig)]: [failureSwallowing(hookLinesWithFallback)],
    [repositoryFile(pushScript)]: [failureSwallowing(hookLinesWithFallback)],
  }),
}

type GuardedSubject = keyof typeof requestsBySubject

const guardedSubjects = Object.keys(requestsBySubject).filter((name): name is GuardedSubject =>
  Object.hasOwn(requestsBySubject, name),
)
/** 이 저장소가 쓰지 않는 도구의 subject. 요청 없이 꺼 둔다. */
const unusedSubjects = ['stylelint', 'playwright']

/** 이 저장소가 의도적으로 요청하지 않는 공용 규칙과 그 사유. 사유는 보고에 정보로 남는다. */
const ignoredRules: Partial<Record<GuardedSubject, Record<string, string>>> = {
  ci: {
    'ci.run.test:mutation:ci': '뮤테이션은 PR 직전 수동으로 실행한다. CI 에서는 실행하지 않는다.',
  },
}

/** 프로젝트 정책을 늘 함께 읽어 공용 검사를 부른다. 지정한 subject 밖은 모두 끈다. */
function inspectSubject(subject: GuardedSubject, requests: GuardRequests) {
  return inspectTextRequirements({
    additionalFiles: [repositoryFile(projectPolicyFile)],
    ...(ignoredRules[subject] !== undefined && { ignore: ignoredRules[subject] }),
    disabledSubjects: [...unusedSubjects, ...guardedSubjects.filter((other) => other !== subject)],
    requests,
  })
}

// 요청의 파일 키를 임시 루트 아래로 옮겨 시험 입력이 이 저장소의 파일을 대신하게 하고, 지정한 규칙의
// 요청만 남긴다.
const relocatedRequests = (
  requests: GuardRequests,
  root: string,
  ids: ReadonlySet<string>,
): GuardRequests =>
  Object.fromEntries(
    Object.entries(requests)
      .map(
        ([file, listed]) =>
          [
            path.join(root, path.relative(repositoryRoot, file)),
            listed.filter(({ id }) => ids.has(id)),
          ] as const,
      )
      .filter(([, listed]) => listed.length > 0),
  )

const ignoreDeclarationReason =
  '도구의 제외 선언은 이 저장소가 Git 서브모듈 폴더(sas-devc)를 나열하는 곳이다. 선언이 없으면 자체 검사를 가진 서브모듈의 파일이 이 저장소의 검사에 들어오고, 선언이 빠진 것을 알아채는 다른 테스트는 없다.'
const forbiddenOptionReason =
  '도구를 실행하는 어떤 스크립트도 발견을 숨기거나 검사를 건너뛰거나 실패를 끄는 옵션을 넘기지 않는다. 그런 옵션이 들어가면 훅과 CI 가 문제가 남은 채 통과하고, 이 스크립트들을 실행해 보는 테스트는 없다. '

/** 경고 하나를 테스트 출력용으로 적는다. 요약에는 줄 번호가 없으므로 해당 항목에서 가져온다. */
function describeWarning(
  finding: TextRequirementFinding,
  entries: readonly TextRequirementEntry[],
): string {
  const entry = entries.find(({ id, file }) => id === finding.id && file === finding.path)
  const lines = entry?.matches?.map(({ line }) => `:${String(line)}`).join(',') ?? ''
  const place = finding.path === '' ? '' : ` at ${finding.path}${lines}`
  return `[warning] ${finding.id ?? 'unknown rule'} (subject: ${finding.subject ?? 'unknown'})${place}: ${finding.message}`
}

/** 경고는 테스트 출력에 찍고 요약을 돌려준다. 경고는 테스트를 실패시키지 않는다. */
function summarizeWithWarnings(result: TextRequirementResult): TextRequirementSummary {
  const summary = summarizeTextRequirements(result)
  const entries = result.ok ? result.value.entries : []
  for (const finding of summary.warnings) console.warn(describeWarning(finding, entries))
  return summary
}

/** 실제 저장소 파일에 한 subject 의 요청을 판정한 오류. */
async function subjectErrors(subject: GuardedSubject): Promise<TextRequirementFinding[]> {
  const details = await inspectSubject(subject, requestsBySubject[subject]())
  return summarizeWithWarnings(details).errors
}

it('CI 는 제자리 테스트 진입점을 호출하고 작업자 수를 단계 환경에 둔다', async () => {
  expect(await subjectErrors('ci')).toEqual([])
})

it(
  'Vitest 설정·제외·진입 스크립트와 스크립트 옵션이 공용 정책을 지킨다',
  changeDetectorTest({
    reason:
      forbiddenOptionReason +
      '공용 Vitest lint 규칙은 수동 복구를 막고 러너가 스파이·환경 변수·전역 대체를 되돌린다고 전제한다. 이 설정이 바뀌면 상태가 테스트 사이로 새어 결과가 순서에 좌우된다. 엄격 실행은 커버리지를 재고 파일·테스트 순서를 섞어 순서 의존을 드러내야 하고, 훅과 CI 는 테스트 진입 스크립트를 이름으로 부른다. 일반 테스트는 이 설정이 없어도 통과하므로 제거를 알아채는 것은 이 검사뿐이다. ' +
      ignoreDeclarationReason,
  }),
  async () => {
    expect(await subjectErrors('vitest')).toEqual([])
  },
)

it(
  'Stryker 설정·제외 패턴·변이 집합·점수와 스크립트 옵션이 뮤테이션 실행의 범위를 지킨다',
  changeDetectorTest({
    reason:
      forbiddenOptionReason +
      '커버리지 분석을 끄면 변이마다 전체 테스트를 돌고, all 은 커버된 변이마다 전체를 돌아 실행 시간이 크게 는다. 일반 테스트는 이를 재지 않는다. 뮤테이션 진입 스크립트와 점수 하한이 뮤테이션 실행을 판정하며 일반 테스트는 그것을 실행하지 않는다. 제외한 변이 종류는 만들어지지 않고 ignorer 플러그인은 변이를 Ignored 로 표시하므로, 어느 설정에서든 그 선언은 아무것도 시험하지 않고 점수를 올린다. ' +
      ignoreDeclarationReason,
  }),
  async () => {
    expect(await subjectErrors('stryker')).toEqual([])
  },
)

it(
  '엄격한 타입 검사·그 제외·진입 스크립트와 스크립트 옵션을 지킨다',
  changeDetectorTest({
    reason:
      forbiddenOptionReason +
      'strict 를 끄면 null·암묵적 any 오류가 타입 검사에서 사라지고 테스트는 그것을 보고하지 않는다. 훅과 CI 는 typecheck 스크립트를 이름으로 부른다. ' +
      ignoreDeclarationReason,
  }),
  async () => {
    expect(await subjectErrors('typescript')).toEqual([])
  },
)

it(
  'Prettier 줄 끝·ignore 파일·포맷 스크립트를 지킨다',
  changeDetectorTest({
    reason:
      '.editorconfig 의 end_of_line 이 Prettier 가 쓰는 줄 끝을 바꿀 수 있고, 섞인 줄 끝은 다른 플랫폼 기여자가 포맷할 때마다 모든 파일을 흔든다. 포맷 스크립트는 훅과 CI 가 부르는 것이다. ' +
      ignoreDeclarationReason,
  }),
  async () => {
    expect(await subjectErrors('prettier')).toEqual([])
  },
)

it(
  'ESLint 전역 제외와, 파일을 고치거나 발견을 숨기지 않고 경고에서 실패하는 스크립트를 지킨다',
  changeDetectorTest({
    reason:
      forbiddenOptionReason +
      '파일을 고치는 검사 스크립트는 자신이 확인하는 트리를 바꾸고, 경고를 허용하는 스크립트는 경고가 쌓이는 것을 놓친다. 훅과 CI 가 이 스크립트에 기대며 테스트는 그것을 실행하지 않는다. ' +
      ignoreDeclarationReason,
  }),
  async () => {
    expect(await subjectErrors('eslint')).toEqual([])
  },
)

it(
  'Knip 진입 스크립트·옵션과 보고하는 모든 문제 유형을 지킨다',
  changeDetectorTest({
    reason:
      forbiddenOptionReason +
      'CI 는 쓰지 않는 파일·의존성·export 를 보고하려고 knip 스크립트를 이름으로 부르고, 테스트는 그것을 실행하지 않는다. Knip 설정의 rules·include·exclude 는 문제 유형을 저장소 전체에서 꺼, 검사가 통과한 채 미사용 코드가 보고되지 않는다.',
  }),
  async () => {
    expect(await subjectErrors('knip')).toEqual([])
  },
)

it(
  '중복 코드 보고 스크립트·옵션·제외 목록을 지키고 최소 중복 크기를 수집한다',
  changeDetectorTest({
    reason:
      forbiddenOptionReason +
      'CI 는 저장소 설정으로 중복 코드를 보고하려고 중복 스크립트를 부르고, 테스트는 그것을 실행하지 않는다. jscpd 기본값보다 큰 최소 크기는 작은 중복을 보고에서 숨기고, 기준선은 중복을 새것과 기존 것으로 나눠 새 중복만 실패하게 하며, 종료 코드 0 은 무엇을 찾든 통과시킨다. ' +
      ignoreDeclarationReason,
  }),
  async () => {
    expect(await subjectErrors('jscpd')).toEqual([])
  },
)

it(
  '모든 파일과 스테이징 파일의 시크릿 검사 스크립트·옵션·ignore 파일과 모든 검사 규칙의 활성을 지킨다',
  changeDetectorTest({
    reason:
      forbiddenOptionReason +
      '시크릿 검사는 모든 파일과 커밋마다 스테이징한 파일을 덮어야 한다. 좁은 스크립트는 자격증명이 이력에 닿게 하고, 이 스크립트를 실행해 보는 테스트는 없다. 꺼진 Secretlint 규칙은 검사가 통과한 채 그 종류의 시크릿을 더는 찾지 않는다. ' +
      ignoreDeclarationReason,
  }),
  async () => {
    expect(await subjectErrors('secretlint')).toEqual([])
  },
)

it(
  '워크스페이스의 훅에 공용 설치·실행·억제 표식 정책을 적용한다',
  changeDetectorTest({
    reason:
      'Lefthook 이 devDependency 로 있어야 설치할 때 Git 훅이 등록되고, 훅 작업이 설정에 남아 있는 동안만 커밋이 억제 표식 검사를 받는다. 테스트는 워크스페이스를 설치하거나 훅을 실행하지 않는다.',
  }),
  async () => {
    expect(await subjectErrors('lefthook')).toEqual([])
  },
)

it(
  '워크스페이스에 공용 pnpm 패키지 관리자·Lefthook 빌드 정책을 적용한다',
  changeDetectorTest({
    reason:
      '개발 스크립트가 pnpm 을 쓰고, Git 훅을 등록하려면 Lefthook 의 설치 스크립트가 실행돼야 한다. 테스트는 워크스페이스를 설치하거나 훅을 등록하지 않는다.',
  }),
  async () => {
    expect(await subjectErrors('pnpm')).toEqual([])
  },
)

it(
  '패키지 스크립트와 Git 훅이 실패한 명령을 성공으로 바꾸지 않는다',
  changeDetectorTest({
    reason:
      '명령 뒤의 `|| true` 는 명령이 실패해도 성공을 알려, 도구가 문제를 찾았는데도 훅이나 CI 단계가 통과한다. 이 스크립트와 훅을 실행해 보는 테스트는 없다.',
  }),
  async () => {
    expect(await subjectErrors('scripts')).toEqual([])
  },
)

it('pnpm workspace 가 고르는 매니페스트를 모두 요청한다', async () => {
  const workspace: unknown = parse(await readFile(repositoryFile('pnpm-workspace.yaml'), 'utf8'))
  assertObjectRecord(workspace)
  const { packages } = workspace
  assert.ok(Array.isArray(packages))
  const manifests = packages.map((entry: unknown) => {
    assert.ok(typeof entry === 'string' && !/[*?[{]/u.test(entry), `glob 패키지 ${String(entry)}`)
    return path.posix.join(entry, 'package.json')
  })

  expect(new Set(manifests)).toEqual(new Set(workspaceManifests))
})

it('프로젝트 정책이 대체한 공용 규칙은 공용 규칙과 같은 수준·값 조건을 쓴다', async () => {
  const details = await inspectSubject('stryker', requestsBySubject.stryker())
  assert.ok(details.ok, JSON.stringify(details))
  const replaced = new Set(
    details.value.entries
      .filter(({ replacesShared }) => replacesShared === true)
      .map(({ id }) => id),
  )
  const project = readRepositoryJson(projectPolicyFile)
  assertObjectRecord(project)
  assertObjectArray(project.rules)
  const shared = readRepositoryJson(sharedPackagePolicyFile)
  assertObjectRecord(shared)
  assertObjectArray(shared.rules)
  const sharedById = new Map(shared.rules.map((rule) => [rule.id, rule]))

  expect(replaced.size).toBeGreaterThan(0)
  for (const rule of project.rules) {
    expect(replaced, `${String(rule.id)} 는 공용 규칙을 대체하지 않는다.`).toContain(rule.id)
    const original = sharedById.get(rule.id)
    assert.ok(original, `${String(rule.id)} 가 공용 패키지 정책에 없다.`)
    expect({ level: rule.level, valuePattern: rule.valuePattern }).toEqual({
      level: original.level,
      valuePattern: original.valuePattern,
    })
  }
})

it('중복 검사의 공용 단일 명령 요청에는 첫 설정을 빠짐없이 넘긴다', () => {
  const command = 'jscpd --config .jscpd.json && jscpd --config .jscpd.boundaries.json'
  const manifest = fixturePackageJson({ 'dup:report': command })
  expect(capturedValues(packageScript('dup:report', true), manifest)).toEqual([
    'jscpd --config .jscpd.json',
  ])
  expect(capturedValues(scriptsRunning('jscpd'), manifest)).toEqual([command])
})

const mutationExclusionIds = new Set(['stryker.excludedMutations', 'stryker.ignorers'])
const strykerConfigNames = [
  'stryker.config.ts',
  'stryker.config.harness.ts',
  'stryker.config.all.ts',
]
const cleanStrykerConfig = "export default { testRunner: 'vitest' }\n"

const forbiddenDeclarations = [
  [
    '최상위 excludedMutations 목록',
    "export default {\n  excludedMutations: ['BooleanLiteral'],\n}\n",
    'stryker.excludedMutations',
  ],
  [
    '여러 줄 mutator 아래 excludedMutations',
    "export default {\n  mutator: {\n    excludedMutations: ['StringLiteral'],\n  },\n}\n",
    'stryker.excludedMutations',
  ],
  [
    '한 줄 mutator 아래 excludedMutations',
    "export default {\n  mutator: { excludedMutations: ['StringLiteral'] },\n}\n",
    'stryker.excludedMutations',
  ],
  [
    '따옴표 친 excludedMutations 키',
    'export default {\n  "excludedMutations": [],\n}\n',
    'stryker.excludedMutations',
  ],
  ['ignorers 플러그인 목록', "export default {\n  ignorers: ['angular'],\n}\n", 'stryker.ignorers'],
  [
    '한 줄 설정의 ignorers',
    "export default { ...base, ignorers: ['angular'] }\n",
    'stryker.ignorers',
  ],
  ['따옴표 친 ignorers 키', "export default {\n  'ignorers': [],\n}\n", 'stryker.ignorers'],
] as const

it.each(
  strykerConfigNames.flatMap((name) =>
    forbiddenDeclarations.map(([label, text, id]) => [name, label, text, id] as const),
  ),
)('%s 의 %s 를 금지한다', async (name, _label, text, id) => {
  const root = await mkdtemp(path.join(tmpdir(), 'stryker-mutation-exclusions-'))
  try {
    for (const other of strykerConfigNames)
      await writeFile(path.join(root, other), other === name ? text : cleanStrykerConfig)
    const details = await inspectSubject(
      'stryker',
      relocatedRequests(requestsBySubject.stryker(), root, mutationExclusionIds),
    )
    const summary = summarizeTextRequirements(details)
    const exclusionFindings = (findings: TextRequirementFinding[]) =>
      findings.filter(({ id }) => id !== undefined && mutationExclusionIds.has(id))

    expect(exclusionFindings(summary.errors)).toEqual([
      expect.objectContaining({ id, status: 'prohibited', path: path.join(root, name) }),
    ])
    // 모든 설정에 두 규칙을 요청하므로 위반한 한 요청을 제외하고 통과한다.
    expect(exclusionFindings(summary.passed)).toHaveLength(
      strykerConfigNames.length * mutationExclusionIds.size - 1,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

const strykerConfigIds = new Set(['stryker.ignoreStatic', 'stryker.coverageAnalysis'])
const configFindings = (findings: TextRequirementFinding[]) =>
  findings.filter(({ id }) => id !== undefined && strykerConfigIds.has(id))

it.each([
  ["coverageAnalysis: 'off', // note", "'off'"],
  ["coverageAnalysis: 'all', // note", "'all'"],
  ["coverageAnalysis: 'off' // note", "'off'"],
  ["'coverageAnalysis': 'off',", "'off'"],
  [`"coverageAnalysis": 'all',`, "'all'"],
])('%s 를 수집해 금지한다', async (line, value) => {
  expect(settingKey('coverageAnalysis').exec(line)?.groups?.value).toBe(value)

  const root = await mkdtemp(path.join(tmpdir(), 'stryker-text-requirements-'))
  try {
    const file = path.join(root, 'stryker.config.ts')
    await writeFile(
      file,
      [
        'export default {',
        '  ignoreStatic: false,',
        '  ignoreStatic: true, // @text-requirements stryker.ignoreStatic',
        `  ${line}`,
        '}',
      ].join('\n'),
    )
    const details = await inspectTextRequirements({
      disabledSubjects: ['vitest'],
      requests: { [file]: strykerRequests() },
    })
    const summary = summarizeTextRequirements(details)

    expect(configFindings(summary.errors)).toEqual([
      expect.objectContaining({ id: 'stryker.coverageAnalysis', status: 'prohibited' }),
    ])
    expect(configFindings(summary.passed)).toEqual([
      expect.objectContaining({ id: 'stryker.ignoreStatic', status: 'pass' }),
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

// 요청이 파일 전체에서 일치를 모두 모으듯 일치마다 값을 나열한다.
const capturedValues = (regex: RegExp, text: string) =>
  text
    .matchAll(new RegExp(regex, 'gmu'))
    .map(({ groups }) => groups?.value)
    .toArray()

it.each([
  ['knip', 'knip'],
  ['secretlint', String.raw`secretlint --maskSecrets \"**/*\"`],
])('%s 스크립트를 잡고 같은 이름의 의존성은 잡지 않는다', (key, value) => {
  const text = [
    '{',
    '  "scripts": {',
    `    "${key}": "${value}"`,
    '  },',
    '  "devDependencies": {',
    `    "${key}": "1.0.0"`,
    '  }',
    '}',
    '',
  ].join('\n')

  expect(capturedValues(packageScript(key), text)).toEqual([value])
})

const stagedSuppression = `pnpm run ${inlineSuppressionScript}`

it('선택한 Lefthook 구역만 잡고 이웃한 훅은 잡지 않는다', () => {
  const commitMessage = [
    'commit-msg:',
    '  jobs:',
    `    - run: ${stagedSuppression}`,
    '      skip: merge',
  ].join('\n')
  const text = [
    '# commit-msg:',
    'pre-commit:',
    '  piped: true',
    commitMessage,
    'pre-push:',
    '  jobs:',
    '    - run: pnpm run typecheck',
  ].join('\n')

  expect(capturedValues(lefthookSection('commit-msg'), text)).toEqual([commitMessage])
})

it.each([
  [`  jobs:\n    - run: ${stagedSuppression}`, 'pass'],
  [`  jobs:\n    - run: ${stagedSuppression} {1}`, 'mismatch'],
  [`  jobs:\n    - run: ${stagedSuppression}\n      skip: merge`, 'mismatch'],
  [`  jobs:\n    - args: 'file.md'\n      run: ${stagedSuppression}`, 'mismatch'],
  [`  args: 'file.md'\n  jobs:\n    - run: ${stagedSuppression}`, 'mismatch'],
  ['  jobs:\n    - run: pnpm run secretlint:staged', 'mismatch'],
] as const)('스테이징 억제 표식 훅 %j 을 %s 로 판정한다', async (hook, status) => {
  const found = await relocatedFindings('lefthook', new Set([inlineSuppressionHookId]), {
    [hookConfig]: `commit-msg:\n${hook}\n`,
  })
  const hookFinding = { id: inlineSuppressionHookId, status, file: hookConfig }
  expect(found).toEqual({
    errors: status === 'mismatch' ? [hookFinding] : [],
    warnings: [],
    passed: status === 'pass' ? [hookFinding] : [],
  })
})

it('한 줄이든 여러 줄이든 Secretlint 규칙마다 disabled 값을 잡는다', () => {
  const text = [
    '{',
    '  "rules": [',
    '    { "id": "@secretlint/secretlint-rule-preset-recommend", "disabled": false },',
    '    {',
    '      "id": "@secretlint/secretlint-rule-pattern",',
    '      "disabled": true',
    '    }',
    '  ]',
    '}',
    '',
  ].join('\n')

  expect(capturedValues(disabledSwitch, text)).toEqual(['false', 'true'])
})

// 한 subject 의 실제 요청을 임시 루트로 옮겨 지정한 규칙만 판정한다. 요청이 파일을 놓치거나 정규식이
// 금지 표현을 놓치면 시험 입력이 판정되지 않아 테스트가 실패한다.
async function relocatedFindings(
  subject: GuardedSubject,
  ids: ReadonlySet<string>,
  files: Readonly<Record<string, string>>,
) {
  const root = await mkdtemp(path.join(tmpdir(), 'text-requirements-guard-'))
  try {
    for (const [name, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, name)), { recursive: true })
      await writeFile(path.join(root, name), text)
    }
    const details = await inspectSubject(
      subject,
      relocatedRequests(requestsBySubject[subject](), root, ids),
    )
    const summary = summarizeTextRequirements(details)
    const ruleFindings = (findings: TextRequirementFinding[]) =>
      findings
        .filter(({ id }) => id !== undefined && ids.has(id))
        .map(({ id, status, path: file }) => ({ id, status, file: path.relative(root, file) }))
    return {
      errors: ruleFindings(summary.errors),
      warnings: ruleFindings(summary.warnings),
      passed: ruleFindings(summary.passed),
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

const fixturePackageJson = (scripts: Readonly<Record<string, string>>) =>
  `${JSON.stringify({ name: 'fixture', scripts, devDependencies: {} }, undefined, 2)}\n`

// 공용 금지 옵션은 스크립트 이름과 관계없이 도구를 실행하는 모든 스크립트에서 잡힌다. ESLint 의
// `--suppress-all` 은 lint 우회 검사에서 넘겨받은 사례다.
it.each([
  ['eslint', 'eslint . --max-warnings=0 --suppress-all'],
  [
    'vitest',
    `common-ts replica sync --dest /tmp/test --run "sh -c 'pnpm install --offline --frozen-lockfile --ignore-scripts && vitest run --passWithNoTests --project scripts'"`,
  ],
  [
    'stryker',
    `common-ts replica sync --dest /tmp/mutation --run "sh -c 'pnpm install --offline --frozen-lockfile --ignore-scripts && stryker run --dryRunOnly --incremental'"`,
  ],
  ['typescript', 'tsc --noEmit --skipLibCheck -p tsconfig.json'],
  ['secretlint', 'secretlint --no-maskSecrets "**/*"'],
  ['jscpd', 'jscpd --config .jscpd.json --exit-code 0'],
  ['knip', 'knip --no-exit-code'],
] as const)('어느 이름의 스크립트든 %s 금지 옵션을 금지한다', async (subject, script) => {
  const id = `${subject}.scripts.forbiddenOptions`
  const findings = await relocatedFindings(subject, new Set([id]), {
    'package.json': fixturePackageJson({ build: 'pnpm run prepare', 'check:extra': script }),
  })

  expect(findings.errors).toEqual([{ id, status: 'prohibited', file: 'package.json' }])
})

it.each([
  ['off', 'prohibited'],
  ['warn', 'prohibited'],
  ['0', 'prohibited'],
  ['1', 'prohibited'],
  ['error', 'pass'],
  ['2', 'pass'],
])('CLI 규칙 심각도 %s를 판정한다', async (severity, status) => {
  const id = 'eslint.scripts.forbiddenRuleSeverity'
  const findings = await relocatedFindings('eslint', new Set([id]), {
    'package.json': fixturePackageJson({ 'lint:extra': `eslint . --rule no-console:${severity}` }),
  })
  const expected = [{ id, status, file: 'package.json' }]
  expect(findings.errors).toEqual(status === 'prohibited' ? expected : [])
  expect(findings.passed).toEqual(status === 'pass' ? expected : [])
})

const failureSwallowingIds = new Set(['scripts.failureSwallowing'])

it.each(['pre-commit', 'commit-msg', 'pre-push'])(
  '패키지 스크립트와 %s 훅의 삼킨 실패를 금지한다',
  async (hook) => {
    const findings = await relocatedFindings('scripts', failureSwallowingIds, {
      'package.json': fixturePackageJson({ lint: 'eslint . || true', test: 'vitest run' }),
      [hookConfig]: `${hook}:\n  jobs:\n    - run: pnpm run test || true\n`,
      [pushScript]: 'pnpm run test || true\n',
    })

    expect(findings.errors).toEqual(
      ['package.json', hookConfig, pushScript].map((file) => ({
        id: 'scripts.failureSwallowing',
        status: 'prohibited',
        file,
      })),
    )
  },
)

it('실패를 지키는 대체 명령만 쓴 Git 훅은 통과한다', async () => {
  const findings = await relocatedFindings('scripts', failureSwallowingIds, {
    'package.json': fixturePackageJson({ lint: 'eslint .' }),
    [hookConfig]: [
      'pre-push:',
      '  jobs:',
      '    # - run: pnpm run test || true',
      '    - run: |',
      '        git rev-parse HEAD || exit 1',
    ].join('\n'),
    [pushScript]: '# pnpm run test || true\ngit rev-parse HEAD || exit 1\n',
  })

  expect(findings.errors).toEqual([])
  expect(findings.passed).toHaveLength(workspaceManifests.length + 2)
})

it.each([
  ['knip', 'knip.rules', 'knip.config.ts', "export default { rules: { exports: 'off' } }\n"],
  ['knip', 'knip.include', 'knip.config.ts', "export default {\n  include: ['files'],\n}\n"],
  ['knip', 'knip.exclude', 'knip.config.ts', "export default {\n  'exclude': ['types'],\n}\n"],
] as const)('%s 설정에서 %s 키를 금지한다', async (subject, id, file, text) => {
  const findings = await relocatedFindings(subject, new Set([id]), { [file]: text })

  expect(findings.errors).toEqual([{ id, status: 'prohibited', file }])
})

it.each(['.jscpd.json', '.jscpd.boundaries.json'])(
  '%s 의 기준선과 성공 종료 코드로 검사를 약화할 수 없다',
  async (file) => {
    for (const [id, text] of [
      ['jscpd.baseline', '{\n  "baseline": ".jscpd-baseline.json"\n}\n'],
      ['jscpd.failOnNewClones', '{\n  "failOnNewClones": 0\n}\n'],
      ['jscpd.baselineFromRef', '{ "baselineFromRef": "origin/main" }\n'],
      ['jscpd.exitCode', '{\n  "exitCode": 0,\n  "minTokens": 50\n}\n'],
    ]) {
      assert.ok(id !== undefined && text !== undefined)
      const findings = await relocatedFindings('jscpd', new Set([id]), {
        '.jscpd.json': '{}\n',
        '.jscpd.boundaries.json': '{}\n',
        [file]: text,
      })
      expect(findings.errors).toEqual([{ id, status: 'prohibited', file }])
    }
  },
)

const mutationScoreIds = new Set(['stryker.floor', 'stryker.recommended'])

// Stryker 를 증분으로 돌린 뒤 하한 검사에 점수를 `--options` JSON 으로 넘기는 뮤테이션 스크립트.
const mutationScript = (floor: number, recommended: number) =>
  `stryker run stryker.config.ts --incremental --incrementalFile logs/mutation/stryker-incremental.json && common-ts mutation-floor check --report r.json --options '${JSON.stringify({ floor, recommended })}'`

// 뮤테이션 스크립트마다 자기 범위의 하한 검사에 자기 점수를 넘기므로, 두 스크립트를 모두 판정하고
// 어느 한쪽의 낮은 점수만 검토를 요청한다.
it.each([
  ['test:mutation:ci', 'test:harness:mutation'],
  ['test:harness:mutation', 'test:mutation:ci'],
])('%s 의 낮은 점수는 검토를 요청하고 %s 의 점수는 통과한다', async (low, kept) => {
  const normalScripts = Object.fromEntries(
    mutationScripts.map((name) => [name, mutationScript(65, 75)]),
  )
  const findings = await relocatedFindings('stryker', mutationScoreIds, {
    'package.json': fixturePackageJson({
      ...normalScripts,
      [low]: mutationScript(50, 60),
      [kept]: mutationScript(65, 75),
    }),
  })
  const judged = (status: string) =>
    [...mutationScoreIds].map((id) => ({ id, status, file: 'package.json' }))

  expect(findings.errors).toEqual([])
  expect(findings.warnings).toHaveLength(2)
  expect(findings.warnings).toEqual(expect.arrayContaining(judged('mismatch')))
  expect(findings.passed).toHaveLength((mutationScripts.length - 1) * mutationScoreIds.size)
  expect(findings.passed).toEqual(expect.arrayContaining(judged('pass')))
})

const scriptSamples: Readonly<Record<string, string>> = {
  lint: 'eslint . --max-warnings=0 && pnpm run lint:strict',
  'lint:strict': 'pnpm exec eslint . --max-warnings=0',
  test: `common-ts replica sync --dest /tmp/test --run "vitest run"`,
  'test:strict': 'node run.ts --config vitest.config.strict.ts',
  'test:watch': 'vitest --watch',
  typecheck: 'pnpm run typecheck:node',
  'typecheck:node': 'tsc --noEmit -p tsconfig.json',
}

it.each([
  ['eslint', ['lint', 'lint:strict']],
  ['vitest', ['test', 'test:watch']],
  ['tsc', ['typecheck:node']],
] as const)('%s 를 실행하는 스크립트만 모두 잡는다', (command, names) => {
  const text = `${JSON.stringify(
    { scripts: scriptSamples, devDependencies: { eslint: '10.0.0', vitest: '5.0.0' } },
    undefined,
    2,
  )}\n`
  const raw = names.map((name) => JSON.stringify(scriptSamples[name]).slice(1, -1))

  expect(capturedValues(scriptsRunning(command), text)).toEqual(raw)
})

it('대체 명령을 이은 스크립트와 훅 줄을 잡고 주석 줄은 잡지 않는다', () => {
  const manifest = fixturePackageJson({ lint: 'eslint .', clean: 'test -d dist || mkdir dist' })
  expect(capturedValues(scriptsWithFallback, manifest)).toEqual(['test -d dist || mkdir dist'])
  const hook = '# pnpm test || true\npnpm run lint\ngit rev-parse HEAD || exit 1\n'
  expect(capturedValues(hookLinesWithFallback, hook)).toEqual(['git rev-parse HEAD || exit 1'])
})

it('package.json 원문에서 두 뮤테이션 스크립트의 --options 점수를 각각 잡는다', async () => {
  const text = await readFile(repositoryFile(rootManifest), 'utf8')

  for (const script of mutationScripts) {
    for (const name of ['floor', 'recommended']) {
      const values = capturedValues(mutationScore(script, name), text)
      expect(values, `${script} ${name}`).toHaveLength(1)
      expect(values[0]).toMatch(/^\d+(?:\.\d+)?$/u)
    }
  }
})

it.each([
  ['vitest', 'vitest.scripts.fixedWorkers', 'vitest run --maxWorkers=3'],
  ['vitest', 'vitest.scripts.fixedWorkers', 'VITEST_MAX_WORKERS=3 vitest run'],
  ['stryker', 'stryker.scripts.fixedConcurrency', 'stryker run stryker.config.ts --concurrency 3'],
] as const)('%s 스크립트의 고정 작업자 수 %s 를 거부한다', async (subject, id, command) => {
  const findings = await relocatedFindings(subject, new Set([id]), {
    'package.json': fixturePackageJson({ extra: command }),
  })
  expect(findings.errors).toEqual([{ id, status: 'prohibited', file: 'package.json' }])
})

it.each([
  ['vitest', 'vitest.maxWorkers', 'vitest.config.ts', 'maxWorkers'],
  ['stryker', 'stryker.concurrency', 'stryker.config.ts', 'concurrency'],
] as const)(
  '%s 설정은 고정 정수를 거부하고 주석 처리한 키는 수집하지 않는다',
  async (subject, id, file, key) => {
    const request = new Set([id])
    const settings = Object.fromEntries(
      Object.keys(requestsBySubject[subject]())
        .filter((file) => file.endsWith('.ts'))
        .map((file) => [path.relative(repositoryRoot, file), 'export default {}\n']),
    )
    const active = await relocatedFindings(subject, request, {
      ...settings,
      [file]: `export default {\n  ${key}: 3,\n}\n`,
    })
    expect(active.errors).toEqual([{ id, status: 'prohibited', file }])
    const commented = await relocatedFindings(subject, request, {
      ...settings,
      [file]: `// ${key}: 3,\nexport default {}\n`,
    })
    expect(commented.errors).toEqual([])
  },
)

it('주석 처리한 CI 호출과 환경 변수는 활성 요청에 일치하지 않는다', () => {
  for (const requests of Object.values(requestsBySubject.ci())) {
    for (const { regex } of requests) {
      expect(capturedValues(regex, '# run: pnpm run test:ci\n# VITEST_MAX_WORKERS: 2\n')).toEqual(
        [],
      )
    }
  }
})
