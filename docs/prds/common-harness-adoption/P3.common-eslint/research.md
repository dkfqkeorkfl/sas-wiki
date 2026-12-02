# P3 공용 ESLint 조각과 승인 파일 — 구현 리서치

- 기준: 브랜치 `feat/common-harness-adoption`, HEAD `4b1d38f`. 공용 하네스 설치본 `harness/common-ts`(sas-devc main `c0a6e91`, 로컬 서브모듈 `sas-devc/` 도 같은 SHA).
- 표기: **[사실]** 파일·문서·실행 결과로 확인, **[추론]** 사실에서 끌어낸 판단, **[의견]** 권고.
- 측정은 Linux 임시 클론(`/tmp/.../scratchpad/p3/c`)에서 했다. 작업 트리는 이 문서 외에 바꾸지 않았다.

## 1. 요약

### 핵심 사실

1. **설치본은 c0a6e91 이다.** [사실] `harness/common-ts/package.json` 의 exports 에 공용 기본 JSON 5종(`filename-tokens`, `folder-filename-case`, `explicit-rules`, `restricted-messages`, `comment-restrictions`)과 `./vitest/change-detector`, `./core/tracked-files` 가 있고 dependencies 가 11개다. 설치 전 상태를 적은 옛 기록("로컬이 옛것")은 더 이상 맞지 않는다.
2. **새 API 로 다시 짠 설정이 이 저장소에서 그대로 돈다.** [사실] 현재 `eslint.config.ts` 뒤에 공용 조각을 붙인 측정용 설정이 로드·실행됐다(전체 lint 2분 12초, 212파일).
3. **공용 규칙 위반은 351건(error 253, warn 98), 104파일이다.** [사실] 7857fd8 당시(커밋 메시지: 주석 1,375, 먼 import 166, 제목 161, 수명 주기 49)보다 크게 줄었다. 먼 상대 import·별칭·억제 표지 위반은 0건이다.
   - `common-ts/no-reference-patterns` 213건(19파일, 모두 `scripts/__tests__`)
   - `common-ts/test-filename-kind` 98건(98파일, warn)
   - `vitest/valid-title` 36건(9파일)
   - `common-ts/test-filename` 3건, `common-ts/vitest-fake-lifecycle` 1건
4. **가장 큰 새 충돌은 테스트 이름의 "주제 조각"이다.** [사실] 옛 이름 규칙은 `<대상>(.<주제>)*(.<종류>)*.test.ts` 를 허용했다. 공용 문법은 `name[.role][.kind][.source-scan].test.<ext>` 로 role·kind 를 각각 하나만, 그리고 표에 등록된 낱말만 받는다. 그래서 `git.staged.test.ts` 같은 테스트 98개가 "등록 안 된 kind" 경고를 낸다. `seam`·`helpers` 를 추가하는 것만으로는 풀리지 않는다.
5. **공용 check 4종은 모두 실행된다.** [사실]
   - `rule-decisions`: 현재 원장 vs 현재 `eslint.config.ts` 통과.
   - `restricted-messages`: 공용 기본 정책과 프로젝트 정책(5룰) 모두 통과.
   - `suppression-grants --mode full`: **현재 승인표는 위반**이다. baseline 커밋 `8a75cbb` 에는 `[approval:…]` 표지가 없다. baseline 을 `7857fd8` 로 바꾸면 통과한다.
   - `case-ids`: 빈 원장이면 파일을 건너 겹치는 사례 ID 16개가 위반이다.
6. **현재 `harness/enforce/explicit-rules.json` 은 공용 스키마를 어기고, 고쳐도 검사가 의도대로 돌지 않는다.** [사실] 항목마다 있는 `scope` 는 스키마가 거부한다. `scope` 를 빼고 공용 3항목을 더한 상위집합으로 만들어도, 코어 규칙(`plugin: "eslint"`) 항목은 sonarjs 의 같은 이름 규칙 때문에 분석 오류가 나고, `plugin: "typescript-eslint"` 항목은 검사 수(`checked`)에 잡히지 않는다.
7. **비타입 설정은 공용 규칙 2개를 꺼야 로드된다.** [사실] 끄지 않으면 `common-ts/filename-export-match` 가 "requires parser services with a TypeScript program" 으로 중단된다. `eslint.untyped.config.ts` 에 `filename-export-match`·`relative-near-import` off 를 되살려야 한다.

### 핵심 권고

1. 출발점은 **현재** `eslint.config.ts` 다. 7857fd8 의 공용 조각만 새 API 로 바꿔 끝에 붙인다. `createNamingConfig` 는 1회, `createRepositoryScanConfig` 는 삭제한다. 프로젝트 재정의 블록은 rule-decisions 가 읽을 수 있게 **default export 안의 리터럴 블록**으로 둔다(4장).
2. 위반이 남은 공용 규칙은 **규칙별·파일별 임시 off 블록**으로 막아 lint 를 녹색으로 유지한다. 위반 0 인 공용 규칙은 바로 게이트가 된다. ESLint bulk suppressions 는 쓰지 않는다(8장).
3. 승인 파일: `restricted-messages.json`·`rule-decisions.json` 유지, `comment-restrictions.local.json` → `.project.json`, `filename-tokens.project.json` 신설, `inline.grants.json` 의 baseline 교체, `explicit-rules.json` 은 삭제하고 그 의도를 rule-decisions 로 옮긴다. `folder-filename-case.project.json` 은 필요 없다(5장).
4. 의존성 정확 고정은 `eslint-plugin-package-json` 의 `restrict-dependency-ranges`(`rangeType: 'pin'`) 단일 규칙으로 강제하는 쪽을 권한다. 다만 새 devDependency 2개가 들고, 상류 sas-devc 와 다른 고유 결정이다. guard 테스트안도 함께 둔다(7장).
5. 테스트 이름은 사용자가 정해야 한다(U1). 공용·sas-devc 의 뜻(kind = 테스트 범주)에 맞추려면 주제를 target 에 합치는 개명이 필요하다(98개 중 harness 쪽 24개 포함).

## 2. 공용 하네스 c0a6e91 API 확인

### 2.1 팩토리

근거: `harness/common-ts/dist/eslint/config.d.ts`, `docs/configuration.md` [사실]

| 팩토리                    | 입력(FeatureScope = `basePath`, `files`, `ignores?` 공통)                                                                                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createNamingConfig`      | **필수** `folderFilenameCase`. 선택 `productFiles`, `filenameTokens`, `tests`, `naming{ filenameCase{cases, allowFiles?}, directoryNames, filenameRoles{allowFiles?}, checkExportMatch }`, `unicornPlugin` |
| `createPathConfig`        | `productFiles?`, `testFiles?`, `testSupportFiles?`, `imports{ boundaries, near, noTestUtils, testUtilsGuidance?, aliases }`, `repoRoot?`, `aliasSource?`                                                   |
| `createCommentConfig`     | `patterns`, `code?`, `testFiles?`, `titlePatterns?`, `vitestPlugin?`                                                                                                                                       |
| `createVitestConfig`      | `globals?`, `restrictedMethods?`, `vitestPlugin?`                                                                                                                                                          |
| `createSuppressionConfig` | `grants`, `projectKind?`, `testFiles?`, `customTags?`, `coreRules?`, `eslintCommentsPlugin?`                                                                                                               |

- 반환은 `ValidationResult<Linter.Config[]>` 다.
- `createRepositoryScanConfig` 는 없다.
- `tests` 는 `{ extensions? }` 하나만 받는다. 옛 `roots`·`placement`·`kinds`·`roleSuffixes`·`forbiddenPatterns` 옵션은 사라졌고, 어휘는 `filenameTokens` 에서 유도한다.
- `filenameTokens` 는 `tests` 나 `naming.filenameRoles` 를 줄 때 필수다(없으면 `common-ts/config/options`).
- `tests` 를 주면 `test-filename`·`spec-filename` 이 error, `test-filename-kind` 가 **warn** 으로 켜진다. 테스트·spec 파일의 `unicorn/filename-case` 는 끈다.
- 측정에서 확인한 실제 활성 규칙 [사실, `--print-config`]:
  - 제품 파일: `test-filename`, `test-filename-kind`, `spec-filename`, `directory-name-case`, `filename-role-suffix`, `filename-export-match`, `relative-near-import`, `no-far-relative-import`, `no-test-utilities-import`, `no-reference-patterns`, `no-unapproved-suppressions`
  - 테스트 파일: 위 + `vitest-no-hoisted-imports`, `vitest-fake-lifecycle`, `vitest/no-restricted-vi-methods`, `vitest/valid-title`(mustNotMatch 에 주석 패턴 투영)

### 2.2 로더(`@sas/eslint-plugin-common-ts/core`)

| 로더                     | 인자                                                           | 비고                                                          |
| ------------------------ | -------------------------------------------------------------- | ------------------------------------------------------------- |
| `loadFilenameTokens`     | `additionalFile` 또는 `optionalAdditionalFile`(동시 지정 불가) | 공용 표 + 프로젝트 표 병합. 중복·교차 충돌·위험 정규식은 실패 |
| `loadFolderFilenameCase` | 같음. 인자 없으면 공용 표만                                    | 결과는 `createNamingConfig` 의 필수 입력                      |
| `loadCommentPatterns`    | 같음                                                           | 공용 3패턴 + 프로젝트 패턴 병합                               |
| `loadExplicitRulePolicy` | `(file?)`                                                      | 인자 없으면 공용 목록. 파일을 주면 그 목록을 쓴다             |
| `collectAliasSource`     | `{ repoRoot, basePath, source }`                               | async                                                         |

`optionalAdditionalFile` 은 `ENOENT` 만 무시한다 [사실, `configuration.md`]. 프로젝트 정책 파일이 지워지면 조용히 공용 기본만 남는다(fail-open)는 뜻이다 [추론].

### 2.3 CLI 인자(`common-ts <명령> check`)

근거: `docs/repository-checks.md`, `docs/checks/restricted-messages.md`, `docs/checks/suppression-grants-cli.md`, 실행 결과 [사실]

| 명령                  | 필수 인자                                                                                             | 이 저장소용 예                                                                                                                                                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rule-decisions`      | `--ledger`, `--eslint-config`                                                                         | `--ledger harness/enforce/rule-decisions.json --eslint-config eslint.config.ts`                                                                                                                     |
| `restricted-messages` | `--eslint-config`, `--include`(반복), 선택 `--policy`                                                 | `--eslint-config eslint.config.ts --include '**/*.ts' --policy harness/enforce/restricted-messages.json`                                                                                            |
| `suppression-grants`  | `--include`, `--grant`, `--assigned-type`, `--complete-kind inline`, `--mode full\|pre-commit\|range` | `--include '**/*.ts' --grant harness/enforce/inline.grants.json --assigned-type eslint --assigned-type typescript --complete-kind inline --test-glob '**/*.test.ts' --project-kind app --mode full` |
| `case-ids`            | `--include`, `--ledger`, `--options '{idPattern, callNames}'`                                         | 9장                                                                                                                                                                                                 |
| `filename-tokens`     | `--include`, `--options '{extensions, nameCases?, folderCases?}'`, 선택 `--filename-tokens`           | `--include '**/*.test.ts' --filename-tokens harness/enforce/filename-tokens.project.json --options '{"extensions":["ts"],"nameCases":["camelCase"]}'`                                               |

