# P5 집행 테스트·수집과 억제 승인 — 구현 리서치

기준: 브랜치 `feat/common-harness-adoption`, HEAD `03c43c9`, 공용 하네스 `@sas/eslint-plugin-common-ts` `c0a6e91`(설치본 `harness/common-ts`; GitHub `dkfqkeorkfl/sas-devc` main 의 `vitest.config.ts` 를 GitHub MCP 로 읽은 결과도 같은 SHA). 측정은 스크래치패드의 Linux 클론(Node 24, pnpm 12.16.1, `CI=1 HUSKY=0 pnpm install --frozen-lockfile`)에서 했다. 표기: **[사실]** 실측·원문 확인, **[추론]** 사실에서 이끈 판단, **[의견]** 권고.

방법: 공용 하네스 설치본 문서·`dist`, sas-devc 소비 예시, 현재 저장소 코드를 직접 읽고 클론에서 실측했다. 거버넌스 판정(이름·수집·계약/guard/잠금·게이트)은 거버넌스 가이드 에이전트에, Vitest·pnpm·semver·git 외부 근거는 리서치 에이전트에 맡겨 교차 확인했다. 거버넌스 판정은 각 절에 「[거버넌스]」로 표시한다.

## 1. 요약

### 핵심 사실

- 공용 check 6종과 explicit-rules 는 지금 저장소에서 **모두 통과한다**(rule-decisions·restricted-messages·suppression-grants full·case-ids·filename-tokens·test-targets 각각 exit 0, explicit-rules `checked: 2`). 공용 수집 API 를 Vitest 안에서 직접 부르는 방식도 동작한다: `eslint.config.ts` 를 테스트에서 import 해 ESLint host 를 만들고 restricted-messages·lint-bypass 를 돌리면 약 4초에 pass(2·5장).
- `createHarnessTestPatterns` 는 self 와 enforce 를 **폴더로만** 가른다. `selfRoots` 는 비면 안 되고, enforce 루트와 겹치면(`harness` ⊃ `harness/enforce`) 오류다. kind 로 가르지 않으므로 `harness/wiki-documents/__tests__` 의 guard(자동)와 나머지(수동)를 이 함수만으로는 나눌 수 없다(2.2).
- Vitest 5 는 인라인 프로젝트의 `extends` 기본값이 `true` 다. `coverage`·`passWithNoTests`·`reporters` 는 루트 전용이다. 실측: projects 초안으로 `scripts` 110 + `harness-enforce` 1(+새 집행 테스트) = 지금 자동 111, `harness-self` 36 = 지금 수동 36. 루트 `env` 는 프로젝트에 상속된다(6장).
- **프로젝트 하나가 0건이어도 다른 프로젝트에 파일이 있으면 `passWithNoTests: false` 가 실패시키지 않는다**(실측). 프로젝트별 비어 있지 않음은 수집 계약 테스트가 맡아야 한다(6.4).
- `suppression-grants check` 는 `--test-glob` 이 모든 테스트를 덮지 않으면 테스트의 이유만 있는 `@ts-expect-error` 를 제품 규칙으로 읽어 위반을 낸다(실측). `--forbidden-type secretlint` 를 `docs/**` 까지 넓히면 지난 phase 리서치 문서의 예시 한 곳이 위반으로 잡힌다(7장).
- 공용 수집기는 Git 인덱스만 본다. 미추적 새 테스트의 사례 ID 중복은 `git add` 전에는 pass, 뒤에는 violation(실측). `testSandbox` 사본도 미추적 파일을 인덱스에 넣지 않으므로 로컬 두 경로의 동작은 같다(10장).
- 억제 차단 메시지는 `This suppression has no matching grant.` / `This suppression form is forbidden or unknown.`(ESLint), `A current suppression needs an approval ID.`(CLI) 로, 승인 요청·등록 절차를 안내하지 않는다. 승인 ID 가 없는 경우에도 "form is forbidden or unknown" 이 나와 원인을 헷갈리게 한다(7.5).
- 매니페스트 관계: sas-devc 와 겹치는 공통 패키지 23개 중 22개가 sas-devc 범위를 만족하고 `@sas/eslint-plugin-common-ts`(`file:` 대 `workspace:*`)만 비교 대상이 아니다. `packageManager`·`engines.node` 는 같다. 이 저장소의 `pnpm-workspace.yaml` 에는 `minimumReleaseAgeExclude` 가 **없다**(9장).

### 핵심 권고

- 수집: `vitest.config.ts` 하나에 `projects` 3개(`scripts`·`harness-enforce`·`harness-self`)를 두고 `vitest.harness.config.ts` 는 흡수해 지운다. `selfRoots: ['harness/wiki-documents']`, `enforceRoots: ['harness/enforce']`. 자동·수동을 **폴더 하나로만** 가르기 위해 문서 guard(`documentRules.guard.test.ts`)를 `harness/enforce/__tests__/wikiDocuments.guard.test.ts` 로 옮기고 `documentGuardTests` 를 없앤다 [거버넌스]. 옮기지 않는다면 차선은 패턴을 `*.guard{,.source-scan}.test.ts` 로 좁혀 enforce project 에 더하는 것(실측상 수집 결과 동일).
- 공용 check 는 집행 테스트 안에서 **API 로** 돈다(sas-devc 방식, host 재사용). 이를 위해 `eslint.config.ts` 가 `code`·`tests`·`commonPolicyConfig` 를 named export 한다(사용자 적용 지점). 공용 runner·collector 는 `@sourceScan` 태그가 있으므로 이 테스트들은 `.guard.source-scan` 이름을 쓴다. `filename-tokens` 는 lint 규칙 `test-filename-kind` 와 같은 검사라 따로 돌리지 않는다 [거버넌스].
- grants: pre-commit 에서 lint-staged **뒤**에 `--mode pre-commit --now … --forbidden-type secretlint`(시계 의존, 훅에서만 가능). full 은 집행 테스트 안(pre-push·CI 공통)에서 한 번만 돌고 CI 별도 단계는 두지 않는다. 훅을 건너뛴 커밋의 승인 시각 검사는 CI 의 `--mode range` 로만 잡힌다 — 넣을지 사용자 결정. `suppression-settings` 는 다음 phase 의 설정 약화 가드와 함께 연결한다.
- 승인 파일 계약 (a)이름 문법·(b)`.local.` 금지·(c)`$schema` 는 공용 스키마 이름에서 유도하는 관계형 guard 하나로 묶고, (d)restricted-messages 상위집합은 공용 기본을 import 해 비교한다. kind 5종·case-ids 원장의 값 고정은 두지 않는다(잠금, 이미 lint·check 가 동작으로 집행). 주석 금지 패턴은 값이 아니라 probe lint 로 동작 확인(선택).
- `test-targets` 의 `--source-include` 에는 test-utils 를 넣는다(빼면 `scripts/test-utils/__tests__` 3개의 소유 검사가 공허해진다).

## 2. 공용 하네스의 집행 테스트·수집 API

### 2.1 공개 진입점 [사실]

출처: `harness/common-ts/package.json` `exports`, `docs/repository-checks.md`, `docs/checks/*.md`.

| 검사                    | 순수 (`/core/pure`)            | 수집 (`/core`)                  | 실행기 (`/cli`)                 | CLI 명령                        |
| ----------------------- | ------------------------------ | ------------------------------- | ------------------------------- | ------------------------------- |
| test-targets            | `checkTestTargets`             | `collectTestTargets`            | `runTestTargetCheck`            | `test-targets check`            |
| filename-tokens         | `checkFilenameTokens`          | `collectFilenameTokens`         | `runFilenameTokenCheck`         | `filename-tokens check`         |
| case-ids                | `checkCaseIds`                 | `collectCaseIds`                | `runCaseIdCheck`                | `case-ids check`                |
| lint-bypass             | `checkLintBypass`              | `collectLintBypass`             | `runLintBypassCheck`            | `lint-bypass check`             |
| rule-decisions          | `checkRuleDecisions`           | `collectRuleDecisions`          | `runRuleDecisionCheck`          | `rule-decisions check`          |
| restricted-messages     | `checkRestrictedMessages`      | `collectRestrictedMessageFacts` | `runRestrictedMessageCheck`     | `restricted-messages check`     |
| suppression-grants      | `validateSuppressionGrants` 등 | (Git 수집)                      | `runSuppressionGrantCheck`      | `suppression-grants check`      |
| suppression-settings    | `checkSuppressionSettings`     | `collectSuppressionSettings`    | `runSuppressionSettingsCheck`   | `suppression-settings check`    |
| suppression-invocations | `checkSuppressionInvocations`  | `collectSuppressionInvocations` | `runSuppressionInvocationCheck` | `suppression-invocations check` |
| explicit-rules          | `checkExplicitRules`           | `collectExplicitRules`          | (없음)                          | (없음, API 전용)                |

