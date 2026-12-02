# common-harness-adoption 기술 타당성 리서치

- 조사일: 2026-11-17
- 기준: sas-devc `main` HEAD `c0a6e91e1bfdd417b1419540f5190d4bdcff3517`, sas-memo 기본 브랜치 `3ea066f`, 이 저장소 브랜치 `feat/common-harness-adoption`(HEAD `16f7235`)
- 로컬 서브모듈 `sas-devc/`는 gitlink `dd5bb4d`(2026-11-04)에 고정돼 있어 기준으로 쓰지 않았다.
- 표기: `B/` = `https://github.com/dkfqkeorkfl/sas-devc/blob/c0a6e91e1bfdd417b1419540f5190d4bdcff3517/`
- 사실과 추론을 나눠 적는다. 추론에는 "(추론)"을 붙인다. 설치·테스트·린트는 실행하지 않았으며, 측정이 필요한 항목은 측정 방법만 적는다.

### 조사 중 작업 트리 변화

조사 시작 시점의 작업 트리는 깨끗했다(HEAD `16f7235`). 조사 막바지(2026-11-17 16:12~16:16 KST)에 이 조사 밖에서 커밋되지 않은 변경이 생겼다. 이 문서의 "현재 상태" 서술은 HEAD 기준이다.

`git status`·`git diff`로 확인한 변경:

- `sas-devc` gitlink가 `dd5bb4d`에서 `c0a6e91`로 바뀌었다.
- `package.json`의 `packageManager`가 `pnpm@12.16.1+sha512…`로 바뀌었다. `pnpm-lock.yaml`은 바뀌지 않았다.
- `harness/common-ts/`(dist, docs, package.json)가 main 내용으로 바뀌었다. `copy*`, `filenameTokens`, `folderFilenameCase` 등의 파일이 새로 생겼다.
- `.claude/`, `.codex/`, `.devcontainer/`, `AGENTS.md`, `harness/common-hooks/`도 바뀌었다.

해석:

- 변경 범위가 `install.sh typescript`의 동작(1장 5항)과 일치한다(추론).
- 이 변경은 설치기가 범위 밖 경로(`.claude/`, `.devcontainer/`, `AGENTS.md`)를 실제로 바꾼다는 실측 근거가 된다(9장 U2).
- 락파일 없이 핀만 바뀐 상태에서는 pnpm 12의 frozen 설치가 실패할 것으로 본다(3.3, 추론).
- 2.6절의 "로컬 설치본" 비교는 HEAD에 커밋된 설치본 기준이다.

후속 확인(2026-11-17, 조사 뒤):

- 위 변경은 사용자가 실행한 `install.sh typescript`였고, `pnpm install`(pnpm 12.16.1)로 락파일을 갱신한 뒤 커밋 `ba613fc`(에이전트 자산·공용 훅)와 `3055406`(서브모듈 `c0a6e91`·common-ts·pnpm 12)로 남겼다.
- 설치 직후 실측: typecheck·lint 통과, `pnpm test` 111파일 1,449건, `test:harness` 36파일 307건 통과.
- `pnpm exec common-ts copy run --dest <dir> -- true`는 `common-ts/copy-source/entry-type sas-devc: Nested repositories cannot be copied.`로 exit 2였다. 1장 4항의 추론이 실측으로 확인됐다.

## 1. 요약

### 핵심 사실

1. **공용 하네스는 빌드된 `dist`로만 소비한다.**
   - 소비자 배치 방식은 둘이다. 하나는 `install.sh typescript`로 `harness/common-ts`에 배치하고 `file:`로 연결하는 방식, 다른 하나는 리비전별 `.tgz` 아카이브 방식이다.
   - git 서브모듈은 리비전 기록용일 뿐 `dist`를 만들지 않는다(`B/harness/common-ts/docs/getting-started.md`, `docs/composition.md`).
2. **로컬 설치본은 main보다 오래됐다.**
   - 로컬 설치본은 sas-devc `d143be98`~`0f92d10` 직전 시점(2026-11-06)으로 추정된다.
   - `copy` 명령(`46a9a4f`, 2026-11-17 추가), `loadFolderFilenameCase`·`loadFilenameTokens`, `filename-tokens check`가 없다.
3. **7857fd8 당시 API 중 일부는 main에서 바뀌거나 사라졌다.**
   - `createRepositoryScanConfig`는 삭제됐다(`6ab8220a`).
   - `createNamingConfig`의 `tests.roots/placement/kinds/forbiddenPatterns`는 제거됐다(`bf7f3f5`, `6d3e273`). 대신 필수 입력 `folderFilenameCase`와 `filenameTokens` 표가 생겼다.
   - `explicit-rules.json`의 `scope` 필드는 main 스키마가 거부한다.
   - `commonPolicyConfig`는 공용 API가 아니다. 7857fd8이 자기 설정 배열에 붙인 이름이다.
4. **R2(서브모듈 유지)와 R8(`copy run` 대체)이 충돌한다.**
   - `copy run`은 "Nested repositories and submodules are an error"다(`B/harness/common-ts/docs/checks/copy.md`).
   - 이 저장소는 `sas-devc`를 gitlink(모드 160000)로 추적한다(`git ls-files -s sas-devc`).
   - 따라서 v9fs 위의 `pnpm test`는 copy 모드에서 exit 2로 실패한다(추론, 코드·문서 근거, 미실행).
5. **`install.sh`는 범위 밖 경로까지 바꾼다.**
   - `.claude/`, `.devcontainer/`, `.codex/`, `harness/common-*`를 병합 복사한다.
   - `AGENTS.md`는 `cp`로 통째로 덮는다(`B/install.sh`).
   - 그래서 설치기를 그대로 쓰면 이 PRD의 범위 밖 경로가 바뀌고, R6에서 `AGENTS.md`에 적을 절차도 재설치 때 사라진다.
6. **목표 버전은 모두 실재하는 정식 릴리스다.**
   - Vitest 5.0.5(최신 5.1.0), pnpm 12.16.1(최신 12.21.0)이다. 11.28.x와 4.1.x도 계속 유지보수 중이다.
   - 두 Vitest 설정 파일은 정적 검토상 필수 수정이 없다.
   - 다만 coverage glob 매칭이 루트 상대경로로 바뀌고 ast-v8-to-istanbul이 올라가므로 재측정이 필요하다.
   - pnpm 12에서는 `packageManager` 핀과 락파일을 함께 갱신해야 한다.
7. **게이트 도구는 설치돼 있지만 꺼져 있다.**
   - secretlint 13.0.7, knip 6.43.0, jscpd 5.4.2는 devDependencies에만 있다.
   - 설정 파일(`.secretlintrc*`, `knip.*`, `.jscpd.json`), 스크립트, 훅·CI 단계는 모두 없다.
   - sas-devc와 sas-memo는 knip과 jscpd를 처음부터 error로 운용한다. warn에서 error로 승격하는 장치는 없다.
8. **열린 이슈 6건 중 적용을 막는 것은 없다.** 다만 #2(minimatch)는 `pnpm audit`을 차단 게이트로 둘 수 없게 만든다.

### 핵심 권고

- 버전 통일은 **pnpm 12 → 공용 하네스 갱신 → Vitest 5** 순서로 단계마다 기준선을 측정한다. 공용 문서가 `file:` 재설치 반영 때문에 sas-devc의 pnpm 이상을 요구하므로 pnpm이 먼저다.
- R8을 하려면 서브모듈을 제거하거나 상류(sas-devc)에 gitlink 허용을 요청해야 한다. 연결 방식(9장 U1)과 함께 첫 phase 전에 정한다.
- secretlint는 위반 해소와 독립이라 앞당기고, knip과 jscpd는 측정 모드를 앞당겨 마지막에 승격한다(8장).

## 2. 공용 하네스 현황

### 2.1 패키지 구조와 연결 방식

| 경로          | 역할                                                                                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `eslint/`     | 플러그인 객체(`configs.recommended`·`strict`), 룰 14개, 설정 팩토리 `config.ts`                                                                    |
| `core/`       | `pure/`(검증·판정), `collect/`(파일·Git IO), `tracked-files/`                                                                                      |
| `cli/`        | `common-ts` 바이너리(`bin` → `./dist/cli/main.js`)                                                                                                 |
| `schemas/`    | 승인 파일 JSON Schema와 공용 기본 JSON(`filename-tokens`, `folder-filename-case`, `explicit-rules`, `restricted-messages`, `comment-restrictions`) |
| `stylelint/`  | Stylelint 어댑터                                                                                                                                   |
| `test-utils/` | 패키지 자체 테스트용. `exports`에 없고 `files`(`dist`, `docs`)에도 없어 설치본에 들어오지 않는다. 소비자용 API가 아니다.                           |
| `docs/`       | 설치·구성·검사 문서. 설치본에 포함된다.                                                                                                            |

