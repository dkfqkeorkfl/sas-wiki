# Plan: Phase 5 집행 테스트·수집과 억제 승인

## Summary

공용 하네스의 저장소 검사(rule-decisions·restricted-messages·suppression-grants·case-ids·test-targets·explicit-rules·lint-bypass)를 `harness/enforce/__tests__/` 의 집행 테스트로 만들어 `pnpm test`(pre-push·CI)에서 자동으로 돌게 한다. 테스트 수집을 공용 `createHarnessTestPatterns` 기반의 Vitest projects 3개로 바꾸고 `vitest.harness.config.ts` 를 흡수한다. 억제 승인 검사(시계 의존)와 secretlint 억제 금지를 pre-commit 에 연결하고, 승인 파일 계약·sas-devc 매니페스트 관계 계약을 둔다.

## User Story

As a sas-wiki 유지보수자(사람·에이전트), I want 승인 파일과 저장소 규칙이 테스트로 자동 집행되기를, so that 규칙 위반·근거 없는 억제·승인표 불일치가 커밋·푸시·CI 에서 기계적으로 막힌다.

## Problem → Solution

공용 check 는 지금 손으로만 실행된다(Phase 3·4 에서 클론으로 돌림). 억제 승인의 시간 창은 어디서도 검사하지 않고, 수집은 설정 파일 둘과 이름 패턴(`*.guard*`)으로 자동·수동을 가른다 → 집행 테스트가 `test`·`test:coverage` 안에서 공용 check 를 돌리고, pre-commit 이 승인 시각과 secretlint 억제를 막고, 수집은 폴더(enforce = 자동, self = 수동) 한 축으로 나뉜다.

## Metadata

- **Complexity**: Large
- **Source PRD**: `docs/prds/common-harness-adoption/prd.md`
- **PRD Phase**: Phase 5 집행 테스트·수집과 억제 승인
- **Estimated Files**: 약 20(집행 테스트 7, 수동 계약 1, 설정 4(사용자 적용 1), 계약 테스트 2, 훅 1, README, 문서 1, 개명 1)

---

## UX Design

### Before

```
pnpm test           → vitest.config.ts: scripts/**/*.test.ts + harness/wiki-documents/__tests__/*.guard{,.*}.test.ts
pnpm test:harness   → vitest.harness.config.ts: harness/wiki-documents/__tests__/*.test.ts − guard
공용 check          → 손으로 CLI 실행(Phase 3·4 의 클론 검증)
pre-commit          → checkDocIds → lint-staged(ESLint·Prettier·secretlint)
억제 승인 시간 창    → 검사 없음
```

### After

```
pnpm test           → vitest --project scripts --project harness-enforce
                      (harness-enforce = harness/enforce/__tests__: 공용 check 집행 + 문서 guard)
pnpm test:harness   → vitest --project harness-self (harness/wiki-documents/__tests__ 수동 회귀 + 매니페스트 관계)
pre-commit          → checkDocIds → lint-staged → suppression-grants --mode pre-commit (+ secretlint 억제 금지)
```

### Interaction Changes

| Touchpoint              | Before                                                         | After                                                     | Notes                                                |
| ----------------------- | -------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------- |
| `pnpm test`·pre-push·CI | 기능 + 문서 guard                                              | + 공용 check 집행 테스트                                  | 실행 시간 수 초 증가(측정 grants 4초·restricted 4초) |
| `pnpm run test:harness` | 하네스 수동 회귀                                               | 같은 대상(+ sas-devc 매니페스트 관계 계약)                | sas-devc 포인터를 올릴 때도 실행                     |
| `git commit`            | 억제는 lint 만                                                 | 승인 시간 창·승인 ID·secretlint 억제를 pre-commit 이 막음 | 차단 메시지는 공용 하네스 것(저장소 안내 없음)       |
| 문서 guard 위치         | `harness/wiki-documents/__tests__/documentRules.guard.test.ts` | `harness/enforce/__tests__/wikiDocuments.guard.test.ts`   | 자동 집행 = enforce 폴더 한 축                       |

---

## Mandatory Reading

| Priority       | File                                                                                                                   | Lines             | Why                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------- |
| P0 (critical)  | `docs/prds/common-harness-adoption/P5.enforce-tests/research.md`                                                       | 2, 5~10           | 공용 API, check 별 입력(지금 통과하는 값), projects 초안, grants 함정, 계약 경계 |
| P0 (critical)  | `vitest.config.ts`, `vitest.harness.config.ts`, `package.json`(scripts·lint-staged), `.husky/pre-commit`               | 전체              | 수집·게이트 현재 형태                                                            |
| P0 (critical)  | `harness/wiki-documents/__tests__/{testSelection,gitHooks,ciPipeline}.contract.test.ts`                                | 전체              | 수집·훅·CI 연결 계약 — 이번 변경과 맞물린다                                      |
| P0 (critical)  | `eslint.config.ts`                                                                                                     | 상단 준비 코드·끝 | `code`·`tests`·공용 조각을 named export 할 자리                                  |
| P1 (important) | `harness/common-ts/docs/{repository-checks.md,checks/suppression-grants*.md,getting-started.md}`, `dist/vitest/*.d.ts` | 해당 절           | `run*Check`·`createHarnessTestPatterns` API                                      |
| P1 (important) | sas-devc main `src/harness/__tests__/*.guard.source-scan.test.ts`(GitHub)                                              | 전체              | 같은 책임의 소비 예시(이름·묶음)                                                 |
| P2 (reference) | `harness/test-utils/vitestProbe.ts`(`withProbe`)                                                                       | 전체              | 임시 사본에 위반을 넣어 붉어짐 확인                                              |

