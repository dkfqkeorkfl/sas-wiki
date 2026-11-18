# Plan: Phase 6 게이트 승격

## Summary

knip·jscpd 를 측정용에서 게이트로 올린다. knip 은 지금의 미사용 export 62개를 정리해 모든 유형을 error 로, jscpd 는 소유 경로로 범위를 좁히고 정리할 중복을 정리한 뒤 사용자가 만든 baseline 으로 새 중복만 막는다. `lint:strict`(`import-x/no-cycle`)를 들이고, pre-push·CI 순서를 sas-devc·sas-memo 모범답안에 맞춘다. 설정·인자 약화와 강제 추가된 무시 대상 추적을 `harness/enforce/__tests__` 의 자동 집행 테스트로 막는다.

## User Story

As a sas-wiki 유지보수자(사람·에이전트), I want 미사용 코드·새 중복·순환 import·검사 설정 약화가 push·CI 에서 기계적으로 막히기를, so that 품질 게이트가 측정에 그치지 않고 조용히 약화되지 않는다.

## Problem → Solution

knip·jscpd 는 측정만 하고(훅·CI 미연결), pre-push 는 coverage 없이 `test` 만, CI 에는 dead code·중복 단계가 없다. 게이트 인자·설정의 약화는 수동 `test:harness` 의 잠금 단언으로만 걸린다 → knip·jscpd·`lint:strict` 가 pre-push·CI 게이트가 되고, 약화 가드가 `test`·`test:coverage` 안에서 자동으로 돈다.

## Metadata

- **Complexity**: XL(작업 10개, 사용자 적용 지점 3개: baseline 생성, `--update-baseline` 차단 규칙, `eslint.config.ts`)
- **Source PRD**: `docs/prds/common-harness-adoption/prd.md`
- **PRD Phase**: Phase 6 게이트 승격
- **Estimated Files**: 약 35(knip 정리 21파일, CLI 진입 3 + 도우미, 중복 정리 3~5, 설정 5, 훅·CI 2, 집행 테스트 3, 계약 테스트 3, 승인 파일 2, README, docs/memory)

---

## UX Design

### Before

```
pre-push : typecheck → lint → format:check → test
CI       : install → secretlint → format → lint → typecheck → test:coverage → build → 산출물
knip·jscpd: 측정용 스크립트(knip 은 0 이 아닌 종료, jscpd 는 실패하지 않음)
약화 가드 : gitHooks.contract 의 changeDetector(수동 test:harness)
```

### After

```
pre-push : typecheck → lint:strict → format:check → knip → jscpd → secretlint → test:coverage
CI       : install → secretlint → format → lint:strict → knip → jscpd → typecheck → test:coverage → build → 산출물
jscpd    : .jscpd.json baseline(harness/enforce/jscpd.baseline.json, 사용자만 갱신), failOnNewClones 0
약화 가드 : harness/enforce/__tests__ 의 suppressionSettings·suppressionTools·trackedIgnores guard(자동)
```

### Interaction Changes

| Touchpoint        | Before                   | After                                  | Notes                                                    |
| ----------------- | ------------------------ | -------------------------------------- | -------------------------------------------------------- |
| `git push`        | 4 게이트, coverage 없음  | 7 게이트, coverage 하한 포함           | v9fs 면 기존대로 prePushSandbox 의 Linux 클론            |
| CI                | dead code·중복 단계 없음 | knip·jscpd 단계, Lint 는 `lint:strict` | 우리 고유 단계(산출물 검증, SHA 고정) 유지               |
| 새 중복을 만들 때 | 통과                     | jscpd 실패                             | 의도된 중복은 사용자가 baseline 갱신(사유는 커밋 메시지) |
| 미사용 export     | knip 측정에만 보임       | push·CI 실패                           | 예외는 knip 태그 + `inline.grants.json` 승인             |
| 설정·인자 약화    | 수동 잠금 테스트         | 자동 집행 테스트                       | 승인 형식 `settings.grants.json`                         |

---

## Mandatory Reading