- 실행기는 출력하지 않고 `{ checkId, status, diagnostics }` 를 돌려준다. CLI 종료 코드는 pass 0, violation 1, 입력·수집 오류 2(`repository-checks.md` 「Public entries」).
- 수집기는 절대 `repoRoot`·`basePath` 와 `basePath` 기준 POSIX 상대 경로를 받는다. 심볼릭 링크·미해결 인덱스 단계·삭제된 선택 파일·빈 선택은 오류다. 수집기는 테스트를 실행하지 않는다(같은 절).
- restricted-messages 는 정책을 생략하면 공용 기본 4규칙을 쓴다. `--policy` 로 파일을 주면 공용 목록 **전체를 대체**한다(`checks/restricted-messages.md` 「별도 정책」). 그래서 "프로젝트 목록이 공용 기본의 상위집합" 은 공용 하네스가 보장하지 않고 소비자가 지켜야 하는 관계다.
- explicit-rules 는 API 전용이고 ESLint 공식 설정 탐색으로 실제 설정을 찾는다. 공용 목록은 자동으로 쓰인다(`docs/explicit-rules.md` 「집행 테스트 연결」 — 예제가 곧 집행 테스트 형태다).
- lint-bypass 는 이번 범위의 6종에 없지만 sas-devc 소비 테스트가 돌린다(3장). 보호 규칙 ID 목록(`blockedRuleIds`)에 공용 조각의 규칙을 넣으라고 문서가 권한다(「Lint bypass observations」).
- `runLintBypassCheck`·`runRestrictedMessageCheck` 의 ESLint host 는 소비자가 넘긴다. Vitest 소비자는 이미 import 한 실제 설정 객체로 `new ESLint({ overrideConfigFile: true, overrideConfig: config })` 를 만들라고 문서가 권한다(같은 절).

### 2.2 `createHarnessTestPatterns` [사실]

출처: `docs/configuration.md` 「Test selection」, `dist/core/pure/testGlobs.js`.

- 입력 `{ selfRoots, enforceRoots, extensions? }`, 출력 `ValidationResult<{ self, enforce, sourceScan }>`. `all` 패턴은 없고, 나머지 테스트는 별도 project 가 맡는다.
- 패턴은 `<root>/**/*.{test,spec}.<ext>` 다. **kind 를 보지 않는다.**
- 실측 결과:

| 입력                                                                               | 결과                                                                                                                                         |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `selfRoots: ['harness/wiki-documents'], enforceRoots: ['harness/enforce'], ['ts']` | ok. self `harness/wiki-documents/**/*.{test,spec}.ts`, enforce `harness/enforce/**/*.{test,spec}.ts`, sourceScan 두 루트의 `*.source-scan.*` |
| `selfRoots: ['harness/wiki-documents','harness/test-utils'], …`                    | ok. self 에 `harness/test-utils/**` 추가                                                                                                     |
| `selfRoots: ['harness'], enforceRoots: ['harness/enforce']`                        | 오류 `common-ts/test-globs/configuration` "Enforcement folder harness/enforce overlaps self folder harness."                                 |
| `selfRoots: [], …`                                                                 | 오류 "Select at least one literal relative directory."                                                                                       |

- `sourceScan` 은 self 뮤테이션에서 뺄 목록이다. 일반·strict 실행에서는 남긴다(문서).

### 2.3 테스트 이름 문법 [사실]

- `name[.role][.kind][.source-scan].test.<ext>`, kind 는 최대 1개. 테스트는 `__tests__` 바로 아래, 대상 소스는 그 부모 폴더. 대상 소스가 없으면 통과, 같은 stem 이 다른 곳에 있으면 `misplaced`. `.source-scan` 은 같은 이름 소유 규칙만 면제한다(`repository-checks.md` 「Test target ownership」).
- 공용 test kind 15종: `contract guard errors options messages forms integration security migration build invariant render flow i18n a11y`. reserved: `test spec e2e source-scan`. 프로젝트 test kind 5종(`harness/enforce/filename-tokens.project.json`): `identity visibility commits suppression exclusion`.
- filename-tokens 의 등록 검사는 문법이 틀린 이름을 건너뛴다(문법은 test-filename 규칙·test-targets 가 본다, 같은 문서 「Filename tokens」). 실측: `bad_name.wrongkind.test.ts` 를 스테이징해도 filename-tokens 는 pass.
- `.source-scan` 표지는 "테스트 파일이 JSDoc `@sourceScan` 태그가 붙은 함수를 **직접 호출할 때 정확히 그때만**" 붙인다(`docs/checks/source-scan.md`). 공용 `run*Check`(`dist/cli/repositoryChecks.d.ts`·`restrictedMessages.d.ts`·`suppressionChecks.d.ts`·`lintDecisionChecks.d.ts`)와 `collectExplicitRules`(`dist/core/collect/explicitRules.d.ts`)에 태그가 있다(실측 grep). 이 저장소 코드에는 `@sourceScan` 태그가 없다 — 공용 `source-scan check` 를 연결하면 기존 `scripts/lib/__tests__/wikiDocSchema.contract.source-scan.test.ts` 가 위반이 될 수 있다 [추론, 거버넌스].

## 3. sas-devc 소비 예시

출처: 서브모듈 `/workspace/sas-devc`(c0a6e91 = GitHub main). sas-devc 에는 `.github/` 가 없다(CI 기준은 sas-memo).

### 3.1 수집 [사실]

`vitest.config.ts`: `createHarnessTestPatterns({ selfRoots: ['harness'], enforceRoots: ['src/harness'] })`, projects 3개.