- 공통: `--base-path`, `--format json|text`. 종료 코드 0 통과·1 위반·2 입력 오류.
- 수집기는 **Git 인덱스에 있는 파일**만 본다. 새 승인 파일은 `git add` 뒤에 검사된다 [사실: 클론에서 `git add` 전에는 선택되지 않았다].
- `--eslint-config` 기본값은 `eslint.config.mjs` 이므로 `.ts` 를 반드시 지정한다.

### 2.4 공용 기본 JSON(`dist/schemas/*.json`)

| 파일                        | 내용 [사실]                                                                                                                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `explicit-rules.json`       | 3항목: `@sas/eslint-plugin-common-ts`/`prefer-package-imports`, `eslint-plugin-import`/`no-nodejs-modules`, `eslint-plugin-import-x`/`no-nodejs-modules`                                                                                                           |
| `restricted-messages.json`  | 4룰: `no-restricted-imports`, `no-restricted-globals`, `no-restricted-syntax`, import-x `no-restricted-paths`. (`no-restricted-properties` 는 기본 목록에 없고 별도 정책으로 쓸 수 있다)                                                                           |
| `comment-restrictions.json` | 3패턴: `numeric-source-reference`(`.ts:12` 류), `temporary-doc-reference`(`docs/(?:prds?\|memory)/`), `work-history-reference`(phase/step/task 번호, `P4`·`W3`·`T2`, RED/GREEN/REFACTOR)                                                                           |
| `filename-tokens.json`      | test kind 15: contract guard errors options messages forms integration security migration build invariant render flow i18n a11y. reserved: test spec e2e source-scan. restricted: `p[0-9]+` `w[0-9]+` `t[0-9]+` `phase[0-9]*` `step[0-9]*`. name(role) 토큰은 없다 |
| `folder-filename-case.json` | `./e2e`: kebabCase, `./harness/common-ts/{eslint,stylelint}/rules`: kebabCase                                                                                                                                                                                      |

- `$schema`: 모든 승인 파일 스키마가 `$schema` 를 선택 문자열 속성으로 허용한다. grants 스키마만 **필수**다 [사실: `$schema` 없는 grants 는 `common-ts/grants/required` 로 로드 실패].
- 스키마 경로는 설치본 기준 `harness/common-ts/dist/schemas/<이름>.schema.json` 이다. `harness/enforce/` 에서는 `../common-ts/dist/schemas/<이름>.schema.json` 이 된다.
- 대체와 병합 [사실]:
  - 병합: `filename-tokens`, `folder-filename-case`, `comment-restrictions`(로더 `additionalFile`).
  - 대체: `restricted-messages`(문서: "명시하면 공용 기본 목록 전체를 대체"), `explicit-rules`(`policy` 를 직접 넘기면 그 목록을 쓴다).

## 3. sas-devc 자신의 소비 예시

근거: `sas-devc/eslint.config.mjs`(c0a6e91), GitHub `dkfqkeorkfl/sas-devc` main `src/harness/` [사실]

- **승인 파일 위치는 `src/harness/`** 다. `harness/enforce/` 는 없다.
  - 파일: `filename-tokens.project.json`, `folder-filename-case.project.json`, `inline.grants.json`, `rule-decisions.json`.
  - 없는 파일: `explicit-rules.json`, `restricted-messages.json`, `case-ids.json`(공용 기본을 쓴다).
  - `comment-restrictions.local.json` 은 `optionalAdditionalFile` 로 읽지만 main 에는 없다. sas-devc `.gitignore` 가 `*.local.json` 을 무시하고, `install.sh` 는 `*.local.*` 를 "전파하지 않는 로컬 설정"으로 다룬다.
- **filename-tokens.project.json** 에 name 토큰 5개(config, helpers, parsers, validators, variants)와 프로젝트 test kind 10개(naming, paths, comments, vitest, suppression, stryker, citations, declarations, repository, copy — "~ 기능 묶음을 확인합니다")가 있다. `$schema` 키는 없다. 즉 sas-devc 의 kind 는 여러 테스트를 묶는 **범주**다.
- 테스트 17개는 모두 `<target>.<kind>[.source-scan].test.ts` 다(예: `naming.guard.source-scan.test.ts`).
- 구성:
  - `createNamingConfig` 1회(`tests: { extensions }`, `folderFilenameCase`, `filenameTokens`).
  - `createPathConfig` 는 `runtime: bundler` + `sas-harness-source` 조건(공용 패키지를 소스로 쓰기 때문).
  - `createCommentConfig`·`createVitestConfig`·`createSuppressionConfig`. coreRules 에 `@eslint-community/eslint-comments/*` 3개.
  - native 억제 블록 3개를 배열 변수로 만든 뒤 `export const commonPolicyConfig = [...]` 로 내보내 `...commonPolicyConfig` 를 **맨 끝**에 펼친다.
  - explicit-rules 대응: 별도 블록에서 `common-ts/prefer-package-imports: 'warn'`(설정 파일)과 `import-x/no-nodejs-modules: 'off'` 를 명시한다.
  - `import-x/no-restricted-paths` 는 zone 1개(공용 하네스가 소비자 코드를 import 하지 않음)만 직접 둔다.
- 의존성 표기는 캐럿 범위다(`"eslint-plugin-jsonc": "^3.4.2"` 등). `eslint-plugin-package-json` 은 쓰지 않는다.

## 4. 7857fd8 대비 재작성 설계 초안

### 4.1 출발점과 차이

- 출발점: **현재** `eslint.config.ts`. 7857fd8 이후 바뀐 것(`eslintComments.recommended` 추가, import-zones 의 test-utils 확장, env-boundary 예외 확대, feed-subject 블록 제거)을 잃지 않기 위해서다 [사실: `git diff 7857fd8 -- eslint.config.ts`].
- `import-x/no-restricted-paths` zones 는 **현재 파일에 이미 있다**(`sas-wiki/import-zones`). "재적용"은 새로 넣는 일이 아니라 공용 규칙과의 역할 분담 정리다(4.4).

