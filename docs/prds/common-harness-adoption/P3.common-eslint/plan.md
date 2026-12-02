# Plan: Phase 3 공용 ESLint 조각과 승인 파일

## Summary

sas-devc 공용 하네스(c0a6e91)의 새 설정 팩토리로 공용 ESLint 조각(이름·경로·주석·Vitest·억제)을 `eslint.config.ts` 끝에 다시 붙이고, `harness/enforce/` 승인 파일을 공용 스키마에 맞게 정비한다. 위반이 남은 공용 규칙은 규칙·파일별 임시 off 블록으로 묶어 lint 를 녹색으로 유지하고(해소는 Phase 4), 공용 check 를 실행해 위반 재측정표를 남긴다.

## User Story

As a sas-wiki 유지보수자(사람·에이전트), I want 공용 하네스 규칙이 lint 에 연결되고 승인 파일이 공용 스키마를 지키기를, so that 위반이 0 인 공용 규칙은 바로 게이트가 되고 남은 위반은 Phase 4 에서 목록을 줄여 가며 해소할 수 있다.

## Problem → Solution

공용 조각은 커밋 `ba25a07` 에서 빠진 채이고, 승인 파일은 옛 API·스키마 기준이다(`explicit-rules.json` 의 `scope` 는 스키마 위반, grants baseline 커밋에 승인 표지가 없어 grants 검사 실패, `.local` 이름) → 새 API 로 공용 조각을 붙인 `eslint.config.ts`, 공용 스키마를 지키는 승인 파일, 임시 off 블록과 그 기록(rule-decisions), 공용 check 실행 결과와 규칙·파일별 재측정표.

## Metadata

- **Complexity**: Medium
- **Source PRD**: `docs/prds/common-harness-adoption/prd.md`
- **PRD Phase**: Phase 3 공용 ESLint 조각과 승인 파일
- **Estimated Files**: 9(사용자 적용 2, 승인 파일 6, README 1)

---

## UX Design

### Before

```
pnpm run lint → 프로젝트 블록만(sas-wiki/*). 공용 이름·경로·주석·Vitest·억제 규칙 없음
common-ts rule-decisions check → 통과 / suppression-grants check → 실패(baseline 에 표지 없음)
explicit-rules.json → 공용 스키마 위반(scope)
```

### After

```
pnpm run lint → 프로젝트 블록 + 공용 조각. 위반 0 인 공용 규칙은 바로 실패 게이트,
               위반이 남은 규칙은 sas-wiki/adoption-pending-* 블록에서 해당 파일만 off
common-ts rule-decisions·restricted-messages·suppression-grants check → 통과
common-ts case-ids check → 실행되고 위반 16(빈 원장, Phase 4 에서 해소)
```

### Interaction Changes

| Touchpoint               | Before                 | After                                                                        | Notes                                    |
| ------------------------ | ---------------------- | ---------------------------------------------------------------------------- | ---------------------------------------- |
| `pnpm run lint`·pre-push | 프로젝트 규칙          | + 공용 규칙(경로·별칭·억제·이름 대부분은 즉시 강제)                          | 목록 밖 파일의 새 위반도 잡힌다          |
| pre-commit(lint-staged)  | 비타입 설정            | 같은 설정에 공용 조각 포함. 공용 규칙 2개는 타입 정보가 없어 비타입에서 끈다 | 끄지 않으면 설정 로드가 중단된다(실측)   |
| 억제 주석                | 프리셋 eslint-comments | 승인표에 없는 억제는 `common-ts/no-unapproved-suppressions` 가 막는다        | 기존 억제 1건은 승인표(baseline 7857fd8) |

---

## Mandatory Reading

| Priority       | File                                                                                                 | Lines                 | Why                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------- | --------------------- | ---------------------------------------------------------------- |
| P0 (critical)  | `docs/prds/common-harness-adoption/P3.common-eslint/research.md`                                     | 4.2, 4.3, 5, 6.3, 8.3 | 실측으로 돈 설정 스케치, 승인 파일 초안, 토큰 표, 임시 블록 초안 |
| P0 (critical)  | `eslint.config.ts`                                                                                   | 1-328                 | 출발점(현재 블록 전부 유지). 끝에 공용 조각을 붙인다             |
| P0 (critical)  | `eslint.untyped.config.ts`                                                                           | 1-24                  | 비타입 파생 설정. 공용 규칙 2개 off 를 되살린다                  |
| P0 (critical)  | `harness/enforce/rule-decisions.json`                                                                | 전체                  | 기록 형식(scope·rule·setting·content), 현재 scope 8종·81항목     |
| P1 (important) | `git show 7857fd8:eslint.config.ts`                                                                  | 1-210                 | 옛 공용 조각(우리 이름 `commonPolicyConfig`) — 옵션 값의 출처    |
| P1 (important) | `harness/common-ts/docs/configuration.md`, `docs/repository-checks.md`                               | 해당 절               | 로더·토큰 표·rule-decisions 검사 동작                            |
| P2 (reference) | `harness/enforce/{inline.grants,restricted-messages,comment-restrictions.local,explicit-rules}.json` | 전체                  | 현재 승인 파일                                                   |

## External Documentation