| project           | include                                         | 특이                                                                                                                                                  |
| ----------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src`             | `src/**/*.{test,spec}.*`, `src/harness/**` 제외 | `extends: true`                                                                                                                                       |
| `harness-enforce` | `harnessTestPatterns.enforce`                   | `sequence: { groupOrder: 1 }`, `fileParallelism: false` — "Repository-wide checks share one worker after the other projects release their resources." |
| `harness-self`    | `harnessTestPatterns.self`                      |                                                                                                                                                       |

- 루트에 `clearMocks`·`restoreMocks`·`unstubEnvs`·`unstubGlobals`·`globals: false`, coverage 는 루트. 각 project 를 named export 해 `vitest.config.strict-harness.ts` 가 `projects: [harnessEnforceProject, harnessSelfProject]` 로 재조합한다.
- 스크립트: `test`(전체), `test:harness`(`--project harness-enforce --project harness-self`), `test:harness:enforce`, `test:harness:self` — 모두 `common-ts copy run … -- vitest run …`. pre-push 는 `test:strict`(전체 projects + 커버리지).

### 3.2 집행 테스트 [사실]

`src/harness/__tests__/` 17파일, 이름은 거의 `<주제>.guard.source-scan.test.ts`(공용 하네스 모듈과 같은 이름이라 `.source-scan` 으로 소유 규칙을 면제 — `repositoryChecks.guard.source-scan.test.ts` 주석). 계약은 `bootstrapConfig.contract.source-scan`, `portableScope.contract`, `pureBoundary.contract`.

| 파일                                           | 실행 방식                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repositoryChecks.guard.source-scan.test.ts`   | API. test-targets(`listTrackedFiles`+`selectPaths` 로 선택 목록을 만들어 수집 결과와 대조), case-ids, lint-bypass(`blockedRuleIds` = `commonPolicyConfig` 의 규칙, 접두 `common-ts/`·`@eslint-community/eslint-comments/`, `callers` = package.json 의 eslint 스크립트), rule-decisions(+원장 누락 시 error 확인) |
| `explicitRules.guard.source-scan.test.ts`      | API `collectExplicitRules({ basePath })` + `checkExplicitRules`, 20초                                                                                                                                                                                                                                             |
| `restrictedMessages.guard.source-scan.test.ts` | 자식 Node 프로세스에서 `runRestrictedMessageCheck`(소스 조건 설정을 네이티브 로더로 다시 읽지 않으려는 것으로 보인다 [추론])                                                                                                                                                                                      |
| `suppression.guard.source-scan.test.ts`        | 실제 설정으로 probe 문자열을 lint 해 `no-unapproved-suppressions` 가 잡는지(기능 단언) + `runSuppressionGrantCheck({ mode: 'full', snapshot: 'worktree', … })` 180초                                                                                                                                              |
| `suppressionTools.guard.source-scan.test.ts`   | `collectSuppressionInvocations` 로 package.json 게이트 스크립트의 실제 argv·실패 전파(`proven`)를 확인, `                                                                                                                                                                                                         |     | true`를 붙이면`swallowed` |
| `naming.guard.source-scan.test.ts`             | 공용 표+프로젝트 표의 kind 를 모두 받아들이고 미등록 kind 를 잡는지(동작) — kind 값을 다시 적지 않는다                                                                                                                                                                                                            |

- `eslint.config.mjs` 가 `code`·`tests`·`testFilenameRules`·`commonPolicyConfig` 를 named export 하고, `package.json` `exports` 의 `./eslint-config` 로 테스트가 import 한다. `test-utils/workspaceTestPolicy.ts` 는 `commonPolicyConfig` 에서 `name` 접두(`common-ts/<종류>`)로 조각을 골라 그 범위의 추적 파일을 뽑는다.
- `.husky/pre-commit` 은 `lint-staged` 한 줄, pre-push 는 `typecheck → lint:strict → format:check → knip → dup:report → secretlint → lint:harness:docs → test:strict`. **grants 의 pre-commit 모드·secretlint 금지 검사는 훅에 없고**, full 검사는 집행 테스트 안에서만 돈다. `suppression-settings` 를 쓰는 소비 테스트는 없다(`src/harness` 검색 0건).

## 4. 현재 저장소의 수집·게이트·계약 테스트

### 4.1 수집 [사실]

| 명령            | 설정                       | 수집                                                                                                   | 건수 |
| --------------- | -------------------------- | ------------------------------------------------------------------------------------------------------ | ---- |
| `test`          | `vitest.config.ts`(래퍼)   | `scripts/**/*.test.ts` + `documentGuardTests`(`harness/wiki-documents/__tests__/*.guard{,.*}.test.ts`) | 111  |
| `test:coverage` | `vitest.config.ts`(직접)   | 같음, coverage include `scripts/**/*.ts`                                                               | 111  |
| `test:harness`  | `vitest.harness.config.ts` | `harness/wiki-documents/__tests__/*.test.ts` − guard                                                   | 36   |

- 문서 guard 는 지금 `documentRules.guard.test.ts` 1개. `scripts/__tests__` 에도 guard kind 가 있다(`deadValues.guard`, `legacyExtension.guard`) — 이들은 scripts 수집에 들어 있다.
- `harness/test-utils/` 에는 테스트가 없다(`vitestProbe.ts` 하나).

### 4.2 게이트 [사실]

- pre-commit: `node scripts/checkDocIds.ts` → `pnpm exec lint-staged --concurrent false`(비타입 ESLint fix → Prettier → 재검사 → secretlint:staged).
- pre-push: v9fs 면 `prePushSandbox.ts`(push 대상 커밋의 Linux 임시 클론), 아니면 `typecheck → lint → format:check → test`.
- CI(`ci.yml`): install → secretlint → format:check → lint → typecheck → test:coverage → build → prod 세트 확인 → 저장.

### 4.3 이 phase 와 맞물리는 계약 테스트 [사실]

모두 `harness/wiki-documents/__tests__/` 의 수동 회귀(`test:harness`)다.

| 테스트                              | 지금 고정하는 것                                                                                                                                                                                           | 새 수집·게이트의 영향 [추론]                                                                                                                                                                                                                                                                           |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `testSelection.contract`            | 자동·수동 명령이 수집하는 파일 = 기대 집합(`scripts` 전체 + 문서 guard / 문서 비guard), 겹침 없음, 빈 수집 실패, 훅·CI 가 `test:harness` 를 부르지 않음, `test`·`test:harness`·`test:coverage` 명령 문자열 | 기대 집합에 `harness/enforce/__tests__` 를 더해야 한다. `vitest.harness.config.ts` 를 지우면 명령 문자열 단언·`commandArgs` 의 `--config` 경로 처리·probe 픽스처(`withProbe` 의 단일 include 설정)를 projects 에 맞게 고친다. 명령 문자열 단언은 잠금 테스트 성격이므로 이번에 관계 단언으로 바꿀 후보 |
| `gitHooks.contract`                 | pre-commit 명령 목록 `toEqual`, 게이트 스크립트 정의, lint-staged 표, pre-push 의 네 게이트                                                                                                                | pre-commit 에 grants 단계를 넣으면 목록 단언을 고친다                                                                                                                                                                                                                                                  |
| `ciPipeline.contract`               | 이름 붙인 단계 순서 `toEqual`, 조건·continue-on-error 금지                                                                                                                                                 | CI 에 grants range 단계를 넣으면 순서 단언을 고친다                                                                                                                                                                                                                                                    |
| `ciArtifacts.contract`              | prod 산출물 세트                                                                                                                                                                                           | 영향 없음                                                                                                                                                                                                                                                                                              |
| `harness/test-utils/vitestProbe.ts` | `commandArgs`: 래퍼 앞머리 + `vitest run` 뒤 인자, `--config` 를 절대 경로로                                                                                                                               | `--project` 인자는 통과한다(셸 메타문자만 거부)                                                                                                                                                                                                                                                        |

## 5. 집행 테스트 설계

### 5.1 실행 방식: CLI vs API [사실 → 의견]

| 방식                                       | 장점                                                                                                                                     | 단점                                                                                                          |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| API(실행기 `run*Check` 를 테스트에서 호출) | sas-devc 방식. ESLint host 를 한 번 만들어 restricted-messages·lint-bypass 가 공유. 결과 객체를 그대로 단언. 실측 4초(restricted+bypass) | `eslint.config.ts` 를 테스트가 import 해야 한다                                                               |
| CLI(자식 프로세스로 `common-ts … check`)   | 게이트 명령과 문자 그대로 같다                                                                                                           | 프로세스마다 설정 로드, 인자 문자열 관리, 셸 글롭 인용 실수(실측: 따옴표 없는 변수로 넘기면 셸이 펼쳐 exit 2) |

[사실] 클론에서 `harness/enforce/__tests__/*.guard.source-scan.test.ts` 초안이 `import eslintConfig from '../../../eslint.config.ts'` 로 host 를 만들고 restricted-messages(프로젝트 정책)·lint-bypass(공용 블록 규칙 23개, `callers: eslint . --max-warnings=0`)를 돌려 둘 다 pass, 3.99초.

[의견] API. 단, pre-commit 의 grants 검사는 시계와 스테이징 blob 이 필요하므로 훅에서 CLI 로 돈다(7장).

### 5.2 공용 check 별 입력(지금 통과하는 값) [사실]

클론 실측(모두 exit 0). P3 검증 명령의 `'**/*.ts'` 대신 범위를 `scripts`·`harness/wiki-documents`·`harness/test-utils` 로 좁혀 돌렸다(아래 「막힌 일」 참고). API 로 옮길 때 `include`/`exclude` 는 `eslint.config.ts` 의 `code`·`tests` 를 그대로 쓰는 것을 권한다 [의견].

| check               | 인자                                                                                                                                                                                                                                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| rule-decisions      | `--ledger harness/enforce/rule-decisions.json --eslint-config eslint.config.ts`                                                                                                                                                                                                  |
| restricted-messages | `--eslint-config eslint.config.ts --include <code> --policy harness/enforce/restricted-messages.json`                                                                                                                                                                            |
| suppression-grants  | `--include <code> --grant harness/enforce/inline.grants.json --assigned-type eslint --assigned-type typescript --complete-kind inline --test-glob <모든 테스트> --project-kind app --mode full`                                                                                  |
| case-ids            | `--include <tests> --ledger harness/enforce/case-ids.json --options '{"idPattern":"^[A-Z]{1,5}[0-9]+[a-z]?(?=[:\\s]\|$)","callNames":["describe","it","test","suite"]}'`                                                                                                         |
| filename-tokens     | `--include <tests> --filename-tokens harness/enforce/filename-tokens.project.json --options '{"extensions":["ts"],"nameCases":["camelCase"]}'`                                                                                                                                   |
| test-targets        | `--include '<root>/**/__tests__/*.test.ts' --source-include <code> --source-exclude '**/*.d.ts' --options '{"tests":{"extensions":["ts"],"nameCases":["camelCase"],"roleSuffixes":["helpers"],"forbiddenPatterns":[]},"sourceExtensions":["ts"],"exclude":[],"e2ePatterns":[]}'` |
| explicit-rules      | API `collectExplicitRules({ basePath })` → `checkExplicitRules` = `{ ok: true, value: { checked: 2 } }`                                                                                                                                                                          |

- test-targets 의 `roleSuffixes`·`forbiddenPatterns` 는 지금 리터럴이다. 집행 테스트에서는 `loadFilenameTokens({ additionalFile })` 의 `names`·`restricted` 를 넘겨 토큰 표와 한 출처로 묶는다(`repository-checks.md` 예제) [의견].
- `nameCases: ['camelCase']` 는 `eslint.config.ts` 의 `createNamingConfig` 와 같은 값이어야 한다(문서: "pass the values the ESLint configuration gives that rule"). sas-devc 는 `testFilenameRules` 를 export 해 공유한다 [사실].

### 5.3 공용 정책 배열 export [사실 → 의견]

- [사실] 지금 `eslint.config.ts` 는 default export 뿐이다. 공용 조각은 `basePolicyConfig`(로컬 상수)와 `suppressionPolicy.value` 이고, default export 의 블록 이름이 `common-ts/naming/*`·`common-ts/paths/*`·`common-ts/comments/*`·`common-ts/vitest/profile`·`common-ts/suppression` 이다(실측 16블록).
- [사실] 필요한 곳: lint-bypass 의 `blockedRuleIds`(공용 조각 규칙), sas-devc 식 정책 연결 확인(`workspaceTestPolicy` 처럼 조각의 `files` 로 추적 파일 선택), check 들의 `include`(`code`·`tests`).
- [사실] rule-decisions 는 default export 의 리터럴 블록만 읽는다(`repository-checks.md` 「Direct rule decisions」). named export 를 더해도 그 검사는 바뀌지 않는다.
- [의견] `export const code`, `export const tests`, `export const commonPolicyConfig = [...basePolicyConfig, ...suppressionPolicy.value]`(default 에서는 이 상수를 spread)를 둔다. 블록 이름 접두로 거르는 대안(클론 초안에서 동작)은 공용 팩토리의 이름 규칙에 기대므로 덜 견고하다. `eslint.config.ts` 는 config-protection 대상이라 사용자 적용 지점이다.

### 5.4 위치·이름 [거버넌스]

`harness/enforce/__tests__/` 에 둔다. 규칙: sas-devc 에 같은 책임의 테스트가 있으면 그 stem 을 쓴다. `@sourceScan` 태그 함수를 직접 부를 때만 `.source-scan` 을 붙인다. 다른 곳의 소스와 stem 이 겹치면 이름을 바꾸고, `.source-scan` 으로 겹침을 피하지 않는다. kind 는 공용 정의를 따른다 — `guard` "프로젝트 규칙이 실제 파일에서 지켜지는지 집행", `contract` "공개 API·설정·연결이 약속한 동작을 확인"(`dist/schemas/filename-tokens.json`).