## External Documentation

| Topic             | Source                                              | Key Takeaway                                                                                                    |
| ----------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Vitest 5 projects | https://vitest.dev/guide/projects, /guide/migration | 인라인 project `extends` 기본 true. coverage·passWithNoTests·reporters 는 루트 전용                             |
| node-semver       | https://github.com/npm/node-semver                  | `satisfies(version, range)` 로 `^`·`~`·X-range·`\|\|` 판정                                                      |
| pnpm release age  | https://pnpm.io/settings (minimumReleaseAge\*)      | `minimumReleaseAgeExclude` 는 이름·글롭·`이름@정확버전`, `minimumReleaseAgeExcludePrune` 이 락에 없는 항목 정리 |
| lint-staged       | https://github.com/lint-staged/lint-staged          | 스테이징 파일 목록을 명령 뒤에 붙인다 → 저장소 전체 검사는 훅에 직접 둔다                                       |
| git ls-files      | https://git-scm.com/docs/git-ls-files               | `-c -i --exclude-standard` = 강제 추가된 무시 대상(다음 phase 가드)                                             |

---

## Patterns to Mirror

### ENFORCE_TEST (sas-devc 소비 예시)

// SOURCE: dkfqkeorkfl/sas-devc main `src/harness/__tests__/repositoryChecks.guard.source-scan.test.ts` (research.md 3.2)

공용 `run*Check(...)` 를 테스트 안에서 부르고 결과 객체의 `status`·`diagnostics` 를 단언한다(`expect(result.status, JSON.stringify(result.diagnostics)).toBe('pass')`). ESLint host 는 `eslint.config.ts` 를 import 해 한 번 만들고 공유한다. `@sourceScan` 태그 함수를 부르는 테스트는 이름에 `.source-scan` 을 붙인다.

### TEST_NAME

// SOURCE: harness/enforce/filename-tokens.project.json, Phase 4 개명 규칙

`target[.kind][.source-scan].test.ts`, kind 는 공용 15종 + 프로젝트 5종. 집행 테스트는 `guard`(프로젝트 규칙이 실제 파일에서 지켜지는지). 같은 책임의 sas-devc 테스트가 있으면 그 stem 을 쓴다. 다른 폴더 소스와 stem 이 겹치지 않게 한다(test-targets misplaced).

### CONTRACT_NOT_LOCK

// SOURCE: .claude/skills/sas-tdd-implement/references/lock-tests.md

설정 값을 다시 적어 비교하지 않는다. 두 출처의 관계(포함·일치·실재)를 단언한다. 실제 입력 파일의 존재 확인은 잠금이 아니다.

### HOOK_SCRIPT

// SOURCE: `.husky/pre-commit`, `harness/wiki-documents/__tests__/gitHooks.contract.test.ts`

훅은 `pnpm run <스크립트>`/`pnpm exec` 한 줄씩, 실패 시 즉시 종료. 계약 테스트가 훅 줄 순서와 스크립트 정의를 확인한다.

### TEST_STRUCTURE

// SOURCE: `harness/wiki-documents/__tests__/testSelection.contract.test.ts`

`vitest list --json` 결과로 수집 집합 관계(겹침 없음, 합 = 전체)를 단언한다. 명령 문자열 `toEqual` 은 관계 단언으로 바꾼다.

---

## Files to Change