근거: `B/harness/common-ts/package.json`, `B/harness/common-ts/docs/architecture.md`

#### `dist` 빌드

- 필요하다. `exports`는 모두 `./dist/...`를 가리킨다.
- getting-started 문서의 원문은 "A source `file:` link without a fresh build is not an installation workflow."이다.
- producer 저장소는 `dist/`를 추적하지 않는다.
- 이 저장소는 `/workspace/.gitignore`의 `!harness/common-ts/dist/` 예외로 `dist`를 커밋해 쓴다. CI는 이 패키지를 빌드하지 않는다.

#### `sas-harness-source` 조건

producer 자체 테스트용 조건이다(sas-devc 루트 `vitest.config.ts`의 `ssr.resolve.conditions`). 소비자는 켜지 않고 기본 조건으로 `dist`를 쓴다.

#### 연결 방식

공식 방식은 `B/harness/common-ts/docs/composition.md`의 "Install and update"에 있다.

- **installer 배치**
  - `install.sh typescript`가 빌드와 `pnpm pack`을 한 뒤 압축을 풀어 `harness/common-ts`에 둔다.
  - 소비자는 `"file:harness/common-ts"`를 선언하고 lockfile을 커밋한다.
  - 같은 경로에 덮어써 병합하므로 대상에만 있는 파일은 지워지지 않는다(`B/install.sh`의 `extract_merge`).