| 파일                                           | 내용                                                                                    | 근거                                                                                              |
| ---------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `repositoryChecks.guard.source-scan.test.ts`   | test-targets·case-ids·rule-decisions(+ lint-bypass, 확장)                               | sas-devc 와 같은 이름·묶음                                                                        |
| `restrictedMessages.guard.source-scan.test.ts` | restricted-messages + (d) 상위집합                                                      | 같음                                                                                              |
| `explicitRules.guard.source-scan.test.ts`      | explicit-rules                                                                          | 같음                                                                                              |
| `suppression.guard.source-scan.test.ts`        | grants full(+ secretlint 금지) + probe 로 `no-unapproved-suppressions` 동작 확인        | 같음                                                                                              |
| `commentPatterns.guard.source-scan.test.ts`    | (g) prettier-ignore 등 주석 금지 패턴을 probe lint(선택)                                | 같음                                                                                              |
| `approvalFiles.guard.source-scan.test.ts`      | (a)(b)(c) 승인 파일 이름·`.local.`·`$schema`. `listTrackedFiles` 를 쓰면 `.source-scan` | 프로젝트 고유(대안 stem `enforcePolicies`)                                                        |
| `pnpmWorkspace.guard.test.ts`                  | (j) `minimumReleaseAgeExclude`                                                          | 프로젝트 고유, 태그 함수 호출 없음                                                                |
| `wikiDocuments.guard.test.ts`                  | 지금의 `harness/wiki-documents/__tests__/documentRules.guard.test.ts` 를 옮김           | 그대로 옮기면 stem `documentRules` 가 `harness/wiki-documents/documentRules.ts` 와 같아 misplaced |
| (수동) `sasDevcManifest.<kind>.test.ts`        | (h)(i) sas-devc 매니페스트 관계. enforce 가 아닌 수동 폴더                              | 9장                                                                                               |

- 공용 `filename-tokens check` 는 lint 규칙 `common-ts/test-filename-kind`(`createNamingConfig`, `--max-warnings=0`)와 같은 등록 검사이고 토큰 표는 설정 로드 때 검증되므로 집행 테스트에 따로 넣지 않는다 [거버넌스]. 필요하면 sas-devc `naming.guard` 처럼 lint probe 로 연결만 확인한다.
- lint-bypass(sas-devc 에만 있음)는 `package.json` 스크립트의 `--rule`·`--no-inline-config`·`eslint-suppressions.json` 우회를 잡는다. 이번에 확장으로 들이기를 권한다 [거버넌스]. 클론 실측 pass.
- 공용 `source-scan check` 연결은 별도 확장 후보다(2.3).

## 6. 수집 설계

### 6.1 Vitest 5 projects 사실 [사실]

| 항목                      | 내용                                                                                                                               | 출처                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `extends` 기본값          | 인라인 프로젝트는 5.0 부터 `true`. 병합 방식(배열 concat). `name`·`projects`·루트 `globalSetup` 은 상속 안 됨                      | vitest.dev/guide/projects, vitest.dev/guide/migration, v5.0.5 `resolveProjects.ts` |
| 루트 전용                 | `coverage`, `reporters`, `passWithNoTests`, `sequence.shuffle.files`, `teardownTimeout` 등(문서 `<CRoot>` 표시)                    | vitest.dev/guide/projects 경고 상자, `docs/config/*.md`(v5.0.5)                    |
| project 단위              | `clearMocks`·`restoreMocks`·`unstubEnvs`·`unstubGlobals`·`env`·`testTimeout`·`hookTimeout`·`sequence.groupOrder`·`fileParallelism` | 같은 문서들                                                                        |
| 루트 설정                 | `projects` 를 선언한 설정은 스스로 테스트를 돌리지 않는다                                                                          | vitest.dev/guide/projects, `docs/config/projects`                                  |
| `--project`               | 반복 가능, `*`·`!` 지원, 아무것도 안 맞으면 "No projects were found" 오류                                                          | vitest.dev/guide/cli, projects                                                     |
| `list --filesOnly --json` | `[{ file, projectName }]`                                                                                                          | v5.0.5 `cli-api.ts`, `test/cli/test/list.test.ts`; 실측                            |
| coverage                  | 프로세스 전체에 한 번, 루트 옵션만                                                                                                 | 가이드 + `docs/config/coverage.md`                                                 |
| `workspace`               | 3.2 deprecated, 4.0 제거                                                                                                           | vitest.dev, v4.vitest.dev/guide/migration                                          |

- [사실, 실측] 루트 `env: { P5_PROBE: 'root' }` 가 `extends: true` project 의 테스트에 보였다.
- [사실, 실측] projects `a`(파일 있음)·`empty`(0건), 루트 `passWithNoTests: false` → 전체 실행 exit 0("Test Files 1 passed"), `--project empty` 만은 "No test files found" exit 1.
- [추론] 루트 `test.include`·`exclude` 를 두면 `extends: true` 에서 각 project 로 concat 될 수 있으니 루트에는 두지 않는다(외부 리서치는 소스상 추론, 실행 확인은 못 함).

### 6.2 권고 구성 [의견, 클론 실측 초안]

권고(A′, 문서 guard 이동):

```ts
const patterns = createHarnessTestPatterns({
  selfRoots: ['harness/wiki-documents'],
  enforceRoots: ['harness/enforce'],
  extensions: ['ts'],
})
projects: [
  { extends: true, test: { name: 'scripts', include: ['scripts/**/*.test.ts'] } },
  {
    extends: true,
    test: {
      name: 'harness-enforce',
      include: enforce,
      sequence: { groupOrder: 1 },
      fileParallelism: false,
    },
  },
  { extends: true, test: { name: 'harness-self', include: self } },
]
```

차선(A, 문서 guard 제자리) — 클론에서 실측한 초안:

```ts
export const documentGuardTests = [
  'harness/wiki-documents/__tests__/*.guard{,.source-scan}.test.ts',
]
// harness-enforce include: [...enforce, ...documentGuardTests]
// harness-self   exclude: [...configDefaults.exclude, ...documentGuardTests]
```

`harness/test-utils` 는 지금 테스트가 없다. 테스트가 생기면 `selfRoots` 에 더한다(빈 루트를 넣어도 오류는 아니다, 실측).

| 스크립트        | 권고 명령                                                                            |
| --------------- | ------------------------------------------------------------------------------------ |
| `test`          | `node scripts/testSandbox.ts vitest run --project scripts --project harness-enforce` |
| `test:coverage` | `vitest run --coverage --project scripts --project harness-enforce`                  |
| `test:harness`  | `node scripts/testSandbox.ts vitest run --project harness-self`                      |

실측(초안, `harness/enforce/__tests__` 에 probe 1개): `scripts` 110, `harness-enforce` 2(probe + `documentRules.guard`), `harness-self` 36, `--project scripts --project harness-enforce` 111(probe 제외 시).

- coverage include 는 `scripts/**/*.ts` 그대로라 집행 테스트가 분모를 바꾸지 않는다 [추론]. 집행 테스트가 import 하는 `eslint.config.ts`·`harness/common-ts` 는 include 밖이다.
- `groupOrder: 1`·`fileParallelism: false` 는 sas-devc 의 저장소 전체 검사 격리 방식이다. v9fs 래퍼 사본에서도 같은 효과다 [추론].
- 문서 guard 의 위치 [거버넌스·추론]: 지금 구조는 폴더(scripts)와 kind(`.guard`) 두 축으로 자동·수동을 가른다. `createHarnessTestPatterns` 는 폴더 축만 있으므로 A′ 가 단일 축이 된다. 대가: `documentRules.guard.test.ts` 는 `documentRules.ts` 를 대상으로 하는 이름이라 옮기면 stem 을 바꿔야 하고(`wikiDocuments`), README 의 "문서 분야의 `.guard` 종류는 자동 집행" 문장과 "부모 workspace 규칙" 참조를 다시 써야 한다. 그 부모 규칙 원문은 이 저장소 밖이라 읽지 못했다 — A′ 와 충돌하는지 사용자 확인이 필요하다.
- `knip.config.ts` 가 `vitest: { config: ['vitest.config.ts', 'vitest.harness.config.ts'] }` 를 가리킨다 [사실]. 흡수하면 함께 고친다. knip 의 vitest 플러그인이 `projects` 를 해석하는지는 미확인.

### 6.3 `vitest.harness.config.ts` 흡수 여부

| 선택지                                                        | 결과                                                                                                                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. 흡수(projects 3개, 파일 삭제) [권고]                       | 설정 한 곳, sas-devc 와 같은 구조, `--project` 로 역할 선택. `testSelection.contract`·`vitestProbe`·README·`package.json` 3스크립트를 함께 고친다 |
| B. 유지 + `harness/enforce/__tests__` 를 기본 include 에 더함 | 변경 최소. 공용 `createHarnessTestPatterns` 를 쓰지 않거나 enforce 만 쓰게 되어 공용 수집 방식과 어긋남                                           |
| C. 집행 테스트 전용 설정·CI 단계 분리                         | 실패 위치가 CI 에서 바로 보임. 같은 검사가 pre-push `test` 에도 있어야 하므로 설정 셋                                                             |

수동 `.contract`(매니페스트 관계)를 어디 둘지: `harness-self` 루트에 두면 `test:harness` 로 돈다. 다만 "수동 회귀 = 하네스 자기 테스트" 라는 지금 의미와 "sas-devc 포인터를 올릴 때 실행" 은 다르다. 별도 project(`harness-pointer` 등)와 스크립트를 두는 안이 의미상 깔끔하지만 project 가 하나 늘어난다 [의견].

설정 연결 계약(`gitHooks`·`ciPipeline`·`ciArtifacts`·`testSelection`)의 위치 [거버넌스]: 이들은 문서 분야가 아닌데 `harness/wiki-documents/__tests__` 에 있어 README 의 "같은 분야는 한 `__tests__`" 와 이미 어긋난다. sas-devc 는 연결 계약을 enforce(자동)에 둔다.