| File                                                                                                                     | Action              | Justification                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------- |
| `harness/enforce/__tests__/repositoryChecks.guard.source-scan.test.ts`                                                   | CREATE              | test-targets·case-ids·rule-decisions·lint-bypass                                                  |
| `harness/enforce/__tests__/restrictedMessages.guard.source-scan.test.ts`                                                 | CREATE              | restricted-messages + 공용 기본 상위집합(`namespace` 제외 비교)                                   |
| `harness/enforce/__tests__/explicitRules.guard.source-scan.test.ts`                                                      | CREATE              | explicit-rules                                                                                    |
| `harness/enforce/__tests__/suppression.guard.source-scan.test.ts`                                                        | CREATE              | grants full + secretlint 금지 + probe 로 `no-unapproved-suppressions` 동작                        |
| `harness/enforce/__tests__/commentPatterns.guard.source-scan.test.ts`                                                    | CREATE              | probe lint 로 주석 금지 패턴(prettier-ignore 포함) 동작                                           |
| `harness/enforce/__tests__/approvalFiles.guard.source-scan.test.ts`                                                      | CREATE              | 승인 파일 이름 문법·`.local.` 금지·`$schema` 실재·이름 일치(공용 스키마 stem 에서 유도)           |
| `harness/enforce/__tests__/pnpmWorkspace.guard.test.ts`                                                                  | CREATE              | `minimumReleaseAgeExclude` 항목이 `이름@정확버전` 이고 락에 있음                                  |
| `harness/wiki-documents/__tests__/documentRules.guard.test.ts` → `harness/enforce/__tests__/wikiDocuments.guard.test.ts` | RENAME              | 자동 집행 = enforce 폴더 한 축. stem `documentRules` 는 소스와 겹쳐 개명                          |
| `harness/wiki-documents/__tests__/sasDevcManifest.guard.test.ts`                                                         | CREATE              | sas-devc 매니페스트 관계(수동, harness-self)                                                      |
| `harness/wiki-documents/__tests__/testSelection.contract.test.ts`                                                        | UPDATE              | projects 관계 단언(겹침 없음·합·project 별 비어 있지 않음)                                        |
| `harness/wiki-documents/__tests__/gitHooks.contract.test.ts`                                                             | UPDATE              | pre-commit grants 줄·공통 인자 스크립트, `prepare` 잠금 단언을 관계형으로                         |
| `vitest.config.ts`                                                                                                       | UPDATE              | projects 3개(`scripts`·`harness-enforce`·`harness-self`)                                          |
| `vitest.harness.config.ts`                                                                                               | DELETE              | 흡수                                                                                              |
| `eslint.config.ts`                                                                                                       | UPDATE(사용자 적용) | `code`·`tests`·`commonPolicyConfig` named export                                                  |
| `package.json`                                                                                                           | UPDATE              | `test`·`test:coverage`·`test:harness` 스크립트, grants 공통 인자 스크립트, `semver` devDependency |
| `pnpm-workspace.yaml`                                                                                                    | UPDATE              | `minimumReleaseAgeExcludePrune: true`                                                             |
| `knip.config.ts`                                                                                                         | UPDATE              | vitest 설정 목록에서 harness 설정 제거                                                            |
| `.husky/pre-commit`                                                                                                      | UPDATE              | lint-staged 뒤 grants pre-commit(+ secretlint 금지)                                               |
| `harness/test-utils/vitestProbe.ts`                                                                                      | UPDATE(필요 시)     | harness 설정 경로 참조가 있으면 projects 로                                                       |
| `docs/prds/common-harness-adoption/P1.version-base/research.md`                                                          | UPDATE              | secretlint 억제 표지 예시 1곳을 표지가 아닌 서술로(금지 검사 `**/*` 범위)                         |
| `README.md`                                                                                                              | UPDATE              | 수집 구조·집행 테스트·#28 안내                                                                    |

## NOT Building

- CI 의 `--mode range` 백스톱 — 사용자 결정(2026-11-18, 두지 않음). `--no-verify` 는 에이전트가 설정상 쓸 수 없다.
- 집행 테스트·grants full 의 별도 CI 단계 — enforce project 가 `test:coverage` 에 포함돼 중복(research.md 10.3). PRD Open Question 「집행 테스트를 CI 별도 단계로 둘지」는 이것으로 닫는다.
- 억제 승인 절차 안내(README 절·pre-commit 실패 문구) — 사용자 결정(2026-11-17, 절차 문서를 따로 두지 않음)을 2026-11-18 재확인. 공용 차단 메시지가 승인 절차를 안내하지 않는다는 실측(research.md 7.5)에도 저장소에는 더하지 않고 상류 개선을 기다린다.
- 서브모듈 SHA 와 설치본 출처 단일성 계약(PRD Technical Risks) — 설치본 `harness/common-ts` 에 출처 기록이 없어(`package.json` version `0.0.0`, 리비전 기록 파일 없음) 관계 단언을 세울 대상이 없다. Phase 7 의 설치 방식 정리(`copy run`·재설치)에서 출처 기록과 함께 다룬다.
- 의존성 표기 강제 장치 — 두지 않는다(사용자 2026-11-18). `semver` 는 saveExact 로 정확 버전이 들어가지만 테스트로 강제하지 않는다.
- 승인 파일의 JSON·Prettier 형식 단언 — `format:check` 와 각 로더의 파싱이 이미 집행한다(research.md 8.2).
- `suppression-settings` 연결과 설정 약화 가드(벤더 제외 목록, `.secretlintignore`, knip `ignore`, `.jscpd.json`, `git ls-files -ci --exclude-standard`) — 다음 phase(게이트 승격). 위치는 `harness/enforce/__tests__/`(research.md 10.3).
- kind 5종·case-ids 원장·주석 패턴 값을 고정하는 테스트 — 잠금 테스트(동작은 lint·check 가 집행).
- `filename-tokens check` 집행 테스트 — lint 규칙 `common-ts/test-filename-kind` 와 같은 검사.
- 공용 `source-scan check` 연결 — 위반 측정 뒤 결정(확장 후보, 이번엔 측정만 기록).
- 연결 계약(`gitHooks`·`ciPipeline`·`ciArtifacts`·`testSelection`)의 폴더 이동 — 지금 위치 유지(W1). 전용 self 루트는 후속 후보.
- 억제 차단 메시지의 상류 이슈 등록 — Phase 7(내용을 사용자에게 보여 승인 뒤 등록).
- jscpd baseline 생성 — Phase 6. 위치는 사용자 결정(2026-11-17) `harness/enforce/jscpd.baseline.json`. 이 파일은 공용 스키마가 없으므로 승인 파일 계약 대상을 "공용 스키마가 있는 승인 파일" 로 정의해 충돌을 피한다. 위치를 바꿀 필요가 생기면 Phase 6 에서 재확인한다.

---

## Step-by-Step Tasks

### Task 0: 기준선