- **archive 배치**: 리비전별 경로의 `.tgz`를 `file:`로 설치한다. composition 문서는 같은 경로에 덮어쓰는 것을 갱신 절차로 인정하지 않는다.
- **`link:`**: 패키지의 의존성을 설치하지 않으므로 소비자 연결로 권장하지 않는다(https://pnpm.io/package-sources).
- **`workspace:*`**: sas-devc 자신의 개발 구조다.
- 공통 요구: sas-devc commit을 의존성 경로와 함께 기록하고, 소비자 lockfile을 커밋한다.

#### 현재 이 저장소

- installer 배치와 서브모듈(`sas-devc/`, gitlink `dd5bb4d`)이 함께 있다.
- 설치본이 어느 SHA에서 왔는지는 커밋 `8bce3cf` 메시지에만 남아 있다. 이를 기계로 검사하는 수단은 없다.

### 2.2 공개 API(`@sas/eslint-plugin-common-ts/eslint/config`)

- 모든 팩토리는 `FeatureScope = { basePath, files, ignores? }`를 받는다.
- 반환형은 `ValidationResult<Linter.Config[]>`다. 성공하면 `{ ok: true, value }`, 실패하면 `{ ok: false, diagnostics }`다.
- 근거: `B/harness/common-ts/eslint/config.ts`, `B/harness/common-ts/docs/getting-started.md`

| 함수                         | 주요 입력                                                                                                                                                                                                                  | main 상태                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `createNamingConfig`         | **필수** `folderFilenameCase`(`loadFolderFilenameCase()` 결과). `filenameTokens`, `tests: { extensions? }`, `naming: { filenameCase, directoryNames, filenameRoles: { allowFiles? }, checkExportMatch? }`, `unicornPlugin` | 변경됨                                                    |
| `createPathConfig`           | `productFiles`, `testFiles`, `testSupportFiles`, `imports{ boundaries, near, noTestUtils, aliases }`, `repoRoot`, `aliasSource`                                                                                            | 유지                                                      |
| `createCommentConfig`        | `patterns` 필수, `code?`, `testFiles?`, `titlePatterns?`, `vitestPlugin?`                                                                                                                                                  | 유지                                                      |
| `createVitestConfig`         | `globals?`, `restrictedMethods?`, `vitestPlugin?`                                                                                                                                                                          | 유지                                                      |
| `createSuppressionConfig`    | `grants`(검증된 items), `projectKind?`, `testFiles?`, `customTags?`, `coreRules?`, `eslintCommentsPlugin?`                                                                                                                 | 유지                                                      |
| `createRepositoryScanConfig` | —                                                                                                                                                                                                                          | **삭제**(`6ab8220a`, 룰 `no-repository-enumeration` 포함) |

`/core`가 제공하는 것:

- 로더: `loadFolderFilenameCase`, `loadFilenameTokens`, `loadCommentPatterns`, `loadExplicitRulePolicy`
- 수집기: `collectAliasSource`, `collectExplicitRules`, `collectTestTargets`, `collectCaseIds`, `collectRuleDecisions` 등
- 추적 파일 읽기: `listTrackedFiles`, `readTrackedFile`

`/vitest`는 `createHarnessTestPatterns({ selfRoots, enforceRoots })`를 제공한다. 이 함수가 집행 테스트를 Vitest 프로젝트로 거둘 때 쓰는 include 패턴을 만든다.

### 2.3 CLI(`common-ts <명령> check`)

공통 규칙:

- 옵션은 `--base-path`, `--format json|text`다.
- 종료 코드는 0(pass), 1(위반), 2(입력·수집 오류)다.
- 근거: `B/harness/common-ts/cli/main.ts`, `B/harness/common-ts/docs/checks/`

명령 목록:

- `aliases`
- `declarations`
- `citations`
- `test-targets`(`--options '<JSON>'` 인라인, 승인 파일 아님)
- `filename-tokens`
- `case-ids`
- `lint-bypass`
- `rule-decisions`
- `restricted-messages`
- `suppression-grants`(`--mode full|pre-commit|range`)
- `suppression-settings`
- `suppression-invocations`
- `suppression-artifacts`
- `mutation-floor`
- `mutation-targets extract`
- `source-scan`
- `stryker-config`
- `copy sync`, `copy run`

`--help`는 exit 2이고 일부 명령만 안내한다(sas-devc #32). 문서를 기준으로 써야 한다.

### 2.4 승인 파일 스키마

공용 문서에는 정해진 기본 경로가 없다("No shared project configuration file or standard project layout is required."). `harness/enforce/`는 이 저장소가 고른 위치다.

| 파일                                             | 스키마 필수 필드                                                                                                                  | 비고                                                                                                   |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| explicit-rules                                   | `rules[]{ tool, plugin, rule, reason }`, 추가 속성 금지                                                                           | 공용 기본 3항목이 있다. 별도 목록을 주면 공용 목록을 **대체**한다.                                     |
| restricted-messages                              | `rules[]{ provider, rule, namespace? }`                                                                                           | 공용 기본 4룰이 있다. 명시한 정책은 공용 목록을 **대체**한다.                                          |
| inline.grants(`<name>.grants.json`)              | `$schema`, `items[]{ id, kind: inline\|config\|pathClass, reason, baseline{commit} 또는 grant{approvedAt, timeoutSeconds≤3600} }` | 이름 접미 `.grants.json`이 필수다(`docs/checks/suppression-grants.md`).                                |
| comment-restrictions                             | `patterns[]{ id, regex, message }`                                                                                                | 공용 기본(3패턴)과 소비자 추가 파일을 **병합**한다(`loadCommentPatterns({ optionalAdditionalFile })`). |
| case-ids                                         | `$schema`, `items[]{ id, files(2개 이상), reason }`                                                                               |                                                                                                        |
| rule-decisions                                   | `items[]{ scope, rule, setting, content }`                                                                                        |                                                                                                        |
| filename-tokens, folder-filename-case            | 공용 기본 + 프로젝트 표(`additionalFile`)                                                                                         | 공용 문서 예시의 파일 이름은 `*.project.json`이다.                                                     |
| ledger, mutation-exceptions, source-scan-pending | `$schema`, `items[]`                                                                                                              | 뮤테이션·source-scan용                                                                                 |

### 2.5 7857fd8 대조

출발점: `git show 7857fd8 -- eslint.config.ts`. 이 설정은 이후 `ba25a07`에서 뺐다.

| 7857fd8 사용                                                                                | main 판정                                        | 적용 시 할 일                                                                                                                                          |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `collectAliasSource`, `loadCommentPatterns`, `validateSuppressionGrants`                    | 유효                                             | 그대로 쓴다                                                                                                                                            |
| `createPathConfig`, `createCommentConfig`, `createVitestConfig`, `createSuppressionConfig`  | 유효(옵션 형태 동일)                             | 그대로 쓴다                                                                                                                                            |
| `createNamingConfig`(이름 규칙)                                                             | **변경**                                         | `folderFilenameCase`·`filenameTokens`를 추가한다. `filenameRoles.roleSuffixes`는 토큰 표로 옮긴다.                                                     |
| `createNamingConfig`(테스트 이름 `roots`·`placement`·`kinds`·`forbiddenPatterns`)           | **옵션 삭제**                                    | `tests: { extensions: ['ts'] }`와 `filename-tokens` 프로젝트 표로 다시 표현한다. 테스트 이름 문법은 `target[.role][.kind][.source-scan].test.<ext>`다. |
| kinds `seam`, role `helpers`                                                                | 공용 표에 없다                                   | 프로젝트 토큰 표에 추가해야 한다                                                                                                                       |
| 금지 패턴 `e2e`·`spec`·`integration`                                                        | 공용 표의 reserved·kind와 교차 검사에서 충돌한다 | 금지 목록을 다시 짠다(추론, `B/harness/common-ts/docs/configuration.md` "Filename token tables")                                                       |
| `createRepositoryScanConfig`                                                                | **삭제**                                         | 블록을 뺀다. 저장소 열거 금지는 더 이상 공용 범위가 아니다.                                                                                            |
| `harness/enforce/explicit-rules.json`(항목마다 `scope`)                                     | **스키마 불일치**                                | `scope`를 빼거나 공용 기본에 맡긴다(9장 U5)                                                                                                            |
| `harness/enforce/restricted-messages.json`, `inline.grants.json`, `rule-decisions.json`     | 스키마 유효                                      | restricted-messages는 공용 목록을 대체한다는 점에 유의한다                                                                                             |
| `harness/enforce/comment-restrictions.local.json`                                           | 스키마 유효                                      | 공용 기본 3패턴이 더해지므로 위반 수가 늘 수 있다(추론). `.local` 이름 문제는 9장 U4.                                                                  |
| `eslint.untyped.config.ts`에서 끈 `common-ts/filename-export-match`, `relative-near-import` | 룰이 존재함                                      | 유지한다                                                                                                                                               |

공용 explicit-rules 검사에서 추가로 알아둘 점:

- 최종 ESLint 설정에 `import-x/no-nodejs-modules`와 `common-ts/prefer-package-imports`가 명시적으로 있어야 한다.
- 이 저장소는 프리셋을 쓰지 않으므로 직접 선언해야 한다(추론, `B/harness/common-ts/docs/explicit-rules.md`).
- 7857fd8 시점의 `harness/enforce/*.json` 원문은 보호 훅 때문에 `git show`로 읽지 못했다. 현재 파일을 Read로 읽어 대신 확인했다.

### 2.6 로컬 설치본과 main 차이

| 항목         | 로컬 `/workspace/harness/common-ts`             | main                                                                                         |
| ------------ | ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| dependencies | 9개                                             | 11개(`@eslint/config-array`, `scslre` 추가)                                                  |
| exports      | `./comment-restrictions.json` → `.default.json` | `.default` 제거. `./vitest/change-detector`, `./core/tracked-files`, 공용 기본 JSON 4종 추가 |
| CLI          | `copy`, `filename-tokens` 없음                  | 있음                                                                                         |
| `dist/`      | 커밋돼 있음                                     | producer는 미추적                                                                            |

추정 근거: 로컬 `package.json`에는 `explicit-rules.schema.json` export가 있다. 반면 `a3fb49e`에서 추가된 export는 없다. 또 `0f92d10`에서 삭제된 `AliasToolConfig`가 남아 있다.

## 3. 버전 통일 영향

### 3.1 대상과 현재 값

| 항목                              | 이 저장소               | sas-devc main                                                                                   | 비고                                                  |
| --------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| pnpm                              | 11.2.2                  | 12.16.1                                                                                         | 최신 12.21.0 / 11.28.12(유지보수 중)                  |
| Vitest·coverage-v8                | `^4.1.8`(락파일 4.1.10) | 5.0.5                                                                                           | 최신 5.1.0 / 4.1.12                                   |
| secretlint                        | 13.0.7                  | `^13.1.0`                                                                                       | 최신 14.0.1(2026-11-16)                               |
| knip / jscpd                      | 6.43.0 / 5.4.2          | `^6.43.0` / `^5.4.2`                                                                            | 최신 6.45.1 / 5.4.3                                   |
| prettier                          | `^3.8.3`                | `^3.9.6`                                                                                        |                                                       |
| typescript-eslint                 | 8.72.0                  | `^8.72.1`                                                                                       | common-ts가 `@typescript-eslint/types ^8.72.1`에 의존 |
| sas-devc에만 있는 devDependencies | —                       | eslint-plugin-n·promise·jsonc·eslint-plugin, prettier-plugin-packagejson, stylelint, stryker 등 | R1의 "맞춤" 범위 결정이 필요하다(9장 U9)              |

- 표기 방식: 이 저장소는 대부분 정확 고정이고 일부만 `^`다. sas-devc는 대부분 `^`이고 vitest와 stryker만 정확 고정, typescript는 `~`다.
- 근거: `/workspace/package.json`, `B/package.json`, GitHub 릴리스(https://github.com/pnpm/pnpm/releases, https://github.com/vitest-dev/vitest/releases)

### 3.2 Vitest 4.1 → 5.0.5

근거: https://vitest.dev/guide/migration/, https://github.com/vitest-dev/vitest/releases/tag/v5.0.0~v5.0.5, https://github.com/vitest-dev/vitest/blob/v5.0.5/packages/vitest/src/defaults.ts

| 변경                                                                                            | `/workspace/vitest.config.ts`·`vitest.harness.config.ts` 판정                              |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Node 엔진 `^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0`                                                 | 무영향(Node 24 사용). `engines >=24.15.0`이 허용하는 Node 25는 Vitest 범위 밖이다.         |
| Vite가 필수 peer로 바뀜(`^6.4 \|\| ^7 \|\| ^8`)                                                 | 설치 결과를 측정해야 한다. 현재 Vite 8.1.4는 범위 안이다.                                  |
| `clearMocks` 기본값 `true`                                                                      | 무영향(이미 `true`로 명시)                                                                 |
| `restoreMocks`, `unstubEnvs`, `unstubGlobals`, `env`, `passWithNoTests`, timeout, pool(`forks`) | 무영향(명시값 유지, 기본값 변화 없음)                                                      |
| coverage glob이 루트 상대경로 매칭으로 바뀜(PR #9818)                                           | **동작 변화 측정 필요**. 파일 목록을 대조한다.                                             |
| coverage-v8이 `ast-v8-to-istanbul ^1.0.7`과 Istanbul fork로 바뀜                                | **수치 재측정 필요**. AST remapping 자체는 v3.2부터 있었다.                                |
| 임계 `perFile` 객체 허용, glob 임계가 상속하지 않음                                             | 무영향(전역 4지표만 사용)                                                                  |
| `fsModuleCache`가 기본 활성(5.0.4)                                                              | 성능·동작 측정 필요. 첫 실행과 재실행을 구분한다.                                          |
| `vi.mock`·`vi.hoisted`를 블록 안에서 호출하면 오류                                              | `scripts` 0건, `vi.doMock` 1건(대상 아님)                                                  |
| await하지 않은 `.resolves`·`.rejects`는 실패                                                    | `scripts` 11곳 모두 await 사용                                                             |
| `test.sequential` 제거, 제목 pretty-format, `-t` 구분자 `>`                                     | sequential 0건. `it.each` 92건은 제목 표시만 바뀔 수 있다.                                 |
| `projects`의 inline `extends` 기본값 `true`                                                     | 무영향(현재 projects 미사용). 집행 테스트 수집 때 sas-devc처럼 `projects`로 가면 해당된다. |

- 빈도는 `scripts/` 아래 테스트 110개를 `rg`로 센 텍스트 빈도다. AST 분석이 아니다.
- coverage 하한(86/76/92/89)은 **유지한 채 재측정**한다. 수치가 떨어지더라도 파일 집합 변화, 계측 변화, 실제 누락을 구분하기 전에는 하한을 낮추지 않는다.
- 측정 방법: 단계마다 `pnpm run test:coverage --coverage.reportsDirectory=/tmp/sas-wiki-v4`(v5 단계는 `-v5`)로 실행한다. 두 `coverage-summary.json`의 파일 키 목록과 `total`을 비교한다.
- `/workspace`는 9p라 느리므로 Linux 복사본에서 측정한다.

### 3.3 pnpm 11 → 12

근거: https://pnpm.io/blog/releases/12.0, https://pnpm.io/blog/whats-different-in-pnpm-12, https://github.com/pnpm/pnpm/releases/tag/v12.0.0, https://pnpm.io/migration-v11

pnpm 12는 Rust로 재작성된 stable 메이저다. 설정을 YAML로 옮긴 일, `allowBuilds` 통합, `minimumReleaseAge` 기본 1440분은 모두 **v11에서 이미 한** 변경이다. v12의 변경으로 세면 안 된다(https://pnpm.io/blog/releases/11.0).

| 이 저장소 항목                                                                  | 판정                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm-workspace.yaml`의 `packages: ['.']`, `nodeLinker: hoisted`, `allowBuilds` | 무영향. hoisted는 계속 지원한다(deprecated 아님).                                                                                                                                                                                   |
| `engineStrict: true`                                                            | 측정 필요. optional subtree 안의 일반 의존성까지 엔진을 검사한다.                                                                                                                                                                   |
| workspace 키 검증                                                               | 알 수 없는 키는 오류다. 현재 키는 모두 유효하다.                                                                                                                                                                                    |
| `package.json`의 `packageManager`                                               | **변경 필요**(12.16.1과 그 해시)                                                                                                                                                                                                    |
| `pnpm-lock.yaml`                                                                | **갱신 필요**. 형식은 `lockfileVersion: 9.0`을 유지하지만 pnpm 12 핀의 boot 문서가 추가된다. 핀만 바꾸고 frozen 설치하면 실패한다.                                                                                                  |
| `file:harness/common-ts`                                                        | 측정 필요. 공식 문서는 물리 설치 방식(copy 또는 hardlink)을 서로 다르게 표현한다. 9p 소스와 named volume은 서로 다른 파일시스템이라 hardlink가 될 수 없다(추론). 공용 문서는 재설치 반영을 위해 sas-devc의 pnpm 이상을 쓰라고 한다. |
| Linux `packageImportMethod: auto`                                               | 순서가 hardlink → clone → copy로 바뀌었다                                                                                                                                                                                           |
| CI `pnpm/action-setup` v6.1.0(SHA 고정)                                         | 무영향. 이 릴리스에서 pnpm 12 지원이 추가됐다.                                                                                                                                                                                      |
| CI `setup-node cache: pnpm`, `--frozen-lockfile`                                | 유지할 수 있다. 인자 없는 플래그는 유효하다.                                                                                                                                                                                        |
| store와 named volume                                                            | pnpm 12가 v11 store를 읽으므로 store 삭제나 볼륨 재생성은 필수가 아니다. 실제 store 위치는 `pnpm store path`로 확인한다.                                                                                                            |
| `minimumReleaseAge`(v11부터 1440분, 기본은 non-strict)                          | 나온 지 하루가 안 된 버전(예: secretlint 14.0.1)은 기본값에서 해석되지 않거나 오래된 버전으로 폴백한다. sas-devc는 `minimumReleaseAgeExclude`를 쓴다(`B/pnpm-workspace.yaml`, https://pnpm.io/settings).                            |

pnpm 11.2.2에서 12로 넘어가는 경로:

- 공식 self-update 안내는 11.10.0 이상을 대상으로 한다.
- 따라서 Corepack이나 검증된 설치 경로를 쓴다(https://pnpm.io/installation, https://github.com/nodejs/corepack/issues/873).

### 3.4 순서 권고

1. **기준선**: Node patch 버전, pnpm 11.2.2, Vitest 4.1.10에서 테스트 수, coverage 파일 목록, 4지표를 기록한다.
2. **pnpm 12**: Vitest는 그대로 두고 핀과 락파일만 갱신한다. frozen 설치, 플러그인 로딩, 같은 테스트와 coverage 결과를 확인한다.
3. **공용 하네스 갱신**: `file:` 반영 문제 때문에 pnpm 12 이후에 한다.
4. **Vitest 5.0.5**: coverage-v8과 함께 올린다. 파일 목록과 카운터를 대조한다.

동시에 올리면 실패 원인(설치, 타입, coverage)을 가를 수 없어 권하지 않는다.

## 4. 게이트 도구

### 4.1 현재 상태(이 저장소)

| 도구                          | 패키지 | 설정 파일 | 스크립트 | 훅   | CI   |
| ----------------------------- | ------ | --------- | -------- | ---- | ---- |
| secretlint + preset-recommend | 13.0.7 | 없음      | 없음     | 없음 | 없음 |
| knip                          | 6.43.0 | 없음      | 없음     | 없음 | 없음 |
| jscpd                         | 5.4.2  | 없음      | 없음     | 없음 | 없음 |

근거: `/workspace/package.json`, 루트 파일 목록, `/workspace/.husky/pre-commit`, `/workspace/.husky/pre-push`, `/workspace/.github/workflows/ci.yml`

### 4.2 sas-devc(훅 모범)·sas-memo(CI 모범) 설정

| 항목                 | sas-devc                                                                                                        | sas-memo                                                                                                                                               | 이 저장소에 옮길 때                                                                                                                                                                     |
| -------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.secretlintrc.json` | preset-recommend 한 줄                                                                                          | 같음                                                                                                                                                   | 그대로 쓴다                                                                                                                                                                             |
| `.secretlintignore`  | `node_modules/`                                                                                                 | 없음                                                                                                                                                   | `sas-devc/` 서브모듈을 두는 동안에는 이 경로를 추가한다. 로컬에는 내용이 있고 CI에는 없어서 결과가 달라진다.                                                                            |
| secretlint 스크립트  | `secretlint --maskSecrets "**/*"`, staged는 `--maskSecrets --no-glob`                                           | staged에 `--no-glob` 없음                                                                                                                              | `--no-glob`은 필수다. 한글·괄호 경로가 있기 때문이다(https://github.com/secretlint/secretlint README). v13부터 `--maskSecrets`가 기본이고 `.gitignore`를 존중한다.                      |
| lint-staged          | `"*": secretlint:staged` 추가                                                                                   | —                                                                                                                                                      | 기존 3단 구성과 `--concurrent false`를 유지하고 `*` 블록만 추가한다                                                                                                                     |
| `knip.config.ts`     | workspaces `.`·`harness/*`, `ignoreDependencies`, `treatConfigHintsAsErrors`·`treatTagHintsAsErrors: true`      | `knip.jsonc`, 사유 주석, `ignoreIssues`                                                                                                                | 벤더 사본 `harness/common-*`와 `sas-devc/`를 제외한다. sas-devc는 이들을 자기 소스로 보므로 설정을 그대로 복사하면 안 된다.                                                             |
| `.jscpd.json`        | `{src,harness}/**/*.{js,mjs,ts,mts}`, reporters console+json, `logs/jscpd`. threshold·exitCode 없음             | `exitCode:1`, `failOnEmpty:true`, `minTokens:25`                                                                                                       | 대상을 `scripts`와 프로젝트 소유 `harness/*`로 한정하고 벤더 사본을 뺀다                                                                                                                |
| pre-push             | typecheck → `lint:strict` → format:check → knip → dup:report → secretlint → `lint:harness:docs` → `test:strict` | —                                                                                                                                                      | 기존 v9fs 분기(`prePushSandbox`) 뒤의 체인에 넣는다                                                                                                                                     |
| CI                   | (sas-devc에는 `.github` 없음)                                                                                   | install → **secretlint** → format → `lint:strict` → **knip** → **jscpd** → typecheck → test:coverage → `test:harness:enforce` → diff-cover(PR) → build | 단일 job, 직렬 배치. action **40자 SHA 고정**은 유지한다. sas-memo는 태그 고정이지만 GitHub 문서가 SHA 고정을 권한다(https://docs.github.com/en/actions/reference/security/secure-use). |

- 근거: `B/.secretlintrc.json`, `B/.secretlintignore`, `B/knip.config.ts`, `B/.jscpd.json`, `B/.husky/pre-push`, `B/package.json`, https://github.com/dkfqkeorkfl/sas-memo/blob/3ea066f/.github/workflows/ci.yml
- 승격 운영: sas-devc와 sas-memo 모두 knip과 jscpd를 **처음부터 error**로 둔다. warn에서 측정을 거쳐 error로 가는 단계 장치는 두 저장소 어디에도 없다.
- `lint:strict`(`--rule import-x/no-cycle:error`): 이 저장소에는 없다. 도입 여부는 9장 U11.

### 4.3 단계 승격에 쓸 공식 장치

**knip**

- `rules`에서 이슈 유형별로 `"warn"`(출력만, 실패 아님)과 `"error"`를 지정한다.
- "adopt gradually" 지침은 warn 유형이 0건이 되면 error로 올리라고 한다(https://knip.dev/features/rules-and-filters, https://knip.dev/guides/adopt-gradually).
- `--max-issues`, `--no-exit-code`가 있다(https://knip.dev/reference/cli).

**jscpd**

- 비율 기준 `--threshold`와 `--exit-code`가 있다.
- baseline 방식도 있다: `--baseline <file>`, `--update-baseline`, `--fail-on-new-clones`, `--baseline-from-ref <ref>`.
  - 5.4.1 릴리스 노트가 baseline 파일과 `--fail-on-new-clones`의 동작을 설명한다. 같은 노트의 수정 항목에 `--baseline-from-ref`도 나오므로, 5.4.2는 이 기능을 지원한다(https://github.com/kucherenko/jscpd/releases/tag/v5.4.1, https://github.com/kucherenko/jscpd/blob/master/docs/rust.md).
- `exitCode`의 기본값이 1인지는 문서 표 기준이며 설치본으로는 확인하지 않았다.

**측정 방법(실행 안 함)**

- `pnpm exec knip --no-exit-code --reporter json`
- `pnpm exec jscpd scripts harness --exit-code 0 -r console,json -o /tmp/jscpd-out`
- `pnpm exec secretlint "**/*"`로 `wiki/` 마크다운 위양성 수를 확인한다.

### 4.4 secretlint 대 gitleaks

| 항목      | secretlint                   | gitleaks                                                                                                                           |
| --------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 유지 상태 | 활발. 14.0.1(2026-11-16)     | README에 "feature complete, 보안 패치만"이라고 적혀 있다. 저자는 Betterleaks로 옮겼다(v2 RC). 마지막 릴리스는 v8.30.1(2026-03-21). |
| 훅 연동   | husky와 lint-staged에 한 줄  | 공식 안내는 pre-commit 프레임워크라 husky와 쓰려면 래핑이 필요하다                                                                 |
| CI        | `pnpm run secretlint`        | `gitleaks-action@v3`. 조직 계정은 `GITLEAKS_LICENSE`가 필요하다.                                                                   |
| 이력 스캔 | **없다**(작업 트리만)        | 있다(`git` 모드)                                                                                                                   |
| 의존 부담 | npm devDependency(이미 설치) | Go 바이너리를 따로 관리해야 한다                                                                                                   |

- 근거: https://github.com/secretlint/secretlint, https://github.com/secretlint/secretlint/releases/tag/v14.0.0, https://github.com/gitleaks/gitleaks, https://github.com/gitleaks/gitleaks-action
- 권고: secretlint를 유지한다. 이미 설치돼 있고 sas-devc·sas-memo와 컨벤션이 같다.
- 이력 스캔이 필요하면 gitleaks 바이너리를 일회성으로 돌리는 식으로 보완한다(9장 U8).

secretlint 14.0.0의 변경:

- 공식 룰이 본체에 내장된다. 룰 id는 같아서 설정은 그대로 동작한다.
- preset 패키지 의존이 필요 없어진다.
- 전체 스캔이 7~24배 빨라졌다.

## 5. 테스트 래퍼 대체(R8)

### 5.1 `common-ts copy run`

근거: `B/harness/common-ts/docs/checks/copy.md`

**형식**: `common-ts copy run --dest <절대경로> [옵션] -- <도구 명령>`. 바이너리 전용이고 함수 API는 없다. 게이트 구성요소가 아니라 명시적으로 부르는 실행 헬퍼다.

**옵션**

- `--mode auto|copy|in-place`: auto는 소스가 v9fs일 때만 복사한다.
- `--also <glob>`: ignored 파일을 추가로 복사한다.
- `--prepare <cmd>` + `--prepare-when <glob>`: 셸 없이 실행한다. 조건 파일이 바뀌었을 때만 재실행한다.
- `--collect <glob>`: 결과를 원본으로 회수한다. 대상은 gitignore돼 있고 추적 파일이 없어야 한다.
- `--map-paths`: 출력 속 사본 경로를 원본 경로로 바꾼다.
- `--max-size`: 기본 1 GiB.

**사본 범위**

- 포함: 추적 파일(미커밋 수정 포함), 무시되지 않는 미추적 파일, `.git` 전체, `--also`에 맞는 파일.
- **서브모듈과 중첩 저장소는 오류다.**
- 코드 근거: `B/harness/common-ts/core/collect/copySource.ts`의 160000 분기.

**종료 코드**: 0(도구 성공), 1(도구 실패, 정확한 코드는 전달하지 않음), 2(복사·준비·회수·인자 오류)

**환경**

- `GIT_*`를 정리한다.
- `PATH`의 앞쪽에 사본의 `node_modules/.bin`을 넣는다.
- 소스를 가리키는 `NODE_OPTIONS` 로더를 거부한다.
- 소스의 `pnpm store path`를 `pnpm_config_store_dir`로 넘긴다.

**sas-devc 실사용 예**

```
common-ts copy run --dest /tmp/sas-devc/test --prepare "pnpm install --offline --frozen-lockfile --ignore-scripts" --prepare-when pnpm-lock.yaml --also "harness/*/dist/**" --map-paths -- vitest run
```

(`B/package.json`)

### 5.2 이 저장소 래퍼와의 차이

대상: `/workspace/scripts/testSandbox.ts`(184줄), `/workspace/scripts/lib/sandbox.ts`(261줄), `/workspace/scripts/prePushSandbox.ts`(99줄)

| 항목                | 이 저장소 `testSandbox`                                       | `copy run`                              |
| ------------------- | ------------------------------------------------------------- | --------------------------------------- |
| v9fs 판정           | `statfs` 타입 `0x01021997`                                    | 같음                                    |
| 사본 방식           | 영구 클론 + `reset`/`clean`/`git apply`(미커밋 변경을 패치로) | 파일 복사 + `.git` 복사, 증분 동기화    |
| `node_modules`      | 원본에 심볼릭 링크                                            | 사본에서 오프라인 설치(`--prepare`)     |
| 서브모듈            | gitlink를 `--submodule=short`로 처리해 동작                   | **오류**                                |
| 결과 회수·경로 치환 | 없음                                                          | `--collect`, `--map-paths`              |
| 크기 제한·환경 격리 | 없음 / `GIT_*` 정리                                           | 1 GiB / 더 넓은 격리                    |
| push 대상 커밋 검사 | `prePushSandbox`(ref마다 sha를 임시 클론에서)                 | 범위 밖(작업 트리만, "not of a commit") |

**대체 가능성 판정**

- `testSandbox`: 기능은 `copy run`이 포괄한다. 그러나 서브모듈이 인덱스에 있는 동안은 대체할 수 없다.
  - 전제 1: common-ts를 `46a9a4f` 이후(`c0a6e91`)로 갱신한다.
  - 전제 2: 오프라인 설치에 쓸 store가 있어야 한다.
  - 작업 트리는 비무시 파일 약 250 MB에 `.git` 225 MB로 1 GiB 한도 안이다(추정).
- `prePushSandbox`: 대체 대상이 아니다.
  - 의미가 다르다(커밋 스냅샷과 작업 트리의 차이). sas-devc #62를 닫은 코멘트도 커밋 클론 방식을 범위 밖으로 둔다.
  - 공용 도구가 커밋 스냅샷을 지원하지 않으므로 정당한 예외로 유지한다. 단 `lib/sandbox.ts`는 prePush 전용으로 줄인다.
- `--collect "logs/coverage/**"`: `logs`는 이미 gitignore돼 있어 회수 조건을 충족한다(`/workspace/.gitignore`).
  - 수집한 JSON 안의 절대경로는 사본 경로로 남는다.
  - CI의 `test:coverage`는 v9fs가 아니라 제자리에서 실행되므로 영향이 없다.

## 6. sas-devc 열린 이슈 영향

| 이슈                                                     | 요지                                                                                                | 적용 영향                                                                                                                                      |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [#2](https://github.com/dkfqkeorkfl/sas-devc/issues/2)   | minimatch 10.2.6 취약점(GHSA-g3hv-75wg-m249). ESLint 10.x가 10.x를 요구하고 공식 수정을 기다리는 중 | **막지 않는다.** 이 저장소의 ESLint 10.13도 같은 그래프다. `pnpm audit`을 CI 차단 게이트로 두면 바로 붉어지므로, 둔다면 비차단으로 둔다(추론). |
| [#28](https://github.com/dkfqkeorkfl/sas-devc/issues/28) | `listTrackedFiles`가 인덱스 기준이라 미추적·삭제 파일에 맞지 않음                                   | 영향이 작다. 집행 테스트가 쓰면 `git add` 전의 새 파일은 스캔 밖이라 로컬은 통과하고 CI는 실패할 수 있다.                                      |
| [#32](https://github.com/dkfqkeorkfl/sas-devc/issues/32) | `--help`가 exit 2이고 일부만 안내                                                                   | 영향 없다(문서 기준으로 사용)                                                                                                                  |
| [#57](https://github.com/dkfqkeorkfl/sas-devc/issues/57) | sas-tdd-guide 지침                                                                                  | 범위 밖(`.claude`)                                                                                                                             |
| [#60](https://github.com/dkfqkeorkfl/sas-devc/issues/60) | 보호 훅이 glob 재귀 검색에서 보호 파일을 놓칠 수 있음(재현 전)                                      | 적용을 막지 않는다                                                                                                                             |
| [#63](https://github.com/dkfqkeorkfl/sas-devc/issues/63) | 뮤테이션 하한 연결, NoCoverage                                                                      | 뮤테이션 스크립트를 옮길 때만 해당한다. 이번 범위에서는 영향 없다.                                                                             |

참고로 [#62](https://github.com/dkfqkeorkfl/sas-devc/issues/62)(바인드 마운트 pre-push 시간 초과)는 2026-11-17에 `common-ts copy`로 해결되어 닫혔다. 닫는 코멘트가 서브모듈은 반영하지 않는다는 점(gitlink만)과 커밋 클론 방식이 범위 밖이라는 점을 한계로 적었다.

### R9 상류 이슈 후보(등록 전에 중복 검색 필요)

- `copy run`이 gitlink를 거부하고 커밋 스냅샷 모드가 없다
- `install.sh`가 `AGENTS.md`를 통째로 덮어쓰고, common-ts 병합 뒤 옛 파일이 남는다
- `no-unapproved-suppressions`의 메시지가 고정이다
- explicit-rules·restricted-messages에 추가형 로딩이 없다(대체만 된다)
- 공용 로더가 `$schema` 값을 검증하지 않는 것으로 보인다(추론)

## 7. 대안과 권고

### 7.1 공용 하네스 연결 방식

| 안                                  | 내용                                                                                    | 장점                                                                                                                         | 단점                                                                                                                                                                       |
| ----------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A 현행                              | installer 설치본 + 서브모듈                                                             | 변경이 가장 적다                                                                                                             | R8과 충돌(상류 수정 대기). 두 출처의 SHA 불일치를 감지할 수 없다. 병합 뒤 옛 파일이 남을 위험.                                                                             |
| B installer + 서브모듈 제거         | 설치본은 유지. SHA는 출처 기록 파일 하나에 둔다. 생산자 체크아웃은 저장소 밖 임시 클론. | R8 충돌이 풀린다. 현행 방식에 가깝다.                                                                                        | `install.sh`가 범위 밖 경로를 덮는 문제는 남는다(설치 뒤 복구하거나 common-ts만 수동 배치). 출처 검사를 직접 만들어야 한다.                                                |
| C archive + 서브모듈 제거           | `harness/vendor/common-ts/<sha>/<pack>.tgz`를 `file:`로 설치하고 lockfile을 커밋        | SHA가 경로에 박혀 바뀌지 않는다. 병합 잔존이 없다. 범위 밖 경로를 건드리지 않는다. 고정 검사는 `--frozen-lockfile`에 맡긴다. | 현행 installer 방식과 다르다. 갱신마다 tgz 바이너리를 커밋한다. `$schema` 경로와 ignore 설정을 정리해야 한다. tarball integrity가 lockfile에 기록되는지는 확인이 필요하다. |
| D 서브모듈 경로를 `file:`·`link:`로 | —                                                                                       | —                                                                                                                            | 기각. `dist`가 없고, CI가 서브모듈을 받지 않으며, `link:`는 의존성을 설치하지 않는다.                                                                                      |
| E workspace 패키지                  | —                                                                                       | —                                                                                                                            | 기각. 생산자 devDeps와 빌드를 떠안는다. 공식 소비 방식이 아니다.                                                                                                           |
| F git 의존성 `github:…#sha&path:`   | —                                                                                       | —                                                                                                                            | 기각. dist가 없어 prepare 빌드가 필요하고 `allowBuilds` 승인이 있어야 한다. 비공개라 CI 인증도 필요하다.                                                                   |

- 거버넌스 판별: 공용 코드의 출처가 둘인 상태는 **통일 대상**이다.
- 권고: 서브모듈을 제거하는 B 또는 C. C가 고정성과 범위 보호 면에서 가장 낫다.
- 결정은 9장 U1이다. R2의 "서브모듈 갱신" 문구도 함께 고쳐야 한다.
- 강제 수단:
  - CI `pnpm install --frozen-lockfile`
  - `pnpm-workspace.yaml`의 `strictPeerDependencies: true`(https://pnpm.io/settings, 기본 false). common-ts peer 범위(eslint `>=10 <11`, typescript `>=5.9.3 <6.1.0`)를 강제한다.
  - 연결 형식과 SHA 단일성을 보는 집행 테스트

### 7.2 승인 파일 컨벤션(거버넌스 제안)

**위치**: 집행 입력은 `harness/enforce/` 최상위에, 집행 테스트는 `harness/enforce/__tests__/`에 둔다.

**이름에 쓰는 접미 3종**

- `<기능>.json`: 프로젝트가 그 기능 입력 전체를 소유한다. 예: `rule-decisions`, `case-ids`, `explicit-rules`, `restricted-messages`.
- `<기능>.project.json`: 공용 기본에 병합되는 확장이다. 예: `comment-restrictions`, `filename-tokens`, `folder-filename-case`.
- `<이름>.grants.json`: 억제 승인표다.

**`.local.*`는 쓰지 않는다**

- sas-devc는 `*.local.json`을 개인용·미추적으로 정했다(`B/.gitignore`, `install.sh`의 `*.local.*` 제외).
- 이 저장소 `.gitignore`는 `*.local`만 무시하므로 지금은 `comment-restrictions.local.json`이 추적된다. sas-devc 쪽 규칙과 맞추는 순간 이 파일이 사라진다.

**형식**

- 주석 없는 JSON에 Prettier 서식을 쓴다.
- 첫 키 `$schema`는 설치본 `dist/schemas/...`를 가리킨다.
- 대체형 목록(explicit-rules, restricted-messages)은 공용 기본의 상위집합이어야 한다.

**강제 수단**

- 공용 CLI check: `suppression-grants`, `rule-decisions`, `case-ids`, `restricted-messages`. 스키마 검증이 내장돼 있다.
- 커스텀 계약 테스트:
  - `harness/enforce` 파일 이름 문법
  - `.local.` 금지
  - `$schema` 실재와 이름 일치
  - 상위집합 여부
- CODEOWNERS는 권하지 않는다. 비공개 저장소는 유료 플랜이 필요하고, 1인 저장소라 효용이 약하다(https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners).

### 7.3 게이트 배치(거버넌스 제안)

**책임 경계**

- pre-commit: 스테이징 파일만 빠르게 본다. grant 도입 시각처럼 시계에 의존하는 검사는 여기서만 한다.
- pre-push: 저장소 전체를 검사한다. v9fs면 push 커밋을 클론에서 본다.
- CI: 최종 판정 권위다.

**중복과 실패 처리**

- 게이트를 건너 겹치는 검사는 백스톱으로 허용한다.
- 같은 게이트 안에서는 같은 검사를 한 번만 돈다.
- `|| true`와 warn 강등은 금지한다.

**게이트별 배치**

- pre-commit: `checkDocIds` → `lint-staged --concurrent false`(기존 3단 + `"*": secretlint --no-glob`) → `common-ts suppression-grants check --mode pre-commit`
- pre-push: typecheck → lint → format:check → knip → jscpd → secretlint → test(집행 테스트 포함). v9fs면 `prePushSandbox`로 같은 체인을 돈다.
- CI: install → secretlint → format → lint → knip → jscpd → typecheck → test:coverage → `suppression-grants check --mode full` → build → 산출물 검증.
  - range 모드는 rebase하면 committer 시각이 바뀌어 오탐할 수 있다(추론). 그래서 쓰지 않는다.

**knip과 jscpd 승격**

- knip:
  - 도입 커밋에서 이슈 유형별로 1회 측정한다.
  - 0건인 유형은 처음부터 error, 나머지만 warn으로 시작한다.
  - warn 유형이 0건이 되는 변경에서 같은 커밋으로 error로 올린다.
- jscpd:
  - warn 개념이 없다. 그래서 baseline(`--fail-on-new-clones`)으로 새 중복만 막는다.
  - 비율 threshold는 기존 중복까지 실패시키므로 쓰지 않는다.
- 측정 기간은 날짜가 아니라 **도입 PRD의 phase 안**으로 한다.
- 승격 단계의 정본은 강제 파일 자체(knip 설정, baseline, grants)다.

### 7.4 억제 예외 원장(R6)

- 유일한 원장은 `harness/enforce/inline.grants.json`이다. 인라인·설정·경로 분류 예외를 모두 여기에 둔다.
- 사람용 절차(주석 형식, 사용자 확인 뒤 등록, 시간창 안 커밋)는 문서에만 적고 항목 목록은 넣지 않는다.

**절차를 어디에 둘지**

- `AGENTS.md`는 sas-devc가 관리하는 파일이다. `install.sh`가 통째로 덮어쓴다.
- 현재 이 저장소의 `AGENTS.md`는 sas-devc 옛 판본 내용이다.
- sas-devc main의 `AGENTS.md`는 "프로젝트 개요는 @README.md 를 따른다"로 프로젝트 고유 내용을 README에 맡긴다(`B/AGENTS.md`).
- 그래서 절차는 `README.md`나 `harness/enforce/README.md`에 두는 편이 덮어쓰기에 안전하다. R6의 "AGENTS.md 절차" 문구와 충돌하므로 9장 U3에서 정한다.

**강제 수단**

- ESLint 룰:
  - `common-ts/no-unapproved-suppressions`
  - `@eslint-community/eslint-comments/require-description`, `no-unlimited-disable`
  - `@typescript-eslint/ban-ts-comment`
- CLI: `suppression-grants check`(`--forbidden-type secretlint`)
- secretlint 억제 주석을 켜는 `@secretlint/secretlint-rule-filter-comments`는 설치하지 않는다.

### 7.5 버전 통일 원칙(거버넌스 제안)

- 환경(`packageManager` 전체 문자열, `engines.node`)은 sas-devc와 같게 맞춘다.
- 양쪽이 모두 쓰는 공용 도구는 같은 메이저 안에서 sas-devc 선언 하한 이상으로 둔다.
- 표기는 이 저장소 관례인 정확 고정을 유지한다(https://docs.renovatebot.com/dependency-pinning/).
- 정렬은 달력 주기가 아니라 sas-devc SHA를 갱신하는 같은 변경에서 한다.
- 강제 수단: `strictPeerDependencies`, `--frozen-lockfile`, 출처 기록과 대조하는 집행 테스트. 표기 강제는 pnpm `savePrefix: ''`나 커스텀 테스트로 한다.

## 8. phase 조정안

### 8.1 의존 관계

- pnpm 12 → 공용 하네스 갱신: 공용 문서가 `file:` 재설치 반영 때문에 sas-devc의 pnpm 이상을 요구한다.
- 연결 방식 결정(U1) → 공용 하네스 갱신과 R8: 서브모듈을 남기면 `copy run`을 쓸 수 없다.
- 공용 하네스 갱신 → ESLint 공용 조각(R3): 새 API(`folderFilenameCase`, `filenameTokens`)와 `copy` 명령이 필요하다.
- ESLint 조각과 승인 파일(R3, R4 일부) → 위반 재측정과 해소(R5) → 집행 테스트 수집(R4): 위반이 남아 있으면 집행 테스트가 붉다.
- secretlint(R7 일부)는 위반 해소와 독립이다. knip과 jscpd는 측정 모드를 먼저 켜고 승격은 R5 이후에 한다.
- R8은 공용 하네스 갱신 직후 할 수 있다. 하고 나면 이후 phase의 테스트 실행이 빨라진다.

### 8.2 조정안

| phase                                            | 내용                                                                                                                                                                                 | 선행       | 병렬                              | 주요 위험                                                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | --------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1 버전·공용 하네스 기반                          | 기준선 측정 → pnpm 12(핀·락파일) → 공용 하네스 `c0a6e91` 배치(U1 결정대로, 서브모듈 처리 포함) → Vitest 5.0.5와 coverage 재측정. 단계마다 별도 커밋.                                 | U1, U2, U9 | —                                 | `file:` 반영 누락, coverage 수치 변동, `minimumReleaseAge`, `engineStrict` 강화, 범위 밖 경로 덮어쓰기 |
| 2 테스트 래퍼 대체·secretlint                    | `test*` 스크립트를 `copy run`으로 바꾸고 `testSandbox` 삭제. `lib/sandbox.ts`는 prePush 전용으로 축소. secretlint 설정·스크립트·pre-commit·CI 단계. knip·jscpd는 보고 전용으로 측정. | 1          | 3과 병렬 가능(파일이 겹치지 않음) | 오프라인 prepare 실패, 위양성                                                                          |
| 3 공용 ESLint 조각과 승인 파일(사용자 적용 지점) | 새 API로 `eslint.config.ts`를 다시 쓴다(7857fd8 출발, `createRepositoryScanConfig` 제외). 승인 파일은 U4·U5를 반영해 사용자가 적용한다. 위반을 재측정한다.                           | 1          | 2                                 | 테스트 이름 토큰 재설계(U6), 새 공용 패턴 때문에 위반 증가                                             |
| 4 위반 해소                                      | 별칭, Vitest 수명 주기, 주석·제목, 사례 ID, prettier-ignore(U14), test-targets                                                                                                       | 3          | —                                 | 규모(지난 측정 235/36보다 커질 수 있음)                                                                |
| 5 집행 테스트·수집과 R11                         | `createHarnessTestPatterns`로 Vitest `projects`(harness-enforce)를 구성한다. `vitest.harness.config.ts` 흡수를 검토한다. grants 검사를 pre-commit·CI에 넣고 절차 문서를 쓴다(U3).    | 4          | —                                 | Vitest 5 `projects` 상속 기본값, #28                                                                   |
| 6 게이트 승격                                    | knip 래칫(warn에서 error), jscpd baseline 게이트, pre-push·CI 정렬(sas-memo 순서)                                                                                                    | 4, 5       | —                                 | 측정값이 크면 이 PRD 안에서 0을 맞추기 어렵다                                                          |
| 7 마무리                                         | 전역 커밋 품질 훅 복구 확인, Windows 호스트 검증, 상류 이슈 등록(R9)                                                                                                                 | 전부       | —                                 | 호스트 전용이라 미검증으로 남을 수 있다                                                                |

- 초안 대비 변경:
  - 래퍼 대체와 secretlint를 앞당겨 2로 분리했다. 위반 해소와 독립이고 이후 phase의 테스트를 빠르게 한다.
  - 게이트 승격은 측정 이후로 나눴다.
- phase 1이 크면 1a(pnpm·하네스)와 1b(Vitest 5)로 나눌 수 있다.

## 9. 사용자 결정 필요 항목

| ID  | 결정                                             | 선택지와 장단점                                                                                                                                                                                                                                                                                                   | 권고·근거                                                                       |
| --- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| U1  | 공용 하네스 연결 방식과 서브모듈 처리            | A 현행 유지: R8이 막혀 상류 수정을 기다려야 한다. B installer + 서브모듈 제거: 현행에 가깝지만 출처 검사는 직접 만들어야 한다. C archive + 서브모듈 제거: 고정성이 가장 높지만 tgz를 커밋한다.                                                                                                                    | B 또는 C(7.1). R2 문구 수정이 따라온다.                                         |
| U2  | `install.sh` 사용 여부와 현재 미커밋 설치분 처리 | 그대로 실행: `.claude`·`.devcontainer`·`.codex`·`AGENTS.md`가 바뀌어 범위 밖과 충돌하므로 설치 뒤 되돌려야 한다. 이번 조사 중 생긴 미커밋 변경이 그 실례다. common-ts만 pack해 배치(수동 또는 C): 범위를 지킨다. 현재 미커밋 설치분 중 범위 밖 경로를 이 PRD에 포함할지, 별도로 커밋할지, 되돌릴지도 함께 정한다. | common-ts만 배치. 범위 밖 경로는 이 PRD와 분리한다.                             |
| U3  | R6 절차 문서 위치                                | `AGENTS.md`: 요구 문구와 같지만 재설치 때 덮인다. `README.md` 또는 `harness/enforce/README.md`: sas-devc의 `@README.md` 위임 구조와 맞는다.                                                                                                                                                                       | README 계열과 덮어쓰기 감지 테스트                                              |
| U4  | `comment-restrictions.local.json` 이름           | `.project.json`으로 변경: sas-devc 관례에 맞추고 gitignore 충돌을 피한다. 유지: 변경은 없지만 관례와 의미가 반대다.                                                                                                                                                                                               | `.project.json`                                                                 |
| U5  | explicit-rules·restricted-messages 프로젝트 파일 | 공용 기본에 맡기기: 파일이 없어도 된다. 상위집합 파일 유지와 테스트: 프로젝트 규칙을 더할 수 있다. 상류에 추가형 로딩 요청.                                                                                                                                                                                       | 프로젝트 고유 규칙이 있으면 상위집합 파일과 테스트. `scope` 필드는 반드시 뺀다. |
| U6  | 테스트 이름 토큰                                 | `seam`·`helpers`를 프로젝트 토큰 표에 추가하고 금지 패턴(`e2e`·`spec`·`integration`)을 다시 짠다. 또는 공용 기본만 쓰고 파일 이름을 바꾼다.                                                                                                                                                                       | 표에 추가(변경량이 적다, 추론)                                                  |
| U7  | knip·jscpd 승격 방식                             | knip: 유형별 warn 래칫(권장) 또는 sas-devc처럼 즉시 error. jscpd: baseline(새 중복만) 또는 threshold. baseline 파일 위치(`harness/enforce/`이면 사용자 승인으로만 갱신).                                                                                                                                          | 래칫 + baseline. 기간은 이 PRD의 phase 안.                                      |
| U8  | secretlint 버전과 이력 스캔                      | 13.1.0(sas-devc와 같음) 또는 14.x(내장 룰·고속, 나온 지 이틀이라 `minimumReleaseAge`에 걸림). 이력 스캔: 불필요 / gitleaks 일회성 / CI 상시.                                                                                                                                                                      | 13.1.0, 이력 스캔은 일회성                                                      |
| U9  | R1 "그 밖 devDependencies"의 범위와 표기         | 공용 도구만 하한 정렬 또는 sas-devc lockfile 값과 정확히 일치. sas-devc에만 있는 플러그인(n·promise·jsonc·stylelint·stryker)을 들일지. 정확 고정 유지 또는 caret 일치.                                                                                                                                            | 공용 도구만 하한 정렬 + 정확 고정. 새 플러그인 도입은 범위 밖 후보.             |
| U10 | `prePushSandbox`                                 | 정당한 예외로 유지하고 sandbox를 축소(권장). 또는 `copy run`에 깨끗한 트리를 전제(다중 ref·더러운 트리 push 불가).                                                                                                                                                                                                | 유지                                                                            |
| U11 | CI 추가 단계                                     | `lint:strict`(`import-x/no-cycle`), diff-cover, 집행 테스트 별도 단계, `pnpm audit`(#2 때문에 비차단만 가능)                                                                                                                                                                                                      | `lint:strict`는 측정 뒤 결정. 나머지는 범위 밖 후보.                            |
| U12 | grants CI 모드                                   | full만, 또는 range 추가(rebase 오탐 위험)                                                                                                                                                                                                                                                                         | full만                                                                          |
| U13 | Vitest 5 coverage 하한                           | 유지하고 재측정, 떨어지면 원인을 분류한 뒤 결정. 또는 재락인.                                                                                                                                                                                                                                                     | 유지와 원인 분류                                                                |
| U14 | prettier-ignore 정책(R5)                         | 금지(공용 `comment-restrictions` 패턴으로 강제) 또는 grant 대상처럼 운영(공용 grant 유형에는 없음)                                                                                                                                                                                                                | 사용자 결정                                                                     |

## 10. 출처

### sas-devc(`c0a6e91`, 비공개, GitHub MCP로 열람)

- `B/package.json`
- `B/install.sh`
- `B/AGENTS.md`
- `B/pnpm-workspace.yaml`
- `B/.gitignore`
- `B/eslint.config.mjs`
- `B/vitest.config.ts`
- `B/knip.config.ts`
- `B/.jscpd.json`
- `B/.secretlintrc.json`
- `B/.secretlintignore`
- `B/.husky/pre-push`
- `B/harness/common-ts/package.json`
- `B/harness/common-ts/README.md`
- `B/harness/common-ts/eslint/config.ts`
- `B/harness/common-ts/core/index.ts`
- `B/harness/common-ts/core/collect/copySource.ts`
- `B/harness/common-ts/docs/getting-started.md`
- `B/harness/common-ts/docs/composition.md`
- `B/harness/common-ts/docs/configuration.md`
- `B/harness/common-ts/docs/architecture.md`
- `B/harness/common-ts/docs/explicit-rules.md`
- `B/harness/common-ts/docs/checks/copy.md`
- `B/harness/common-ts/docs/checks/suppression-grants.md`
- `B/harness/common-ts/docs/checks/suppression-grants-cli.md`
- `B/harness/common-ts/docs/checks/suppression-tools.md`
- `B/harness/common-ts/schemas/*.schema.json`
- 커밋: `46a9a4f`(copy 추가), `6ab8220a`(저장소 열거 삭제), `bf7f3f5`·`6d3e273`(테스트 이름 옵션 정리), `d143be98`·`a3fb49e`·`0f92d10`(로컬 설치본 시점 추정)
- 이슈: #2, #28, #32, #57, #60, #63, #62(닫힘)

### sas-memo(`3ea066f`, 비공개)

- `.github/workflows/ci.yml`
- `.github/workflows/mutation.yml`
- `knip.jsonc`
- `.jscpd.json`
- `package.json`

### 공식 문서·저장소

**Vitest**

- https://vitest.dev/guide/migration/
- https://vitest.dev/config/coverage
- https://vitest.dev/config/fsmodulecache
- https://vitest.dev/guide/projects
- https://github.com/vitest-dev/vitest/releases/tag/v5.0.0
- https://github.com/vitest-dev/vitest/releases/tag/v5.0.5
- https://github.com/vitest-dev/vitest/blob/v5.0.5/packages/vitest/package.json
- https://github.com/vitest-dev/vitest/pull/9818
- https://github.com/vitest-dev/vitest/pull/10190

**pnpm**

- https://pnpm.io/blog/releases/12.0
- https://pnpm.io/blog/whats-different-in-pnpm-12
- https://pnpm.io/blog/releases/11.0
- https://pnpm.io/migration-v11
- https://pnpm.io/settings
- https://pnpm.io/package-sources
- https://pnpm.io/lockfile
- https://pnpm.io/installation
- https://github.com/pnpm/pnpm/releases/tag/v12.0.0
- https://github.com/pnpm/pnpm/releases/tag/v12.16.1
- https://github.com/pnpm/pnpm/pull/11158
- https://github.com/pnpm/action-setup/releases/tag/v6.1.0
- https://github.com/nodejs/corepack/issues/873

**knip**

- https://knip.dev/guides/adopt-gradually
- https://knip.dev/features/rules-and-filters
- https://knip.dev/reference/cli
- https://knip.dev/features/production-mode

**jscpd**

- https://github.com/kucherenko/jscpd
- https://github.com/kucherenko/jscpd/blob/master/docs/rust.md
- https://github.com/kucherenko/jscpd/releases/tag/v5.4.1

**secretlint**

- https://github.com/secretlint/secretlint
- https://github.com/secretlint/secretlint/releases/tag/v14.0.0

**gitleaks**

- https://github.com/gitleaks/gitleaks
- https://github.com/gitleaks/gitleaks-action

**기타**

- https://docs.github.com/en/actions/reference/security/secure-use
- https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners
- https://docs.renovatebot.com/dependency-pinning/
- https://eslint-community.github.io/eslint-plugin-eslint-comments/rules/

### 이 저장소

- `/workspace/package.json`
- `/workspace/pnpm-workspace.yaml`
- `/workspace/.gitignore`
- `/workspace/.prettierignore`
- `/workspace/.gitmodules`
- `/workspace/AGENTS.md`
- `/workspace/eslint.config.ts`
- `/workspace/eslint.untyped.config.ts`
- `/workspace/vitest.config.ts`
- `/workspace/vitest.harness.config.ts`
- `/workspace/.husky/pre-commit`
- `/workspace/.husky/pre-push`
- `/workspace/.github/workflows/ci.yml`
- `/workspace/scripts/testSandbox.ts`
- `/workspace/scripts/lib/sandbox.ts`
- `/workspace/scripts/prePushSandbox.ts`
- `/workspace/harness/common-ts/package.json`(Read로 열람)
- 커밋 `7857fd8`, `ba25a07`, `8bce3cf`