| 안                                                                               | 결과                                                                                     |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| W1 지금 위치 유지 [거버넌스 권고]                                                | 변경 없음, 분야 불일치 남음                                                              |
| W2 `harness/enforce/__tests__` 로 이동(자동)                                     | sas-devc 와 일치. `testSelection` 이 vitest list 를 여러 번 띄워 pre-push·CI 시간이 는다 |
| W3 수동 연결 계약 전용 self 루트(예: `harness/gates/__tests__`) — (h)(i) 도 여기 | 분야 정리, 수동 매니페스트 계약의 자리도 해결. 이번 범위가 커진다                        |

### 6.4 수집 계약 보강 [의견]

- project 마다 1건 이상 수집(6.1 실측 — 루트 `passWithNoTests` 가 project 별 0건을 못 잡는다).
- 자동(`scripts`+`harness-enforce`)과 수동(`harness-self`)이 겹치지 않고, 합이 저장소의 모든 `*.test.ts` 와 같다(지금 `testSelection.contract` 의 관계 단언을 project 단위로 바꾼다).
- 명령 문자열 `toEqual` 은 관계 단언(래퍼 사용 여부, `--project` 집합)으로 바꾼다 — 잠금 테스트 기준의 "값을 다시 적어 비교" 에 해당.

### 6.5 `documentGuardTests` 패턴 [사실 → 의견]

- [사실] 지금 `*.guard{,.*}.test.ts` 는 `x.guard.anything.test.ts` 도 받는다. kind 하나 문법에서 `.guard` 뒤에 올 수 있는 것은 `.source-scan` 뿐이다.
- [사실, 실측] `*.guard{,.source-scan}.test.ts` 로 좁혀도 수집 결과는 같다(1건).
- [의견] A′ 이면 패턴 자체가 없어진다. A(제자리)면 좁힌다. 문법 위반 이름은 이미 `common-ts/test-filename` 이 lint 로 막지만, 수집 패턴이 넓으면 그 이름이 자동 집행에 조용히 들어간다.

## 7. grants·secretlint·suppression-settings 게이트 배치

### 7.1 공용 동작 [사실]

출처: `docs/checks/suppression-grants-cli.md`, `suppression-grants.md`.

- `full`: 현재 관찰과 승인 대조, 시계 없음. 기존 승인은 도입 기간이 지나도 유효.
- `pre-commit --now <초 단위 + UTC 오프셋>`: 스테이징된 소스·승인 blob, `HEAD` 와 승인 계약 비교, 새·바뀐 승인을 그 시각에 검사.
- `range --base --head`: 커밋마다 그 커밋의 승인표로, 새·바뀐 승인을 커밋 시각에 검사. "a later approval cannot excuse an earlier violating snapshot".
- 승인 봉투: `baseline: { commit }`(기존 예외, 시계 없음) 또는 `grant: { approvedAt, timeoutSeconds ≤ 3600 }`(새 도입). 즉 사용자가 승인한 뒤 1시간 안에 커밋해야 하며, 이 창은 pre-commit·range 모드만 검사한다.
- `--forbidden-type secretlint`: secretlint 억제 표지를 거부. 실측: `--grant` 없이 금지 검사만 주면 "Provide explicit source, grant, analyzer, and mode options" exit 2 — **`--grant` 가 필요**하다.
- 실측 시간(Linux 클론): pre-commit 3초, full 4초. `--now` 는 `Z`·`+00:00` 둘 다 받는다.

### 7.2 실측으로 드러난 입력 함정 [사실]

- `--test-glob 'scripts/**/*.test.ts'` 만 주면 `harness/wiki-documents/__tests__/documentRules.test.ts:67` 의 `@ts-expect-error <이유>` 가 "A current suppression needs an approval ID." 로 잡힌다(테스트는 이유만으로 허용, 제품은 ID 필요 — `no-unapproved-suppressions.md` 「Options」). 테스트 글롭을 ESLint 의 `tests` 와 같게 줘야 한다.
- 금지 검사의 `--include` 에 `docs/**`·`*.md` 를 넣으면 `docs/prds/common-harness-adoption/P1.version-base/research.md` 한 곳이 "Forbidden or unknown suppression marker" 로 잡힌다. 공용 문서는 "A quoted marker or a documentation example can still control a native tool that scans raw text" 라며 문서 예시도 실제 효과가 있다고 본다. secretlint 의 검사 범위는 `"**/*"`(`.secretlintignore` 는 `sas-devc` 만 제외)이므로 이 예시는 실제로 secretlint 를 끌 수 있다 [추론].

### 7.3 배치 권고 [의견]

| 게이트      | 검사                                                                                                                             | 이유                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| pre-commit  | lint-staged 뒤 `suppression-grants check --mode pre-commit --now "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --forbidden-type secretlint …` | 승인 시각 창은 시계가 필요해 테스트로 못 한다. lint-staged 가 고친 최종 스테이징 내용을 본다 |
| pre-push·CI | 집행 테스트 안의 `runSuppressionGrantCheck({ mode: 'full', forbiddenTypes: ['secretlint'] … })`                                  | `test`·`test:coverage` 가 이미 돈다. 같은 게이트에서 한 번만                                 |
| CI(선택)    | PR 에서 `--mode range --base <merge-base> --head HEAD`                                                                           | `--no-verify` 로 훅을 건너뛴 커밋의 도입 시각은 full 이 못 본다. sas-devc 에는 없음          |

- pre-commit 의 v9fs 비용: Linux 3초는 v9fs 에서 수십 초가 될 수 있다(이 저장소 마운트의 I/O 가 느리다는 기존 관측) [추론]. lint-staged 처럼 스테이징 파일로 좁힐 수 있는지는 CLI 가 `--include` 글롭만 받으므로 불가, 측정 필요.
- 금지 검사 범위: (a) ESLint `code` 와 같은 범위, (b) secretlint 와 같은 범위(`**/*`, `docs/prds/**` 의 예시를 고치거나 제외). secretlint 를 실제로 끄는 표지는 모든 텍스트 파일에서 유효하므로 (b) 가 목적에 맞다 [의견]. 반면 eslint·typescript 승인 검사를 문서까지 넓히면 문서 예시가 오탐이 된다. 그래서 **승인 검사(code 범위)와 secretlint 금지 검사(secretlint 범위)를 서로 다른 두 호출**로 나누는 안이 맞다 — 검사가 달라 중복이 아니다 [거버넌스]. 사용자 결정(11장 U5).
- `--now` 는 `.husky/pre-commit`(sh)에서 계산한다. lint-staged 는 스테이징 파일 목록을 명령 뒤에 붙이므로 저장소 전체를 보는 도구는 lint-staged 가 아니라 훅에 직접 둔다(github.com/lint-staged/lint-staged README) [거버넌스]. 그리고 grants CLI 는 쓰지 않는 인자를 오류로 본다(`repository-checks.md`).
- 공통 인자의 단일 출처 [거버넌스]: 훅의 CLI 인자와 집행 테스트의 API 입력(include·grant·assigned-type·test-glob·project-kind)이 갈라지면 두 게이트가 다른 범위를 본다. S1: `package.json` 스크립트 하나에 공통 인자를 두고 훅은 `--mode pre-commit --now`, 테스트는 그 스크립트를 `collectSuppressionInvocations` 등으로 읽어 같은 입력을 만든다. S2: 따로 두고 "두 입력이 같다" 는 관계 계약을 둔다.
- `assignedTypes` 범위 [거버넌스·추론]: 지금 측정은 `eslint`·`typescript` 뿐이다. 다음 phase 의 knip·jscpd 게이트와 coverage 임계를 인라인 표지(`@public` 등 knip 태그, jscpd 범위 주석, v8 `ignore` 힌트)로 우회할 수 있으므로 `coverage`·`jscpd`·`knip` 도 승인 대상에 넣기를 권한다. sas-devc 는 7종 전부를 넣는다(`suppression.guard`). 넓혔을 때의 현재 위반 수는 측정하지 못했다.
- CI range 모드의 base: PR 은 `github.event.pull_request.base.sha`, main push 는 `github.event.before` 후보. `fetch-depth: 0` 은 이미 있다. sas-devc·sas-memo 선례는 확인하지 못했다 [추론].

### 7.4 `suppression-settings` [사실 → 의견]

- [사실] 소비자가 `selections`(설정 파일·JSON Pointer·`nativeValue`·`expectedValue` 또는 path-class 의 `nativeIgnored`·`expectedIgnored`)를 직접 정해 넘긴다. ESLint·Stylelint 는 host 에 물어 수집하고, 그 밖의 도구(Secretlint·Vitest·jscpd·Knip 등)는 소비자가 실제 값을 넘긴다. 약화가 관찰되면 config·pathClass 승인으로 대조한다(`suppression-tools.md` 「Native settings」).
- [사실] sas-devc 소비 테스트에는 없다.
- [추론] 무엇을 "기대값" 으로 둘지가 곧 다음 phase 의 설정 약화 가드(벤더 제외 목록·`.secretlintignore`·knip `ignore`·`.jscpd.json`)와 같은 결정이다. 이번 phase 에 연결하면 `completeKinds` 가 inline 만 허용되는 현재 Git 수집기와 별도로 config/pathClass 승인 형식도 정해야 한다.
- [의견] 이번 phase 는 연결하지 않고, 다음 phase 의 설정 약화 가드를 `suppression-settings` 로 구현할지 그때 정한다. 임시 off 블록이 없어졌으므로 막는 이유는 사라졌지만, 대상 선택이 비어 있으면 검사가 의미가 없다.

