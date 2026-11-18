# Plan: Phase 4 공용 규칙 위반 해소

## Summary

Phase 3 에서 `sas-wiki/adoption-pending-*` 임시 블록으로 묶어 둔 공용 규칙 위반 351건과 공용 check 위반(case-ids 16, filename-tokens 98, test-targets 4)을 0 으로 만든다. 주석·테스트 제목을 지금 동작과 이유로 다시 쓰고, 테스트 101개를 `대상 모듈[.범주].test.ts` 로 개명하며(U1 (d1)), prettier-ignore 215줄을 없애고 금지 패턴을 둔다(U14 금지). 마지막에 임시 블록을 지우는 설정 변경을 사용자가 한 번 적용한다.

## User Story

As a sas-wiki 유지보수자(사람·에이전트), I want 공용 규칙이 예외 블록 없이 저장소 전체에 적용되기를, so that 주석·테스트 이름·사례 ID·서식 예외가 공용 기준(sas-devc)과 같은 방식으로 기계에 의해 지켜진다.

## Problem → Solution

임시 블록 5개가 19+9+3+1파일과 테스트 전체에서 공용 규칙을 끄고 있고, 테스트 이름 98개가 범주 자리에 일회성 주제를 쓰며, 사례 ID 16개가 파일 사이에서 겹치고, 이유 없는 prettier-ignore 215줄이 있다 → 임시 블록과 그 rule-decisions 항목이 사라지고, lint·공용 check 6종이 위반 0 으로 통과하며, 테스트 건수(1,449 / 308)와 `cache/*.json` 이 같다.

## Metadata

- **Complexity**: Large
- **Source PRD**: `docs/prds/common-harness-adoption/prd.md`
- **PRD Phase**: Phase 4 공용 규칙 위반 해소
- **Estimated Files**: 약 170(테스트 개명 101, 주석·제목 19+, 서식 61, 승인 파일 3, 설정 1(사용자 적용), `.git-blame-ignore-revs`)

---

## UX Design

### Before

```
eslint.config.ts: sas-wiki/adoption-pending-{reference-patterns,test-titles,test-filenames,test-kinds,vitest-lifecycle}
scripts/lib/__tests__/git.staged.test.ts   ← 'staged' 가 범주 자리에 있는 주제
// <작업 단계 이력> …                         ← 작업 이력 주석
foo(a, b) // prettier-ignore                ← 이유 없는 서식 예외
case-ids: FP1 이 두 파일에서 다른 계약       ← 겹친 ID
```

### After

```
eslint.config.ts: 임시 블록 없음(공용 규칙이 모든 scripts·harness .ts 에 적용)
scripts/lib/__tests__/gitStaged.test.ts 또는 git.<공용·프로젝트 범주>.test.ts
// <지금 동작과 이유>
foo(a, b)                                   ← Prettier 출력, prettier-ignore 금지 패턴
case-ids: 같은 계약만 원장 등록(R3·AN1), 나머지는 owner 접두 ID
```

### Interaction Changes

| Touchpoint                | Before                                   | After                                                      | Notes                                             |
| ------------------------- | ---------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------- |
| 새 테스트 파일 이름       | 주제를 자유롭게 붙임                     | `target[.kind][.source-scan].test.ts`, kind 는 등록된 범주 | 등록 안 된 kind 는 `test-filename-kind` 가 잡는다 |
| 주석·테스트 제목          | 작업 이력·없는 문서 절도 통과(목록 파일) | 모든 scripts·harness .ts 에서 차단                         | 임시 블록 삭제                                    |
| `// prettier-ignore`      | 허용                                     | `no-reference-patterns`(프로젝트 패턴)가 차단              | 파일 단위 `.prettierignore` 는 유지               |
| 같은 사례 ID 를 두 파일에 | 검사 없음                                | `case-ids` 원장에 등록된 공유만 허용                       | 원장은 공유 승인, 충돌은 ID 변경                  |

---

## Mandatory Reading

| Priority       | File                                                                                                                                          | Lines                 | Why                                                                       |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------- |
| P0 (critical)  | `docs/prds/common-harness-adoption/P4.rule-violations/research.md`                                                                            | 4, 5.4, 6, 7, 8, 9    | 재작성 기준·샘플, 개명 규칙과 예시 43건, case-ids 판단표, 커밋 순서       |
| P0 (critical)  | `eslint.config.ts`                                                                                                                            | adoption-pending 블록 | 지울 대상과 파일 목록                                                     |
| P0 (critical)  | `harness/enforce/{filename-tokens.project,comment-restrictions.project,case-ids,rule-decisions}.json`                                         | 전체                  | 고칠 승인 파일                                                            |
| P1 (important) | `scripts/__tests__/legacySweep.test.ts`, `harness/wiki-documents/__tests__/legacyExtension.guard.test.ts`(현재 이름)                          | 레지스트리·술어       | 다른 파일의 경로·줄·제목 접두(`it('CN1:`)를 문자열로 찾는다 — 깨지기 쉽다 |
| P1 (important) | `vitest.config.ts`, `vitest.harness.config.ts`                                                                                                | include/exclude       | `documentGuardTests` 수집 패턴(`*.guard{,.*}.test.ts`)                    |
| P2 (reference) | `harness/common-ts/docs/rules/{no-reference-patterns,test-filename,test-filename-kind,vitest-fake-lifecycle}.md`, `docs/repository-checks.md` | 해당 절               | 공용 규칙 동작                                                            |