| 7857fd8                                                      | 재작성                                                                     | 근거                                                                  |
| ------------------------------------------------------------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `createNamingConfig` 2회(이름 + 옛 `tests` 옵션)             | 1회. `folderFilenameCase`·`filenameTokens`·`tests: { extensions: ['ts'] }` | 옛 옵션 삭제 [사실]                                                   |
| `filenameRoles: { roleSuffixes, allowFiles }`                | `filenameRoles: { allowFiles: [] }`. role 은 토큰 표의 `name`              | 타입에 `roleSuffixes` 없음 [사실]                                     |
| `createRepositoryScanConfig`                                 | 삭제                                                                       | export 없음 [사실]                                                    |
| `comment-restrictions.local.json` + `optionalAdditionalFile` | `comment-restrictions.project.json` + `additionalFile`                     | 5장                                                                   |
| coreRules·native 블록의 `eslint-comments/no-use`             | `@eslint-community/eslint-comments/no-use`                                 | 현재 base 가 `@eslint-community/eslint-comments` 이름으로 등록 [사실] |
| native 억제 블록을 배열 변수로 펼침                          | default export 안 리터럴 블록                                              | rule-decisions 는 spread·변수를 따라가지 않음 [사실, 4.5]             |
| explicit-rules 대응 없음                                     | `sas-wiki/explicit-common` 블록                                            | 공용 explicit-rules 검사 [사실: 현재 설정은 `missing`]                |
| untyped: 두 공용 규칙 off                                    | 그대로 되살림                                                              | 끄지 않으면 로드 중단 [사실]                                          |

### 4.2 코드 스케치 — `eslint.config.ts` 추가분

아래는 클론에서 실제로 로드·실행한 측정 설정을 최종 형태로 옮긴 것이다. 기존 블록(`sas-wiki/base` … `sas-wiki/prettier-tail`)은 그대로 두고, import 와 상단 준비 코드, default export 끝 블록만 더한다.

```ts
// 규칙을 끄거나 옵션을 바꾼 이유는 harness/enforce/rule-decisions.json 에 둔다.
import { readFileSync } from 'node:fs'
import { defineConfig, globalIgnores, includeIgnoreFile } from 'eslint/config'
import js from '@eslint/js'
import eslintCommentsPlugin from '@eslint-community/eslint-plugin-eslint-comments'
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments/configs'
import commonTs from '@sas/eslint-plugin-common-ts'
import {
  collectAliasSource,
  loadCommentPatterns,
  loadFilenameTokens,
  loadFolderFilenameCase,
} from '@sas/eslint-plugin-common-ts/core'
import { validateSuppressionGrants } from '@sas/eslint-plugin-common-ts/core/pure'
import {
  createCommentConfig,
  createNamingConfig,
  createPathConfig,
  createSuppressionConfig,
  createVitestConfig,
} from '@sas/eslint-plugin-common-ts/eslint/config'
// … 기존 import(vitest, prettier, resolver, importX, regexp, sonarjs, unicorn, tseslint) …

const basePath = import.meta.dirname
const enforcePolicy = (name: string): URL => new URL(`./harness/enforce/${name}`, import.meta.url)
const roots = ['./scripts', './harness']
const code = ['{scripts,harness}/**/*.ts']
const tests = ['{scripts,harness}/**/*.test.ts']
const testSupport = ['{scripts,harness}/test-utils/**/*.ts']

const aliasOwner = { kind: 'packageImports', file: 'package.json' } as const
const aliasSource = await collectAliasSource({ repoRoot: basePath, basePath, source: aliasOwner })
if (!aliasSource.ok) throw new Error(JSON.stringify(aliasSource.diagnostics))
const commentPolicy = loadCommentPatterns({
  additionalFile: enforcePolicy('comment-restrictions.project.json'),
})
if (!commentPolicy.ok) throw new Error(JSON.stringify(commentPolicy.diagnostics))
const filenameTokens = loadFilenameTokens({
  additionalFile: enforcePolicy('filename-tokens.project.json'),
})
if (!filenameTokens.ok) throw new Error(JSON.stringify(filenameTokens.diagnostics))
const folderFilenameCase = loadFolderFilenameCase()
if (!folderFilenameCase.ok) throw new Error(JSON.stringify(folderFilenameCase.diagnostics))
const referencePatterns = commentPolicy.value

const basePolicyConfig = [
  createNamingConfig({
    basePath,
    files: code,
    folderFilenameCase: folderFilenameCase.value,
    filenameTokens: filenameTokens.value,
    tests: { extensions: ['ts'] },
    naming: {
      filenameCase: { cases: ['camelCase'] },
      directoryNames: {
        roots,
        allowTestUtils: ['{scripts,harness}/test-utils'],
        forbiddenNames: ['utils', 'util', 'common', 'misc'],
      },
      filenameRoles: { allowFiles: [] },
      checkExportMatch: true,
    },
    unicornPlugin: unicorn,
  }),
  createPathConfig({
    basePath,
    files: code,
    testFiles: tests,
    testSupportFiles: testSupport,
    repoRoot: basePath,
    aliasSource: aliasSource.value,
    imports: {
      boundaries: { zones: roots, aliasHint: 'a package import such as #scripts/lib/parse' },
      near: {
        zones: roots,
        exclude: [],
        runtime: { kind: 'rawNodeTS', conditions: [], preserveSymlinks: false },
      },
      noTestUtils: true,
      aliases: { source: aliasOwner, tools: [{ kind: 'node', file: 'package.json' }] },
    },
  }),
  createCommentConfig({
    basePath,
    files: code,
    patterns: referencePatterns,
    testFiles: tests,
    titlePatterns: [
      ...referencePatterns,
      {
        id: 'unresolved-title-format',
        regex: '%p',
        message: 'Use a resolved descriptive test title.',
      },
    ],
    vitestPlugin: vitest,
  }),
  createVitestConfig({ basePath, files: tests, globals: false, vitestPlugin: vitest }),
].flatMap((result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
  return result.value
})

const grantTable: unknown = JSON.parse(readFileSync(enforcePolicy('inline.grants.json'), 'utf8'))
const validatedGrants = validateSuppressionGrants(grantTable)
if (!validatedGrants.ok) throw new Error(JSON.stringify(validatedGrants.diagnostics))
const suppressionPolicy = createSuppressionConfig({
  basePath,
  files: code,
  testFiles: tests,
  grants: validatedGrants.value.items,
  projectKind: 'app',
  coreRules: [
    ...new Set([
      ...basePolicyConfig.flatMap((fragment) => Object.keys(fragment.rules ?? {})),
      '@eslint-community/eslint-comments/no-use',
    ]),
  ],
  eslintCommentsPlugin,
})
if (!suppressionPolicy.ok) throw new Error(JSON.stringify(suppressionPolicy.diagnostics))

const nativeTypeScriptOptions = {
  minimumDescriptionLength: 10,
  'ts-ignore': true,
  'ts-nocheck': true,
  'ts-check': false,
  'ts-expect-error': 'allow-with-description',
}

export default defineConfig(
  // … 기존 includeIgnoreFile·globalIgnores·sas-wiki/base … sas-wiki/prettier-tail 그대로 …
  ...basePolicyConfig,
  ...suppressionPolicy.value,
  {
    name: 'sas-wiki/native-comments',
    files: code,
    rules: {
      '@eslint-community/eslint-comments/no-use': [
        'error',
        { allow: ['eslint-disable-next-line'] },
      ],
    },
  },
  {
    name: 'sas-wiki/native-typescript-product',
    files: code,
    ignores: tests,
    rules: {
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          ...nativeTypeScriptOptions,
          'ts-expect-error': {
            descriptionFormat: String.raw`^\s*(?::\s*)?\[approval:[^\s\[\]]+\][ \t]+(?=\S.{9,}$)\S(?:.*\S)?$`,
          },
        },
      ],
    },
  },
  {
    name: 'sas-wiki/native-typescript-tests',
    files: tests,
    rules: { '@typescript-eslint/ban-ts-comment': ['error', nativeTypeScriptOptions] },
  },
  {
    name: 'sas-wiki/explicit-common',
    files: ['**/*.{js,mjs,ts}'],
    plugins: { 'common-ts': commonTs },
    rules: {
      'common-ts/prefer-package-imports': 'error',
      'import-x/no-nodejs-modules': 'off',
    },
  },
  // 8장의 임시 블록(sas-wiki/adoption-pending-*)과 7장의 package.json 블록은 여기 뒤에 둔다.
)
```

설계 메모:

- **블록 순서** [사실]: 공용 조각은 unicorn 프리셋 뒤에 와야 테스트 파일의 `unicorn/filename-case` 를 끈다(`docs/configs/filename-case.md`). sas-devc 와 7857fd8 도 맨 끝이다. 측정 설정도 같은 순서로 테스트 파일의 filename-case 가 0 이 됐다.
- **`basePath` 를 리터럴 블록에 넣지 않았다.** 7857fd8 은 native 블록에 `basePath` 를 줬지만 `files` 가 루트 상대라 없어도 같다 [추론]. 넣으면 rule-decisions 기록 문자열에도 영향이 없다(규칙 값이 아니다).
- **`code` 범위에 `scripts/*.mjs` 를 넣지 않는다.** `legacy-shells` 블록이 projectService 를 끄는데 `filename-export-match` 는 TypeScript Program 이 필요하다 [사실: untyped 로드 실패로 같은 오류 확인]. 세 껍데기는 한시적이다.
- **`unicorn/filename-case` 직접 설정은 유지한다.** 공용 조각은 `code` 의 제품 파일에 같은 값을 걸고 테스트에서는 끈다 [사실: print-config]. 직접 설정은 공용 범위 밖(루트 `*.config.ts`, `scripts/*.mjs`)에만 실질적 의미가 남는다. rule-decisions 의 해당 `content`("공용 이름 조각이 테스트를 빼므로…")는 고쳐야 한다 [추론].
- **`commonPolicyConfig` export**: 지금 소비자가 없다. 집행 테스트가 import 할 때(Phase 5 범위) 내보내는 것이 knip 미사용 export 를 늘리지 않는다 [의견]. 7857fd8 처럼 지금 내보내도 동작에는 영향이 없다.
- **aliases.tools**: `node: package.json` 만 둔다. `docs/checks/aliases.md` 는 별칭 사본이 생길 수 있는 곳(tsconfig·vitest)을 선언하라고 권하지만 이 저장소는 tsconfig paths·vite alias 를 쓰지 않는다 [사실: tsconfig 에 `paths` 없음]. 추가 여부는 U9.

### 4.3 `eslint.untyped.config.ts`

```ts
    rules: {
      'common-ts/filename-export-match': 'off',
      'common-ts/relative-near-import': 'off',
      'sonarjs/no-redundant-optional': 'off',
      // … 기존 항목 …
    },
```

[사실] 이 두 줄이 없으면 lint-staged 의 비타입 검사가 첫 `.ts` 파일에서 중단된다. 두 줄을 넣은 측정 설정은 `cli.entrypoints.test.ts` 등에서 정상 진단을 냈다.

### 4.4 `import-x/no-restricted-paths` zones 와 공용 경로 규칙

근거: `docs/rules/no-test-utilities-import.md`, `docs/rules/no-far-relative-import.md`(거버넌스 판정), 측정 [사실]

| zone                                                         | 공용 규칙과 겹침                                                                                | 권고 [의견]                                                       |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1 `scripts` ← `harness`                                      | 없음. `no-far-relative-import` 는 별칭을 요구할 뿐 금지하지 않는다                              | 유지                                                              |
| 2 `scripts/*.ts`·`scripts/lib/*.ts` ← 테스트 자산·test-utils | test-utils 부분이 `no-test-utilities-import` 와 겹친다(`#scripts/test-utils/…` 지정자도 잡는다) | `from` 에서 `./scripts/test-utils` 를 빼 공용에 맡긴다(정본 우선) |
| 3 `harness/!(test-utils)/*.ts` ← test-utils·`__tests__`      | test-utils 부분이 2 와 같이 겹친다                                                              | 같은 처리                                                         |
| 4 test-utils ← `__tests__`                                   | 없음                                                                                            | 유지                                                              |
| 5 `__tests__` ← `*.test.ts`                                  | 없음                                                                                            | 유지                                                              |

- 측정에서 `no-test-utilities-import`·`no-far-relative-import`·`no-restricted-paths` 위반은 모두 0 이다. 즉 지금 겹치는 부분을 빼도 강제가 약해지지 않는다.
- 부수 발견 [사실]: zone 2 의 `./scripts/__fixtures__` 는 없는 경로다. 실제 픽스처는 `scripts/lib/__fixtures__`(JSON)다. 외부 도구 없이 되돌릴 수 있는 가벼운 정정이다.
- `restricted-messages` 검사는 zone 마다 `message` 를 요구하고 현재 5개 모두 있다 [사실: 통과].

### 4.5 rule-decisions 와 블록 이름

근거: `docs/repository-checks.md` "Direct rule decisions" [사실]

- 검사는 설정을 실행하지 않고 **default export 안에 직접 쓴 객체 리터럴의 `name`** 을 scope 로 찾아, 기록된 규칙의 식을 정규화해 비교한다. 변수·spread·다른 모듈은 따라가지 않는다.
- 블록·규칙 누락, 같은 이름의 모호한 블록, 중복 기록, 값 변경은 실패다. **기록되지 않은 규칙과 블록은 허용된다.**
- 변수를 쓰는 값은 식 문자열로 기록할 수 있다. 예: `"setting": "['error', nativeTypeScriptOptions]"`.
- 현재 원장(scope 8종)은 현재 `eslint.config.ts` 와 일치한다 [사실: `common-ts rule-decisions check` 통과].
- 결론 [의견]: 공용 조각이 만든 블록은 기록할 수 없고 기록할 필요도 없다. 프로젝트가 공용 규칙을 재정의하거나 직접 정한 값(native 억제 3블록, `explicit-common`, 임시 off 블록, package.json 블록)은 리터럴 블록으로 두고 기록한다. 7857fd8 처럼 배열 변수에 담으면 기록할 수 없다.

## 5. 승인 파일별 초안·출처·현재와의 차이

### 5.1 표

위치는 `harness/enforce/` 최상위다. 공용 문서는 "consumers choose their own paths" 라 정해진 위치가 없고, sas-devc README 는 installer 가 "프로젝트 소유의 다른 `harness/` 폴더는 그대로 둔다"고 적는다 [사실].

| 파일                                | 현재(4b1d38f)                                                     | 할 일                                                                                                                           | 측정 결과 [사실]                                    |
| ----------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `explicit-rules.json`               | 7항목, 항목마다 `scope`, 공용 3항목 없음                          | **삭제 권고**(U2). 남기면 `scope` 제거 + 공용 3항목 포함 + 코어·typescript-eslint 항목 제외                                     | 아래 5.2                                            |
| `restricted-messages.json`          | 5룰(공용 4 + `no-restricted-properties`), import-x 에 `namespace` | 유지. 공용 4룰의 상위집합이다. `namespace` 는 선택값이라 지워도 실제 제공자를 찾는다(문서: 프로젝트별 namespace 는 넣지 않는다) | 공용 기본·프로젝트 정책 모두 통과                   |
| `inline.grants.json`                | 1항목, baseline `8a75cbb6…`                                       | baseline 을 `7857fd83e596423aa2d0eda7d11731b0cb02553e` 로 교체(U6)                                                              | 현재: `common-ts/grants/anchor` 위반. 교체 후 통과  |
| `comment-restrictions.local.json`   | 5패턴                                                             | `comment-restrictions.project.json` 으로 `git mv`, 내용 유지, 로더는 `additionalFile`                                           | 로드 성공, 프로젝트 패턴 위반 87건(9장)             |
| `filename-tokens.project.json`      | 없음                                                              | 신설. 내용은 U1 결정에 따른다(6장)                                                                                              | 초안 14항목이 로더 검증 통과                        |
| `folder-filename-case.project.json` | 없음                                                              | **만들지 않는다**. 모든 파일이 camelCase 이고 공용 기본과 겹치지 않는다                                                         | `directory-name-case`·`filename-role-suffix` 위반 0 |
| `rule-decisions.json`               | 81항목, scope `sas-wiki/<블록>`                                   | 유지 + 새 리터럴 블록 기록 + `unicorn/filename-case` 의 content 수정 + (U2 채택 시) TS 5규칙 이동                               | 현재 설정과 대조 통과                               |
| `case-ids.json`                     | 없음                                                              | 신설. 내용은 U5                                                                                                                 | 빈 원장이면 16개 위반                               |

공통 형식 [사실·의견]:

- 주석 없는 JSON, Prettier 서식(저장소 `format:check` 대상), 첫 키 `$schema` = `../common-ts/dist/schemas/<이름>.schema.json`.
- 패키지 export 지정자(`@sas/eslint-plugin-common-ts/schemas/...`)는 모듈 지정자라 에디터가 파일로 풀지 못한다 [추론]. 설치본 `dist` 는 `.gitignore` 의 `!harness/common-ts/dist/` 로 추적되므로 상대 경로가 실재한다 [사실].
- sas-devc 의 project 표에는 `$schema` 가 없지만 선택 속성이라 충돌이 아니다.

### 5.2 `explicit-rules.json` 실측

[사실] 클론에서 `collectExplicitRules({ basePath, configFile, policy })` + `checkExplicitRules` 로 확인했다.

| 정책                                              | 결과                                                                                                                                       |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 공용 기본, 현재 `eslint.config.ts`                | 실패: 모든 파일에서 `import-x/no-nodejs-modules` 누락(`common-ts/explicit-rules/missing`)                                                  |
| 공용 기본, 측정 설정(`explicit-common` 블록 포함) | 통과, `checked: 2`                                                                                                                         |
| 공용 3 + 현재 7항목(scope 제거)                   | 분석 오류: "Registered plugin sonarjs exposes no-fallthrough without a provider identity" — 코어 규칙 이름을 다른 플러그인이 같이 노출한다 |
| 공용 3 + typescript-eslint 5항목                  | 통과지만 `checked: 2` — TS 5항목이 검사되지 않는다                                                                                         |
| 공용 3 + `no-undef`                               | 통과, `checked: 3`                                                                                                                         |