| Topic                    | Source                                                                | Key Takeaway                                                                                           |
| ------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 공용 설정 팩토리         | `harness/common-ts/dist/eslint/config.d.ts`, `docs/configuration.md`  | `createNamingConfig` 는 `folderFilenameCase` 필수, `tests: { extensions }` 만, 어휘는 `filenameTokens` |
| rule-decisions 검사      | `harness/common-ts/docs/repository-checks.md` "Direct rule decisions" | default export 안 **리터럴 블록의 `name`** 만 본다. 변수·spread 는 따라가지 않는다                     |
| suppression-grants       | `harness/common-ts/docs/checks/suppression-grants.md`                 | 과거 인라인 근거는 승인 ID(`[approval:…]`)가 있어야 한다                                               |
| ESLint bulk suppressions | https://eslint.org/docs/latest/use/suppressions                       | error 규칙만 억제한다. 공용 `lint-bypass` 가 추적되는 suppressions 파일을 위반으로 본다 → 쓰지 않는다  |

---

## Patterns to Mirror

### NAMING_CONVENTION — 블록 이름

// SOURCE: eslint.config.ts (sas-wiki/temp-file-names 블록)

```ts
  {
    name: 'sas-wiki/temp-file-names',
    files: ['scripts/lib/atomic.ts'],
    rules: { 'sonarjs/pseudo-random': 'off' },
  },
```

프로젝트 블록은 `sas-wiki/<kebab 이름>`, default export 안의 객체 리터럴이다. 새 블록: `sas-wiki/native-comments`, `sas-wiki/native-typescript-product`, `sas-wiki/native-typescript-tests`, `sas-wiki/explicit-common`, `sas-wiki/adoption-pending-<규칙>`.

### ERROR_HANDLING — 설정 로드 실패

// SOURCE: git show 7857fd8:eslint.config.ts (aliasSource 준비)

```ts
const aliasSource = await collectAliasSource({ repoRoot: basePath, basePath, source: aliasOwner })
if (!aliasSource.ok) throw new Error(JSON.stringify(aliasSource.diagnostics))
```

공용 로더·팩토리는 `ValidationResult` 를 돌려준다. 실패하면 진단을 담아 바로 throw 해 설정 로드를 멈춘다(조용한 폴백 금지).

### RULE_DECISION_ENTRY — 원장 기록

// SOURCE: harness/enforce/rule-decisions.json (no-unsafe-type-assertion 항목)

```json
{
  "scope": "sas-wiki/typescript",
  "rule": "@typescript-eslint/no-unsafe-type-assertion",
  "setting": "error",
  "content": "프리셋 밖 규칙이다. `as unknown as`까지 기계가 잡도록 테스트까지 켠다."
}
```

`setting` 은 소스의 값과 같은 JSON(문자열 또는 배열). 변수를 쓰는 값은 식 문자열로 적는다(예: `"['error', nativeTypeScriptOptions]"`). `content` 는 한국어 한두 문장으로 이유를 적는다.

### APPROVAL_FILE — 승인 파일 형식

// SOURCE: harness/enforce/inline.grants.json:1-2

```json
{
  "$schema": "../common-ts/dist/schemas/grants.schema.json",
```

주석 없는 JSON, Prettier 서식, 첫 키 `$schema` = `../common-ts/dist/schemas/<이름>.schema.json`. 설명 문구는 한국어.

### CONFIG_COMMENT — 설정 파일 주석

// SOURCE: eslint.config.ts:1 과 sas-wiki/env-boundary 블록

```ts
// 규칙을 끄거나 옵션을 바꾼 이유는 harness/enforce/rule-decisions.json 에 둔다.
// CLI 진입점은 환경을 읽는 경계다. 읽은 값은 main 의 옵션으로 넘긴다.
```

주석은 한국어, 지금 동작과 이유만. 작업 문서·phase·task 번호를 가리키지 않는다(공용 `no-reference-patterns` 가 잡는다).

### TEST_STRUCTURE

이 phase 는 새 테스트를 쓰지 않는다(「Testing Strategy」). 승인 파일 계약 테스트·집행 테스트는 Phase 5 범위다.

---

## Files to Change

| File                                              | Action                   | Justification                                                                                    |
| ------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------ |
| `harness/enforce/comment-restrictions.local.json` | RENAME → `.project.json` | `.local` 은 sas-devc 에서 개인용·미추적 뜻. 내용 유지                                            |
| `harness/enforce/explicit-rules.json`             | DELETE                   | 사용자 결정(U2): 공용 기본 사용. 의도(TS 규칙 직접 결정)는 rule-decisions 로                     |
| `harness/enforce/inline.grants.json`              | UPDATE                   | baseline `8a75cbb…` → `7857fd83e596423aa2d0eda7d11731b0cb02553e`(사용자 결정 U6)                 |
| `harness/enforce/filename-tokens.project.json`    | CREATE                   | 프로젝트 토큰 표(`helpers`·`seam`, 재설계한 금지 패턴)                                           |
| `harness/enforce/case-ids.json`                   | CREATE                   | 빈 원장 `{ $schema, items: [] }`. 겹침 16건은 Phase 4                                            |
| `harness/enforce/rule-decisions.json`             | UPDATE                   | 새 리터럴 블록 기록, TS 규칙 4건 추가, `unicorn/filename-case` content 수정                      |
| `eslint.config.ts`                                | UPDATE(사용자 적용)      | 공용 조각·native·explicit·임시 off 블록. config-protection 대상 → 스크래치 초안을 사용자가 `!mv` |
| `eslint.untyped.config.ts`                        | UPDATE(사용자 적용)      | `common-ts/filename-export-match`·`relative-near-import` off 복구. 막히면 같은 절차              |
| `README.md`                                       | UPDATE                   | 저장소 구조에 `harness/enforce/`(공용 하네스 승인 파일) 한 줄                                    |

`restricted-messages.json` 은 그대로 둔다(공용 4룰의 상위집합, 검사 통과). `folder-filename-case.project.json` 은 만들지 않는다(모든 파일 camelCase, 공용 기본과 충돌 없음).

## NOT Building