## External Documentation

| Topic            | Source                                                              | Key Takeaway                                                                  |
| ---------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| prettier-ignore  | https://prettier.io/docs/ignore, https://prettier.io/docs/rationale | `// prettier-ignore` 는 다음 노드를 건너뛴다. 줄 끝 꼬리 형태는 문서에 없다   |
| git blame rename | https://git-scm.com/docs/git-blame                                  | 파일 전체 rename 은 자동으로 따라간다. 순수 rename 은 ignore 목록이 필요 없다 |
| rename 감지      | https://git-scm.com/docs/git-diff (`-M`, 기본 50%)                  | 개명과 서식 변경을 한 커밋에 섞지 않는다                                      |
| Vitest mock API  | https://vitest.dev/api/mock, https://vitest.dev/config/restoremocks | `withImplementation` 은 콜백이 끝나면 원래 구현으로 돌아간다                  |

---

## Patterns to Mirror

### CASE_ID_TITLE

// SOURCE: scripts/**tests**/legacySweep.test.ts (`itBlockRange(…, 'CN1:')`)

테스트 제목 머리는 `<ID>: <설명>` 이다. `case-ids` 는 맨 앞 ID 만 센다. `legacySweep`·`legacyExtension.guard` 가 `it('CN1:` 같은 접두로 블록을 찾으므로 ID 와 콜론, 그 줄의 형태를 유지한다. 새 ID 는 `P`·`W`·`T`+숫자(공용 work-history 패턴)를 쓰지 않고, 저장소에서 `rg` 0건인 owner 접두를 쓴다.

### COMMENT_REWRITE

// SOURCE: research.md 4.2·4.3

작업 단계·커밋 시점·낡은 상태 표지(`🔴RED`, `미구현`)를 지우고, 그 문장이 담던 이유가 아직 참이면 현재형으로 다시 쓴다. 없는 문서의 절은 그 규칙을 한 문장으로 옮긴다. 파일:줄은 선언 이름으로 바꾼다. 단언 범위를 늘리거나 줄이지 않는다. 단언 코드는 건드리지 않는다. 주석이 가리키는 대상(선언·파일·케이스)이 실재하는지 확인하고, 이유를 잃은 코드 형태(예: `build.vault` 의 동적 import)는 고치지 않고 「구현 결과」 특이사항에 후속 후보로 적는다.

### TEST_NAME (U1 (d1))

// SOURCE: research.md 5.4, sas-devc `src/harness/filename-tokens.project.json`

- R1 문법 `target[.kind][.source-scan].test.ts`. role 은 `helpers` 만.
- R2 target = 같은 폴더 부모의 모듈 stem. 저장소·파이프라인 단위(CLI 체인, README, 훅, 실 vault 빌드)는 주제 명사. 새 stem 이 다른 폴더의 소스 이름과 같으면 그 소스 옆 `__tests__` 로 옮기거나 이름을 바꾼다(`misplaced` 방지).
- R3 kind = 공용 15종(contract·guard·errors·options·messages·forms·integration·security·migration·build·invariant·render·flow·i18n·a11y)을 먼저, 맞는 것이 없으면 붙이지 않는다. 프로젝트 kind 는 `identity`·`visibility`·`commits`·`suppression`·`exclusion`(research.md 5.4 표의 설명). `survival` 은 2파일뿐이라 등록하지 않는다.
- R4 같은 target·kind 로 둘 이상이면 `owner+Topic` target 으로 나눈다(`gitStaged`). 합치기는 같은 주제이고 작을 때만 — 합친 파일은 rename 으로 남지 않아 기본 `git blame` 이 끊기고 무시 목록으로도 복원되지 않는다.
- R5 `harness/wiki-documents/__tests__` 의 `guard` 는 실제 문서 가드에만(자동 집행 수집 대상).

### APPROVAL_FILE

// SOURCE: harness/enforce/case-ids.json

주석 없는 JSON, Prettier 서식, 첫 키 `$schema`. case-ids 항목은 `{ id, files(2+, 정확한 경로), reason }`.

---

## Files to Change

| File                                                                 | Action                    | Justification                                               |
| -------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------- |
| `scripts/__tests__/cli.entrypoints.test.ts`                          | UPDATE                    | `mockRestore` → `withImplementation`, 주석 2건              |
| `scripts/__tests__/*` 19파일(no-reference-patterns·valid-title 목록) | UPDATE                    | 주석·제목 재작성                                            |
| 사례 ID 가 겹치는 테스트(14개 ID 계열) + 인용 주석                   | UPDATE                    | owner 접두 ID 로 변경, `cli.contract` 의 `T3`               |
| prettier-ignore 61파일                                               | UPDATE                    | 표지 제거 + `prettier --write`, `legacySweep` 상수 재구성   |
| `harness/enforce/comment-restrictions.project.json`                  | UPDATE                    | prettier-ignore 금지 패턴                                   |
| `harness/enforce/filename-tokens.project.json`                       | UPDATE                    | project kind 5개 추가, `seam` 삭제                          |
| 테스트 101개(scripts·harness)                                        | RENAME(`git mv`)          | U1 (d1)                                                     |
| 개명 참조(코드 리터럴 14줄 + 주석 약 68줄)                           | UPDATE                    | 옛 경로·파일명 갱신                                         |
| `harness/enforce/case-ids.json`                                      | UPDATE                    | `R3`·`AN1` 등록(개명 뒤 경로)                               |
| `eslint.config.ts`                                                   | UPDATE(사용자 적용 1회)   | 임시 블록 5개 삭제                                          |
| `harness/enforce/rule-decisions.json`                                | UPDATE                    | 임시 블록 항목 5개 삭제                                     |
| `.git-blame-ignore-revs`                                             | UPDATE                    | 서식 커밋·개명+참조 커밋 SHA                                |
| `vitest.config.ts`                                                   | UPDATE(보호 여부 확인 후) | `documentGuardTests` 주석의 틀린 서술(부수 수정, 별도 커밋) |