### 7.5 억제가 막힐 때의 메시지 [사실 → 의견]

클론 probe(`scripts/lib` 의 임시 파일, 실행 후 삭제):

| 입력                                                                   | 규칙 · 메시지                                                                            |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `// eslint-disable-next-line no-console -- 이유`                       | `common-ts/no-unapproved-suppressions`: "This suppression form is forbidden or unknown." |
| `// eslint-disable-next-line no-console -- [approval:missing-id] 이유` | 같은 규칙: "This suppression has no matching grant."                                     |
| CLI full, 테스트 글롭 누락                                             | "A current suppression needs an approval ID."                                            |

- 메시지 템플릿은 `{{detail}}` 하나(`dist/eslint/rules/no-unapproved-suppressions.js`)이고, 어느 메시지도 승인 ID 문법(`[approval:<id>]`), 승인표 위치, "사용자 승인 뒤 등록" 을 말하지 않는다.
- ID 가 없는 일반 형태에 "form is forbidden or unknown" 이 나와 "형태 자체가 금지" 로 읽힌다.
- [의견] 상류 이슈 후보(메시지에 다음 행동 안내). 상류가 고칠 때까지 저장소 쪽 보완은 README 「억제 승인」 절과 pre-commit 실패 문구(`[wiki] pre-commit: … 승인이 필요하면 사용자에게 요청하고 harness/enforce/*.grants.json 에 등록한다`)로 한다.

## 8. 승인 파일 계약 테스트와 잠금 테스트 경계

기준: `.claude/skills/sas-tdd-implement/references/lock-tests.md` — "현재 설정을 복제해 고정하면 잠금", "값을 다시 적지 않고 관계로 비교(두 설정의 일치)는 기능", "입력으로 쓰는 실제 파일의 존재를 확인하는 전제 단언은 잠금이 아니다".

### 8.1 판정 [의견]

| 후보                                     | 판정                                         | 관계형 단언                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) 파일 이름 문법                       | 기능, 자동 guard                             | `harness/enforce/` 추적 파일마다 `<f>.json`·`<f>.project.json` 은 설치본 `dist/schemas/<f>.schema.json` 이 있어야 하고 `<name>.grants.json` 은 `grants.schema.json` 과 짝. 허용 기능 이름을 테스트에 적지 않고 스키마 파일 stem 에서 유도한다 [거버넌스]                                                       |
| (b) `.local.` 금지                       | (a)에 흡수                                   | (a) 문법이 점으로 나뉜 추가 조각을 허용하지 않으면 따로 단언할 필요가 없다. 따로 둬도 실제 파일 집행이라 잠금이 아니다. 공용 문서는 자동 `.local` 병합을 없앴다고 쓴다(`restricted-messages.md`)                                                                                                               |
| (c) `$schema` 실재·이름 일치             | 기능, (a)와 같은 guard                       | `$schema` 를 파일 위치 기준으로 풀어 실재하는 일반 파일이고, basename 이 (a)에서 유도한 스키마 이름과 같다. 첫 키가 `$schema` 인지도 같은 루프. 현재 6개 모두 충족(거버넌스 실측)                                                                                                                              |
| (d) restricted-messages 상위집합         | 기능, 자동 guard(`restrictedMessages.guard`) | `@sas/eslint-plugin-common-ts/restricted-messages.json` 을 import 해 각 `(provider, rule)` 이 프로젝트 정책에 있는지 본다. **`namespace` 는 비교에서 뺀다** — 프로젝트 쪽 import-x 항목에는 `namespace: import-x` 가 있고 공용 기본에는 없다 [사실]. 지금 공용 4 ⊂ 프로젝트 5(`no-restricted-properties` 추가) |
| (e) 프로젝트 kind 5종                    | 두지 않음                                    | 값 복제는 잠금. 등록 검사는 이미 `common-ts/test-filename-kind` lint 가 집행. 원하면 관계형: "등록된 프로젝트 kind 는 추적 테스트에서 1회 이상 쓰인다"(안 쓰는 어휘 방지) 또는 sas-devc `naming.guard` 식 probe(등록 kind 통과, 미등록 보고)                                                                   |
| (f) case-ids 원장                        | 두지 않음                                    | 원장 정합(누락·추가·미사용)은 case-ids check 가 동작으로 집행                                                                                                                                                                                                                                                  |
| (g) 주석 금지 패턴(prettier-ignore 포함) | 두지 않음(값) / 선택(동작)                   | 패턴 존재 단언은 잠금. 동작 확인이 필요하면 probe 문자열을 lint 해 `common-ts/no-reference-patterns` 가 잡는지(sas-devc `commentPatterns.guard` 방식)                                                                                                                                                          |

### 8.2 주의 [사실 → 의견]

- 기존 잠금 단언 [거버넌스, 사실]: `testSelection.contract` 의 스크립트 문자열 3개 `toEqual`, `gitHooks.contract` 의 `expect(scripts.prepare).toBe('husky')` 는 표시 없는 잠금이다. 수집 구조를 바꾸면 스크립트가 바뀌므로 그때 관계형으로 다시 쓰거나 공용 `@sas/eslint-plugin-common-ts/vitest/change-detector` 의 `changeDetectorTest({ reason })` 로 표시한다.
- "고의 위반을 넣으면 붉어짐" 확인: 실제 저장소만 보는 guard 는 위반 입력을 시험할 수 없다. 판정 술어를 합성 입력으로 시험하거나, 기존 `withProbe`(`harness/test-utils/vitestProbe.ts`)로 임시 사본에 위반을 넣는다 [거버넌스].

- 다음 phase 에서 jscpd baseline 을 `harness/enforce/jscpd.baseline.json` 에 둘 예정이라면, 이 파일은 jscpd 자체 형식이라 공용 `$schema` 가 없다. (a)·(c) 를 "모든 `*.json`" 에 걸면 그때 깨진다. 계약 대상을 "공용 스키마가 있는 승인 파일" 로 정의하거나 baseline 위치를 따로 둔다 [의견].
- 승인 파일은 "주석 없는 JSON·Prettier 서식" 이다. Prettier 는 `format:check` 가, JSON 파싱은 각 로더가 이미 집행하므로 따로 단언하지 않는다 [의견].

## 9. 매니페스트 관계 계약

### 9.1 현재 값 [사실]

- sas-devc 와 겹치는 의존성 23개. 22개가 `semver.satisfies(우리 정확 버전, sas-devc 범위)` 를 만족(`eslint-plugin-regexp 3.3.3` 대 `^3.3.2`, `lint-staged 17.6.0` 대 `^17.5.1` 포함). `@sas/eslint-plugin-common-ts` 는 `file:harness/common-ts` 대 `workspace:*` 라 비교 대상 아님.
- `packageManager`(`pnpm@12.16.1+sha512…`)·`engines.node`(`>=24.15.0`) 가 같다.
- 우리만 있는 것: 제품 의존성 8개, `@types/hast`·`@types/mdast`·`jiti`·`uuid`.
- 이 저장소 `pnpm-workspace.yaml` 에 `minimumReleaseAgeExclude` 가 없다. sas-devc 의 것은 `"@isaacs/nonrecursive-glob-match@1.0.3"`, `eslint-plugin-regexp@3.3.2`, `minimatch@11.0.3`.
- 서브모듈 gitlink `c0a6e91` = sas-devc main.

### 9.2 외부 근거 [사실]