- 공용 규칙 위반 해소(주석·제목 재작성, 테스트 파일 개명, 사례 ID 정리, Vitest 수명 주기) — Phase 4.
- 테스트 이름 주제 조각 98개의 처리 방식(U1)과 `seam` 유지 여부(U8) — Phase 4 plan 에서 사용자 결정. 이 phase 는 `test-filename-kind` 를 임시 off 로 둔다.
- 의존성 정확 고정을 강제하는 린트·테스트 — 사용자 결정 2026-11-18: 정확 고정과 `saveExact` 는 유지하되 강제 장치는 두지 않는다(eslint-plugin-package-json 도입 안 함).
- 승인 파일 계약 테스트(이름 문법·`.local.` 금지·`$schema`), 집행 테스트, 공용 check 의 훅·CI 연결, `commonPolicyConfig` export — Phase 5.
- `suppression-settings` 검사 연결 — 임시 off 블록이 "direct weakening" 으로 보일 수 있어 블록을 비운 뒤(Phase 5 이후).
- `package.json` 에 공용 check 스크립트 추가 — 연결하는 Phase 5 에서.
- `vitest.config.ts` 의 `documentGuardTests` 패턴 정리 — 수집을 다루는 Phase 5.

---

## Step-by-Step Tasks

RED 없음: 이 phase 는 설정·승인 파일만 바꾸고 새 동작이 없다. 검증 수단은 ESLint 실행과 공용 check(결정적 도구)다. 승인 파일 계약 테스트는 Phase 5 에서 집행 테스트와 함께 쓴다(그때 RED). 그래서 Task 1·2 는 `feat(P3)` 커밋, Task 3(정리·정정)은 `refactor(P3)` 별도 커밋이다.

### Task 0: 기준선

- **ACTION**: Linux 클론에서 현재 HEAD 의 lint·typecheck·format:check 통과와 공용 check 상태를 기록한다.
- **IMPLEMENT**: 「Validation Commands」의 클론 절차로 `pnpm run lint`, `pnpm run typecheck`, `pnpm run format:check`, `common-ts rule-decisions check`(pass 예상), `suppression-grants check --mode full`(violation 예상).
- **MIRROR**: Phase 2 Task 0.
- **GOTCHA**: 공용 수집기는 Git 인덱스만 본다. 클론에 초안을 둘 때는 `git add` 후 검사한다.
- **VALIDATE**: 결과를 「구현 결과」에 적는다.

### Task 1: 승인 파일 정비 (GREEN, `feat(P3)`)