## NOT Building

- 공용 집행 테스트·수집, 공용 check 의 게이트 연결, `suppression-settings` 연결, 공용 정책 배열 export — Phase 5.
- 패턴에 걸리지 않는 작업 표지(`원장 ①`, `OQ-`, `CX-`, `D47`)의 일괄 정리와 그 패턴 추가 — 이번 범위 밖(같은 문장을 고칠 때만 함께 정리).
- 테스트를 owner 폴더로 옮기는 일반 이동 — `misplaced` 를 피하는 데 필요한 경우만.
- 루트 설정 파일(`vitest.config.ts` coverage 주석 등)의 작업 이력 주석 — 공용 주석 조각 범위 밖.
- 테스트 동작·단언 변경, 기능 변경, `cache/*.json` 형식 변경.

---

## Step-by-Step Tasks

RED 없음: 이 phase 는 동작을 바꾸지 않는 정리(주석·제목·이름·서식·ID)다. 기존 테스트 1,449 / 308 이 그대로 통과하고 건수·수집 집합이 같은 것이 동작 보존의 증거이며, 규칙 준수는 ESLint·공용 check 가 판정한다. 그래서 Task 마다 `refactor(P4)` 커밋(동작 보존 정리)으로 남기고, Task 마다 GREEN 에 해당하는 mini 감사를 한다. 코드 작업은 `sas-tdd-implement --green`(수정 모드)에 맡긴다. phase 마지막 REFACTOR 단계는 이 Task 들이 그 몫을 하므로 별도 정리 대상이 남지 않으면 생략한다.

공통 검증(모든 Task): Linux 클론에서 측정 설정(`eslint.measure.config.ts` — 기본 설정을 import 해 `sas-wiki/adoption-pending-` 블록을 뺀다, 클론에만 두고 커밋하지 않음)으로 그 Task 가 다룬 규칙·파일의 위반 0, `pnpm run lint`(현재 설정) exit 0, `pnpm test` 1,449·`pnpm run test:harness` 308(건수 동일), typecheck·format:check 통과.

### Task 0: 기준선

- **ACTION**: HEAD 클론에서 lint·typecheck·format, test 1,449·test:harness 308, `pnpm run build`·`pnpm run build-dev` 산출물(`cache/{summary,feeds}.{prod,dev}.json`) 해시(제품 파일 4개에 서식 변경이 들어가므로 dev·prod 모두), 측정 설정 위반 351, 공용 check 6종 결과, `vitest list`(두 설정) 목록을 기록한다.
- **VALIDATE**: 「구현 결과」에 적는다. 산출물 해시와 수집 목록은 Task 9 뒤 다시 비교한다.

### Task 1: `cli.entrypoints` 수명 주기 (`refactor(P4)`)

- **IMPLEMENT**: `scripts/__tests__/cli.entrypoints.test.ts` 의 `spy.mockRestore()` 를 `vi.spyOn(process.stdout, 'write')` 의 `withImplementation(capture, () => main(argv))` 로 바꾼다(research.md 7.1 A). 같은 파일의 작업 이력 주석 2건도 고친다.
- **GOTCHA**: 한 테스트에서 캡처를 두 번 하면 spy 를 다시 거는 경우가 있다 — 프로브에서 통과했지만 실제 파일에서 확인한다.
- **VALIDATE**: 측정 설정에서 이 파일 위반 0, 관련 테스트 통과.

### Task 2: 주석·제목 재작성 ① (`refactor(P4)`)

- **IMPLEMENT**: `deadValues.guard.test.ts`(주석 56/제목 6)·`cursor.cli.contract.test.ts`(38/4)의 `no-reference-patterns`·`vitest/valid-title` 위반을 COMMENT_REWRITE 로 고친다.
- **GOTCHA**: 제목 머리 ID·콜론 유지(CASE_ID_TITLE). `cursor.cli.contract` 는 Task 7b 에서 개명되므로 이 Task 는 내용만 고친다.
- **VALIDATE**: 측정 설정에서 두 파일 위반 0, `vitest list` 건수 동일.

### Task 3: 주석·제목 재작성 ② (`refactor(P4)`)

- **IMPLEMENT**: 나머지 16파일(`cli.contract`, `cli.envEnum`, `build.*` 14 — research.md 2.3 목록)의 위반. `cli.contract` 의 `T3` 와 `build.ignoreMediation` 의 케이스 표지 `RED-A`·`RED-B` 는 새 ID 로(저장소 0건 확인, research.md 4.3).
- **VALIDATE**: 측정 설정에서 `no-reference-patterns`·`valid-title` 전체 0.