- node-semver `satisfies(version, range)`: `^`·`~`·X-range·`||`, 프리릴리스는 같은 `[major, minor, patch]` 비교자에 프리릴리스가 있을 때만 매칭(github.com/npm/node-semver README). Node 표준 API 에는 semver 범위 판정이 없다(nodejs.org/docs/latest/api 목차). 이 저장소는 `semver` 를 직접 의존하지 않는다(클론에서는 다른 패키지의 의존으로 해석됨 — 직접 의존 없이 import 하면 우연에 기댄다).
- pnpm `minimumReleaseAge`: 분 단위, 11.0 부터 기본 1440. `minimumReleaseAgeExclude`: 이름, 이름 글롭(10.17), `이름@정확버전`(10.19, `||` 로 여러 버전). 범위 문법은 문서에 없음. `minimumReleaseAgeExcludePrune` 이 락에서 더 해석되지 않는 항목을 정리. 설정 위치는 `pnpm-workspace.yaml`(또는 전역 `config.yaml`), `.npmrc` 는 인증·레지스트리만(pnpm.io/settings/dependency-resolution, pnpm.io/blog/releases/11.0, pnpm.io/settings).
- `packageManager` 와 다른 pnpm 으로 실행하면 `pmOnFail`(기본 `download`)대로 전환한다(pnpm.io/package_json, pnpm.io/settings/cli). `engines.pnpm` 의 강제 여부는 공식 문서와 유지보수자 이슈 코멘트(pnpm/pnpm#8869)가 엇갈린다.

### 9.3 설계 [의견]

| 계약                                    | 종류                                        | 단언(관계형)                                                                                                                                                                                               |
| --------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 공통 패키지 범위 만족                   | 수동 `.contract`, sas-devc 포인터를 올릴 때 | 두 매니페스트의 교집합 각각에 대해 `satisfies(우리, sas-devc)`. 패키지 이름·버전을 다시 적지 않는다. 비교 불가(`file:`/`workspace:`) 항목은 이름으로 제외하지 말고 "레지스트리 버전이 아닌 지정자" 로 제외 |
| `packageManager`·`engines.node` 동일    | 같은 수동 `.contract`                       | 두 값의 일치(값을 적지 않음)                                                                                                                                                                               |
| `minimumReleaseAgeExclude` 형식·락 존재 | 자동 guard                                  | 각 항목이 `이름@정확버전` 이고 `pnpm-lock.yaml` 의 `packages` 키에 그 `이름@버전` 이 있다. 지금은 항목 0개라 공허하게 통과 — 항목이 없을 때 통과는 정상이며, 관계 단언이라 잠금이 아니다                   |

- 수동인 이유: sas-devc 쪽 범위가 바뀌는 시점은 포인터 갱신 때뿐이고, 자동으로 두면 서브모듈 작업 트리가 없는 CI(체크아웃이 서브모듈을 받지 않음)에서 실패한다 [추론 — ci.yml 의 checkout 은 `submodules` 를 지정하지 않음]. sas-devc 는 private 저장소이고 `.gitmodules` 는 SSH URL 이라 CI 에서 받으려면 별도 자격증명이 필요하다 [거버넌스, GitHub MCP 확인]. `testSandbox`·`prePushSandbox` 도 서브모듈 작업 트리를 채우지 않는다(README).
- (h)(i) 의 kind: 수집을 폴더로 가르면(A′) kind 는 의미만 나타내므로, 실제 파일 관계를 집행한다는 뜻에서 `guard` 가 정확하다는 거버넌스 의견이 있다. `contract` 로 둘지 사용자 결정(U13).
- (j) `minimumReleaseAgeExclude` [거버넌스]: pnpm 에는 `minimumReleaseAgeExcludePrune: true`(install·add·update·remove·dedupe 때 락에 없는 항목 정리)라는 표준 수단이 있다. "락에 있음" 은 이 설정을 먼저 쓰고, frozen install·손 편집은 못 잡으므로 guard 의 관계 단언이 보완한다. "정확 버전만" 은 pnpm 이 이름·글롭도 허용하므로 프로젝트 정책이고 커스텀 guard 만 강제할 수 있다. 항목이 0건인 지금 guard 를 둘지, 첫 항목이 생길 때 둘지도 결정 대상.
- semver 판정 구현: (a) `semver` 를 devDependency 로 추가, (b) sas-devc 가 쓰는 범위 형태(`^`, `~`, 정확)만 좁게 직접 판정. 사용자 결정(U7).
- 수동 계약을 놓을 project(6.3)와 실행 스크립트(예: `test:pointer`)도 함께 정한다.

## 10. 위험과 다음 phase 로 넘길 가드 위치

### 10.1 #28 — 인덱스 기준 수집 [사실 → 추론]

- [사실, 실측] 미추적 `scripts/__tests__/caseDup.contract.test.ts`(제목 `AN1: …`)를 두고 case-ids → pass. `git add` 뒤 → violation(`ledger/missing`·`ledger/unused`).
- [사실] 추적 목록을 쓰는 곳: test-targets·filename-tokens·case-ids·restricted-messages·lint-bypass·grants(index/worktree/commit 중 선택)의 선택 단계, sas-devc 의 `listTrackedFiles` + `selectPaths`(`repositoryChecks`·`restrictedMessages`·`workspaceTestPolicy`).
- [사실] `testSandbox` 는 미추적 파일을 사본에 **복사만** 하고 인덱스에 넣지 않는다(`scripts/testSandbox.ts` `syncWorkingTree`: 스테이징 패치는 `apply --index`, 미추적은 `cpSync`). 그래서 제자리 실행과 사본 실행이 같다.
- [추론] 영향 범위: 로컬에서 `git add` 전에 `pnpm test` 가 통과해도, pre-commit(스테이징 blob)·pre-push(push 대상 커밋 또는 인덱스)·CI(커밋 트리)는 새 파일을 본다. 그래서 "로컬 통과·CI 실패" 는 `git add` 전에만 생긴다. [사실, 실측] grants 의 `snapshot: 'worktree'` 도 같다: 미추적 `scripts/lib` 파일의 미승인 억제(`[approval:missing-id]`)는 worktree·index 모두 pass, `git add` 뒤 worktree 는 violation("No matching approval ID and scope."). 즉 worktree 스냅샷은 추적 파일의 작업 트리 내용을 읽을 뿐 미추적 파일을 더하지 않는다. 미추적 파일의 억제는 lint(ESLint 규칙)가 먼저 잡는다.
- [의견] 집행 테스트의 실패·통과 메시지에 "Git 인덱스의 파일만 본다 — 새 파일은 `git add` 뒤 다시 실행" 을 남기고, README 「문서 검사」에 한 줄. 상류 이슈 #28 의 현재 상태는 이번에 확인하지 못했다(GitHub MCP 이슈 조회 도구 없음).

### 10.2 그 밖의 위험 [추론]

- 집행 테스트가 `test:coverage`(CI)와 `test`(pre-push)에 들어가 실행 시간이 늘어난다. 측정한 것: grants full 4초, restricted+bypass 4초. explicit-rules·case-ids·test-targets 는 CLI 로 각 수 초. v9fs 위 `pnpm test` 는 사본에서 돌아 영향이 작다.
- `eslint.config.ts` 를 테스트가 import 하면 설정 로드 오류가 테스트 실패로 드러난다(장점). 설정의 top-level await(`collectAliasSource`)는 Vitest 안에서 동작했다(실측).
- grants pre-commit 이 v9fs `/workspace` 에서 느릴 수 있다(7.3).

### 10.3 다음 phase 가드의 위치 [의견]

모두 `harness/enforce/__tests__/`(자동, enforce project)에 둔다. 공용 수단이 있는 것은 커스텀 테스트를 새로 만들지 않는다 [거버넌스].

| 가드                                                         | 권고 수단·위치                                                                                                                                                                        | 이유                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| knip `ignore` 키 금지·`rules` 비약화                         | `suppression-settings`(config·pathClass), `suppressionTools.guard.source-scan.test.ts`                                                                                                | sas-devc 와 같은 이름. 공용 지원 analyzer(Knip)                                                                                                                                                                                                                                                                                                                                                                                             |
| `.jscpd.json`(`failOnNewClones`·baseline 경로·ignore 범위)   | 같은 파일, `suppression-settings`                                                                                                                                                     | jscpd 지원                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `.secretlintignore` 범위·preset 유지                         | 같은 파일, `suppression-settings`(Secretlint)                                                                                                                                         | Secretlint 지원                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 벤더 제외 목록의 파일 간 일치                                | 하나의 `pathClass` 승인(`types: [knip, jscpd, secretlint …]`, `class: vendor`)으로 표현하면 대조가 곧 일치 검사 [추론]. `.prettierignore` 는 지원 analyzer 가 아니라 커스텀 관계 단언 |                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `--max-warnings=0`·knip `--no-exit-code` 금지 같은 인자 약화 | `suppression-invocations`, 같은 파일                                                                                                                                                  | sas-devc 와 같음                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `git ls-files -ci --exclude-standard` 가 빈 목록             | 커스텀 guard(예: `trackedIgnores.guard.test.ts`)                                                                                                                                      | `-c -i --exclude-standard` 는 인덱스 파일 중 제외 패턴에 맞는 것, 즉 강제 추가된 무시 대상을 나열한다(git-scm.com/docs/git-ls-files, 보조: StackOverflow 9320218·15925079). **`--exclude-standard` 는 사용자 전역 제외 파일도 읽어** 개발자 PC 마다 결과가 달라질 수 있으므로 저장소 `.gitignore`·`.git/info/exclude` 만 보도록 전역 제외를 배제한다(거버넌스 실측: `core.excludesFile=/dev/null` 로 0건). 인덱스 기준이라 #28 과 같은 성질 |

- jscpd baseline 을 `harness/enforce/jscpd.baseline.json` 에 두면 공용 스키마가 없고 `<f>.json` 문법에도 맞지 않아 8장 (a) guard 에 걸린다. 승인 파일 문법에 "도구 소유 baseline" 형식을 더할지, 다른 위치에 둘지 결정 대상(U11).

- 별도 CI 단계로 둘지: 이 phase 에서 enforce project 가 `test:coverage` 에 포함되므로 별도 단계는 중복이다 [의견].

## 11. 사용자 결정 항목

| ID  | 결정                            | 선택지 · 결과                                                                                                                                                                                                                                                                                                                                                                                                | 권고                                                        | 변경량                                                                                                                                   |
| --- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| U1  | 수집 구조                       | (A′) projects 3개 + `vitest.harness.config.ts` 삭제 + 문서 guard 를 `harness/enforce/__tests__/wikiDocuments.guard.test.ts` 로 이동 — 폴더 단일 축, sas-devc 와 같음, README 「부모 workspace 규칙」과 충돌 여부 확인 필요 / (A) 같되 문서 guard 제자리, `documentGuardTests` 를 좁혀 enforce 에 더함 — 두 축 유지 / (B) 지금 구조에 include 추가 — 최소 변경, 공용 수집 미사용 / (C) 집행 전용 설정·CI 단계 | A′(거버넌스), 부모 규칙과 충돌하면 A                        | 설정 1 수정·1 삭제, `package.json` 3스크립트, `knip.config.ts`, `testSelection.contract`·`vitestProbe`, README, (A′) guard 1개 이동·개명 |
| U2  | 공용 check 실행                 | (A) API(테스트 안) — host 공유, 빠름 / (B) CLI 자식 프로세스 — 게이트 명령과 문자 일치                                                                                                                                                                                                                                                                                                                       | A                                                           | 집행 테스트 5~7파일                                                                                                                      |
| U3  | `eslint.config.ts` named export | (A) `code`·`tests`·`commonPolicyConfig`(+ 테스트 이름 옵션) export / (B) 블록 이름 접두로 거름 — 설정 무변경, 공용 이름 규칙에 기댐                                                                                                                                                                                                                                                                          | A                                                           | `eslint.config.ts` 수 줄(사용자 적용)                                                                                                    |
| U4  | grants 게이트                   | (A) pre-commit(lint-staged 뒤) `--mode pre-commit` + 집행 테스트 full, CI 별도 단계 없음 / (B) A + CI `--mode range` — 훅 건너뜀까지 시각 검사 / (C) 집행 테스트 full 만 — 시각 창 미검사                                                                                                                                                                                                                    | A, 백스톱이 필요하면 B                                      | `.husky/pre-commit`·`gitHooks.contract`(+B: `ci.yml`·`ciPipeline.contract`)                                                              |
| U5  | grants 호출 범위                | 승인 검사와 secretlint 금지 검사를 (a) 한 호출(code 범위) / (b) 두 호출(승인은 code, 금지는 secretlint 와 같은 `**/*` — `docs/prds/.../P1.version-base/research.md` 예시 1곳 처리 필요)                                                                                                                                                                                                                      | b                                                           | 문서 1곳 또는 제외 글롭                                                                                                                  |
| U6  | 공통 인자 단일 출처             | (S1) `package.json` 스크립트 하나에서 훅·테스트가 읽음 / (S2) 따로 두고 일치 계약                                                                                                                                                                                                                                                                                                                            | S1                                                          | 스크립트 1                                                                                                                               |
| U7  | `assignedTypes`                 | (a) `eslint`·`typescript` 유지 / (b) `coverage`·`jscpd`·`knip` 추가 — 다음 phase 게이트의 인라인 우회 차단, 현재 위반 수 미측정                                                                                                                                                                                                                                                                              | b(측정 뒤)                                                  | grants 인자                                                                                                                              |
| U8  | semver 판정                     | (a) `semver` devDependency 추가(정확 버전, 새 의존성은 판별 대상) / (b) `^`·`~`·정확만 직접 판정 / (c) (h) 를 미룸                                                                                                                                                                                                                                                                                           | a, 의존성 추가가 싫으면 b                                   | `package.json`·락 / 헬퍼 1개                                                                                                             |
| U9  | 수동 계약의 자리                | (W1) 연결 계약은 지금 위치, 매니페스트 계약은 `harness-self` / (W2) 연결 계약을 enforce(자동)로 / (W3) 수동 연결 계약 전용 self 루트 + (h)(i)                                                                                                                                                                                                                                                                | W1(이번), W3 후속 후보                                      | W1 없음 / W3 폴더·project 1                                                                                                              |
| U10 | `test-targets` 의 test-utils    | (a) `--source-include` 에 포함 / (b) 제외 — `scripts/test-utils/__tests__` 3개의 소유 검사가 공허해짐                                                                                                                                                                                                                                                                                                        | a                                                           | 없음                                                                                                                                     |
| U11 | 승인 파일 문법과 jscpd baseline | (a) 계약 대상을 공용 스키마가 있는 승인 파일로 정의 / (b) 문법에 "도구 소유 baseline" 형식 추가 / (c) baseline 을 다른 위치에                                                                                                                                                                                                                                                                                | 다음 phase 와 함께 결정, 이번엔 a                           | 테스트 조건                                                                                                                              |
| U12 | 억제 메시지                     | (A) 상류 이슈 등록 + 저장소 안내 문구 / (B) 저장소 안내만                                                                                                                                                                                                                                                                                                                                                    | A                                                           | README·훅 문구                                                                                                                           |
| U13 | (h)(i) kind                     | `guard`(A′ 이면 의미상 정확) / `contract`                                                                                                                                                                                                                                                                                                                                                                    | guard                                                       | 이름                                                                                                                                     |
| U14 | (e) kind 5종                    | 두지 않음 / "등록 kind 는 1회 이상 쓰임" guard / sas-devc 식 naming probe                                                                                                                                                                                                                                                                                                                                    | 두지 않음                                                   | 0~1파일                                                                                                                                  |
| U15 | (j) release-age                 | `minimumReleaseAgeExcludePrune: true` 채택 여부, guard 를 지금(항목 0건) 둘지 첫 항목 때 둘지                                                                                                                                                                                                                                                                                                                | Prune 채택 + guard 지금(관계 단언이라 비용 작음)            | `pnpm-workspace.yaml` 1줄, 테스트 1                                                                                                      |
| U16 | 확장 check                      | lint-bypass·`source-scan check` 를 이번에 들일지                                                                                                                                                                                                                                                                                                                                                             | lint-bypass 는 들임(클론 pass), source-scan 은 위반 측정 뒤 | 집행 테스트 안                                                                                                                           |

## 12. 출처

### 공용 하네스(설치본 = sas-devc c0a6e91)

- `harness/common-ts/package.json`(exports `/vitest`, `/core`, `/core/pure`, `/cli`, `/restricted-messages.json`, 스키마)
- `harness/common-ts/docs/repository-checks.md`, `docs/configuration.md`(「Test selection」), `docs/explicit-rules.md`
- `harness/common-ts/docs/checks/suppression-grants.md`, `suppression-grants-cli.md`, `suppression-tools.md`, `restricted-messages.md`
- `harness/common-ts/docs/rules/no-unapproved-suppressions.md`, `dist/eslint/rules/no-unapproved-suppressions.js`, `dist/core/pure/testGlobs.js`, `dist/schemas/filename-tokens.json`, `dist/schemas/restricted-messages.json`

### sas-devc 소비 예시(서브모듈 c0a6e91, GitHub `dkfqkeorkfl/sas-devc` main)

- `vitest.config.ts`, `vitest.config.strict.ts`, `vitest.config.strict-harness.ts`, `package.json`, `pnpm-workspace.yaml`, `.husky/pre-commit`, `.husky/pre-push`, `eslint.config.mjs`(named export)
- `src/harness/__tests__/repositoryChecks.guard.source-scan.test.ts`, `explicitRules.guard.source-scan.test.ts`, `restrictedMessages.guard.source-scan.test.ts`, `suppression.guard.source-scan.test.ts`, `suppressionTools.guard.source-scan.test.ts`, `naming.guard.source-scan.test.ts`, `vitest.guard.source-scan.test.ts`
- `src/harness/test-utils/vitestFixture.ts`, `workspaceTestPolicy.ts`

### 외부 공식 문서

- Vitest: https://vitest.dev/guide/projects , https://vitest.dev/guide/migration , https://v4.vitest.dev/guide/migration , https://vitest.dev/guide/cli , https://vitest.dev/config/coverage , https://github.com/vitest-dev/vitest (태그 v5.0.5: `docs/guide/projects.md`, `docs/config/sequence.md`, `docs/config/fileparallelism.md`, `docs/config/passwithnotests.md`, `docs/config/coverage.md`, `packages/vitest/src/node/projects/resolveProjects.ts`)
- pnpm: https://pnpm.io/settings/dependency-resolution , https://pnpm.io/settings , https://pnpm.io/settings/cli , https://pnpm.io/package_json , https://pnpm.io/10.x/settings , https://pnpm.io/blog/releases/11.0 , https://pnpm.io/blog/releases/12.0 , https://github.com/pnpm/pnpm/issues/8869
- semver: https://github.com/npm/node-semver , https://nodejs.org/docs/latest/api/
- Git: https://git-scm.com/docs/git-ls-files (보조: https://stackoverflow.com/questions/9320218 , https://stackoverflow.com/questions/15925079)
- lint-staged: https://github.com/lint-staged/lint-staged (README, 저장소 전체 도구는 훅에 직접)
- `harness/common-ts/docs/checks/source-scan.md`, `dist/cli/*.d.ts`·`dist/core/collect/explicitRules.d.ts` 의 `@sourceScan` 태그, `knip.config.ts`

### 저장소(현재 코드)

- `vitest.config.ts`, `vitest.harness.config.ts`, `package.json`, `pnpm-workspace.yaml`, `.husky/pre-commit`, `.husky/pre-push`, `.github/workflows/ci.yml`, `.secretlintignore`, `eslint.config.ts`, `eslint.untyped.config.ts`, `scripts/testSandbox.ts`
- `harness/enforce/*.json`, `harness/test-utils/vitestProbe.ts`, `harness/wiki-documents/__tests__/testSelection.contract.test.ts`·`gitHooks.contract.test.ts`·`ciPipeline.contract.test.ts`
- `.claude/skills/sas-tdd-implement/references/lock-tests.md`

### 막힌 일

- Bash 명령 문자열의 `'**/*.ts'`·`'**/*.test.ts'` 글롭과 `.*/` 정규식이 보호 훅에서 `/workspace` 기준으로 펼쳐져 `harness/common-scripts`·`.secret` 보호에 걸렸다. 우회하지 않고 검사 범위를 보호 경로가 없는 폴더로 좁혀 돌렸다(결과 해석에 영향 없음: 좁힌 범위가 ESLint `code` 와 같다).
- `harness/common-hooks` 를 포함한 Bash 명령은 보호 훅이 차단해 그 폴더를 보지 않았다.
- `secretlint` 억제 표지 문자열 검색, PRD 폴더 문자열 검색은 자동 모드 분류기가 거부했다. 금지 검사 위치는 공용 CLI 결과로만 확인했다.
- Context7 은 월 할당량 초과로 쓰지 못해 Exa·GitHub MCP·공식 사이트로 대신했다(외부 리서치 위임 보고).