| Priority | File                                                                                                                       | Lines   | Why                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------- |
| P0       | `docs/prds/common-harness-adoption/P6.gate-promotion/research.md`                                                          | 2~10장  | 측정값, 항목별 처리, 공용 API 범위, 결함, 잠금 경계 |
| P0       | `knip.config.ts`, `.jscpd.json`, `package.json`(scripts), `.husky/pre-push`, `.github/workflows/ci.yml`                    | 전체    | 바꿀 게이트                                         |
| P0       | `harness/wiki-documents/__tests__/{gitHooks,ciPipeline}.contract.test.ts`                                                  | 전체    | 순서·인자 잠금 단언(관계 단언으로 바꿀 대상)        |
| P0       | `harness/enforce/__tests__/suppression.guard.source-scan.test.ts`, `harness/test-utils/repositoryPolicy.ts`                | 전체    | 집행 테스트 형태·지원 코드                          |
| P1       | `harness/common-ts/docs/checks/{suppression-settings,suppression-tools}*.md`, `dist/core/pure/suppressionInvocations.d.ts` | 해당 절 | 공용 API                                            |
| P1       | sas-devc `src/harness/__tests__/suppressionTools.guard.source-scan.test.ts`, sas-devc `.husky/pre-push`, `knip.config.*`   | 전체    | 같은 책임의 소비 예시                               |
| P2       | `scripts/{wiki,feeds,summary,checkDocIds}.ts` 진입부, `scripts/lib/cliEnv.ts`                                              | 끝부분  | CLI 진입 중복(D4)                                   |

## External Documentation

| Topic             | Source                                                                             | Key Takeaway                                                                           |
| ----------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| jscpd baseline    | https://github.com/kucherenko/jscpd (README·CHANGELOG 5.x)                         | `baseline`·`failOnNewClones` 설정, `--update-baseline` CLI 전용, 지문은 조각 내용 해시 |
| knip rules·tags   | https://knip.dev/reference/configuration, /reference/jsdoc-tsdoc-tags              | `rules` 심각도, `treatTagHintsAsErrors`                                                |
| import-x no-cycle | https://github.com/un-ts/eslint-plugin-import-x/blob/master/docs/rules/no-cycle.md | `ignoreExternal`, 비용                                                                 |
| git ls-files      | https://git-scm.com/docs/git-ls-files                                              | `--cached --ignored --exclude-per-directory=.gitignore` 로 전역 제외 없이 판정         |

---

## Patterns to Mirror

### ENFORCE_TEST

// SOURCE: `harness/enforce/__tests__/suppression.guard.source-scan.test.ts`, `harness/test-utils/repositoryPolicy.ts`

공용 API 결과를 `expect(result.status, messageOf(result)).toBe('pass')` 로 단언하고, 고의 위반은 임시 저장소·합성 입력으로 붉어짐을 보인다. 지원 코드는 `#harness/test-utils/repositoryPolicy`.

### SCRIPT_SINGLE_SOURCE

// SOURCE: `package.json` `suppression:grants`, `suppression.guard` 의 shellWords/parseArgs

게이트 인자는 `package.json` 스크립트 한 곳에 두고 훅·CI 는 `pnpm run <이름>` 만 부른다. 테스트는 스크립트 문자열을 읽어 같은 인자를 쓴다.

### CONTRACT_NOT_LOCK

// SOURCE: `.claude/skills/sas-tdd-implement/references/lock-tests.md`

순서·값을 그대로 `toEqual` 하지 않는다. "필수 게이트가 각각 한 번", "X 가 실패하면 X 에서 멈춤", "secretlint 가 설치 직후" 같은 관계로 쓴다. 남겨야 하는 값 비교는 `changeDetectorTest({ reason })`, 상류 수정 대기 보강은 `temporary(condition)` 표지.

### CLI_ENTRY

// SOURCE: `scripts/wiki.ts:34-77`, `scripts/feeds.ts:287-297`, `scripts/checkDocIds.ts:259-338`

`main` → `runCli`(parseArgs, 호출 오류 exit 2) → 직접 실행 가드(`import.meta.url === pathToFileURL(process.argv[1]).href`) + 최상위 catch exit 1. README 「CLI」 의 종료 코드 계약(0·1·2)을 지킨다.

### HOOK_SCRIPT

// SOURCE: `.husky/pre-push`

`set -e` 예외를 피하려고 `{ a && b && … } || { echo '[wiki] pre-push: …' >&2; exit 1; }` 한 체인. v9fs 분기는 그대로.

---

## Files to Change