### Task 4: 사례 ID 변경 (`refactor(P4)`)

- **IMPLEMENT**: research.md 6장 판단표에서 "ID 변경"인 14개를 **계열 단위로, 번호를 보존해** owner 접두로 바꾼다 — `FP1~FP5`→`WCV`, `V1`→`WIH1`, `SC1~SC14`→`CSTR`, `LX1~LX3`→`FDL`, `OT0~OT4`→`GOPT`(6장 판정 열대로, 새 접두는 저장소 0건 확인). 겹친 번호만 바꿔 한 파일 안에 접두가 섞이지 않게 한다. 그리고, 그 ID 를 인용한 주석도 바꾼다(6장 목록). `R3`·`AN1` 은 그대로 둔다(같은 계약, Task 8 에서 원장).
- **GOTCHA**: `legacySweep`·`legacyExtension.guard` 가 찾는 접두(`CN1:`·`MD2:`)를 건드리지 않는다.
- **VALIDATE**: `case-ids check`(빈 원장)가 `R3`·`AN1` 2건만 남김.

### Task 5: prettier-ignore 제거 + 서식 (`refactor(P4)`, blame 무시 대상)

- **IMPLEMENT**: 줄 끝 꼬리 196줄은 `sed -E 's/[[:space:]]*\/\/ prettier-ignore$//'`, 단독 줄 19줄은 줄째 지운다. `pnpm exec prettier --write` 를 바뀐 61파일에만. `legacySweep.test.ts` 의 `LEGACY_PREFIX_FACTS` 는 `Object.entries({ <접두사>: <커밋 수>, … }).map(([prefix, commits]) => ({ commits, prefix }))` 형태(두 접두사 이름은 레거시 스윕 예외 레지스트리가 등록한 그 줄에만 둔다) 로 재구성해 한 줄 술어를 유지한다(research.md 8.2).
- **GOTCHA**: 이 커밋에는 서식 외 변경을 섞지 않는다(blame 무시 목록 기준) — `legacySweep` 상수 재구성은 서식 커밋 직전의 별도 작은 커밋으로 둔다. 개명과 같은 커밋에 두지 않는다(rename 감지).
- **VALIDATE**: `rg -n 'prettier-ignore' scripts harness --glob '!harness/common-*'` 0건, test 1,449·308.

### Task 6: prettier-ignore 금지 패턴 (`refactor(P4)`)

- **IMPLEMENT**: `comment-restrictions.project.json` 에 research.md 8.4 의 패턴(`id: prettier-ignore`, 주석 전체 앵커 정규식, 메시지)을 더한다.
- **GOTCHA**: 이 패턴은 주석 조각 대상(`{scripts,harness}/**/*.ts`)만 본다. `.mjs` 껍데기와 Markdown 은 대상 밖이다(현재 사용처 0). 나중에 예외가 필요하면 인라인 억제가 아니라 그 파일의 설정 블록 + rule-decisions 기록으로만 연다.
- **VALIDATE**: 클론에서 제품·테스트 파일에 `// prettier-ignore` 를 넣으면 `no-reference-patterns`, `// prettier-ignore-start` 와 산문 언급은 통과. rule-decisions·restricted-messages check pass.

### Task 7a: project kind 등록 (Task 7b 와 같은 커밋)

- **IMPLEMENT**: `filename-tokens.project.json` 에 `identity`·`visibility`·`commits`·`suppression`·`exclusion`(type test, research.md 5.4 설명)을 더하고 `seam` 을 지운다. `helpers` 는 유지.
- **GOTCHA**: `derive.render.seam.test.ts` 는 개명 전까지 `seam` 토큰을 쓴다 → 7b 와 같은 커밋으로 묶는다.
- **VALIDATE**: 설정 로드(로더 검증)와 filename-tokens check.

### Task 7b: 테스트 개명 + 참조 갱신 (`refactor(P4)`, blame 무시 대상)

- **IMPLEMENT**:
  1. 먼저 개명 표(옛 경로 → 새 경로 101행, kind 선택 근거 한 줄)를 스크래치패드에 만들고 감사한다. research.md 5.4 의 예시 43건을 출발점으로 TEST_NAME 규칙 R1~R5 를 나머지에 적용한다. `generator.multiWriter` → `concurrentWriters.build`(제자리, misplaced 해소). `test-filename` 3건(`derive.render.seam`, `cursor.cli.contract`, `documentIntegrity.schema.contract`)도 포함.
  2. 표를 읽어 `git mv` 하고 추적 파일의 옛 경로·옛 파일명 문자열(코드 리터럴 14줄 — `legacySweep` 레지스트리·`feeds.envLeak` `NEW_TEST_FILES`·`legacyExtension.guard`·`deadValues.guard` — 와 주석 약 68줄)을 새 값으로 바꾸는 일회성 스크립트(스크래치패드)를 돌린다.
  3. 치환 뒤 `rg` 로 옛 이름 잔존 0건 확인. 부분 문자열 충돌 주의(`build.vault` ⊂ `build.vaultRoot`, `cli.contract` ⊂ `cursor.cli.contract`) — 긴 이름부터, 경계가 있는 정규식으로.