- **ACTION**: HEAD 클론에서 `vitest list --json`(두 설정)·test 1,449·test:harness 308·공용 check 6종 결과·build 산출물 정규화 해시를 기록. `assignedTypes` 를 `coverage`·`jscpd`·`knip` 까지 넓힌 grants full 결과를 측정(U7 판단 근거). 공용 `source-scan check` 위반 수를 측정(U16 기록).
- **VALIDATE**: 「구현 결과」에 기록.

### Task 1: 집행 테스트·계약 RED (`test(P5)`)

- **ACTION**: 위 Files to Change 의 새 집행 테스트 7개, 수동 `sasDevcManifest.guard`, 갱신한 `testSelection.contract` 를 쓴다. 지금은 import(`eslint.config.ts` named export, `semver`)·수집(projects)이 없어 실패해야 한다.
- **IMPLEMENT**:
  - 공용 check 입력은 research.md 5.2 의 "지금 통과하는 값"을 쓰되 `include`/`exclude` 는 `eslint.config.ts` 의 `code`·`tests` 를 import 해 쓴다. test-targets 의 `roleSuffixes`·`forbiddenPatterns` 는 `loadFilenameTokens({ additionalFile })` 의 결과에서 얻는다(토큰 표 한 출처). `nameCases` 는 설정과 같은 값(설정에서 export 하거나 같은 상수를 공유).
  - `--source-include` 에 test-utils 포함(U10).
  - grants: 승인 검사는 `code` 범위, `test-glob` 은 `tests`(모든 테스트를 덮어야 함 — research.md 7.2). secretlint 금지는 별도 호출로 `**/*`(추적 파일, secretlint 범위와 같음).
  - 승인 파일 계약: `harness/enforce/` 추적 JSON 중 공용 스키마(`harness/common-ts/dist/schemas/<stem>.schema.json`)가 있는 것만 대상. `<f>.json`·`<f>.project.json` → `<f>.schema.json`, `<name>.grants.json` → `grants.schema.json`. 첫 키 `$schema` 가 파일 위치 기준으로 실재하고 basename 이 일치. 점으로 나뉜 추가 조각(`.local.`)은 문법 위반.
  - restricted-messages 상위집합: `@sas/eslint-plugin-common-ts/restricted-messages.json` 의 각 `(provider, rule)` 이 프로젝트 정책에 있다(`namespace` 제외).
  - 매니페스트 관계: 두 `package.json` 교집합 중 레지스트리 버전인 것 각각 `semver.satisfies(우리, sas-devc)`. `file:`/`workspace:` 지정자는 이름이 아니라 형식으로 제외. `packageManager`·`engines.node` 일치(값을 적지 않음).
  - `pnpmWorkspace.guard`: 각 `minimumReleaseAgeExclude` 항목이 `이름@정확버전` 이고 `pnpm-lock.yaml` `packages` 키에 있다(지금 0건이라 공허 통과 — 정상).
  - 수집 계약: project 별 1건 이상, 자동(`scripts`+`harness-enforce`)과 수동(`harness-self`)이 겹치지 않고 합이 추적 `*.test.ts` 전체. 스크립트는 래퍼 사용 여부·`--project` 집합으로 관계 단언.
  - "고의 위반에 붉어짐": 실제 저장소만 보는 guard 는 `withProbe`(임시 사본) 또는 판정 술어를 합성 입력으로 시험한다(각 집행 테스트에 1개 이상).