해석:

- [사실] 공용 문서: 이 검사는 "공용 목록 룰의 최종 설정이 **존재하는지**"만 보며 프리셋 값도 인정한다. 설정 블록 이름이나 직접 작성 여부는 추적하지 않는다.
- [추론] 그래서 현재 7항목의 의도("프리셋에 맡기지 않고 직접 쓴다")는 이 검사로 강제되지 않는다. 그 의도는 소스 식을 대조하는 rule-decisions 의 역할이다. `no-undef`·`no-fallthrough` 는 이미 rule-decisions 에 있고, TS 5규칙(`no-explicit-any`, `no-floating-promises`, `no-non-null-assertion`, `no-unsafe-type-assertion`, `only-throw-error`)은 `sas-wiki/typescript` 블록의 리터럴 값이라 그대로 기록할 수 있다.
- [의견] 파일을 지우고 공용 기본을 쓰는 것이 공용 문서("프로젝트에 복사할 필요가 없습니다")와 sas-devc 배치에 맞는다. "상위집합으로 남긴다"는 기존 방침을 따르려면 코어·typescript-eslint 항목을 빼야 해서 공용 3항목의 사본만 남는다.

### 5.3 `inline.grants.json` baseline

- [사실] `docs/checks/suppression-grants.md`: "Historical inline evidence needs an approval ID; an ID-less occurrence is not evidence."
- [사실] `8a75cbb` 의 `scripts/lib/__tests__/derive.test.ts` 359행은 `-- JSON 직렬화 경계에서…` 로 `[approval:…]` 가 없다. 표지는 `7857fd8` 에서 들어갔다(현재 398행).
- [사실] baseline 만 `7857fd8…` 로 바꾼 사본은 `--mode full` 에서 통과했다.
- [추론] 승인표의 조건 변경은 사용자 승인이 필요한 변경이다(공용 문서: 승인 ID·조건 변경은 사용자 승인). baseline 교체가 그에 해당하는지는 문서에 명시가 없어 U6 으로 둔다.

## 6. 테스트 이름 토큰 충돌과 프로젝트 토큰 표 초안

### 6.1 현재 테스트 이름 집계

[사실] 측정 클론의 ESLint 대상 147개 테스트(`scripts` 110, `harness/wiki-documents/__tests__` 37)를 문법 `target[.x][.y]…test.ts` 로 나눴다.

| 구분                                                      | scripts | harness | 비고                                                                                                     |
| --------------------------------------------------------- | ------- | ------- | -------------------------------------------------------------------------------------------------------- |
| 조각 없음(`target.test.ts`)                               | 28      | 5       | 문제 없음                                                                                                |
| 공용 kind 1개(`contract`·`guard`)                         | 6       | 7       | 문제 없음. `wikiDocSchema.contract.source-scan` 도 합법                                                  |
| 자유 주제 1개(`git.staged`, `documentState.idHistory` 등) | 74      | 24      | `test-filename-kind` warn 98건. 서로 다른 주제어 92종, 대부분 한 번만 쓰인다                             |
| kind 2개(문법 오류)                                       | 2       | 1       | `derive.render.seam`, `cursor.cli.contract`, `documentIntegrity.schema.contract` → `test-filename` error |

- role 로 쓰인 조각은 없다. `helpers` 를 쓰는 파일도 없다(일반 파일 포함) [사실: `filename-role-suffix` 위반 0, 파일 목록].
- `seam` 은 `derive.render.seam` 한 곳뿐이다.
- `test-targets check` [사실]: `multipleKinds` 3, `misplaced` 1(`scripts/__tests__/generator.multiWriter.test.ts` — 같은 이름 소스가 `scripts/lib/generator.ts`). 주제를 target 에 합치면 이 소유 판정은 사라진다(같은 이름 소스가 없으면 통과).

### 6.2 선택지

공용 문서 근거 [사실]: kind 는 "One optional test category for the target"(`configuration.md`). `test-filename-kind` 문서는 "등록 경고를 원치 않으면 뒤 블록에서 off" 를 허용한다. sas-devc 는 kind 를 기능 묶음 범주로 등록해 쓴다.

| 안                                                            | 변경량             | 장점                                                                     | 단점                                                                                       |
| ------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| (a) 주제 92개를 project `test` 토큰으로 등록                  | 표 92항목, 개명 3  | 개명 최소, 등록 검사 유지                                                | kind 가 일회성 주제 목록이 된다. 새 테스트마다 표 수정. 공용·sas-devc 의 뜻과 다르다       |
| (b) `test-filename-kind` off(리터럴 블록 + rule-decisions)    | 개명 3             | 가장 싸다. 문서가 허용하는 방식                                          | kind 자리에 범주와 주제가 섞인다. 등록 검사가 사라진다                                     |
| (c) 주제를 camelCase target 에 합쳐 개명(`gitStaged.test.ts`) | 개명 98 + 3        | 공용 문법·뜻을 그대로 따른다. 표 수정 없이 새 테스트를 만든다            | 대량 `git mv`(harness 24개는 보호 해제 필요), blame 무시 커밋, 소유 판정 이탈(위반은 아님) |
| (d) (c) + 여러 파일이 공유하는 범주만 project kind 로 등록    | (c) 보다 약간 적음 | (c) 의 장점 + 범주 정보 보존(예: cli, serving, readme, documentState 류) | 파일별 판단이 필요하다                                                                     |

권고 [의견]: 거버넌스 판정은 (c)+(d) 다. 다만 개명 규모가 크고 harness 쪽 24개는 보호 해제가 필요하므로, 비용을 아는 상태에서 사용자가 정해야 한다(U1). Phase 3 에서는 어느 안이든 `test-filename-kind` 를 임시 off 블록에 두면 된다(8장).

### 6.3 프로젝트 토큰 표 초안(`harness/enforce/filename-tokens.project.json`)

[사실] 아래 14항목(`$schema` 제외)은 클론에서 `loadFilenameTokens({ additionalFile })` 검증을 통과했다(정규식 제한, scslre, 교차 검사 포함).

```json
{
  "$schema": "../common-ts/dist/schemas/filename-tokens.schema.json",
  "helpers": { "type": "name", "description": "같은 대상의 보조 함수를 모은 파일이다." },
  "seam": { "type": "test", "description": "모듈 사이 연결 지점이 실제로 이어지는지 확인한다." },
  "smoke": {
    "type": "restricted",
    "description": "범주가 아닌 점검 강도 낱말을 이름에 쓰지 않는다."
  },
  "plumbing": {
    "type": "restricted",
    "description": "범주가 아닌 작업 낱말을 이름에 쓰지 않는다."
  },
  "verify": {
    "type": "restricted",
    "description": "모든 테스트가 검증이므로 구분력이 없는 낱말을 쓰지 않는다."
  },
  "regression": {
    "type": "restricted",
    "description": "모든 테스트가 회귀 방지이므로 구분력이 없는 낱말을 쓰지 않는다."
  },
  "unit": { "type": "restricted", "description": "테스트 층위 낱말 대신 대상과 범주를 쓴다." },
  "tests": {
    "type": "restricted",
    "description": "test 예약어의 복수형을 이름 조각으로 쓰지 않는다."
  },
  "probe": { "type": "restricted", "description": "임시 탐침 낱말을 이름에 쓰지 않는다." },
  "hardening": {
    "type": "restricted",
    "description": "작업 이력 낱말 대신 지금 동작을 이름에 쓴다."
  },
  "[Pp][0-9]+(?:[A-Z][A-Za-z0-9]*)?": {
    "type": "restricted",
    "description": "phase 번호를 대소문자와 무관하게 이름에 쓰지 않는다."
  },
  "[Vv][0-9]+(?:[Pp][0-9]+)?(?:[A-Z][A-Za-z0-9]*)?": {
    "type": "restricted",
    "description": "작업 문서 버전 번호를 이름에 쓰지 않는다."
  },
  "(?:[Pp]hase|[Ss]tep|[Tt]ask)[0-9]*(?:[A-Z][A-Za-z0-9]*)?": {
    "type": "restricted",
    "description": "작업 단계 이름을 이름 앞머리에 쓰지 않는다."
  },
  "[a-z][A-Za-z0-9]*(?:Smoke|Plumbing|Regression|Hardening|P[0-9]+|Phase[0-9]*|Task[0-9]+|Step[0-9]+)(?:[A-Z][A-Za-z0-9]*)?": {
    "type": "restricted",
    "description": "작업 이력 낱말을 camelCase 이름 중간에 쓰지 않는다."
  }
}
```

7857fd8 금지 목록에서 바꾼 것 [사실: `configuration.md` 교차 검사 규칙]:

| 7857fd8                              | 초안                             | 이유                                                                                         |
| ------------------------------------ | -------------------------------- | -------------------------------------------------------------------------------------------- |
| `e2e`, `spec`                        | 뺌                               | 공용 reserved 와 충돌. 파서가 이미 예약한다                                                  |
| `integration`                        | 뺌                               | 공용 test kind 와 충돌                                                                       |
| `tests?`                             | `tests`                          | `test` 는 reserved 와 충돌                                                                   |
| `(?:[Pp]\|[Ww]\|[Tt])[0-9]+…`        | `[Pp][0-9]+…`                    | 공용 `p/w/t[0-9]+` 가 소문자를 맡는다. `W`·`T` 대문자 변형은 필요하면 추가                   |
| `.*[a-z0-9](?:Smoke\|…)(?:[A-Z].*)?` | `[a-z][A-Za-z0-9]*(?:Smoke\|…)…` | 반복 대상을 문자 클래스로 좁혀 정규식 제한을 확실히 지킨다(원형의 통과 여부는 측정하지 않음) |

- `helpers`·`seam` 은 지금 쓰는 파일이 없거나 1개다. U1 이 (c)/(d) 면 `seam` 은 빼고(`derive.render.seam` → `derive.render.test.ts`), `helpers` 는 기존 규약(대상 옆 `<이름>.helpers.ts`)을 이어가려면 둔다(U8).
- 공용 표의 restricted 는 토큰 **전체**에 맞을 때만 걸린다(`^(?:key)$`). `vitestProbe` 는 `probe` 에 걸리지 않는다 [사실: 위반 없음].

### 6.4 딸린 영향

- `vitest.config.ts` 의 `documentGuardTests = ['harness/wiki-documents/__tests__/*.guard{,.*}.test.ts']` 와 주석 "복수 종류의 뒤쪽 접미도 허용"은 새 문법(kind 1개)과 맞지 않는다 [추론]. 현재 guard 테스트는 `documentRules.guard.test.ts` 하나다 [사실]. `.guard{,.source-scan}` 으로 좁히는 것은 수집 방식을 다루는 단계에서 정한다.

## 7. package-json pin 린트 판별

### 7.1 사실

| 항목              | 내용                                                                                                                                                                                                     | 출처                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 버전·상태         | 1.14.0(2026-11-03). 최근 릴리스 1.10.0(09-22)~1.14.0(11-03). deprecated 표시 없음, archived 아님                                                                                                         | GitHub releases, npm registry `latest`                       |
| 호환              | peer `eslint >=9.0.0`(`@eslint/json` 선택), engines `^22.22.2 \|\| >=24.15.0`. 상류는 eslint 10.15.0 으로 개발                                                                                           | 저장소 package.json, npm registry                            |
| 의존성            | 12개(`jsonc-eslint-parser`, `semver`, `sort-package-json` 등). 프리셋 없이 쓰려면 파서를 직접 연결한다                                                                                                   | npm registry, 공식 Getting Started                           |
| 규칙 동작         | `rangeType: 'pin'` 은 `semver.parse` 가 되는 정확 버전만 통과시킨다. `semver.validRange` 를 통과하지 못하는 값(`file:harness/common-ts`, `npm:` 별칭, git URL)은 **검사하지 않고 건너뛴다**. `*` 는 위반 | `src/rules/restrict-dependency-ranges.ts`(v1.14.0 태그 소스) |
| minimumReleaseAge | 1.14.0 은 14일 지나 1440분 조건을 넘는다                                                                                                                                                                 | [추론] 릴리스 날짜와 오늘(2026-11-17)                        |
| experimental      | 이 규칙은 기본 엔트리(`.`)에 있다. `./experimental` 엔트리는 `@eslint/json` 언어용이며 쓰지 않는다                                                                                                       | 저장소 package.json exports, Getting Started                 |
| 상류              | sas-devc 는 이 플러그인을 쓰지 않고 캐럿 범위를 쓴다. pnpm 의 `saveExact` 는 기본값일 뿐 손으로 쓴 범위를 거부하지 않는다(이 저장소 `pnpm-workspace.yaml` 주석)                                          | `sas-devc/package.json`, `pnpm-workspace.yaml`               |

### 7.2 채택 시 설정

```ts
import packageJson from 'eslint-plugin-package-json'
import * as jsoncParser from 'jsonc-eslint-parser'

  {
    name: 'sas-wiki/package-manifest',
    files: ['package.json'],
    languageOptions: { parser: jsoncParser },
    plugins: { 'package-json': packageJson },
    rules: { 'package-json/restrict-dependency-ranges': ['error', { rangeType: 'pin' }] },
  },
```

- devDependencies 에 `eslint-plugin-package-json` 과 `jsonc-eslint-parser` 를 정확 버전으로 더한다. 파서를 직접 import 하므로 전이 의존성에 기대지 않는다 [의견].
- recommended 프리셋은 쓰지 않는다. 정렬·필수 필드 같은 새 결정이 딸려 온다 [의견].
- lint-staged 는 `package.json` 에 Prettier 만 돌린다. 커밋 단계에서도 잡으려면 패턴을 더해야 한다. pre-push 의 `pnpm run lint` 와 CI 는 바로 잡는다 [사실·추론].
- `@eslint/json` 이 필요 없는 구성이다 [사실, Getting Started].
- 이 블록은 실제 클론에서 실행해 보지 않았다(미검증).

### 7.3 대안: guard 테스트

- 위치: 승인 파일 집행 테스트와 같은 `harness/enforce/__tests__/`(예: `packageManifest.guard.test.ts`). 수집 연결 전이면 수동 실행이다.
- 단언: `dependencies`·`devDependencies`·`optionalDependencies`·`peerDependencies` 의 각 값이
  1. 허용 목록의 로컬 지정자(`"@sas/eslint-plugin-common-ts": "file:harness/common-ts"`)와 정확히 같거나,
  2. 정확한 semver(`^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$`)여야 한다.
- 실패 메시지에 패키지 이름과 값, "정확 버전으로 고정한다"를 담는다. 버전 값 자체를 단언하지 않으므로 잠금 테스트가 아니다.

### 7.4 판별

| 기준           | 플러그인                                         | guard 테스트                                |
| -------------- | ------------------------------------------------ | ------------------------------------------- |
| 새 의존성      | 2개(+ 전이 약 12)                                | 없음                                        |
| 강제 시점      | lint(편집기·pre-push·CI). lint-staged 는 선택    | 테스트(pre-push·CI). 수집 연결 전에는 수동  |
| `file:` 처리   | 자동 건너뜀(허용 목록 없음 — 새 `file:` 도 통과) | 허용 목록으로 명시(새 로컬 지정자를 잡는다) |
| 유지보수       | 상류가 관리. 활발                                | 정규식 하나를 직접 관리                     |
| 정본 우선 원칙 | 정적 검사의 정본은 lint                          | 린트로 되는 것을 테스트로 대신한다          |

권고 [의견]: 플러그인 단일 규칙을 채택한다(거버넌스 판정과 같음). 정적 검사는 lint 가 정본이고 상태가 건강하다. 다만 새 플러그인이며 sas-devc 와 다른 고유 결정이므로 사용자 확인이 필요하다(U3). 플러그인을 받지 않으면 7.3 안으로 간다. 새 `file:` 지정자까지 막으려면 플러그인안에서도 같은 블록에 `package-json/no-local-dependencies` 를 켜고 `@sas/eslint-plugin-common-ts` 만 예외로 두는 방법이 있는지 추가 확인이 필요하다(미검증).

## 8. 측정 기간 lint 실패 처리

### 8.1 전제 [사실]

- `lint` 는 `eslint . --max-warnings=0` 이라 warn 도 실패다.
- pre-commit 의 lint-staged 는 `eslint.untyped.config.ts` 를 쓰고, 이 파일은 `eslint.config.ts` 를 그대로 가져온다. 그래서 push 를 하지 않아도 공용 규칙을 켜면 위반 파일을 건드리는 **커밋**이 막힌다.
- ESLint bulk suppressions 는 `"error"` 로 설정된 규칙만 억제한다(공식 문서). `test-filename-kind` 는 warn 이라 억제되지 않는다.
- 공용 `lint-bypass` 검사는 추적되는 `eslint-suppressions.json` 을 위반으로 본다(`docs/repository-checks.md`).

### 8.2 대안