- **GOTCHA**:
  - 개명과 참조 갱신은 같은 커밋(나누면 그 커밋의 test 가 깨진다). 서식 변경은 섞지 않는다.
  - `harness/wiki-documents/__tests__` 의 `guard` kind 는 자동 집행 수집을 바꾼다(R5). 개명 전후 `vitest list` 의 test·test:harness 수집 집합(이름 매핑 기준)이 같은지 비교한다.
  - 새 stem 이 다른 폴더의 소스와 같으면 `test-targets` misplaced — 표 작성 때 `test-targets check` 를 미리 돌린다.
  - 임시 블록의 파일 목록은 옛 이름이라, 개명된 파일의 위반은 이미 Task 1~4 에서 0 이어야 한다.
  - 하네스 테스트 개명은 사용자의 보호 해제(작업본의 `protectedPaths.json`)에 기댄다. 다시 잠기면 사용자 적용으로 바뀐다.
- **VALIDATE**: 측정 설정 위반 0(`test-filename`·`test-filename-kind` 포함), filename-tokens·test-targets check pass, test·test:harness 수집 집합과 건수 동일.

### Task 8: case-ids 원장 (`refactor(P4)`)

- **IMPLEMENT**: `case-ids.json` 에 `R3`·`AN1`(research.md 6장 JSON 초안, 개명 뒤 경로)을 등록한다.
- **VALIDATE**: `case-ids check` pass.

### Task 9: 임시 블록 삭제 (`refactor(P4)`, 사용자 적용 1회)

- **IMPLEMENT**: `eslint.config.ts` 의 `sas-wiki/adoption-pending-*` 블록 5개와 그 앞 설명 주석을 지운 초안을 클론에서 검증해 `!mv` 로 제시한다. 같은 커밋에서 `rule-decisions.json` 의 해당 항목 5개를 지운다.
- **GOTCHA**: config-protection — 스크래치 초안(`draft-N`)을 사용자가 적용할 때까지 멈춘다. 블록과 원장 항목은 같은 커밋(나누면 rule-decisions check 실패). `legacyExtension.guard` 가 보는 `sas-wiki/legacy-shells` 줄은 건드리지 않는다.
- **VALIDATE**: `pnpm run lint`(실제 설정) exit 0, 비타입 lint exit 0, 공용 check 6종 pass, explicit-rules(Node API, P3 plan 방식) pass 유지, build·build-dev 산출물 해시가 Task 0 과 같음.

### Task 10: `.git-blame-ignore-revs` (`chore`, 별도 커밋)

- **IMPLEMENT**: Task 5(서식)·7b(개명+참조) 커밋 SHA 를 파일 머리 주석의 형식대로 추가한다(주석·제목 재작성 커밋은 넣지 않는다).

### Task 11(부수): `vitest.config.ts` 주석

- `documentGuardTests` 주석의 "복수 종류의 뒤쪽 접미도 허용한다"를 kind 하나 문법에 맞게 고친다. 설정 보호 대상이면 사용자 적용이 필요하므로 Task 9 초안과 같은 적용 시점에 별도 초안으로 묶고, 커밋은 분리한다.

### Task 12: PRD 반영

- Phase 4 결과, Decisions Log(U1 (d1)·U14 금지·project kind 5개·`seam` 삭제·case-ids 원장 원칙·blame 무시 기준·사용자 적용 1회), Phase 5 Scope 에 넘길 것(수집 패턴, 원장·토큰 표 계약 테스트, `test-targets` 게이트 연결 때 `--source-include` 에 test-utils 를 넣을지). Open Questions 의 U14 체크박스를 닫는다.

---

## Testing Strategy

### Unit Tests

새 테스트 없음(위 이유). 각 Task 뒤 test 1,449·test:harness 308 과 `vitest list` 전후 비교로 동작·수집 보존을 확인한다. 규칙 준수는 측정 설정 lint 와 공용 check 가 판정한다.

| Test                      | Input                                                 | Expected Output                           | Edge Case? |
| ------------------------- | ----------------------------------------------------- | ----------------------------------------- | ---------- |
| 수집 집합 보존            | 개명 전후 `vitest list`(두 설정)                      | 같은 테스트 수, guard 자동 집행 집합 동일 | Yes        |
| 경로 문자열 테스트        | `legacySweep`·`legacyExtension.guard`·`feeds.envLeak` | 개명 뒤에도 통과                          | Yes        |
| prettier-ignore 금지      | 클론에서 `// prettier-ignore` 삽입                    | `no-reference-patterns` 오류              | Yes        |
| prettier-ignore 오탐 없음 | `// prettier-ignore-start`, 산문 속 언급              | 통과                                      | Yes        |
| 산출물 동일               | Task 0·9 의 `pnpm run build`·`build-dev`              | `cache/*.{prod,dev}.json` 해시 동일       | No         |

### Edge Cases Checklist

- [x] 부분 문자열이 겹치는 파일명(치환 순서·경계)
- [x] 다른 파일의 줄·제목을 문자열로 찾는 테스트
- [x] guard 수집 패턴
- [ ] Windows 호스트 — Phase 7

---

## Validation Commands

### 클론과 측정 설정