| File                                                                                               | Action              | Justification                                                                                                          |
| -------------------------------------------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `scripts/**`·`harness/**` 의 미사용 export 21파일                                                  | UPDATE              | 같은 파일에서만 쓰는 export 55개 `export` 제거, 미사용 7개(test-utils) 삭제                                            |
| `scripts/lib/cliEnv.ts`(또는 새 `scripts/lib/cliEntry.ts`) + `scripts/{wiki,feeds,checkDocIds}.ts` | UPDATE/CREATE       | CLI 진입 중복 3건(#6~#8)을 공용 도우미로(D4 사용자 결정)                                                               |
| `scripts/lib/git.ts`, `scripts/test-utils/{payloadBuilders,vaultFacts}.ts`                         | UPDATE              | 제품↔test-utils 중복 2건(#10·#11). #11 이 독립 오라클이면 유지하고 baseline                                            |
| `scripts/lib/{generator,gitWalk}.ts`, `scripts/test-utils/driftedVault.ts`                         | UPDATE(판단)        | 같은 파일 내부 중복 3건, 정리 또는 baseline                                                                            |
| `.jscpd.json`                                                                                      | UPDATE              | `path: ["scripts","harness"]`, `pattern: "**/*.{ts,mjs}"`(D3 ②), `baseline`, `failOnNewClones: 0`, `failOnEmpty: true` |
| `harness/enforce/jscpd.baseline.json`                                                              | CREATE(사용자)      | 사용자가 `--update-baseline` 으로 생성                                                                                 |
| `knip.config.ts`                                                                                   | UPDATE              | `treatTagHintsAsErrors: true`                                                                                          |
| `eslint.config.ts`                                                                                 | UPDATE(사용자 적용) | `'import-x/no-cycle': ['off', { ignoreExternal: true }]`                                                               |
| `harness/enforce/rule-decisions.json`                                                              | UPDATE              | no-cycle off+옵션 결정 기록                                                                                            |
| `package.json`                                                                                     | UPDATE              | `lint:strict`                                                                                                          |
| `.husky/pre-push`                                                                                  | UPDATE              | 7 게이트 순서                                                                                                          |
| `.github/workflows/ci.yml`                                                                         | UPDATE              | Lint(`lint:strict`) 뒤 knip·jscpd 단계                                                                                 |
| `harness/enforce/settings.grants.json`                                                             | CREATE              | 설정 약화 승인(config·pathClass, 기존은 `baseline: { commit }`)                                                        |
| `harness/enforce/__tests__/suppressionSettings.guard.source-scan.test.ts`                          | CREATE              | 공용 checkSuppressionSettings + 카나리·관계 단언                                                                       |
| `harness/enforce/__tests__/suppressionTools.guard.source-scan.test.ts`                             | CREATE              | 공용 suppression-invocations + 결함 보강                                                                               |
| `harness/enforce/__tests__/trackedIgnores.guard.test.ts`                                           | CREATE              | 강제 추가된 무시 대상 0                                                                                                |
| `scripts/__tests__/prePushHook.integration.test.ts`                                                | UPDATE              | 가짜 pnpm 허용 목록·`GATES` 를 7 게이트로                                                                              |
| `.claude/settings.json`                                                                            | UPDATE(사용자 적용) | `Bash(*--update-baseline*)` deny 규칙(PRD Phase 6 Scope, 사용자 설정)                                                  |
| `harness/wiki-documents/__tests__/{gitHooks,ciPipeline}.contract.test.ts`                          | UPDATE              | 순서 잠금 → 관계 단언, 게이트 정의 changeDetector 제거(인자 가드로 이관)                                               |
| `README.md`                                                                                        | UPDATE              | 게이트 표·"측정용" 문구·baseline 갱신 절차·lint:strict                                                                 |
| `docs/memory/*`                                                                                    | CREATE              | #65 해결 뒤 prePushSandbox 를 `copy run` 으로 통일하는 후속(D8)                                                        |

## NOT Building

- pre-commit 억제 검사의 속도 개선·상류 성능 제안 — 사용자 결정(2026-11-18): 느려도 감안, `copy run` 서브모듈 문제(#65)를 먼저 해결.
- 테스트 순서 섞기(sas-devc `test:strict` 의 shuffle) — 사용자는 `test:coverage` 교체를 택했다(D1).
- baseline 갱신 사유의 기계 강제(커밋 트레일러 등) — 리뷰·커밋 메시지만(D5, 기존 결정).
- knip `cycles`·`ignoreExportsUsedInFile`·태그 일괄 적용 — 순환은 ESLint 하나, 예외는 태그+승인으로만.
- jscpd `threshold`·`exitCode` — baseline 하나로.
- `.git/info/exclude` 판정 — 클론마다 다르다.
- 연결 계약(`gitHooks`·`ciPipeline`)의 `harness/enforce` 이동 — Phase 5 W1 유지(수동). 인자 약화는 자동 guard 가 맡는다.
- 상류 이슈 등록 — Phase 7(research.md 12장 후보, 사용자 승인 뒤).
- ignore 줄별 사유 주석 규칙 — 사유는 `settings.grants.json` 의 grant `reason` 에 모은다(research 7.4).
- diff-cover·Patch coverage·`pnpm audit`(#2 때문에 비차단만 가능) — 범위 밖 후보로 남긴다(U11).
- sas-devc pre-push 의 `lint:harness:docs` — 공용 패키지를 빌드하는 저장소의 단계라 이 저장소에는 대상이 없다.
- `harness/` 보호 복구와 차단 확인 — Phase 7 (3). 이 phase 동안은 사용자가 푼 상태를 유지하고 `protectedPaths.json` 미커밋 변경을 스테이징하지 않는다.

---

## Step-by-Step Tasks

### Task 0: 기준선

- **ACTION**: HEAD 클론에서 `vitest list` 건수, test·test:harness·coverage, knip(항목·유형별), jscpd(13건 목록), 게이트 단계별 시간, build 산출물 정규화 해시를 기록.
- **VALIDATE**: 「구현 결과」 기록.

### Task 1: knip 정리 (`refactor(P6)`, RED 없음 — 기존 테스트가 동작 보존 증거)

- **IMPLEMENT**: research.md 2.1 의 목록대로 같은 파일 안에서만 쓰는 export 30·타입 25 의 `export` 제거, 완전 미사용 7개 삭제. 테스트가 import 하던 것이 있으면 사용처 기준으로 판단(삭제가 아니라 유지면 근거 기록).
- **GOTCHA**: `filename-export-match` 등 공용 규칙이 export 를 요구하는 파일이 있는지 lint 로 확인. 외부 계약은 CLI 뿐(README)이라 함수 export 축소는 계약 불변.
- **VALIDATE**: `pnpm exec knip` exit 0, typecheck·lint·관련 테스트, `vitest list` 건수 동일.

### Task 2: jscpd 범위·중복 정리 (RED → GREEN)

- **IMPLEMENT**:
  1. `.jscpd.json` 을 `path: ["scripts","harness"]`, `pattern: "**/*.{ts,mjs}"` 로(벤더 5건 제외, 8건 남음 확인). 테스트(`__tests__`·`*.test.ts`)·`*.d.ts`·공용 하네스 제외는 유지하고 test-utils 는 범위에 둔다. `minTokens`·`minLines` 는 기본값(올리면 config 승인 필요).
  2. CLI 진입 공용 도우미(D4): `main`/직접 실행 가드/최상위 catch(exit 1)/호출 오류(exit 2) 공통부를 `scripts/lib` 의 도우미로. 먼저 도우미의 기능 테스트(RED: 직접 실행 판정, 오류 → exit 1 출력, 정상 → 결과)와 기존 CLI 계약 테스트(`scripts/__tests__/cli*`)가 그대로 통과하는지. README 「CLI」 의 종료 코드 계약 불변.
  3. 제품↔test-utils 2건(#10·#11): test-utils 가 제품 함수를 재사용하도록. #11 이 독립 오라클(정답을 따로 계산)이면 유지하고 baseline 에 둔다 — 판단 근거 기록.
  4. 같은 파일 내부 3건(#9·#12·#13): 정리가 단순하면 정리, 아니면 baseline.
- **VALIDATE**: jscpd 남은 건수 = baseline 에 둘 건수, 관련 테스트, CLI 계약 테스트, build 산출물 동일.

### Task 3: jscpd baseline 과 게이트 설정 (사용자 실행 지점)

- **ACTION**: (1) 사용자가 `.claude/settings.json` 의 `permissions.deny` 에 `Bash(*--update-baseline*)` 를 더한다 — 보호 파일이라 `blocked-edit-fallback` 변경안을 사용자가 `!mv` 로 적용한다(지금은 이 규칙이 없다, 2026-11-18 확인). 규칙이 생기기 전에도 에이전트는 이 플래그를 실행하지 않는다(baseline 갱신은 사용자만, 사용자 결정). (2) 사용자가 `/workspace` 에서 `pnpm exec jscpd --config .jscpd.json --update-baseline` 을 실행하고, added 수가 Task 2 뒤 남은 건수와 같은지 확인.
- **IMPLEMENT**: `.jscpd.json` 에 `"baseline": "harness/enforce/jscpd.baseline.json"`, `"failOnNewClones": 0`, `"failOnEmpty": true`. 설정과 baseline 파일을 같은 커밋에(설정만 먼저 들어가면 not found 로 실패). 커밋 메시지에 baseline 사유.
- **GOTCHA**: 승인 파일 계약 guard 는 baseline 을 "대상 아님"으로 이미 단언한다(유효 JSON 이어야 파싱 통과). `.gitattributes` eol=lf 라 어디서 만들어도 같다.
- **VALIDATE**: `pnpm run jscpd` exit 0, 임시로 중복 하나를 넣은 클론에서 exit 1.

### Task 4: lint:strict (사용자 적용 지점)

- **IMPLEMENT**: `eslint.config.ts` 에 `'import-x/no-cycle': ['off', { ignoreExternal: true }]`(클론 검증 초안 `!mv`), `rule-decisions.json` 에 off 결정 기록(설정 원문과 같은 형태), `package.json` `"lint:strict": "eslint . --max-warnings=0 --rule import-x/no-cycle:error"`.
- **VALIDATE**: `lint:strict` 0건, 임시 순환 probe 검출, rule-decisions·lint-bypass 집행 테스트 통과(`--rule` 이 우회로 잡히지 않는지 확인).

### Task 5: 게이트 연결 (RED → GREEN)

- **RED**: `gitHooks.contract`·`ciPipeline.contract` 를 관계 단언으로 바꾸고 새 게이트를 요구: pre-push 는 필수 게이트(typecheck·lint:strict·format:check·knip·jscpd·secretlint·test:coverage)가 각각 한 번, 실패하면 그 게이트에서 멈춤; CI 는 secretlint 가 설치 직후, 정적 검사 전부가 test:coverage 앞, knip·jscpd 단계 존재, build 가 테스트 뒤, `if:`·`continue-on-error` 없음. 순서 자체를 고정해야 하는 단언만 changeDetector 표시.
- **GREEN**: `.husky/pre-push` 체인, `ci.yml` 단계(`Dead code (knip)`·`Duplicate code (jscpd)`, Lint 는 `lint:strict`), `knip.config.ts` `treatTagHintsAsErrors: true`. `scripts/__tests__/prePushHook.integration.test.ts` 의 가짜 pnpm 허용 목록과 `GATES`(research 4.3, 허용 목록 밖 게이트는 가짜 pnpm 이 exit 2)를 7 게이트에 맞춘다.
- **GOTCHA**: `ci.yml` 의 action SHA 고정 유지. prePushSandbox 는 훅을 그대로 돌리므로 고치지 않는다(클론에서 knip·jscpd 실행 확인). `test:coverage` 는 coverage 보고서를 쓰므로 v9fs 에서는 클론 안에서만 돈다.
- **VALIDATE**: 두 계약 테스트, 클론에서 실제 pre-push 체인 실행 시간 기록.

### Task 6: 인자 약화 가드 (RED → GREEN)

- **IMPLEMENT**: `harness/enforce/__tests__/suppressionTools.guard.source-scan.test.ts` — 공용 `collectSuppressionInvocations`/`checkSuppressionInvocations` 로 게이트 스크립트(typecheck·lint·lint:fix·lint:strict·lint:staged·lint:staged:check·secretlint·secretlint:staged·knip·jscpd)의 `requiredArgv`(research 8.2 표)와 knip `--no-exit-code`·`|| true` 삼킴 금지. 훅·CI 는 공용 수집기가 0건으로 통과시키므로 `pnpm run <스크립트>` 줄을 뽑아 package-script 호출자로 넘기고, 게이트 스크립트마다 수집 호출 ≥1 을 단언. 결함 보강(`tsc --noEmit` 뒤 값 금지, secretlint 설정 덮어쓰기 플래그 금지, jscpd `--config .jscpd.json` 외 인자·`--update-baseline` 금지, knip 설정 외 인자 금지(`--max-issues`·`--include` 등 — 공용 `requiredArgv` 는 추가 인자를 막지 못한다), ESLint `lint`·`lint:staged:check` 의 비수정 모드와 `--config` 추가·자체 대상 인자 금지, prettier `format:check`·`format:staged` 의 `--write`/`--check` 와 대상 최소 기준)은 `temporary(condition: 상류 수정)` 와 사유. 이관 뒤 `gitHooks.contract` 의 게이트 정의 changeDetector 를 지운다.
- **VALIDATE**: 각 금지·약화를 넣은 합성 입력이 붉어짐, 실제 저장소 pass.

### Task 7: 설정 약화 가드 (RED → GREEN)

- **IMPLEMENT**: `harness/enforce/settings.grants.json`(공용 `grants.schema.json`, 기존 승인은 `baseline: { commit }`): config — knip `ignoreDependencies` 의 secretlint preset 1건; pathClass — submodule(`sas-devc`, 모든 도구 제외), installed(`harness/common-*`·`.claude`·`.codex`·`.devcontainer`, 품질 도구만 제외·secretlint 는 검사). `suppressionSettings.guard.source-scan.test.ts`: 공용 `checkSuppressionSettings`(knip.config.ts 는 import 값, `.jscpd.json`·`.secretlintrc.json` 은 파싱 값, `completeKinds: ['config','pathClass']`), 공용이 못 하는 부분은 research 7.4 표의 카나리·관계 단언(knip 카나리, jscpd 카나리, secretlint preset 카나리 — 합성 토큰은 런타임 조립, prettier `getFileInfo().ignored`·tsconfig 범위 관계, 풀린 baseline 경로가 승인 파일 폴더 `harness/enforce/` 아래 — 보호 훅 설정 파일을 읽지 않는다. 그 설정은 사용자가 phase 동안 바꿔 둘 수 있다).
- **GOTCHA**: `nativeIgnored` 를 glob 으로 다시 계산하지 말고 카나리 결과로 정한다. 값·부재를 그대로 비교하는 단언은 잠금(lock-tests.md). 승인 파일 계약 guard 가 `settings.grants.json` 을 `grants.schema.json` 짝으로 인식하는지.
- **VALIDATE**: 각 약화(knip rules 하향·ignore, jscpd baseline 제거·failOnNewClones 완화, 벤더 경로를 승인 없이 제외, secretlint preset 제거)를 넣은 임시 사본이 붉어짐, 실제 저장소 pass.

### Task 8: 강제 추가된 무시 대상 guard (RED → GREEN)

- **IMPLEMENT**: `harness/enforce/__tests__/trackedIgnores.guard.test.ts` — `git ls-files -z --cached --ignored --exclude-per-directory=.gitignore` 출력이 빈지. 임시 저장소에서 `git add -f` 한 무시 대상은 잡히고, 임시 XDG 전역 ignore 에만 걸리는 파일은 잡히지 않음.
- **GOTCHA**: 추적할 파일은 `.gitignore` 의 `!` 부정 패턴으로 연다(`!harness/common-ts/dist/` 선례). 이름·kind 는 source-scan 판정과 맞춘다.

### Task 9: README·docs/memory

- README: 게이트 표(pre-push 7단계·CI), "knip·jscpd 는 측정용" 문구 삭제, jscpd baseline 갱신 절차(사용자만, 사유는 커밋 메시지, 클론을 없앤 뒤 줄이기, baseline 의 중복 조각을 고치면 새 중복으로 잡힌다, 스캔 설정·jscpd 판이 바뀌면 baseline 을 다시 만들어야 할 수 있다), `lint:strict`, 새 guard 목록.
- docs/memory(D8): #65 해결 뒤 `prePushSandbox.ts` 를 `copy run` 으로 통일하는 후속(`sas-memory-manager`).

### Task 10: PRD 반영

- PRD 본문의 낡은 표기도 고친다: Technical Approach 의 "knip 은 이슈 유형별 warn 래칫", User Flow 의 pre-push 목록, Phase 6 Scope 의 `lint`·`test` 표기.
- Decisions Log: D1~D8·knip·jscpd·lint:strict·가드 분담. Open Questions 의 `lint:strict` 결정 체크. Phase 7 Scope 에 research 12장 상류 후보(인자 해석 결함·common-ts 미인식·빈 결과·훅/YAML 0건·settings 지원 범위·`dup:report` 비게이트·`completeKinds` 문서·설치 파일 표지).

---

## Testing Strategy

| Test            | Input                                                            | Expected                              | Edge                                       |
| --------------- | ---------------------------------------------------------------- | ------------------------------------- | ------------------------------------------ |
| knip 게이트     | 현재 저장소 / 미사용 export 추가                                 | exit 0 / exit 1                       | Yes                                        |
| jscpd 게이트    | baseline 과 같은 저장소 / 새 중복                                | exit 0 / exit 1                       | Yes                                        |
| lint:strict     | 현재 / 순환 probe                                                | 0 / 검출                              | Yes                                        |
| pre-push 동작   | 가짜 PATH                                                        | 7 게이트 각 1회, 실패 게이트에서 멈춤 | Yes                                        |
| CI 계약         | ci.yml                                                           | 관계 단언                             | No                                         |
| 인자 가드       | `--max-warnings` 제거·`                                          |                                       | true`·`--no-exit-code`·`--update-baseline` | 붉어짐 | Yes |
| 설정 가드       | knip rules 하향·jscpd baseline 제거·벤더 미승인 제외·preset 제거 | 붉어짐                                | Yes                                        |
| tracked ignores | `git add -f` 무시 대상 / 전역 ignore 만                          | 잡힘 / 안 잡힘                        | Yes                                        |
| CLI 도우미      | 정상·런타임 오류·호출 오류                                       | exit 0·1·2                            | Yes                                        |

---

## Validation Commands

```bash
# Linux 클론
pnpm run typecheck && pnpm run lint:strict && pnpm run format:check
pnpm run knip && pnpm run jscpd && pnpm run secretlint
pnpm run test:coverage && pnpm run test:harness && pnpm run build && pnpm run build-dev
```

EXPECT: 모두 exit 0, coverage 하한, 산출물 불변, 수집 테스트 이름 집합(새 테스트 제외) 동일.

### Manual Validation

- [ ] `eslint.config.ts` 사용자 적용본이 클론 검증본과 같다
- [ ] 사용자가 만든 baseline 의 added 수 = 남기기로 한 건수
- [ ] `/workspace`(v9fs) 실제 push 의 prePushSandbox 게이트 통과(push 는 하지 않으므로 클론 시뮬레이션으로 대신 — 미검증 표시)
- [ ] `protectedPaths.json` 미커밋 변경을 스테이징하지 않음

---

## Acceptance Criteria

- [ ] knip·jscpd·lint:strict 가 pre-push·CI 게이트이고 현재 저장소에서 통과
- [ ] 새 중복·미사용 export·순환이 각각 게이트를 실패시킨다
- [ ] 인자·설정 약화와 강제 추가 무시 대상이 자동 집행 테스트에서 막힌다
- [ ] 테스트 건수(기존) 유지, coverage 하한, 산출물 불변

## Completion Checklist

- [ ] 잠금 단언 대신 관계 단언, 남긴 값 비교는 changeDetector·temporary 표시
- [ ] 게이트 인자는 package.json 한 곳
- [ ] README·docs/memory 갱신

## Risks

| Risk                                          | Likelihood | Impact | Mitigation                                       |
| --------------------------------------------- | ---------- | ------ | ------------------------------------------------ |
| baseline 을 사용자만 만들 수 있어 진행이 멈춤 | M          | M      | Task 3 을 사용자 적용 지점으로 묶어 한 번에 요청 |
| export 제거가 테스트 import 를 깨뜨림         | M          | L      | typecheck·관련 테스트, 유지 시 근거 기록         |
| pre-push 가 길어짐(coverage + knip·jscpd)     | H          | L      | 클론 시간 기록, v9fs 는 이미 클론                |
| 공용 settings·invocations 결함                | M          | M      | 카나리·temporary 보강, Phase 7 상류 후보         |
| CLI 도우미가 종료 코드 계약을 바꿈            | L          | H      | 기존 CLI 계약 테스트 + 도우미 기능 테스트        |

## Notes

- 사용자 결정(2026-11-18):
  - **D1** pre-push 테스트 단계는 `test:coverage`(순서 섞기 없음).
  - **D2** pre-commit 억제 검사 비용(v9fs 약 48초)은 감안하고 유지. 상류 성능 제안 없이 `copy run` 서브모듈 문제(#65) 해결을 먼저 한다.
  - **D4** CLI 진입 중복 3건은 이번에 공용 도우미로 모은다.
  - **D8** #65 해결 뒤 prePushSandbox 를 `copy run` 으로 통일하는 후속은 docs/memory 에 기록.
- 리서치 권고 그대로 적용(되돌리기 쉬움, 사용자에게 알림): D3 jscpd 범위 ② 소유 경로 양(+) 지정, D5 baseline 갱신 사유는 리뷰·커밋 메시지만, D6 벤더 제외 정본은 `harness/enforce/settings.grants.json` 의 pathClass, D7 `lint:strict` 도입(0건, 약 +15%) 과 `eslint.config.ts` 사용자 적용, knip 정리 뒤 전 유형 error·`treatTagHintsAsErrors: true`, `failOnEmpty: true`, 계약 테스트 관계 단언화, tracked-ignores guard.
- research.md 요약:
  - knip 은 unused exports 37(7파일)·types 25(14파일). 같은 파일 안에서만 쓰는 55개와 완전 미사용 7개(test-utils). 정리 뒤 0이라 warn 단계·건수 가드 불필요. sas-devc 는 `treatTagHintsAsErrors: true`.
  - jscpd 13건 중 5건은 `.claude/skills` ↔ `sas-devc/.claude/skills` 벤더 사본(패턴이 루트에 고정되지 않음). 소유 범위 8건(0.77%): CLI 진입 3·제품↔test-utils 2·같은 파일 3. jscpd 5.x baseline 은 `baseline`·`failOnNewClones` 설정 + CLI 전용 `--update-baseline`, 지문은 내용 해시. 모의 baseline 실측: 전부 있으면 0, 하나 빠지면 1(`found 1 new clones`), 파일 없으면 1. sas-devc 의 `dup:report` 는 게이트가 아니다(이 저장소가 첫 baseline 게이트).
  - `import-x/no-cycle` 0건, lint 36.7→42.3초(+15%), 순환 probe 검출. sas-devc 형태: `--rule import-x/no-cycle:error` + 설정 off 등록, rule-decisions 기록 필요.
  - sas-devc pre-push 실물: typecheck → lint:strict → format:check → knip → dup:report → secretlint → … → test:strict. sas-memo CI: secretlint → format → lint:strict → knip → jscpd → typecheck → test:coverage. pre-push(typecheck 먼저)·CI(나중) 차이는 계층별 모범답안.
  - 공용 suppression-settings 는 knip `/ignore*`·jscpd `/ignore`·`/min*`·secretlint ignore·allows 만 판정하고 knip `rules` 하향·ignore 키 존재·jscpd baseline/failOnNewClones·벤더 목록 일치·preset 유지는 못 한다. knip TS·jscpd·secretlint·prettier 수집기가 없어 소비자가 값을 공급한다 → 카나리·관계 단언으로 보완.
  - 공용 suppression-invocations 는 eslint·stylelint·secretlint·vitest·stryker·jscpd·knip·tsc 만 인식, 확장자 없는 훅·CI YAML 은 0건 통과, `tsc --noEmit false` 통과, secretlint 13 설정 플래그 미인식, 빈 입력 통과, `common-ts` 미인식 → 훅·CI 의 `pnpm run` 줄을 뽑아 넘기고 보강 단언.
  - 게이트 순서·인자 단언(`gitHooks`·`ciPipeline`)은 지금 수동 `test:harness` 에서만 돈다. 인자 가드는 `harness/enforce` 로 옮겨 자동화한다.
  - `GIT_CONFIG_GLOBAL=/dev/null` 은 XDG 전역 ignore 를 막지 못한다(실측). `--exclude-per-directory=.gitignore` 가 문서화된 방법.
  - v9fs pre-commit 48초를 줄일 공용 수단은 지금 없다(`copy run` 은 서브모듈 거부 #65·임시 인덱스 미지원).
  - 상류 후보(research 12장): suppression-invocations 인자 해석 결함·`forbiddenArgv` 제안, common-ts 미인식, 빈 결과·확장자 없는 훅 통과, suppression-settings 지원 범위·knip `ignoreExportsUsedInFile` 입력 오류, pre-commit 성능(사용자: 지금 올리지 않음), `dup:report` 비게이트, `completeKinds` 문서, 설치 파일의 secretlint 표지.
  - 미확인: lint-bypass 가 `--rule` 을 무시하는지, sandbox 클론에서 knip·jscpd 실행, 실제 `--update-baseline` 산출물, v9fs 개별 억제 검사 시간, jscpd `--reporters silent` 와 게이트의 관계, import-x 4.17.1 의 type import 판정 수정 반영. 중간 신뢰: 게이트 시간은 부하 평균 10~86 에서 측정해 흔들린다, sas-devc 일부는 로컬 서브모듈 단일 출처(SHA 는 main 과 일치), 카나리·`nativeIgnored` 구현 비용은 측정하지 않았다.
  - 참고: 기준 구현 사이의 불일치 — sas-memo 의 `lint:strict` 에는 no-cycle 이 없다(research 12장 9).
  - 커버리지 검수 지적: `--update-baseline` 차단 규칙은 PRD 가 사용자 설정으로 적었지만 지금 설정 어디에도 없다 → Task 3 의 사용자 적용 지점.

## 구현 결과

(sas-prp-task 가 채운다)