- **ACTION**: `harness/enforce/` 의 승인 파일을 공용 스키마에 맞춘다. 사용자가 harness/** 보호를 풀었으므로(2026-11-18) 직접 쓴다.
- **IMPLEMENT**:
  1. `git mv harness/enforce/comment-restrictions.local.json harness/enforce/comment-restrictions.project.json`(내용 그대로).
  2. `git rm harness/enforce/explicit-rules.json`.
  3. `inline.grants.json` 의 `baseline.commit` 을 `7857fd83e596423aa2d0eda7d11731b0cb02553e` 로.
  4. `filename-tokens.project.json` 신설: research.md 6.3 초안 그대로(`$schema` + `helpers`(name)·`seam`(test) + restricted 12항목). 설명은 한국어.
  5. `case-ids.json` 신설: `{ "$schema": "../common-ts/dist/schemas/case-ids.schema.json", "items": [] }`.
- **MIRROR**: APPROVAL_FILE.
- **GOTCHA**:
  - 현재 `eslint.config.ts` 는 이 파일들을 읽지 않으므로 Task 1 만 커밋해도 lint 는 그대로 통과한다. `rule-decisions.json` 은 Task 2 에서 블록과 함께 바꾼다(먼저 바꾸면 rule-decisions 검사가 없는 블록을 찾아 실패).
  - 토큰 표는 로더가 검증한다(중복·교차 충돌·위험 정규식). `e2e`·`spec`·`test` 는 공용 reserved, `integration` 은 공용 kind 라 넣지 않는다.
  - Prettier 서식을 맞춘다(대상 파일만 `pnpm exec prettier --write`).
- **VALIDATE**: 클론에서 `suppression-grants check --mode full` pass, `case-ids check` 실행(exit 1, 위반 16, exit 2 아님), `filename-tokens check` 실행(exit 2 아님), `format:check` 통과. 토큰 표·주석 패턴의 로더 검증은 Task 2 설정 로드로 확인.

### Task 2: 공용 조각 연결 (GREEN, `feat(P3)`, 사용자 적용 지점)

- **ACTION**: `eslint.config.ts` 끝에 공용 조각과 프로젝트 재정의 블록을 붙이고, 비타입 설정·rule-decisions·README 를 맞춘다.
- **IMPLEMENT**:
  1. `eslint.config.ts`: research.md 4.2 스케치대로.
     - import 추가: `readFileSync`(node:fs), `eslintCommentsPlugin`(`@eslint-community/eslint-plugin-eslint-comments`), `commonTs`(`@sas/eslint-plugin-common-ts`), `/core` 로더 4개(`collectAliasSource`·`loadCommentPatterns`·`loadFilenameTokens`·`loadFolderFilenameCase`), `/core/pure` 의 `validateSuppressionGrants`, `/eslint/config` 팩토리 5개(`createCommentConfig`·`createNamingConfig`·`createPathConfig`·`createSuppressionConfig`·`createVitestConfig`).
     - 상단 준비: `basePath`, `enforcePolicy`, `roots = ['./scripts', './harness']`, `code`·`tests`·`testSupport`, `aliasSource`, `commentPolicy`(`additionalFile: comment-restrictions.project.json`), `filenameTokens`, `folderFilenameCase`(인자 없음), `basePolicyConfig`(Naming 1회·Path·Comment·Vitest), grants 검증, `suppressionPolicy`, `nativeTypeScriptOptions`.
     - default export 끝(`sas-wiki/prettier-tail` 뒤)에 `...basePolicyConfig`, `...suppressionPolicy.value`, 리터럴 블록 `sas-wiki/native-comments`·`native-typescript-product`·`native-typescript-tests`·`explicit-common`, 그리고 research.md 8.3 의 임시 블록 5개(파일 목록은 research.md 9.3 표를 출발점으로 클론 실측으로 확정).
     - `test-filename-kind` 임시 블록은 `files: tests` 전체(98파일이라 규칙 전역 off, 사용자 결정 U4).
     - `vitest/valid-title` 임시 블록은 `['error', {}]`(공용 제목 패턴만 빼고 recommended 검사는 유지. 심각도만 쓰면 앞 블록 옵션을 이어받아 효과가 없다).
  2. `eslint.untyped.config.ts`: `sas-wiki/untyped` rules 맨 앞에 `'common-ts/filename-export-match': 'off'`, `'common-ts/relative-near-import': 'off'`.
  3. `harness/enforce/rule-decisions.json` 에 추가(RULE_DECISION_ENTRY 형식):
     - `sas-wiki/native-comments` 의 `@eslint-community/eslint-comments/no-use`, `sas-wiki/native-typescript-product`·`native-typescript-tests` 의 `@typescript-eslint/ban-ts-comment`(식 문자열), `sas-wiki/explicit-common` 의 `common-ts/prefer-package-imports`·`import-x/no-nodejs-modules`.
     - 임시 블록 5개: content 에 "공용 규칙 도입 시 남은 위반 N건(M파일). 위반을 고치면 파일을 목록에서 빼고, 비면 블록을 지운다."
     - `sas-wiki/typescript` 의 `@typescript-eslint/no-explicit-any`·`no-floating-promises`·`no-non-null-assertion`·`only-throw-error`(explicit-rules.json 에서 옮김. 이유는 옛 reason "타입 안전의 핵심 규칙이라 프리셋 변경에 맡기지 않고 직접 켠다." 를 쓴다).
     - `unicorn/filename-case` content: 공용 조각이 `code` 제품 파일에 같은 값을 걸고 테스트에서는 끄므로, 직접 설정은 공용 범위 밖(루트 설정 파일·`scripts/*.mjs`)을 위해 둔다는 뜻으로 고친다.
  4. `README.md` 「저장소 구조」에 `harness/enforce/        공용 하네스 승인 파일(규칙 결정·억제 승인·이름 토큰 등)` 한 줄(`harness/test-utils/` 위).
- **MIRROR**: NAMING_CONVENTION, ERROR_HANDLING, RULE_DECISION_ENTRY, CONFIG_COMMENT.
- **IMPORTS**: research.md 4.2 의 import 블록. 기존 `eslintComments`(configs) import 는 유지하고 플러그인 객체 import 를 별도 이름(`eslintCommentsPlugin`)으로 더한다.
- **GOTCHA**:
  - **config-protection**: `eslint.config.ts`(와 `eslint.untyped.config.ts` 가 막히면 그것도)는 Edit/Write 가 막힌다. 스크래치패드에 `draft-eslint-config`·`draft-eslint-untyped` 로 쓰고 `blocked-edit-fallback` 절차대로 `!mv` 명령을 제시한다. 사용자가 적용할 때까지 이 Task 는 멈춘다(자율 진행에서도 사용자 적용 지점). 클론 검증을 먼저 끝낸 초안만 제시한다.
  - 공용 조각은 unicorn 프리셋 **뒤**에 와야 테스트 파일의 `unicorn/filename-case` 를 끈다. 임시 블록은 공용 조각 **뒤**.
  - rule-decisions 는 리터럴 블록만 읽는다. native·explicit·임시 블록을 배열 변수로 만들어 spread 하지 않는다.
  - `code` 에 `scripts/*.mjs` 를 넣지 않는다(`legacy-shells` 가 projectService 를 끄는데 `filename-export-match` 는 Program 이 필요).
  - 설정 파일 자신(`eslint.untyped.config.ts` 의 `./eslint.config.ts` import)도 lint 대상이다 — 클론 lint 로 `prefer-package-imports` 를 확인한다(리서치 측정은 0건).
  - `lint` 는 `--max-warnings=0` 이다. warn 규칙(`test-filename-kind`)도 0 이어야 한다.
  - 공용 규칙 위반이 생기는 파일을 이 phase 에서 고치지 않는다(Phase 4). 임시 블록 목록에 없는 파일에서 위반이 나오면 목록에 더하고 건수를 기록한다.
  - `/workspace` 에서 `pnpm exec` 는 자동 설치를 돌린다(Phase 1·2 관측, 락 변화 없음). 검증은 클론에서.
- **VALIDATE**: 클론에 초안을 적용하고 `pnpm run lint`(exit 0), 비타입 lint(exit 0), `typecheck`, `format:check`, `common-ts rule-decisions check`(pass), `restricted-messages check`(pass), explicit-rules Node API 확인(pass, `checked: 2`). 「Testing Strategy」의 경계 변형 3종. 임시 블록을 뺀 측정 설정으로 규칙별 위반이 research.md 9.2 와 같은지(351/104) 대조.

### Task 3: import zones 정리 (`refactor(P3)`, 사용자 적용 지점)

- **ACTION**: `sas-wiki/import-zones` 에서 공용 `no-test-utilities-import` 와 겹치는 test-utils 항목을 빼고(정본 우선), 없는 경로를 바로잡는다(범위 밖 정정 — 리서치 권고 U7(a), 강제가 약해지지 않음을 실측으로 확인).
- **IMPLEMENT**: zone 2 의 `from` 에서 `./scripts/test-utils` 를 빼고 `./scripts/__fixtures__` → `./scripts/lib/__fixtures__`, message 를 `제품 코드에서 테스트 자산을 import 하지 않는다` 로. zone 3 의 `from` 에서 `./harness/test-utils/**` 를 빼고 `./harness/*/__tests__/**` 만 남긴다.
- **MIRROR**: 기존 zone 형식.
- **GOTCHA**: Task 2 와 같은 config-protection 절차. Task 2 초안에 섞지 않는다(정정과 본 작업 분리, 사용자 적용은 두 번). zone 메시지 변경은 restricted-messages 검사(메시지 존재)에 영향이 없다.
- **VALIDATE**: 클론 lint exit 0, `restricted-messages check` pass. 제품 파일에서 test-utils 를 상대 경로와 `#scripts/test-utils/…` 별칭으로 import 하는 임시 변형이 `common-ts/no-test-utilities-import` 로 잡히는지.

### Task 4: 공용 check 실행과 재측정표

- **ACTION**: 공용 check 를 실행해 "실행 가능"을 확인하고, 임시 블록을 뺀 측정으로 규칙·파일별 위반표를 「구현 결과」에 남긴다(Phase 4 의 입력).
- **IMPLEMENT**: 「Validation Commands」의 공용 check 6종과 측정 설정(클론에만 두는 `eslint.measure.config.ts` 가 기본 설정에서 `sas-wiki/adoption-pending-*` 블록을 걸러 실행).
- **GOTCHA**: 측정 설정은 저장소에 커밋하지 않는다. `case-ids`·`filename-tokens`·`test-targets` 는 위반이 정상(Phase 4 몫)이다. exit 2(입력 오류)가 아니면 "실행 가능".
- **VALIDATE**: 표가 규칙별 건수·파일별 건수·check 별 exit 코드를 담는다.

### Task 5: PRD 반영 (sas-prp-task 의 PRD 반영 단계)

- Decisions Log: explicit-rules 삭제(PRD 의 "상위집합" 결정 변경, U2), grants baseline 교체(U6), 해소 기간 임시 off 블록(U4), 정확 고정 강제 장치 없음(2026-11-18, U3. Phase 1 의 "강제는 Phase 3·5" 중 표기 강제(린트·테스트)를 모두 없앤다. sas-devc 범위 satisfies 같은 매니페스트 관계 계약은 이 결정 밖이며 Phase 5 후보로 남긴다), 승인 파일 이름·토큰 표·explicit-rules·untyped 공용 규칙 끔 행의 "plan 에서 재확인" 정리.
- PRD 본문 문구: Technical Approach 의 "대체형 목록(explicit-rules·restricted-messages)은 공용 기본의 상위집합"과 Phase 5 계약 테스트의 "상위집합 여부"를 restricted-messages 만으로 고친다. Phase 3 Scope 의 "의존성 정확 고정을 강제하는 린트 … 함께 다룬다" 문장을 결정(강제 없음)에 맞춘다.
- Phase 4 Scope 에 재측정표 요약과 U1(테스트 이름)·U8(`seam`)·U5(case-ids 원장) 미결을 넘긴다. Phase 5 Scope 에 `commonPolicyConfig` export(U9)·`suppression-settings` 연결 순서·`documentGuardTests` 패턴을 넘긴다.

---

## Testing Strategy

### Unit Tests

새 테스트 없음(위 Task 절 이유). 설정 변경은 테스트 실행에 영향을 주지 않으므로 회귀는 phase 마지막 감사의 전체 단위·통합 회귀(`--regression unit-integration`)로 확인한다. `gitHooks.contract`·`ciPipeline.contract` 는 lint 명령 문자열만 단언해 영향이 없다(추론, 감사 회귀로 확인).

| Test                 | Input                                              | Expected Output                                | Edge Case? |
| -------------------- | -------------------------------------------------- | ---------------------------------------------- | ---------- |
| 설정 로드(타입)      | `pnpm run lint`                                    | exit 0                                         | No         |
| 설정 로드(비타입)    | untyped 설정으로 `.ts` 파일 lint                   | 로드 성공, exit 0                              | Yes        |
| 승인 파일 누락       | 클론에서 `filename-tokens.project.json` 삭제       | 설정 로드가 진단과 함께 중단(`additionalFile`) | Yes        |
| 억제 무승인          | 클론의 제품 파일에 `eslint-disable-next-line` 추가 | `common-ts/no-unapproved-suppressions` 오류    | Yes        |
| 임시 블록 밖 새 위반 | 클론의 비목록 테스트에 작업 번호 주석 추가         | `common-ts/no-reference-patterns` 오류         | Yes        |

### Edge Cases Checklist

- [x] 승인 파일 누락(로더 throw)
- [x] 비타입 설정(Program 없음)
- [x] 인덱스에 없는 새 승인 파일(수집기는 `git add` 뒤에 본다)
- [ ] Windows 호스트 — Phase 7

---

## Validation Commands

### 클론 준비

```bash
B=/tmp/claude-1000/-workspace/<세션>/scratchpad/p3
git -c safe.directory='*' clone -q /workspace $B/cN && cd $B/cN
CI=1 HUSKY=0 pnpm install --frozen-lockfile --store-dir $B/store
# 미커밋 변경은 git -C /workspace diff 를 apply 하고 새 파일을 복사한 뒤 git add
```

### Static Analysis

```bash
pnpm run typecheck && pnpm run lint && pnpm run format:check
pnpm exec eslint --config eslint.untyped.config.ts --max-warnings=0 --no-warn-ignored scripts harness/wiki-documents harness/test-utils
```

EXPECT: 모두 exit 0

### 공용 check

```bash
pnpm exec common-ts rule-decisions check --ledger harness/enforce/rule-decisions.json --eslint-config eslint.config.ts --format json
pnpm exec common-ts restricted-messages check --eslint-config eslint.config.ts --include '**/*.ts' --policy harness/enforce/restricted-messages.json --format json
pnpm exec common-ts suppression-grants check --include '**/*.ts' --grant harness/enforce/inline.grants.json --assigned-type eslint --assigned-type typescript --complete-kind inline --test-glob '**/*.test.ts' --project-kind app --mode full --format json
pnpm exec common-ts case-ids check --include '**/*.test.ts' --ledger harness/enforce/case-ids.json --options '{"idPattern":"^[A-Z]{1,5}[0-9]+[a-z]?(?=[:\\s]|$)","callNames":["describe","it","test","suite"]}' --format json
pnpm exec common-ts filename-tokens check --include '**/*.test.ts' --filename-tokens harness/enforce/filename-tokens.project.json --options '{"extensions":["ts"],"nameCases":["camelCase"]}' --format json
pnpm exec common-ts test-targets check --include '**/__tests__/*.test.ts' --source-include '**/*.ts' --source-exclude '**/*.d.ts' --options '{"tests":{"extensions":["ts"],"nameCases":["camelCase"],"roleSuffixes":["helpers"],"forbiddenPatterns":[]},"sourceExtensions":["ts"],"exclude":[],"e2ePatterns":[]}' --format json
```

EXPECT: rule-decisions·restricted-messages·suppression-grants exit 0. case-ids·filename-tokens·test-targets exit 1(Phase 4 몫), exit 2 없음. explicit-rules 는 Node API(`collectExplicitRules` + `checkExplicitRules`)로 pass.

### Full Test Suite

```bash
pnpm test && pnpm run test:harness
```

EXPECT: 1,449 / 308 그대로(phase 마지막 감사 회귀).

### Manual Validation

- [ ] `!mv` 적용 뒤 `/workspace` 의 `git diff` 가 클론에서 검증한 초안과 같다.
- [ ] 임시 블록마다 rule-decisions 기록이 있다.
- [ ] 사용자의 `protectedPaths.json` 미커밋 변경을 스테이징하지 않았다.

---

## Acceptance Criteria

- [ ] 공용 조각(Naming·Path·Comment·Vitest·Suppression)이 `eslint.config.ts` 에 연결되고 lint·비타입 lint 가 exit 0
- [ ] 승인 파일: `.project.json` 개명, explicit-rules 삭제, grants baseline 교체, 토큰 표·case-ids 원장 신설
- [ ] rule-decisions·restricted-messages·suppression-grants check pass, case-ids 등 실행 가능(exit 2 없음)
- [ ] 규칙별·파일별 재측정표가 「구현 결과」에 있다
- [ ] typecheck·format:check 통과, 테스트 건수 그대로

## Completion Checklist

- [ ] 블록 이름·주석·기록 형식이 기존 패턴과 같다
- [ ] 설정 로드 실패는 진단을 담아 throw
- [ ] 위반 해소를 이 phase 에서 하지 않았다
- [ ] 측정 설정·초안을 저장소에 남기지 않았다

## Risks

| Risk                                                            | Likelihood | Impact | Mitigation                                                      |
| --------------------------------------------------------------- | ---------- | ------ | --------------------------------------------------------------- |
| 임시 블록 파일 목록이 실측과 달라 lint 실패                     | M          | L      | Task 2 클론 lint 로 목록 확정 후 초안 제시                      |
| 공용 조각 순서 오류로 테스트 파일에 kebab filename-case 가 남음 | L          | M      | 공용 조각을 unicorn 프리셋 뒤에 둔다. print-config 로 확인      |
| 비타입 설정에서 다른 공용 규칙이 Program 을 요구                | L          | M      | 비타입 lint 실측. 걸리면 `sas-wiki/untyped` 에 off 와 이유 주석 |
| 공용 하네스 결함                                                | L          | M      | R9: 적용하고 #12 형식 상류 이슈 후보로 보고, 막히면 대기        |
| lint 시간 증가(측정 2분 12초)로 pre-push·pre-commit 지연        | M          | L      | 측정값 기록, Phase 6 게이트 정렬에서 다룬다                     |

## Notes

- 사용자 결정(2026-11-18):
  - **U2** `explicit-rules.json` 삭제, 공용 기본 사용. TS 규칙 직접 결정은 rule-decisions 로 이동.
  - **U6** grants baseline → `7857fd8`(승인 표지를 처음 넣은 커밋).
  - **U4** 해소 기간은 규칙·파일별 임시 off 블록(`test-filename-kind` 만 규칙 전역).
  - **U3 정확 고정 강제 없음** — 정확 고정·`saveExact` 는 유지하고 린트·테스트로 강제하지 않는다. 의존성 업데이트는 Dependabot 을 sas-devc 와 비슷하게 쓸 예정. `~` 전환(핫픽스 수용)은 보류.
  - **harness/** 보호 해제** — 사용자가 보호훅에서 harness/** 를 지웠다(`harness/common-hooks/config/protectedPaths.json` 미커밋 변경, 사용자 소유라 이 phase 커밋에 넣지 않는다). Phase 7 에서 복구 확인.
- 리서치 권고를 그대로 적용(사용자 질의 없음, 가볍고 되돌리기 쉬움): U5 case-ids 빈 원장(겹침 판단은 Phase 4), U7 zones 정리(Task 3), U9 `commonPolicyConfig` export 는 Phase 5·aliases.tools 는 `node` 만. 승인 파일 이름(`.project.json`)과 토큰 표 방식은 PRD 의 권고 채택 결정을 따른다.
- Phase 4 로 넘기는 미결: **U1** 테스트 이름 주제 조각 98개(등록 / kind 검사 끔 / target 에 합쳐 개명 / 개명+공유 범주 등록 — 리서치 권고는 개명+범주), **U8** `seam` 토큰 유지 여부(이 phase 는 PRD 범위대로 `seam`·`helpers` 를 넣는다).
- research.md 요약:
  - 설치본은 c0a6e91 이고(공용 기본 JSON 5종 export), 새 API 로 다시 짠 설정이 이 저장소에서 그대로 돈다(lint 2분 12초, 212파일).
  - 공용 규칙 위반 351건(error 253, warn 98), 104파일: `no-reference-patterns` 213(19파일, 모두 `scripts/__tests__`), `test-filename-kind` 98(warn), `vitest/valid-title` 36(9파일), `test-filename` 3, `vitest-fake-lifecycle` 1. 경로·별칭·억제·이름(디렉터리·role) 위반 0, 제품 코드 위반 0. 7857fd8 당시(주석 1,375, 먼 import 166, 제목 161, 수명 주기 49)보다 크게 줄었다.
  - API: `createNamingConfig` 1회(`folderFilenameCase` 필수, `tests: { extensions }`, `filenameRoles.roleSuffixes` 없음), `createRepositoryScanConfig` 삭제, eslint-comments 규칙 이름은 `@eslint-community/eslint-comments/*`.
  - rule-decisions 검사는 default export 안 리터럴 블록의 `name` 만 따라간다 → 프로젝트 재정의 블록은 리터럴로. 기록되지 않은 규칙·블록은 허용된다.
  - 비타입 설정은 `filename-export-match`·`relative-near-import` 를 끄지 않으면 로드가 중단된다(실측).
  - explicit-rules: 현재 파일은 `scope` 로 스키마 위반, 상위집합으로 고쳐도 코어 규칙은 분석 오류(sonarjs 동명 규칙), TS 규칙은 검사되지 않음(실측). 공용 검사는 `import-x/no-nodejs-modules`·`common-ts/prefer-package-imports` 의 최종 설정 존재만 본다 → `explicit-common` 블록.
  - grants: `8a75cbb` 에 승인 표지 없음 → 검사 실패, `7857fd8` 로 바꾸면 통과(실측). grants 만 `$schema` 가 필수.
  - case-ids: 빈 원장이면 16개 ID 가 두 파일씩 겹쳐 위반.
  - 토큰 표: 공용 kind 15·reserved(test/spec/e2e/source-scan)·restricted(p/w/t 번호, phase/step). 7857fd8 금지 목록의 `e2e`·`spec`·`integration`·`test` 는 공용과 충돌해 뺀다. 초안 14항목은 로더 검증 통과. 공용 문법은 `name[.role][.kind][.source-scan].test.<ext>` 로 kind 를 하나만, 등록된 낱말만 받는다.
  - 측정 기간 대안: bulk suppressions 는 warn 미지원·공용 `lint-bypass` 위반이라 배제. 측정 전용 설정은 해소 기간 무강제라 배제. 임시 off 블록 권고(채택). `suppression-settings` 를 나중에 연결하면 임시 off 가 약화로 보일 수 있다(추론).
  - eslint-plugin-package-json 1.14.0 판별(건강, ESLint 10 호환, `file:` 건너뜀) — 사용자 결정으로 도입하지 않음.
  - zones: test-utils 부분이 공용 `no-test-utilities-import` 와 겹치고, `./scripts/__fixtures__` 는 없는 경로(실제 `scripts/lib/__fixtures__`). 공용 경로 규칙 위반은 0.
  - sas-devc 소비 예시: 승인 파일은 `src/harness/`, explicit-rules·restricted-messages·case-ids 파일 없이 공용 기본, 공용 정책 배열을 맨 끝에 펼친다. sas-devc 의 kind 는 기능 묶음 범주다.
  - 공용 수집기는 Git 인덱스만 본다(새 승인 파일은 `git add` 뒤에 검사됨). `--eslint-config` 기본값이 `.mjs` 라 `.ts` 를 지정한다.

## 구현 결과

실행 환경: Node 24.22.1, pnpm 12.16.1. 검증은 `/tmp` 아래 Linux 클론에서 자체 설치(`--store-dir` 분리)로 했다. `eslint.config.ts`·`eslint.untyped.config.ts` 는 클론에서 검증을 마친 초안을 사용자가 `!mv` 로 적용했다(4회).

**기준선(Task 0, `ab34a1b` 클론)**: lint(54초)·typecheck·format:check 통과. rule-decisions·restricted-messages pass, suppression-grants `--mode full` violation(`common-ts/grants/anchor` — baseline `8a75cbb` 에 승인 표지 없음).

**커밋**

| Task              | 커밋      | 내용                                                                |
| ----------------- | --------- | ------------------------------------------------------------------- |
| 1·2 (GREEN)       | `c386590` | 승인 파일 정비, 공용 조각 연결, 비타입 설정, rule-decisions, README |
| 3 (REFACTOR 성격) | `9ec968c` | import zones 의 test-utils 중복 제거, 없는 픽스처 경로 정정         |
| 감사 수정         | `7cfd6d9` | 공용 범위에서 eslint-comments 프리셋 중복 5규칙 끔                  |

**재측정표(Task 4, 임시 블록을 뺀 측정)** — 212파일 중 104파일, 351건(error 253, warn 98). 리서치 측정과 같다.

| 규칙                                                           | 건수 | 파일 | 임시 블록                                                               |
| -------------------------------------------------------------- | ---- | ---- | ----------------------------------------------------------------------- |
| `common-ts/no-reference-patterns`                              | 213  | 19   | `adoption-pending-reference-patterns`(19파일, 모두 `scripts/__tests__`) |
| `common-ts/test-filename-kind`(warn)                           | 98   | 98   | `adoption-pending-test-kinds`(테스트 전체)                              |
| `vitest/valid-title`                                           | 36   | 9    | `adoption-pending-test-titles`(`['error', {}]`)                         |
| `common-ts/test-filename`                                      | 3    | 3    | `adoption-pending-test-filenames`                                       |
| `common-ts/vitest-fake-lifecycle`                              | 1    | 1    | `adoption-pending-vitest-lifecycle`                                     |
| 그 밖의 공용 규칙(경로·별칭·억제·디렉터리·role·export 일치 등) | 0    | —    | 없음(바로 게이트)                                                       |

파일별 내역은 research.md 9.3 표와 같다(`deadValues.guard` 56/6, `cursor.cli.contract` 38/4 + test-filename, `cli.contract` 29/4, `cli.envEnum` 14, `build.artifactPaths` 12 …). test-filename 3건: `derive.render.seam`, `cursor.cli.contract`, `documentIntegrity.schema.contract`(kind 2개). 수명 주기 1건: `cli.entrypoints`.

**공용 check(HEAD `9ec968c` 클론)**

| check                            | 결과                                          |
| -------------------------------- | --------------------------------------------- |
| rule-decisions                   | pass                                          |
| restricted-messages              | pass                                          |
| suppression-grants `--mode full` | pass                                          |
| explicit-rules(Node API)         | pass, `checked: 2`                            |
| case-ids                         | violation 16(`ledger/missing`, 빈 원장)       |
| filename-tokens                  | violation 98(`unregisteredKind`)              |
| test-targets                     | violation 4(`multipleKinds` 3, `misplaced` 1) |

입력 오류(exit 2)는 없다.

**검증**

- 경계 변형: 토큰 표를 지우면 설정 로드가 `common-ts/filename-tokens/file` 로 멈춘다. 제품 파일의 미승인 `eslint-disable-next-line` → `no-unapproved-suppressions`. 목록 밖 테스트의 작업 번호 주석 → `no-reference-patterns`.
- zones(Task 3): 제품 파일의 test-utils import(상대·`#harness` 별칭) → `common-ts/no-test-utilities-import`, `scripts/lib/__fixtures__` import → `no-restricted-paths`. 감사가 재수출·동적·타입 import 까지 12사례를 변경 전후로 비교했다.
- 감사 수정: 제품 파일의 `/* eslint-disable */` 는 한 번만, 설정 파일에서는 프리셋 규칙이 잡는다.
- 회귀(HEAD `9ec968c` 클론): typecheck·lint·format:check·비타입 lint 통과, test 111파일 1,449건, test:harness 36파일 308건, coverage 91.08/85.37/95.67/91.99, build exit 0. 감사 수정(`7cfd6d9`)은 lint 설정만 바꿔 lint·비타입 lint·format·rule-decisions 를 다시 돌렸다.

**감사(Codex gpt-6.1-sol xhigh, 같은 스레드)**

- Task 1·2 GREEN(mini): Low 2 — `prefer-package-imports` 설명 오류, 모든 파일 적용. 공용 문서·sas-devc 처럼 일반 파일 off + `eslint.config.ts` 만 error(`sas-wiki/alias-preference`) 로 고쳐 재감사 CLEAN.
- Task 3(mini): CLEAN.
- phase 감사(mini + 단위·통합 회귀): 제품·테스트 코드 변경이 없고 lint 설정의 영향은 전체 lint·회귀로 확인되므로 mini 를 골랐다. Low 1(eslint-comments 중복 보고) → 수정, 재감사 CLEAN.

**특이사항**

- Task 1 과 2 는 한 커밋이다. Task 2 의 설정이 Task 1 파일을 읽고, 사용자 적용 시점에 맞춰 감사·커밋을 한 번에 했다.
- REFACTOR 생략: 바뀐 것이 설정 선언이고, 블록을 변수로 묶는 정리는 rule-decisions 검사가 읽지 못하는 형태라 오히려 계약을 깬다. Task 3 이 정리(정본 우선) 몫이다.
- 계획과 다른 점: `explicit-common` 의 `prefer-package-imports` 는 off 로 바뀌고 `alias-preference` 블록이 생겼다(감사). `native-comments` 에 프리셋 중복 5규칙 off(감사).
- 상류 후보 2건(Phase 7 등록): rule-decisions 식 비교가 여러 줄·한 줄 객체 리터럴을 다르게 판정(문서는 공백 무시라고 적음), 공용 억제 조각의 eslint-comments 이름 공간 고정으로 프리셋과 중복 보고(sas-devc 도 같음).
- lint 는 53초로 리서치 측정(2분 12초)보다 짧았다(측정 설정의 import 경로 차이로 추정).
- 리서치 중 하위 에이전트(거버넌스)가 문자열 결합으로 보호 경로를 만들려다 막혔다고 보고해 사용자에게 알렸다. 그 뒤 사용자가 harness/** 보호를 풀었다(`protectedPaths.json` 미커밋 변경, 사용자 소유라 커밋하지 않음).
- `pnpm exec`·`pnpm run` 의 `/workspace` 자동 설치 현상은 이전 phase 와 같다(락 변화 없음).