```bash
B=/tmp/claude-1000/-workspace/<세션>/scratchpad/p4
git -c safe.directory='*' clone -q /workspace $B/cN && cd $B/cN
CI=1 HUSKY=0 pnpm install --frozen-lockfile --store-dir <공유 store>
cat > eslint.measure.config.ts <<'EOF'
import config from './eslint.config.ts'
export default config.filter((block) => !block.name?.startsWith('sas-wiki/adoption-pending-'))
EOF
pnpm exec eslint --config eslint.measure.config.ts --ignore-pattern eslint.measure.config.ts . -f json -o $B/measure.json
```

### Static Analysis

```bash
pnpm run typecheck && pnpm run lint && pnpm run format:check
pnpm exec eslint --config eslint.untyped.config.ts --max-warnings=0 --no-warn-ignored scripts harness/wiki-documents harness/test-utils
```

### 공용 check

P3 plan 「Validation Commands」의 6종(rule-decisions, restricted-messages, suppression-grants full, case-ids, filename-tokens, test-targets). EXPECT(Task 9 뒤): 모두 exit 0.

### Full Test Suite

```bash
pnpm test && pnpm run test:harness && pnpm run test:coverage && pnpm run build && pnpm run build-dev
```

EXPECT: 1,449 / 308, coverage 하한 유지, build·build-dev 산출물 해시 동일.

### Manual Validation

- [ ] 개명 표(101행)를 커밋 전에 검토(kind 선택 근거)
- [ ] `!mv` 적용 뒤 `/workspace` 의 `eslint.config.ts` 가 클론 검증본과 같음
- [ ] 사용자의 `protectedPaths.json` 미커밋 변경을 스테이징하지 않음

---

## Acceptance Criteria

- [ ] 임시 블록 5개와 rule-decisions 항목 5개 삭제, lint·비타입 lint exit 0
- [ ] 공용 check 6종 pass
- [ ] prettier-ignore 0건, 금지 패턴 동작
- [ ] 테스트 1,449 / 308, 수집 집합 동일, coverage 하한 유지, `cache/*.json` 동일
- [ ] `.git-blame-ignore-revs` 에 서식·개명+참조 커밋

## Completion Checklist

- [ ] 주석이 지금 동작과 이유만 담는다(단언 범위 불변)
- [ ] 제목 머리 ID·콜론 유지, 새 ID 에 P/W/T+숫자 없음
- [ ] 개명과 서식이 다른 커밋, 개명과 참조 갱신은 같은 커밋
- [ ] 측정 설정·개명 스크립트를 저장소에 남기지 않음

## Risks

| Risk                                | Likelihood | Impact | Mitigation                                                |
| ----------------------------------- | ---------- | ------ | --------------------------------------------------------- |
| 주석 재작성이 의미를 바꿈           | M          | M      | 원칙 4.2, Task 별 감사, 단언 코드는 건드리지 않음         |
| 개명 치환이 부분 문자열을 잘못 바꿈 | M          | H      | 긴 이름부터 치환, 경계 정규식, 잔존 `rg`, 테스트 전량     |
| guard 수집 집합 변화                | L          | H      | `vitest list` 전후 비교                                   |
| kind 판단 편차(60여 파일)           | M          | L      | 개명 표를 먼저 만들어 감사, R1~R5 근거 한 줄              |
| 사용자가 harness 보호를 다시 잠금   | L          | M      | 하네스 파일 작업을 사용자 적용으로 전환                   |
| 대규모 diff 로 감사 비용 증가       | H          | L      | Task 단위 감사, 기계 커밋(5·7b)은 스크립트·잔존 검사 중심 |

## Notes