| 안                              | 내용                                                                                                                                                                  | 평가                                                                                                                                       |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| (a) 규칙별·파일별 임시 off 블록 | 위반이 남은 규칙만, 위반 파일 목록으로 범위를 좁힌 리터럴 블록(`sas-wiki/adoption-pending-<규칙>`)에서 끈다. rule-decisions 에 "위반 N건, 0 이 되면 블록 삭제"를 기록 | **권고.** 위반 0 인 공용 규칙(경로·별칭·억제·이름 대부분)은 바로 게이트. 목록 밖 파일의 새 위반도 잡힌다. 해소 단계에서 목록을 줄이며 진행 |
| (a') 규칙 단위 전역 off         | 파일 목록 없이 규칙만 끈다                                                                                                                                            | 간단하지만 그 규칙의 새 위반을 못 잡는다. `test-filename-kind`(98파일)처럼 목록이 너무 길 때만                                             |
| (b) 적용 유보 + 측정 전용 설정  | `eslint.config.ts` 는 그대로, `eslint.measure.config.ts` 가 기본 설정을 import 해 공용 조각을 붙인다(이 리서치가 쓴 방식)                                             | 측정은 된다. 하지만 해소 기간 내내 아무것도 강제되지 않고 설정이 둘로 갈린다                                                               |
| (c) 켠 채 실패 상태로 커밋      | 훅을 건너뛰어 커밋                                                                                                                                                    | 비권고. 위반 파일을 건드릴 때마다 모든 규칙을 한꺼번에 고쳐야 하고 훅 우회가 일상이 된다                                                   |
| (d) ESLint bulk suppressions    | `eslint --suppress-all`                                                                                                                                               | 비권고. warn 규칙 미지원, 공용 `lint-bypass` 위반, 공용 승인 체계(grants) 밖의 억제                                                        |

### 8.3 (a) 의 블록 초안

측정한 위반 파일을 그대로 쓴다(9장). `vitest/valid-title` 은 끄지 않고 `['error', {}]` 로 **옵션을 기본값으로 되돌려** 공용 제목 패턴(`mustNotMatch`)만 뺀다. 그래야 recommended 의 제목 검사는 남는다. 심각도만 쓴 `'error'` 는 앞 블록의 옵션을 이어받아 효과가 없다 [사실: 클론 print-config 로 두 형태를 비교].

```ts
  {
    name: 'sas-wiki/adoption-pending-reference-patterns',
    files: [/* 9장 표의 19파일 */],
    rules: { 'common-ts/no-reference-patterns': 'off' },
  },
  {
    name: 'sas-wiki/adoption-pending-test-titles',
    files: [/* 9장 표의 9파일 */],
    rules: { 'vitest/valid-title': ['error', {}] },
  },
  {
    name: 'sas-wiki/adoption-pending-test-filenames',
    files: [
      'scripts/lib/__tests__/derive.render.seam.test.ts',
      'scripts/__tests__/cursor.cli.contract.test.ts',
      'harness/wiki-documents/__tests__/documentIntegrity.schema.contract.test.ts',
    ],
    rules: { 'common-ts/test-filename': 'off' },
  },
  {
    name: 'sas-wiki/adoption-pending-test-kinds',
    files: tests,
    rules: { 'common-ts/test-filename-kind': 'off' },
  },
  {
    name: 'sas-wiki/adoption-pending-vitest-lifecycle',
    files: ['scripts/__tests__/cli.entrypoints.test.ts'],
    rules: { 'common-ts/vitest-fake-lifecycle': 'off' },
  },
```

주의:

- 이 블록들은 `...commonPolicyConfig`(또는 공용 조각) **뒤**에 와야 한다.
- 공용 `suppression-settings` 검사를 나중에 연결하면 공용 규칙을 off 로 재정의한 것이 "direct weakening" 으로 관측될 수 있다(`docs/checks/suppression-tools.md`, 거버넌스 확인) [추론]. 그 검사를 연결하기 전에 임시 블록을 비운다.
- U1 이 (b) 면 `adoption-pending-test-kinds` 는 영구 블록(`sas-wiki/test-kinds`)으로 이름을 바꿔 기록한다.

## 9. 위반 재측정 결과

### 9.1 방법

```bash
B=/tmp/claude-1000/-workspace/<세션>/scratchpad/p3
git -c safe.directory='*' clone -q /workspace $B/c
cd $B/c && CI=1 HUSKY=0 pnpm install --frozen-lockfile --store-dir $B/store   # 6초
# 클론에 측정 설정 eslint.measure.config.ts(4.2 의 공용 조각 + 기존 설정 import)와
# 승인 파일 초안 enforce-draft/*.json 을 두고 git add 한다(수집기는 인덱스를 본다).
pnpm exec eslint --config eslint.measure.config.ts . -f json -o $B/measure.json   # 2분 12초
pnpm exec common-ts rule-decisions check --ledger enforce-draft/rule-decisions.json --eslint-config eslint.config.ts --format json
pnpm exec common-ts restricted-messages check --eslint-config eslint.measure.config.ts --include '**/*.ts' [--policy enforce-draft/restricted-messages.json] --format json
pnpm exec common-ts suppression-grants check --include '**/*.ts' --grant enforce-draft/inline.grants.json --assigned-type eslint --assigned-type typescript --complete-kind inline --test-glob '**/*.test.ts' --project-kind app --mode full --format json
pnpm exec common-ts case-ids check --include '**/*.test.ts' --ledger enforce-draft/case-ids.json --options '{"idPattern":"^[A-Z]{1,5}[0-9]+[a-z]?(?=[:\\s]|$)","callNames":["describe","it","test","suite"]}' --format json
pnpm exec common-ts filename-tokens check --include '**/*.test.ts' --filename-tokens enforce-draft/filename-tokens.project.json --options '{"extensions":["ts"],"nameCases":["camelCase"]}' --format json
pnpm exec common-ts test-targets check --include '**/__tests__/*.test.ts' --source-include '**/*.ts' --source-exclude '**/*.d.ts' --options '{"tests":{"extensions":["ts"],"nameCases":["camelCase"],"roleSuffixes":["helpers"],"forbiddenPatterns":[]},"sourceExtensions":["ts"],"exclude":[],"e2ePatterns":[]}' --format json
```

측정 조건: 승인 파일은 6.3 초안, 주석 패턴은 현재 5패턴, `test-filename-kind` 는 공용 기본 warn, 임시 off 블록 없음. explicit-rules 는 Node API(`collectExplicitRules`)로 확인했다.

### 9.2 ESLint 규칙별

212파일 중 104파일, 351건(error 253, warn 98). 공용 조각 외 규칙의 위반은 0 이다(기존 설정은 통과 상태였다).

| 규칙                              | 건수 | 파일 | 내역                                                                                                                                                                                                                                                                                                                             |
| --------------------------------- | ---- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `common-ts/no-reference-patterns` | 213  | 19   | 공용 `work-history-reference` 118, 공용 `numeric-source-reference` 8, 프로젝트 `norm-letter-reference` 49, `tdd-section-reference` 34, `temporary-doc-name` 4                                                                                                                                                                    |
| `common-ts/test-filename-kind`    | 98   | 98   | warn. 6.1 의 자유 주제 조각(scripts 74, harness 24)                                                                                                                                                                                                                                                                              |
| `vitest/valid-title`              | 36   | 9    | 제목이 주석 패턴(공용·프로젝트)에 걸림                                                                                                                                                                                                                                                                                           |
| `common-ts/test-filename`         | 3    | 3    | kind 2개                                                                                                                                                                                                                                                                                                                         |
| `common-ts/vitest-fake-lifecycle` | 1    | 1    | `mockRestore` 대신 자동 정리 설정을 쓰라는 진단                                                                                                                                                                                                                                                                                  |
| 그 밖의 공용 규칙                 | 0    | —    | `relative-near-import`, `no-far-relative-import`, `no-test-utilities-import`, `prefer-package-imports`, `filename-export-match`, `filename-role-suffix`, `directory-name-case`, `spec-filename`, `no-unapproved-suppressions`, `vitest-no-hoisted-imports`, `vitest/no-restricted-vi-methods`, eslint-comments, `ban-ts-comment` |

### 9.3 파일별(error 규칙)

| 파일                                                                         | reference-patterns | valid-title | 기타             |
| ---------------------------------------------------------------------------- | ------------------ | ----------- | ---------------- |
| `scripts/__tests__/deadValues.guard.test.ts`                                 | 56                 | 6           |                  |
| `scripts/__tests__/cursor.cli.contract.test.ts`                              | 38                 | 4           | test-filename 1  |
| `scripts/__tests__/cli.contract.test.ts`                                     | 29                 | 4           |                  |
| `scripts/__tests__/cli.envEnum.test.ts`                                      | 14                 |             |                  |
| `scripts/__tests__/build.artifactPaths.test.ts`                              | 12                 |             |                  |
| `scripts/__tests__/build.ignoreMediation.test.ts`                            | 11                 | 2           |                  |
| `scripts/__tests__/build.chain.test.ts`                                      | 8                  | 2           |                  |
| `scripts/__tests__/build.vault.test.ts`                                      | 8                  |             |                  |
| `scripts/__tests__/build.summaryOutput.test.ts`                              | 7                  | 2           |                  |
| `scripts/__tests__/build.vaultRoot.test.ts`                                  | 7                  |             |                  |
| `scripts/__tests__/build.envFilter.test.ts`                                  | 5                  | 8           |                  |
| `scripts/__tests__/build.ignoreFeeds.test.ts`                                | 4                  |             |                  |
| `scripts/__tests__/build.feedSurvival.test.ts`                               | 3                  | 5           |                  |
| `scripts/__tests__/build.payloads.test.ts`                                   | 3                  |             |                  |
| `scripts/__tests__/build.contract.test.ts`                                   | 2                  | 3           |                  |
| `scripts/__tests__/build.uuidv7.test.ts`                                     | 2                  |             |                  |
| `scripts/__tests__/cli.entrypoints.test.ts`                                  | 2                  |             | fake-lifecycle 1 |
| `scripts/__tests__/build.conventionScope.test.ts`                            | 1                  |             |                  |
| `scripts/__tests__/build.frontmatterId.test.ts`                              | 1                  |             |                  |
| `scripts/lib/__tests__/derive.render.seam.test.ts`                           |                    |             | test-filename 1  |
| `harness/wiki-documents/__tests__/documentIntegrity.schema.contract.test.ts` |                    |             | test-filename 1  |

제품 코드(`scripts/*.ts`, `scripts/lib/*.ts`, `harness/wiki-documents/*.ts`)와 test-utils 의 error 위반은 0 이다.

### 9.4 공용 check

| 검사                                  | 결과                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `rule-decisions`(현재 원장·현재 설정) | pass                                                                                                    |
| `restricted-messages`(기본·프로젝트)  | pass                                                                                                    |
| `suppression-grants --mode full`      | 현재 승인표 violation(`common-ts/grants/anchor`). baseline 을 `7857fd8` 로 바꾸면 pass                  |
| `case-ids`(빈 원장)                   | violation 16: FP1·FP3·FP4, V1, R3, AN1, SC1~~SC3, LX1~~LX3, OT1~OT4 가 두 파일씩 겹침(`ledger/missing`) |
| explicit-rules(Node API)              | 측정 설정 pass(`checked: 2`). 현재 설정은 `import-x/no-nodejs-modules` missing                          |
| `filename-tokens`                     | violation 98(ESLint `test-filename-kind` 와 같은 집합)                                                  |
| `test-targets`                        | violation 4(`multipleKinds` 3, `misplaced` 1). 검사 147개                                               |
| 비타입 설정                           | 두 공용 규칙을 끄면 정상 로드. 끄지 않으면 로드 중단                                                    |

## 10. 사용자 결정이 필요한 미결 항목

### U1. 테스트 이름의 주제 조각(98개)

- 배경: 6.1·6.2. 공용 문법은 kind 를 하나의 등록 범주로만 받는다.
- 선택지: (a) 주제 92개를 kind 로 등록 / (b) `test-filename-kind` 끔(개명 3) / (c) 주제를 target 에 합쳐 개명(98 + 3, harness 24개는 보호 해제 필요) / (d) (c) + 공유 범주만 project kind 등록.
- 권고: (c)+(d)(공용·sas-devc 와 같은 뜻). 비용을 줄이려면 (b). 어느 쪽이든 Phase 3 은 임시 off 블록으로 시작한다.

### U2. `explicit-rules.json`

- 배경: 5.2. 현재 파일은 스키마 위반이고, 상위집합으로 고쳐도 코어 규칙은 분석 오류, TS 규칙은 검사되지 않는다.
- 선택지: (a) 삭제하고 공용 기본 사용, TS 5규칙은 rule-decisions 로 이동 / (b) `scope` 를 빼고 공용 3항목만 남긴 사본 유지 / (c) 공용 3 + `no-undef` 처럼 검사가 받는 항목만 남긴 상위집합.
- 권고: (a). (b)·(c) 는 공용 기본과 같은 내용을 복사해 갱신 누락 위험만 늘린다.

### U3. 의존성 정확 고정 강제 수단

- 배경: 7장.
- 선택지: (a) `eslint-plugin-package-json` 1.14.0 + `jsonc-eslint-parser` 를 정확 고정으로 추가하고 단일 규칙만 켬 / (b) guard 테스트(새 의존성 없음, `file:` 허용 목록 명시).
- 권고: (a). 상류 sas-devc 와 다른 고유 결정임을 rule-decisions 에 함께 기록한다.

### U4. 측정·해소 기간의 lint

- 배경: 8장.
- 선택지: (a) 규칙별·파일별 임시 off 블록 / (a') 규칙 전역 off / (b) 측정 전용 설정만 두고 적용 유보 / (c) 실패 상태로 커밋 / (d) bulk suppressions.
- 권고: (a). `test-filename-kind` 만 (a') 로 둔다.

### U5. `case-ids` 원장과 ID 패턴

- 배경: 9.4. 지난 단계에서 쓴 패턴 `^[A-Z]{1,5}[0-9]+[a-z]?(?=[:\s]|$)` 으로 16개가 두 파일씩 겹친다.
- 선택지: (a) Phase 3 에서 16개를 원장에 등록(같은 계약이면 유지) / (b) 빈 원장을 두고 해소 단계에서 개명·등록 / (c) case-ids 검사 연결을 해소 단계로 미룸.
- 권고: (b). 겹침이 같은 계약인지는 파일별 판단이라 해소 단계 몫이다. Phase 3 의 성공 기준(검사 실행 가능)은 (b) 로 충족된다.

### U6. `inline.grants.json` baseline 교체

- 배경: 5.3. 현재 baseline 은 승인 ID 가 없는 커밋이라 검사가 실패한다.
- 선택지: (a) `7857fd8…` 로 교체 / (b) 표지가 있는 다른 고정 커밋(예: 교체 작업 직전 HEAD).
- 권고: (a). 표지를 처음 넣은 커밋이라 근거가 가장 직접적이다. 승인표 변경이므로 사용자가 승인한다.

### U7. zones 정리

- 배경: 4.4.
- 선택지: (a) zone 2·3 의 test-utils 를 빼 공용 `no-test-utilities-import` 에 맡기고, 없는 `./scripts/__fixtures__` 를 `./scripts/lib/__fixtures__` 로 바로잡음 / (b) 그대로 둠(중복 진단 감수).
- 권고: (a). 경로 정정은 본 작업과 분리한 커밋으로.

### U8. `helpers`·`seam` 토큰

- 선택지: (a) 둘 다 등록 / (b) `helpers` 만(규약 유지), `seam` 은 U1 에 따라 제거 / (c) 둘 다 쓰일 때 등록.
- 권고: (b).

### U9. `commonPolicyConfig` export 와 aliases.tools

- 선택지: export 를 지금 할지(7857fd8·sas-devc 방식) 집행 테스트 연결 때 할지. tools 에 tsconfig·vitest 설정을 더할지.
- 권고: export 는 집행 테스트 연결 때. tools 는 `node` 만(이 저장소는 다른 별칭 사본이 없다).

## 11. 출처

공식 문서·유지보수 저장소

- sas-devc 공용 하네스 설치본(c0a6e91): `harness/common-ts/package.json`, `dist/eslint/config.d.ts`, `dist/core/pure/featureTypes.d.ts`, `dist/schemas/{filename-tokens,folder-filename-case,explicit-rules,restricted-messages,comment-restrictions}.json`, `dist/schemas/{explicit-rules,restricted-messages,comment-restrictions,rule-decisions}.schema.json`
- 공용 문서: `harness/common-ts/docs/configuration.md`, `docs/explicit-rules.md`, `docs/repository-checks.md`, `docs/checks/restricted-messages.md`, `docs/checks/suppression-grants.md`, `docs/checks/suppression-grants-cli.md`, `docs/rules/test-filename.md`, `docs/rules/test-filename-kind.md`
- sas-devc 저장소: `sas-devc/eslint.config.mjs`, `sas-devc/README.md`, `sas-devc/package.json`; GitHub `dkfqkeorkfl/sas-devc` main(c0a6e91) `src/harness/filename-tokens.project.json`, `src/harness/` 목록, `harness/common-ts/docs/` 목록
- eslint-plugin-package-json: https://github.com/michaelfaith/eslint-plugin-package-json (v1.14.0 `package.json`, `src/rules/restrict-dependency-ranges.ts`, releases), https://eslint-plugin-package-json.dev/rules/restrict-dependency-ranges , https://eslint-plugin-package-json.dev/getting-started , https://registry.npmjs.org/eslint-plugin-package-json/latest
- ESLint Bulk Suppressions: https://eslint.org/docs/latest/use/suppressions

이 저장소

- 커밋 `7857fd8`(`eslint.config.ts`, `eslint.untyped.config.ts`, 커밋 메시지의 위반 수), `8a75cbb`(`scripts/lib/__tests__/derive.test.ts`)
- 현재 파일: `eslint.config.ts`, `eslint.untyped.config.ts`, `package.json`, `tsconfig.json`, `pnpm-workspace.yaml`, `vitest.config.ts`, `vitest.harness.config.ts`, `harness/enforce/{explicit-rules,restricted-messages,inline.grants,comment-restrictions.local,rule-decisions}.json`
- 측정 산출물(임시): `/tmp/claude-1000/-workspace/f7fe2ec2-e668-4026-9f9c-d65e416fb07b/scratchpad/p3/` 의 `measure.json`, `caseids.json`, `ft.json`, `tt.json`, 클론 `c/eslint.measure.config.ts`, `c/enforce-draft/*.json`