- **MIRROR**: ENFORCE_TEST, TEST_NAME, CONTRACT_NOT_LOCK, TEST_STRUCTURE.
- **GOTCHA**: 공용 수집기는 Git 인덱스만 본다(#28) — 새 테스트 파일은 `git add` 뒤 검사된다. 실패 메시지에 그 사실을 남긴다. `.source-scan` 은 `@sourceScan` 함수를 부를 때만.
- **VALIDATE**: 클론에서 새 테스트가 "의도한 이유(export·semver·projects 부재)"로만 실패.

### Task 2: 수집 구조와 설정 GREEN (`feat(P5)`, 사용자 적용 지점)

- **IMPLEMENT**:
  1. `eslint.config.ts`: `export const code`, `export const tests`, `export const commonPolicyConfig = [...basePolicyConfig, ...suppressionPolicy.value]`(default 에서는 이 상수를 spread), 필요하면 테스트 이름 옵션(`nameCases`) export. 클론 검증 초안을 `!mv`.
  2. `vitest.config.ts`: research.md 6.2 의 projects 3개(`createHarnessTestPatterns({ selfRoots: ['harness/wiki-documents'], enforceRoots: ['harness/enforce'], extensions: ['ts'] })`), `harness-enforce` 에 `sequence.groupOrder: 1`·`fileParallelism: false`. 루트에 `test.include`/`exclude` 를 두지 않는다. `documentGuardTests` 제거.
  3. `vitest.harness.config.ts` 삭제, `package.json` 스크립트 `test`(`node scripts/testSandbox.ts vitest run --project scripts --project harness-enforce`), `test:coverage`(`vitest run --coverage --project scripts --project harness-enforce`), `test:harness`(`node scripts/testSandbox.ts vitest run --project harness-self`). `testSandbox.ts` 가 인자를 넘기는지 확인.
  4. `git mv harness/wiki-documents/__tests__/documentRules.guard.test.ts harness/enforce/__tests__/wikiDocuments.guard.test.ts` + 상대 import 경로 수정.
  5. `knip.config.ts` vitest 설정 목록, `harness/test-utils/vitestProbe.ts` 의 설정 참조.
- **GOTCHA**: coverage 는 루트 전용이고 include 는 `scripts/**/*.ts` 그대로라 집행 테스트가 분모를 바꾸지 않는다. 문서 guard 이동 뒤 자동 집행 수집 집합(가드 케이스 수)이 같은지 확인. `eslint.config.ts` 는 config-protection — 클론 검증 초안을 사용자가 적용할 때까지 멈춘다.
- **VALIDATE**: `vitest list` 로 자동 = 기존 자동 + 새 집행 테스트, 수동 = 기존 수동(+ 매니페스트), 테스트 이름 집합 동일(새 것 제외). test·test:harness·test:coverage·coverage 하한.

### Task 3: semver 와 pnpm 설정 GREEN (`feat(P5)`)

- **IMPLEMENT**: `pnpm add -D semver@<정확 버전>`(saveExact, minimumReleaseAge 조건을 넘는 안정 버전), 타입이 필요하면 `@types/semver` 도 정확 버전. `pnpm-workspace.yaml` 에 `minimumReleaseAgeExcludePrune: true`.
- **GOTCHA**: `/workspace` 에서 `pnpm` 이 자동 설치를 돌린다 — 매니페스트 수정은 클론에서 하고 `package.json`·락 변경을 그대로 옮긴다. 락 diff 는 semver(와 타입) 항목만이어야 한다.
- **VALIDATE**: `sasDevcManifest.guard`(수동) pass, `pnpmWorkspace.guard` pass, `pnpm install --frozen-lockfile`.

### Task 4: 억제 승인 pre-commit 게이트 (`test(P5)` → `feat(P5)`)

- **IMPLEMENT**:
  1. (RED) `gitHooks.contract` 에 pre-commit 의 lint-staged 뒤 grants 줄과 공통 인자 스크립트 단언. 기존 `expect(scripts.prepare).toBe('husky')`(표시 없는 잠금)는 관계형(`prepare` 가 설치하는 훅 디렉터리와 `.husky/` 훅 파일의 존재 관계)으로 바꾸거나 공용 `changeDetectorTest({ reason })` 로 표시한다.
  2. (GREEN) `package.json` 에 공통 인자를 담은 스크립트 하나(S1, 예 `suppression:grants` = `common-ts suppression-grants check --include <code> --grant harness/enforce/inline.grants.json --assigned-type … --complete-kind inline --test-glob <tests> --project-kind app`)를 두고, `.husky/pre-commit` 은 `pnpm run suppression:grants --mode pre-commit --now "$(date -u +%Y-%m-%dT%H:%M:%SZ)"`, secretlint 금지는 별도 줄(`--forbidden-type secretlint`, `**/*` 범위). 집행 테스트는 같은 스크립트 정의를 읽어 같은 인자로 full 을 돈다(인자 한 출처).
  3. `docs/prds/common-harness-adoption/P1.version-base/research.md` 의 secretlint 억제 표지 예시 1곳을 표지가 아닌 서술로 바꾼다(금지 검사 `**/*` 범위에서 오탐 방지).
- **GOTCHA**: CLI 는 쓰지 않는 인자를 오류로 본다. `--grant` 없이 금지 검사만 줄 수 없다. 셸 글롭은 반드시 인용. v9fs `/workspace` 에서 pre-commit 시간을 측정해 기록.
- **VALIDATE**: 클론에서 (1) 승인 없는 `eslint-disable-next-line` 을 스테이징하면 pre-commit 이 막음(공용 메시지), (2) secretlint 억제 표지 스테이징 시 막음, (3) 정상 커밋 통과. `gitHooks.contract` pass.

### Task 5: `assignedTypes` 확장 (`feat(P5)`)

- **ACTION**: Task 0 측정에서 `coverage`·`jscpd`·`knip` 을 더해도 위반이 0 이면 공통 인자 스크립트에 더한다(다음 phase 게이트의 인라인 우회 차단). 위반이 있으면 건수와 위치를 기록하고 다음 phase 로 넘긴다.
- **VALIDATE**: suppression 집행 테스트·pre-commit 이 같은 범위로 pass.

### Task 6: README

- 수집 구조(projects, enforce = 자동·self = 수동), 집행 테스트 목록, #28(새 파일은 `git add` 뒤 검사), 매니페스트 관계 계약 실행 시점(sas-devc 포인터 갱신 때 `test:harness`).

### Task 7: PRD 반영

- Decisions Log: U1 A′·U2 API·U3 export·U4 range 없음·U5 두 호출·U6 S1·U7 결과·U8 semver·U9 W1·U10·U11·U13 guard·U14·U15·U16. Phase 6 Scope 에 설정 약화 가드 위치(`harness/enforce/__tests__`, `suppression-settings`)·jscpd baseline 위치. Decisions Log 에 억제 승인 안내를 저장소에 두지 않음(사용자 2026-11-18 재확인, 근거 research.md 7.5). Open Questions 체크: 「`no-unapproved-suppressions` 메시지 안내가 충분한가」→ 부족, Phase 7 상류 후보 / 「집행 테스트를 CI 별도 단계로」→ 두지 않음(`test:coverage` 포함). Phase 6 Scope 의 CI 순서 「집행 테스트(포함 또는 별도 단계) → grants full」을 「`test:coverage`(집행 테스트·grants full 포함)」로 고친다. Phase 7 Scope 에 억제 메시지 상류 후보, 서브모듈 SHA·설치본 출처 단일성.

---

## Testing Strategy

### Unit Tests

| Test                                          | Input                                | Expected Output                                     | Edge Case? |
| --------------------------------------------- | ------------------------------------ | --------------------------------------------------- | ---------- |
| 공용 check 6종 + explicit-rules + lint-bypass | 현재 저장소                          | 모두 pass                                           | No         |
| restricted-messages 상위집합                  | 공용 기본 vs 프로젝트 정책           | 공용 각 항목 포함(`namespace` 무시)                 | Yes        |
| 승인 파일 문법                                | `harness/enforce/*.json` 추적 파일   | 스키마 짝·`$schema` 실재                            | Yes        |
| 승인 파일 위반 probe                          | 임시 사본에 `foo.local.json`         | 실패                                                | Yes        |
| grants probe                                  | 승인 없는 `eslint-disable-next-line` | `no-unapproved-suppressions` 보고                   | Yes        |
| 수집 계약                                     | `vitest list --json`                 | project 별 ≥1, 자동·수동 겹침 0, 합 = 전체          | Yes        |
| 매니페스트 관계(수동)                         | 두 package.json                      | 교집합 레지스트리 버전 모두 satisfies, PM·node 동일 | Yes        |
| release-age guard                             | pnpm-workspace + 락                  | 항목 0 → 통과, 형식·락 존재                         | Yes        |
| pre-commit grants                             | 스테이징 위반/정상                   | 막음/통과                                           | Yes        |

### Edge Cases Checklist

- [x] 미추적 새 파일(#28) — 메시지로 안내
- [x] 빈 project(루트 passWithNoTests 가 못 잡음) — 수집 계약
- [x] 테스트 글롭이 일부 테스트만 덮음 — `tests` 와 같게
- [ ] Windows 호스트 — Phase 7

---

## Validation Commands

```bash
# 클론(Phase 3·4 와 같은 절차, 공유 store)
pnpm run typecheck && pnpm run lint && pnpm run format:check
pnpm test && pnpm run test:harness && pnpm run test:coverage && pnpm run build && pnpm run build-dev
pnpm exec vitest list --json            # project 별 수집
```

EXPECT: 기존 1,449 + 새 집행 테스트, 하네스 308(+ 매니페스트), coverage 하한, 산출물 동일.

### Manual Validation

- [ ] `!mv` 적용 뒤 `/workspace` 의 `eslint.config.ts` 가 클론 검증본과 같다
- [ ] pre-commit 이 `/workspace`(v9fs)에서 걸리는 시간 기록
- [ ] 사용자의 `protectedPaths.json` 미커밋 변경을 스테이징하지 않음(커밋은 경로 지정)

---

## Acceptance Criteria

- [ ] 집행 테스트 7개가 `pnpm test`·`test:coverage` 에서 돌고 녹색, 각자 probe 로 붉어짐 확인
- [ ] 수집이 projects 3개로 나뉘고 `vitest.harness.config.ts` 삭제, 수집 계약 pass
- [ ] pre-commit 이 승인 시간 창·승인 ID·secretlint 억제를 막음
- [ ] 승인 파일 계약·매니페스트 관계 계약·release-age guard
- [ ] 테스트 건수(기존) 유지, coverage 하한, 산출물 동일

## Completion Checklist

- [ ] 잠금 테스트 없음(값 고정 대신 관계 단언)
- [ ] 공용 check 입력이 설정의 `code`·`tests`·토큰 표와 한 출처
- [ ] grants 인자가 훅과 테스트에서 한 출처
- [ ] README 갱신

## Risks

| Risk                                               | Likelihood | Impact | Mitigation                                             |
| -------------------------------------------------- | ---------- | ------ | ------------------------------------------------------ |
| projects 전환으로 수집 집합이 바뀜                 | M          | H      | `vitest list` 이름 집합 전후 비교, 수집 계약           |
| v9fs 위 pre-commit 이 느림                         | M          | M      | 시간 측정·기록, 필요하면 다음 phase 에서 범위 조정     |
| knip vitest 플러그인이 projects 를 못 읽음         | M          | L      | knip 측정값 비교(Phase 2 기준선), 차이 나면 entry 보강 |
| `assignedTypes` 확장으로 숨은 인라인 표지가 드러남 | M          | L      | Task 0 측정 뒤 결정, 위반은 다음 phase 로              |
| 공용 API 결함                                      | L          | M      | R9: 적용하고 상류 이슈 후보 기록                       |

## Notes

- 사용자 결정(2026-11-18):
  - **U1** 수집 구조 A′ — projects 3개(`scripts`·`harness-enforce`·`harness-self`), `vitest.harness.config.ts` 흡수, 문서 guard 를 `harness/enforce/__tests__/wikiDocuments.guard.test.ts` 로 이동(자동·수동을 폴더 한 축으로).
  - **U4** CI range 백스톱 두지 않음 — pre-commit(시간 창 포함) + 집행 테스트 full. 사용자: `--no-verify` 는 settings 로 에이전트에게 막혀 있다.
  - **U8** semver 판정은 `semver` 라이브러리를 devDependency(정확 버전)로.
  - **R6 재확인** 억제 승인 절차 안내는 저장소에 두지 않는다(2026-11-17 결정 유지). 공용 메시지가 안내하지 않는다는 실측을 보고한 뒤의 선택.
- 리서치 권고를 그대로 적용(사용자 질의 없음, 되돌리기 쉬움): U2 공용 check 는 API 로 테스트 안에서, U3 `eslint.config.ts` named export(사용자 적용), U5 승인 검사와 secretlint 금지는 두 호출(금지는 `**/*`, 문서 예시 1곳 정리), U6 grants 공통 인자는 `package.json` 스크립트 하나, U7 `assignedTypes` 확장은 측정 뒤, U9 연결 계약은 지금 위치·매니페스트 계약은 harness-self, U10 test-targets 에 test-utils 포함, U11 승인 파일 계약 대상은 공용 스키마가 있는 파일(jscpd baseline 은 사용자 결정 위치에 Phase 6 생성), U12 억제 메시지는 Phase 7 상류 후보(저장소 안내는 두지 않음 — 사용자 2026-11-18), U13 kind `guard`, U14 kind 5종 테스트 없음, U15 `minimumReleaseAgeExcludePrune` 채택 + guard 지금, U16 lint-bypass 들임·source-scan 은 측정만.
- research.md 요약:
  - 공용 check 6종과 explicit-rules 는 지금 모두 통과. Vitest 안에서 `eslint.config.ts` 를 import 해 API 로 돌려도 동작(restricted-messages + lint-bypass 약 4초).
  - `createHarnessTestPatterns` 는 폴더로만 self/enforce 를 가른다. selfRoots 는 비면 안 되고 enforce 와 겹치면 오류. kind 로 가르지 않는다.
  - Vitest 5 인라인 project 는 `extends` 기본 true, coverage·passWithNoTests·reporters 는 루트 전용. project 하나가 0건이어도 루트 `passWithNoTests: false` 가 못 잡는다(실측) → 수집 계약이 project 별로 확인. 초안 실측: 자동 111·수동 36 으로 지금과 같다.
  - grants: `full`(시계 없음)·`pre-commit --now`(스테이징 blob, 승인 시간 창)·`range`(커밋별). 새 승인은 `approvedAt` + `timeoutSeconds ≤ 3600`. `--test-glob` 이 모든 테스트를 덮지 않으면 테스트의 이유만 있는 `@ts-expect-error` 를 위반으로 읽는다. `--forbidden-type secretlint` 만 줄 수 없고 `--grant` 필요. 문서까지 넓히면 P1 research.md 예시 1곳이 걸린다. 실측 pre-commit 3초·full 4초(Linux).
  - 억제 차단 메시지("This suppression form is forbidden or unknown." / "…has no matching grant." / "A current suppression needs an approval ID.")는 승인 절차를 안내하지 않는다 — 상류 후보.
  - 승인 파일 계약 (a)(b)(c) 는 공용 스키마 stem 에서 유도하는 관계형 guard 하나, (d) restricted-messages 상위집합은 공용 기본 import 비교(`namespace` 제외). kind 5종·원장·패턴 값 고정은 잠금. 기존 `testSelection.contract` 의 스크립트 문자열 `toEqual`, `gitHooks.contract` 의 `prepare` 단언은 표시 없는 잠금이라 수집 변경 때 관계형으로 바꾼다.
  - 매니페스트: 겹치는 23개 중 22개가 sas-devc 범위 만족, `@sas/eslint-plugin-common-ts` 는 `file:` 대 `workspace:*` 라 비교 대상 아님. `packageManager`·`engines.node` 동일. 이 저장소 `minimumReleaseAgeExclude` 0건. CI 는 서브모듈을 받지 않고 sas-devc 는 private 이라 매니페스트 계약은 수동.
  - #28: 미추적 파일은 case-ids·grants(worktree 포함)가 `git add` 전에 못 본다. `testSandbox` 사본도 같다. 로컬 통과·CI 실패는 `git add` 전에만 생긴다.
  - 다음 phase 가드 위치: 모두 `harness/enforce/__tests__/`. knip `ignore`·`.jscpd.json`·`.secretlintignore`·벤더 제외 목록은 `suppression-settings`(`suppressionTools.guard.source-scan`), 인자 약화는 `suppression-invocations`, `git ls-files -ci --exclude-standard` 는 커스텀 guard. jscpd baseline 을 `harness/enforce/` 에 두면 공용 스키마가 없어 승인 파일 계약과 충돌 → 계약 대상을 "공용 스키마가 있는 파일" 로 정의(이번), baseline 은 사용자 결정 위치에 Phase 6 생성. `git ls-files -ci --exclude-standard` 는 사용자 전역 제외(`core.excludesFile`)도 읽으므로 그 가드는 전역 설정을 배제하고 실행한다.
  - 미확인: README 의 "부모 workspace 규칙" 원문(저장소 밖), knip vitest 플러그인의 projects 해석, v9fs 위 pre-commit 시간, `assignedTypes` 확장 시 위반 수, 상류 #28 현재 상태.

## 구현 결과

실행 환경: Node 24.22.1, pnpm 12.16.1. 코드는 Linux 클론에서 sas-tdd-guide(RED)·Codex gpt-6.1-sol high(GREEN·REFACTOR, 작업 클론 안에서만 쓰기)가 작성했고, 검증한 결과를 `/workspace` 로 옮겨 커밋했다. `eslint.config.ts` 사용자 적용은 1회(named export).

**기준선(Task 0, `c6a488a` 클론)**: 자동 1,026건·111파일, 수동 192건·36파일(`vitest list`), build·build-dev 산출물 해시 기록. grants full 에 assigned-type coverage·jscpd·knip 을 더해도 pass(U7 근거). 공용 `source-scan check` 측정: 3건(`documentInvariants.migration.source-scan`·`wikiDocSchema.contract.source-scan` 은 표지 불필요, `deadValues.guard` 는 표지 필요) — 측정만 기록(U16).

**커밋**

| Task          | 커밋      | 내용                                                                                                                                                       |
| ------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 RED         | `d643474` | 집행 테스트 7개, `repositoryPolicy.ts`, 수동 `sasDevcManifest.guard`, `testSelection.contract` 관계 단언, `#eslint-config` 별칭, semver·@types/semver·yaml |
| 2·3 GREEN     | `8fc4240` | named export(사용자 적용), projects 3개, `vitest.harness.config.ts` 삭제, 문서 guard 이동, 스크립트, knip `entry: []`, `minimumReleaseAgeExcludePrune`     |
| 4·5 RED       | `4d0f56c` | 억제 검사 인자를 `package.json` 스크립트에서 읽기, pre-commit 동작 시험, `prepare` 잠금을 관계 단언으로                                                    |
| 4·5 GREEN     | `f513d2b` | `suppression:grants`·`suppression:secretlint` 스크립트, pre-commit 세 줄                                                                                   |
| 6             | `5c054a3` | README                                                                                                                                                     |
| REFACTOR·감사 | `2e10a0f` | 지원 코드 통합, 주석 정리, 잠금 표시, 감사 F1·F2·F3                                                                                                        |

**계획과 달라진 점**

- secretlint 금지 검사 범위: `**/*` 는 PRD 문서 6곳·설치본 3곳에 걸렸다(공용 수집기가 첫 위반 하나만 보고해 리서치에서는 1곳으로 보였다). 따옴표 인용은 secretlint 를 끄지 않음을 실측해 `docs/prds/**`·`.claude/**`·공용 하네스·`sas-devc` 를 제외했다(사용자 결정). P1 research.md 수정은 하지 않았다.
- 금지 검사도 승인표의 eslint 항목 때문에 assigned-type·test-glob 이 필요하다.
- `collectSuppressionInvocations` 는 `common-ts` 호출을 인식하지 않아 테스트 안의 작은 argv 해석기로 스크립트 인자를 읽는다.
- knip 의 vitest 플러그인이 projects 전환 뒤 서브모듈 테스트를 기본 진입점으로 잡았다(161건) → `entry: []`.
- 억제 승인 안내 문구(Task 4.3)와 README 절차 절은 두지 않았다(사용자 결정 재확인).

**감사**

- Task 1~3 GREEN(mini): 코드·설정 결함 없음, README 1건은 Task 6 에서 처리.
- Task 4·5 GREEN(mini): 공용 금지 검사가 `.sh`·`.toml`·확장자 없는 파일을 조용히 건너뜀(실측 재현, secretlint 는 `#` 표지를 따른다) → 사용자 결정으로 우회 없이 sas-devc #76.
- phase(full + 단위·통합 회귀): 공용 구조(수집·훅·설정 export) 영향이 넓어 full 을 골랐다. Medium 3(F1 승인 파일 대상 식별이 첫 키에 의존, F2 README 의 빈 수집 설명 과장, F3 v9fs `test:harness` 사본에 서브모듈이 없어 매니페스트 guard 가 항상 실패), Low 1(F4 ESLint JSON 규칙 이전 제안 — 후속 후보). F1·F2·F3 수정 뒤 재감사 PASS.
- REFACTOR 는 게이트 정의·uuid 시험까지 지웠으나 게이트 인자 약화를 막는 장치라 changeDetector 로 되살렸다.

**회귀(HEAD 상당 클론)**: typecheck·lint·prettier 통과, test:coverage 118파일 1,496건, coverage 91.08/85.37/95.67/92.00(불변), test:harness 37파일 317건, build·build-dev 산출물이 기준선과 같음. 실제 커밋으로 승인 없는 억제·secretlint 표지 차단과 정상 커밋 통과를 확인했다. `/workspace`(v9fs)에서 래퍼를 거친 매니페스트 guard 통과(F3 실환경 확인).

**특이사항**

- v9fs `/workspace` 에서 pre-commit 억제 검사 두 개가 커밋마다 약 48초(27·21초)를 더한다. Linux 클론은 각 3~4초. Phase 6 에서 줄일지 검토.
- 공용 수집기는 Git 인덱스만 보고(#28) 첫 위반 파일 하나만 보고한다. 실패 메시지와 README 에 남겼다.
- 상류 이슈: #75(억제 메시지 안내, enhancement), #76(금지 검사 파일 형식 공백, bug).
- 미검증: Windows 호스트(Phase 7).