- 사용자 결정(2026-11-18): **U1 (d1)** — target = 소유 모듈, kind = 공용 15종 + 프로젝트 5종(identity·visibility·commits·suppression·exclusion), 충돌 시 `owner+Topic`. **U8** `seam` 삭제(d1 에 따름). **U14 금지** — 215줄 제거·서식 적용·금지 패턴.
- 사용자 질의 없이 리서치 권고를 따른 것(가볍고 되돌리기 쉬움, 사용자에게 알림): `eslint.config.ts` 적용 1회(Task 9), 테스트 이동은 misplaced 해소에 필요한 경우만, case-ids 는 R3·AN1 원장 + 14개 ID 를 계열 단위로 변경(새 접두는 구현 때 저장소 0건 확인), `cli.entrypoints` 는 `withImplementation`, `generator.multiWriter` 는 `concurrentWriters.build` 제자리 개명, 작업 표지 추가 패턴은 범위 밖, harness 보호 해제 유지. `generator.multiWriter` 는 리서치 안에 권고가 둘(7.2 이동 / 5.4 제자리 개명)인데, 소스 이름을 테스트가 따라가지 않고 대상이 CLI 여러 개인 파이프라인 단위라는 R2 근거로 제자리 개명을 택한다. `test-targets` 개명 판정은 현재 명령(`--source-include '**/*.ts'`, test-utils 포함)으로 하고, 게이트 연결 때 test-utils 포함 여부는 Phase 5 로 넘긴다.
- research.md 요약:
  - PRD 범위 중 별칭·먼 상대 import(위반 0, `fda9ebc`), Vitest 자동 복원 설정(clearMocks·restoreMocks·unstubEnvs·unstubGlobals true), 직접 `process.env` 쓰기(0, `f81c8f8`)는 이미 끝났다. 남은 일: 주석·제목 249건(19파일), 테스트 이름 101, 사례 ID 16, `mockRestore` 1, misplaced 1, prettier-ignore 215줄.
  - 주석 패턴: 공용 work-history(phase/step/task·P/W/T 번호·RED/GREEN/REFACTOR), numeric-source(파일:줄), temporary-doc, 프로젝트 tdd §·규범 X·임시 문서 이름. 규칙은 실제 주석만 보고, 제목은 `valid-title` 의 `mustNotMatch` 로 같은 패턴을 본다. 재작성 기준 8개와 샘플은 research.md 4.2·4.3.
  - 테스트 이름: 147개 중 98개가 주제 슬롯을 쓴다(주제어 92종, 대부분 1회). 101개 중 68개는 같은 이름 소스가 있어 주제를 target 에 합치면 `test-targets` 소유 연결이 조용히 사라진다("no matching source passes"). sas-devc 는 `owner.kind`(kind = 반복 범주). (d1) 규칙 R1~R5, 공용 `build` kind 의 뜻(산출물 경로·체인·봉투)에 맞는 파일과 맞지 않는 파일(도메인 규칙은 도메인 kind), project kind 후보 표, 새 이름 예시 43건.
  - 개명 영향: Vitest 수집은 guard 외 98개라 집합 불변, 코드 리터럴 14줄·주석 약 68줄, case-ids 원장 경로. git blame 은 rename 을 따라간다 → 순수 rename 은 ignore 목록 불필요, 참조 치환이 섞인 개명 커밋은 넣는다. 개명과 서식은 분리(rename 감지 50%).
  - case-ids: 16개 중 R3·AN1 은 같은 계약(원장), 14개는 다른 계약의 번호 충돌(ID 변경). 원장은 공유 승인용이지 충돌 승인용이 아니다. `cli.contract` 의 `T3` 는 work-history 패턴에 걸려 ID 변경.
  - `vitest-fake-lifecycle`: 공용 문서는 자동 복원 아래 개별 `mockRestore` 를 보고하고 `mockReset`·`withImplementation` 을 허용한다. Vitest 5.0.5 프로브에서 둘 다 통과.
  - prettier-ignore 215줄/61파일(테스트 204·test-utils 7·제품 4), 196줄은 문서에 없는 줄 끝 꼬리 형태(Prettier 는 주석 값만 보고 무시 — 내부 구현 의존), 이유 주석 0. 제거·서식 실측: +917/−224, `legacySweep` 3건 실패 → 상수 재구성으로 1,449·308 통과. 공용 grants 는 prettier-ignore 를 집계하지 않는다. 금지 패턴은 주석 전체 앵커 정규식(`prettier-ignore-start`·산문은 통과).
  - 작업 순서와 사용자 적용 1회, 측정 설정으로 커밋마다 "블록 없이 0" 확인, 기계 치환 도구, blame 무시 기준(서식 커밋·개명+참조 커밋만).
  - 부수 발견: `vitest.config.ts` 의 `documentGuardTests` 주석이 kind 하나 문법과 맞지 않음, 루트 설정 파일의 작업 이력 주석은 공용 범위 밖.
  - 리서치 중 보호 훅이 시크릿 폴더 경로 리터럴과 클론 안 보호 경로 Bash 읽기를 막았고, 우회하지 않고 Read 도구·문서 확인으로 대신했다.

## 구현 결과

실행 환경: Node 24.22.1, pnpm 12.16.1. 코드 작업은 Linux 클론에서 Codex(gpt-6.1-sol high, 작업 클론 안에서만 쓰기)와 직접 스크립트로 했고, 검증한 diff 를 `/workspace` 에 옮겨 커밋했다. `eslint.config.ts` 사용자 적용은 Task 9 한 번이다.

**기준선(Task 0, `557644f` 클론)**: lint·typecheck·format 통과, 임시 블록을 뺀 측정 위반 351(error 253, warn 98, 104파일), `vitest list` 1026 / 192, build·build-dev 산출물 해시(sourceCommit 제외)를 기록.

**커밋**

| Task      | 커밋      | 내용                                                                                       |
| --------- | --------- | ------------------------------------------------------------------------------------------ |
| (부수)    | `e21c2fc` | P4 plan·research 의 레거시 접두사 표기 수정 — legacySweep LS2 가 HEAD 에서 실패하고 있었다 |
| 1         | `78b8b79` | cli.entrypoints: `withImplementation` + `finally` 의 `mockReset`, 주석                     |
| 2         | `7d9812a` | deadValues.guard·cursor.cli.contract 주석·제목                                             |
| 3         | `83e3637` | cli·build 계열 16파일 주석·제목, 새 ID `CSCRIPT1`·`IMCLEAR1`·`IMSURVIVE1`                  |
| 4         | `ac46ac3` | 사례 ID 계열 개명 FP→WCV, V1→WIH1, SC→CSTR, LX→FDL, OT→GOPT(번호 보존)                     |
| 5a        | `dfdaf6a` | legacySweep `LEGACY_PREFIX_FACTS` 를 `Object.entries` 형태로 재구성                        |
| 5b        | `5a81bf5` | prettier-ignore 215줄 제거 + Prettier 서식(61파일, 전후 AST 동일)                          |
| 6         | `b87c1bf` | prettier-ignore 금지 패턴                                                                  |
| 7a·7b     | `64b896f` | 테스트 101개 개명, 참조 치환, 프로젝트 kind 5종 등록·`seam` 삭제                           |
| 8         | `b01d516` | case-ids 원장 R3·AN1                                                                       |
| 9         | `90e4b33` | 임시 블록 5개·rule-decisions 기록 5개 삭제(사용자 적용)                                    |
| 10        | `ec9e3a4` | blame 무시 목록                                                                            |
| 11        | `76ffbc6` | `documentGuardTests` 주석                                                                  |
| 감사 수정 | `f492028` | blame 무시 목록에서 `64b896f` 제외, feedVisibility 주석의 폐기된 관례 정리                 |

**개명 표 요약(Task 7)**: 101개, kind 별 contract 19·invariant 14·build 11·identity 9·errors 7·visibility 6·integration 6·options 5·commits 5·suppression 5·migration 4·security 4·messages·forms·render·flow·exclusion 각 1·없음 1. 같은 target·kind 충돌은 owner+Topic target 으로 나눴다(예: gitStaged, documentStateMissingId). 다른 폴더 소스와 같은 이름(misplaced)은 피했다(generator→concurrentWriters, feedSurvival→feedLifecycle 등). 표는 Codex 가 근거·확신도(high 85·medium 16)와 함께 만들었고 감사에서 wikiDocSchema 1건을 contract 로 고쳤다.

**위반·check 변화**

| 항목                                                                 | 기준선 | 끝                             |
| -------------------------------------------------------------------- | ------ | ------------------------------ |
| 임시 블록 없이 측정한 lint 위반                                      | 351    | 0(임시 블록 삭제 뒤 실제 설정) |
| case-ids                                                             | 16     | 0(원장 2)                      |
| filename-tokens                                                      | 98     | 0                              |
| test-targets                                                         | 4      | 0                              |
| rule-decisions·restricted-messages·suppression-grants·explicit-rules | pass   | pass                           |

**회귀(HEAD `76ffbc6` 클론)**: typecheck·lint·format:check·비타입 lint 통과, test 111파일 1,449, test:harness 36파일 308, test:coverage 1,449(91.08/85.37/95.67/92.00, 줄 수 변화로 lines 91.99→92.00), build·build-dev 산출물이 기준선과 같음(sourceCommit 제외), 공용 check 6종·explicit-rules pass, 두 스위트 수집 테스트 이름이 개명 전과 같음. 감사 수정 뒤 해당 파일·legacySweep 재검증.

**감사(Codex gpt-6.1-sol xhigh, 같은 스레드)**

- Task 1~3(mini): Medium 1(예외 경로에서 stdout 구현 복원 누락) + Low 5(주석이 코드와 다른 설명·남은 결정 번호) → 수정, CLEAN.
- Task 4·5·6·8·9(mini): CLEAN.
- Task 7(mini): Low 4(wikiDocSchema kind, 옛 별칭 2, 틀린 SR4 인용) → 수정, CLEAN. `exclusion` 단일 사용은 승인된 예외로 수용.
- phase 감사(mini + 단위·통합 회귀): 파일 수는 많지만 주석·ID·서식·이름만 바뀌고 동작 변경이 없으며, Task 마다 감사했고 수집 집합·산출물 동일성을 기계로 확인했으므로 mini 를 골랐다. Low 2(blame 무시 목록의 정책 변경 섞인 커밋, 폐기된 관례 주석) → 수정.

**특이사항**

- `/workspace` 에서 경로 없이 커밋하면 스테이징하지 않은 수정 파일이 커밋에 섞인 일이 두 번 있었다(Task 1 커밋에 cli.contract·cli.envEnum, 재시도에 deadValues.guard). 보호 훅·rtk·lint-staged·문서 id 훅은 원인이 아니었고 클론에서는 재현되지 않았다. 미푸시 로컬 커밋이라 `reset --soft` 로 되돌리고, 이후 모든 커밋을 `git commit -F <msg> -- <경로>`(또는 `--pathspec-from-file`)로 하고 커밋마다 `show --stat` 으로 확인했다.
- Codex implement 샌드박스는 자식 프로세스를 띄우지 못해(EPERM) 테스트·lint 는 내가 클론에서 돌렸다. 첫 위임은 내가 준 검증 기준(파일 이름 규칙까지 0)이 잘못돼 Codex 가 멈췄고, 기준을 고쳐 이어갔다.
- REFACTOR 생략: Task 들이 동작 보존 정리 자체이고 Task 마다 감사했다. 남은 정리 대상이 없다.
- 후속 후보(코드 형태는 그대로 둠): `build.ignoreMediation`(현 이름 feedSuppressionMediation.suppression)의 동적 import 는 근거였던 "구현 전 모듈 부재"가 사라졌다. `build.artifactPaths`(현 artifactPaths.build)의 오류 문자열 안 `[RED]` 는 실행 코드라 범위 밖이었다.
- 패턴에 걸리지 않는 작업 표지(원장 ①, OQ-, CX-, D47)는 같은 문장을 고칠 때만 정리했다. lint 0 이 이런 표지의 완전 정리를 뜻하지는 않는다.
- 보호 경로: 사용자가 harness/** 보호를 풀어 하네스 테스트 개명·승인 파일 수정을 직접 했다(`protectedPaths.json` 미커밋 변경은 사용자 소유라 커밋하지 않음).
