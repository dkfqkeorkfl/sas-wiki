# Plan: Phase 4 rules

## Summary

ESLint 규칙을 정본·보조 원칙으로 확정하고 sas-devc 공용 하네스(`harness/common-ts`)로 이름·경로·주석·억제 규칙을 적용한다. unicorn·sonarjs·regexp·vitest·코어 위반과 공용 규칙 위반을 0으로 만들고, 집행 테스트를 `harness/enforce/`에 둔다. 기능과 `cache/*.json` 산출물은 바꾸지 않는다. 훅·CI 배선은 Phase 5다.

## User Story

As a sas-wiki 유지보수자,
I want 규칙 위반과 억제가 사람의 주의가 아니라 도구로 잡히기를,
So that Phase 5 게이트를 위반 0 상태에서 켜고 LLM이 근거 없이 규칙을 끄지 못한다.

## Problem → Solution

타입 린트만 0이다. 나머지는 위반이 그대로이고(unicorn 3,115 · vitest 126 · 코어 12), 공용 규칙은 켜지 않았으며 판정표·승인표·집행 테스트가 없다 → 활성 규칙과 판정 일지가 맞고, 린트 0, 이름 규칙 위반 0, 승인 없는 억제 0이며 집행 테스트가 `pnpm run test`에서 돈다.

## Metadata

- **Complexity**: XL
- **Source PRD**: `docs/prds/ts-strict-lint-migration/prd.md`
- **PRD Phase**: Phase 4 rules
- **Estimated Files**: 약 200파일(주석 재작성 125파일, 별칭 치환 66파일, 자동 수정 70파일이 겹친다), 커밋 약 30개
- **Dependency**: Phase 3 complete(`8a75cbb`)
- **기준선**: 저장소 `8a75cbb`, 공용 `dd5bb4d`. `pnpm exec eslint .` 206파일 3,258건(범위 밖 파싱 오류 292건 별도), tsc 0, 테스트 scripts 1,329건(106파일)·harness 280건(35파일), coverage 90.39/84.03/94.23/91.46, 산출물 4종 `logs/baseline/p2/*-post.json`과 동일

---

## UX Design

### Before

```text
개발자·LLM → eslint 수동 실행 → 3,258건, 규칙 판단 근거 없음
억제 주석 → 아무 검사 없음
이름·경로 규칙 → 문서로만 존재
```

### After

```text
개발자·LLM → eslint 0건, 끈 규칙의 근거는 harness/enforce/rule-decisions.json
억제 주석 → [approval:<id>] + inline.grants.json 없으면 위반
이름·경로·주석 규칙 → 공용 규칙이 오류로 잡음, pnpm run test 의 집행 테스트가 재확인
```

### Interaction Changes

| Touchpoint  | Before         | After                           | Notes                     |
| ----------- | -------------- | ------------------------------- | ------------------------- |
| 코드 작성   | 규칙 없음      | 린트 오류로 안내                | 훅 배선은 Phase 5         |
| 억제        | 주석만 달면 끝 | 사용자 승인 뒤 승인표 등록 필요 | 안내는 `AGENTS.md`        |
| 깊은 import | `../../`       | `#scripts/*`, `#harness/*`      | Node·tsc·Vitest가 같은 표 |

---

## Mandatory Reading

| Priority | File                                                                                | Lines                          | Why                                            |
| -------- | ----------------------------------------------------------------------------------- | ------------------------------ | ---------------------------------------------- |
| P0       | `docs/prds/ts-strict-lint-migration/P4.rules/research.md`                           | 전체                           | 설정값·표·실측의 원본. 이 plan은 결론만 옮긴다 |
| P0       | `harness/common-ts/docs/composition.md`, `configuration.md`, `repository-checks.md` | 전체                           | 공용 조각과 검사의 입력                        |
| P0       | `sas-devc/eslint.config.mjs`                                                        | 전체                           | 조각 조립의 작성 예제                          |
| P0       | `sas-devc/src/harness/`                                                             | 전체                           | 승인 파일·집행 테스트 작성 예제                |
| P0       | `sas-devc/docs/lint/plan.md`                                                        | 명시적으로 끈 규칙과 대체 담당 | 끈 규칙의 근거                                 |
| P1       | `docs/prds/ts-strict-lint-migration/naming-rules.md`                                | 0·2·6·7절                      | 규칙의 뜻과 소비자 값                          |
| P1       | `docs/prds/ts-strict-lint-migration/exception-ledger.md`                            | 1·4·5·8절                      | R11 흐름과 테스트 관점                         |
| P1       | sas-memo `harness/config/quality.mjs`(GitHub MCP, 비공개 저장소)                    | 190-345                        | sonar·unicorn 규칙별 판정 근거                 |
| P2       | `harness/common-ts/docs/checks/suppression-grants.md`, `rules/*.md`                 | 해당 절                        | 승인표 형식, 규칙 옵션                         |

## External Documentation

| Topic                  | Source                                                                  | Key Takeaway                                                                 |
| ---------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Node subpath imports   | <https://nodejs.org/api/typescript.html#paths-aliases>                  | Node는 tsconfig를 읽지 않아 `paths`가 오류다. 가장 가까운 기능이 `#` imports |
| tsconfig `paths`       | <https://www.typescriptlang.org/tsconfig/paths.html>                    | 출력을 바꾸지 않는다. 런타임 도구가 따로 풀 때만 쓴다                        |
| Vitest `expect` 메시지 | Context7 `/vitest-dev/vitest` `docs/api/expect.md`                      | `expect(값, 메시지)` 공식 지원. `valid-expect` `maxArgs: 2`의 근거           |
| typescript-eslint 구성 | Context7 `/typescript-eslint/typescript-eslint` v8.72.1                 | strict에 stylistic을 더하는 구성을 권한다                                    |
| `no-fallthrough`       | Context7 `/eslint/eslint`, TypeScript `noFallthroughCasesInSwitch` 문서 | tsc가 정본이고 코어를 끈다                                                   |
| 플러그인               | research.md B1 목록                                                     | 버전, 유지 상태, 호환                                                        |

---

## Patterns to Mirror

### COMMIT_MESSAGE

```text
chore(P4): eslint 설정을 구조 판정 묶음으로 바꾼다

<무엇을 왜. 규칙별 위반 변화, 테스트·산출물 결과를 적는다>

PRP-Auto: true
Claude-Session: https://claude.ai/code/session_019io2QWNTeuEj8jETFUg8Nn
```

타입: 설정·의존성은 `chore(P4)`, 동작 불변 코드 수정은 `refactor(P4)`, 테스트 추가는 `test(P4)`, 결함 수정은 `fix(P4)`, 문서는 `docs(P4)`, 감사 수정은 `fix(audit)`다. 자동 수정 커밋에는 사람 손을 섞지 않는다.

### COMMON_CONFIG_ASSEMBLY

```js
// SOURCE: sas-devc/eslint.config.mjs:51-140
const basePolicyConfig = [
  createNamingConfig({ basePath, files: code, naming: {/* ... */}, unicornPlugin: unicorn }),
  createPathConfig({ basePath, files: code, testFiles: tests /* ... */ }),
  createCommentConfig({ basePath, files: code, patterns, testFiles: tests /* ... */ }),
  createVitestConfig({ basePath, files: tests, globals: false, vitestPlugin: vitest }),
  createRepositoryScanConfig({ basePath, files: [/* guard 범위 */] }),
].flatMap((result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
  return result.value
})
```

### RULE_DECISION_ITEM

```json
// SOURCE: sas-devc/src/harness/rule-decisions.json
{
  "scope": "workspace/node-code",
  "rule": "regexp/no-invalid-regexp",
  "setting": "off",
  "content": "겹치는 기본 정규식 검사는 ESLint 코어 규칙이 담당한다. …\n\n근거: …"
}
```

### GRANT_ITEM

research.md C3의 승인표와 주석 형식을 그대로 쓴다. 사유는 승인표와 글자까지 같아야 한다.

### TEST_STRUCTURE

```ts
// SOURCE: harness/wiki-documents/__tests__/testSelection.contract.test.ts 의 수집 단언,
//         sas-devc/src/harness/__tests__/*.guard.source-scan.test.ts 의 공용 API 호출
const files = tracked.filter((file) => SOURCE_FILE.test(file))
expect(files.length).toBeGreaterThan(0)
```

가드는 필터 결과가 비었을 때 통과하지 않게 `length > 0`을 둔다. 세미콜론 없음, 작은따옴표, 주석은 한국어다.

---

## 규칙 정책

### 정본과 보조

- 정본은 각 모듈·패키지의 공식 배포판이다(ESLint 코어, typescript-eslint, 대상 영역 전용 vitest·regexp·eslint-comments, 컴파일러 tsc). sonarjs와 unicorn은 보조다.
- 보조가 정본과 같은 이유로 잡으면 보조를 끈다. 이름만 같고 정본 범위가 약하면 보조를 켜고 이유를 적는다.
- 보조끼리 겹치면 규칙별로 범위가 넓거나 자동 수정이 되는 쪽을 남기고, 동률이면 sonarjs를 남긴다.
- typescript-eslint만 strict이고 나머지는 `recommended`에서 불필요한 규칙을 끈다. `stylisticTypeChecked`는 유지한다.

### 플러그인

| 패키지                                    | 처리                                                                 |
| ----------------------------------------- | -------------------------------------------------------------------- |
| `eslint-plugin-sonarjs` 4.2.2             | 채택. 판정 일지로 겹치는 규칙을 끈다                                 |
| `eslint-plugin-regexp` 3.3.3              | 채택. `flat/recommended`                                             |
| `eslint-config-prettier` 10.1.8           | 채택. 서식 4종을 끈다. 코어 `no-unexpected-multiline`을 되살린다     |
| `eslint-import-resolver-typescript` 4.4.5 | 채택. `extensionAlias`와 `fullySpecified` 둘 다 쓴다(research.md B1) |
| `eslint-plugin-promise`                   | 보류. 고유 검출 0                                                    |
| `eslint-plugin-n`                         | 비채택. 고유 검출 0. `unicorn/no-process-exit`를 유지한다            |

### 판정 일지 내용

research.md 부록 A를 초안으로 쓴다. 아래는 초안에서 바뀐 것이다.

- `unicorn/name-replacements`: `['error', { replacements: { … } }]`로 켠다. 허용 낱말은 `doc docs env envs dev prod tmp temp util utils args arg ref refs rel repo dir dirs ctx i idx opts pkg`이고 값을 `false`로 둔다. 옵션 키 이름은 v79 규칙 문서로 확인한다.
- `unicorn/no-null`: 전역 off. JSON payload의 `null`을 유지한다.
- `unicorn/consistent-boolean-name`, `unicorn/no-exports-in-scripts`: off.
- `unicorn/no-top-level-assignment-in-function`: `__tests__`·`test-utils` 범위 off.
- `unicorn/no-unnecessary-parameters`: 켠다. 31건 수동.
- sonar·unicorn 겹침은 "보조끼리" 기준으로 규칙마다 다시 본다. sas-memo 판정을 시작점으로 쓴다: `sonarjs/prefer-single-boolean-return`, `no-extra-arguments`, `no-collection-size-mischeck`, `no-primitive-wrappers`, `no-misleading-array-reverse`는 off, `unicorn/no-duplicate-logical-operands`, `no-negated-comparison`은 off이고 `sonarjs/no-identical-expressions`, `no-inverted-boolean-check`를 남긴다. 후자는 부록 A·sas-devc와 다르니 사유를 일지에 적는다. 각 규칙이 설치본에 있는지 먼저 확인한다.
- `stylisticTypeChecked`는 유지한다. sas-devc는 `strictTypeChecked`만 쓰므로 이 차이와 유지 사유를 일지 `sas-wiki/typescript` 항목에 남긴다.
- `@typescript-eslint/naming-convention`: 켠다. 위반 0[실측]. 값은 아래.
- `unicorn/no-barrel-files`: 켠다. 위반 0[실측].
- `no-restricted-properties`(`process.env`): 제품 범위 블록에만 켠다. `scripts/*.ts`, `scripts/lib/*.ts`, `harness/wiki-documents/*.ts`이고 `scripts/checkDocIds.ts`, `scripts/lib/parseVault.ts`를 `ignores`로 뺀다. 제품 2곳 외 위반 0[실측]이고 테스트 113건은 범위 밖이다.

```json
[
  "error",
  { "selector": "default", "format": ["camelCase"], "leadingUnderscore": "allow" },
  { "selector": "import", "format": null },
  {
    "selector": "variable",
    "format": ["camelCase", "UPPER_CASE", "PascalCase"],
    "leadingUnderscore": "allow"
  },
  { "selector": "typeLike", "format": ["PascalCase"] },
  {
    "selector": ["objectLiteralProperty", "objectLiteralMethod", "typeProperty", "typeMethod"],
    "format": null
  }
]
```

판정 규칙은 default export의 최상위 인자 블록 `rules`에 직접 쓴다. `extends` 안과 `satisfies` 래퍼는 `rule-decisions`가 읽지 못한다.

### 공용 조각의 소비자 값

research.md A1 표와 코드 블록을 그대로 쓴다. 바뀐 값은 다음이다.

- `createPathConfig`: boundaries·near·aliases를 켠다. `source: { kind: 'packageImports', file: 'package.json' }`, `tools: [{ kind: 'node', file: 'package.json' }]`, `runtime: { kind: 'rawNodeTS', conditions: [] }`.
- `comment-restrictions.local.json` 패턴 5개: `\b(?:plan|research|prd)\.md\b`, `\bPRD\b`, `tdd(?:\.md)?\s*§`, `규범\s+[A-Z]\b`, 그리고 전환 뒤 JSDoc 타입 표기 금지 `@(?:param|returns?|type|typedef)\s+\{`(현재 0건). 패턴마다 `id`, `message`를 단다.
- `source-scan` 내용 판정은 `harness/enforce/__tests__/*.test.ts`에만 둔다. scripts는 `.source-scan` 표지 위치만 `test-filename`이 강제한다.
- `case-ids`를 쓴다. 파일을 건너 겹치는 11~13개는 같은 계약이면 `case-ids.json`, 다르면 개명한다.
- `test-targets`를 쓰고 `targetOverrides`를 `harness/enforce/test-targets.json`에 둔다.
- `.self` 표지는 쓰지 않는다(`selfTail: false`). `createHarnessTestPatterns`도 쓰지 않는다.

### 승인과 예외

- 승인표는 `harness/enforce/inline.grants.json` 하나이고 초기 항목은 `derive-json-roundtrip-keys` 한 건이다. `baseline.commit`은 `8a75cbb6bead0ae0e155cb372aadb063179e33ae`다.
- 테스트의 `@ts-expect-error` 4건은 승인 대상이 아니다. `ban-ts-comment`의 설명 10자 이상으로 규율한다.
- 새 억제는 `grant { approvedAt, timeoutSeconds ≤ 3600 }`이고 사용자 승인으로만 등록한다.
- `.skip`·`.todo`는 금지한다(`vitest/no-disabled-tests` error, `vitest/warn-todo`). `it.skipIf(IS_ROOT)`는 환경 분기라 대상이 아니다.
- 설정 파일 완화 감시 범위다.
  - `suppression-settings`: vitest `coverage.exclude`·`coverage.enabled`, ESLint 대표 파일. `suppressionTools.guard`가 부른다.
  - `suppression-invocations`: package.json의 eslint·vitest 스크립트. 같은 가드가 부른다.
  - 커버리지 임계·`coverage.include`·`coverage.excludeAfterRemap`, `test.include`·`exclude`: 공용 검사가 보지 않으므로 `trackedFiles.guard`가 `vitest.config.ts`의 값을 고정값으로 단언한다. 임계는 86/76/92/89 이상이다.
  - tsconfig 완화(원장 4절 12번): 공용 `suppression-settings`가 tsc를 지원하지 않는다. `trackedFiles.guard`가 TypeScript 공개 API로 유효 설정을 읽어 `strict`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`, `verbatimModuleSyntax`가 켜져 있고 추적된 `.ts`가 모두 프로그램에 들어 있는지 단언한다. 공용 지원은 이슈 후보로 올린다.
  - knip·jscpd 보고서와 CI 스크립트는 Phase 5다.

---

## 판정 도구

저장소에 넣지 않고 세션 스크래치패드(`.../scratchpad/p4/`)에 둔다. 사라지면 아래 정의로 다시 만든다.

- **규칙별 집계:** `pnpm exec eslint . -f json -o "$S/lint.json"` 뒤 `ruleId`별 건수와 영역(제품/테스트/harness)을 센다.
- **산출물 비교:** `.../scratchpad/p3/cachecheck.sh`와 같은 절차다. `pnpm run build`, `pnpm run build-dev`의 4종을 `logs/baseline/p2/*-post.json`과 가변 필드를 빼고 비교한다. `/workspace/cache/*.json`은 HEAD와 달라 그대로 기준으로 쓰지 않는다.
- **테스트 이름 대응:** `pnpm exec vitest list --json=<파일>`로 제목 재작성 전후의 건수와 대응을 본다.
- **복사본 주의:** 저장소 복사본에서는 `pnpm exec`·`pnpm run`을 쓰지 않는다. pnpm이 심볼릭 링크된 실제 `node_modules` 제거를 시도한다. `./node_modules/.bin/<도구>`만 부른다.

### 단계별 합격 기준

1. `git diff --stat`에 범위 밖 파일이 없다. 특히 `harness/common-*`, `tsconfig.json`, `.prettierrc`.
2. 그 단계 대상 규칙 0건. 공용 조각을 켜기 전에는 저장소 전체 린트 0을 주장하지 않는다.
3. `pnpm exec tsc --noEmit` 0.
4. `pnpm test`, `pnpm run test:harness` 전량 통과. 시간 의존 테스트(`derive.test.ts`, `render.wikilink.test.ts`)가 타임아웃·시간 비율로 실패하면 그 파일만 다시 돌려 확인하고 보고한다.
5. 변경 파일 `prettier --check`.
6. 제품 경로를 건드린 커밋은 산출물 4종 비교.
7. 억제·단언 건수 비교(`eslint-disable`, `@ts-expect-error`, `as unknown as`, 후위 `!`, `.skip`, `.todo`, 커버리지 무시 주석).

---

## Files to Change

| File                                                                                 | Action | Justification                              |
| ------------------------------------------------------------------------------------ | ------ | ------------------------------------------ |
| `package.json`, `pnpm-lock.yaml`                                                     | UPDATE | 플러그인 4종, `imports` 별칭               |
| `eslint.config.ts`                                                                   | UPDATE | 사용자 적용. 묶음 2회(Task 2, 12)          |
| `eslint.untyped.config.ts`                                                           | UPDATE | default import, 타입 필요 규칙 off         |
| `vitest.config.ts`, `vitest.harness.config.ts`                                       | UPDATE | 수집 글롭, 정리 설정                       |
| `scripts/{feeds,wiki}.mjs`                                                           | UPDATE | 껍데기 2개를 `try/await`로, 해시뱅         |
| `harness/enforce/*.json`                                                             | CREATE | 일지·승인표·패턴·원장·대상 목록 7개        |
| `harness/enforce/__tests__/*.test.ts`                                                | CREATE | 집행 테스트 14개 + 이동 1개                |
| `harness/enforce/README.md`                                                          | CREATE | 파일 설명, 승인 기준 커밋 기록             |
| `harness/wiki-documents/__tests__/documentRules.guard.test.ts`                       | MOVE   | `harness/enforce/__tests__/`로             |
| `harness/test-utils/{payloadBuilders,pollutedVault,seedExampleVault,tmpGitVault}.ts` | DELETE | `scripts/test-utils` 쪽으로 합친다         |
| `scripts/**`, `harness/wiki-documents/**`, `harness/test-utils/**`                   | UPDATE | 위반 정리, 주석·제목 재작성, 별칭 치환     |
| `.git-blame-ignore-revs`                                                             | UPDATE | 자동 수정·서식·치환 커밋                   |
| `AGENTS.md`                                                                          | UPDATE | R11 안내                                   |
| `README.md`                                                                          | UPDATE | 문서 집행·하네스 회귀 설명(수집 경로 변경) |
| `docs/prds/ts-strict-lint-migration/{naming-rules,toolchain,exception-ledger}.md`    | UPDATE | 문서 정정(research.md 부록 B)              |

## NOT Building

- 훅·CI·knip·jscpd·시크릿 배선. Phase 5다. pre-commit 모드의 `suppression-grants` 실행과 파일 배선도 Phase 5다.
- G1·G5·G6 전수 잠금과 소비자 스냅샷. 공용 `rule-decisions`·`explicit-rules`로 대신한다.
- `eslint-plugin-check-file`, `eslint-plugin-jsdoc`, 공용 규칙과 겹치는 자체 이름 가드.
- `tsconfig` `paths`, 번들러 도입.
- `scripts/**`의 `.source-scan` 내용 판정. 공용 #38~#41이 풀리면 넓힌다.
- 공용 코드 수정. sas-devc 쪽 수정은 상류 이슈로 처리한다.
- `isErrnoError` 통합. 판정 기준이 달라 합치지 않는다.
- 뮤테이션 실행. PR 직전까지 돌리지 않는다.
- `no-restricted-paths`로 소비처 수 판정. 가드가 맡는다.
- 소비자 가드(`trackedFiles`, `testUtilsConsumers`)의 상시 회귀 시험. 공용 규칙의 회귀는 공용 `.self`가 맡고, 소비자 가드 둘은 판정이 단순해 Task 17의 고의 위반 확인으로 갈음한다.
- pre-commit 시간 창 시험. 공용 검사 모드 배선과 함께 Phase 5에서 한다.

---

## Step-by-Step Tasks

위임 단위는 "폴더 하나 × 규칙 묶음 하나"로 파일 20개 안팎이다. Codex는 샌드박스에서 git·node 자식 프로세스를 실행하지 못하니 파일 편집만 맡고 검증은 메인이 돌린다. 한 번에 하나만 호출한다. 위임 프롬프트에 해당 규칙의 위반 목록(`eslint -f json` 추출)과 동작 위험 표(research.md B6)를 넣는다.

### Task 0: 시작 준비

- **ACTION**: 기준선을 다시 재고 산출물 비교가 통과하는지 본다.
- **IMPLEMENT**: 규칙별 집계를 `$S/baseline.json`에 둔다. `.../scratchpad/p3/cachecheck.sh`가 없으면 "판정 도구" 정의로 다시 만든다.
- **GOTCHA**: 작업 트리의 `protectedPaths.json` 수정은 사용자 예외다. 커밋하지 않는다. `git add -A`, `commit -a` 금지.
- **VALIDATE**: 3,258건 재현, 산출물 4종 동일.

### Task 1: 의존성 추가

- **ACTION**: `pnpm add -E -D eslint-plugin-sonarjs@4.2.2 eslint-plugin-regexp@3.3.3 eslint-config-prettier@10.1.8 eslint-import-resolver-typescript@4.4.5`
- **GOTCHA**: `eslint-import-resolver-typescript`의 `unrs-resolver` 빌드 스크립트 허용 상태를 확인한다. 설치가 실패하면 강한 고정이나 대체 패키지로 넘어가지 않고 원인을 본다. 버전은 설치 시점에 다시 확인한다.
- **VALIDATE**: 락파일 변경 확인. 의존성이 바뀌었으므로 `pnpm test`, `pnpm run test:harness` 전체.

### Task 2: `eslint.config.ts` 묶음 1 (사용자 적용)

- **ACTION**: 구조와 규칙 판정을 넣은 변경안을 만들고 사용자가 적용한다.
- **IMPLEMENT**:
  - 구조는 research.md E2 초안이다. `export default defineConfig(...)`, 이름 붙인 블록, `globalIgnores`에 `harness/common-ts/`·`harness/common-hooks/`·`harness/common-scripts/`, `import { importX }`, resolver와 `importX.flatConfigs.typescript`, 새 플러그인, `linterOptions`(`reportUnusedDisableDirectives`·`reportUnusedInlineConfigs` error), `sas-wiki/legacy-shells` 블록, 범위 끔 블록, `sas-wiki/generated-at-arity`(research.md D1), prettier 꼬리 블록.
  - `eslint.untyped.config.ts`를 default import로 바꾼다. sonarjs 타입 인식 규칙 동작을 이때 처음 재서 필요한 off를 더한다.
  - `harness/enforce/rule-decisions.json`을 같은 커밋에 넣는다. `common-ts rule-decisions check --ledger harness/enforce/rule-decisions.json --eslint-config eslint.config.ts`가 통과해야 한다. 변경안을 줄 때 일지의 항목별 표(규칙, 설정, 사유)를 함께 보여 사용자가 내용을 확인한 뒤 적용하게 한다.
  - `scripts/{feeds,wiki}.mjs`를 `try { await main() } catch (error) { …; process.exit(1) }` 꼴로 바꾸고 해시뱅을 단다. `summary.mjs`도 같은 위반이 있는지 본다.
- **GOTCHA**: 전역 ECC `config-protection` 훅이 `eslint.config.ts`를 막는다. `blocked-edit-fallback` 절차로 변경안을 스크래치패드에 쓰고 사용자에게 `!mv` 명령을 준다. 규칙을 다른 파일로 옮겨 훅을 피하지 않는다. 자율 진행 중에도 이 지점은 사용자 입력을 기다린다.
- **VALIDATE**: 규칙별 재측정 표를 커밋 본문에 적는다. tsc 0, `cli.legacyEntrypoints` 통과, 파싱 오류 0.

### Task 3: 자동 수정

- **ACTION**: `eslint --fix` + `prettier --write`만 담은 커밋을 제품 경로, 테스트·test-utils 순으로 두 개 만든다. 이어서 `.git-blame-ignore-revs`에 둘을 등록한다.
- **GOTCHA**: `no-asterisk-prefix`는 끈 상태여야 한다. `name-replacements` 허용 목록이 빠진 채 돌리면 88파일이 바뀌고 소스 읽기 테스트가 깨진다. 공용 조각은 켜지 않은 상태다. `wiki.ts:27`은 자동 수정이 `meta ?? {}`로 만들면 falsy 값에서 달라지니 Task 4에서 타입을 보고 정한다.
- **VALIDATE**: research.md B4 기대값은 70파일 +199/−214줄, 2차 `--fix` 변경 0. 제품 커밋 뒤 산출물 비교.

### Task 4: 코어·vitest·typescript-eslint 수동

- **ACTION**: research.md B5 표 전부와 자동 수정이 드러낸 12건을 고친다. 커밋은 제품, 테스트 둘.
- **IMPLEMENT**: `preserve-caught-error` 6건은 `new Error(msg, { cause: error })`. `no-conditional-expect` 5, `no-standalone-expect` 3, `no-unsafe-finally`, `no-useless-escape`, `no-irregular-whitespace`, `no-extra-boolean-cast`.
- **MIRROR**: `{ cause: error }` 선례 7곳.
- **GOTCHA**: `.cause`까지 비교하는 `toEqual(new Error(…))`를 새로 쓰지 않는다.
- **VALIDATE**: 합격 기준 2~7.

### Task 5: unicorn 수동, 제품 코드

- **ACTION**: 제품 위반을 파일군별로 고친다. 커밋 3~4개. 위험 표의 규칙을 먼저 한다.
- **IMPLEMENT**: research.md B6 "제안만 있어 수동 적용 때 동작이 바뀔 수 있는 규칙" 표의 권고대로 한다. `no-incorrect-template-string-interpolation`은 제안을 적용하지 않고 `PEEL_COMMIT = '^{commit}'` 상수로 분리한다. `prefer-top-level-await`·`prefer-await`는 진입 가드 안 `try/await`로 쓴다.
- **GOTCHA**: `cache/*.json` 경로에 닿는 위치는 B6 마지막 문단이다. 이 파일을 건드리는 커밋은 산출물을 비교한다. `prefer-number-coercion`은 앞단 가드를 유지한다. `prefer-simple-condition-first`는 순서를 유지하는 쪽이 안전하다.
- **VALIDATE**: 파일군마다 산출물 비교, 합격 기준.

### Task 6: unicorn 수동, 테스트

- **ACTION**: 테스트·test-utils 위반을 규칙 묶음별로 고친다. 커밋 3~4개.
- **IMPLEMENT**: `consistent-function-scoping` 34, `no-unnecessary-parameters` 31, `max-nested-calls` 27, `prefer-await` 23, `no-array-sort` 30(`toSorted`) 등 research.md B4 목록.
- **GOTCHA**: `build.conventionScope.test.ts:15-23`의 결과 미사용 문장은 실결함 후보다. 상수가 사라진 흔적인지 확인하고, 단언을 잃은 것이면 `test(P4)`로 되살린다. 소스 문자열을 읽는 테스트가 있으니 이름을 바꾸기 전에 영향을 본다.
- **VALIDATE**: 합격 기준.

### Task 7: regexp 43, sonarjs 86

- **ACTION**: regexp와 sonarjs 위반을 고친다. 커밋 2~3개. `cognitive-complexity` 16건은 함수별로 나눈다.
- **GOTCHA**: 제품 함수 11개 리팩터링은 동작 동일이 조건이다. 최대 70인 함수는 먼저 테스트 범위를 확인하고, 분기를 옮기기 전에 특성 테스트가 부족하면 `test(P4)`를 먼저 넣는다. regexp 제품 13건은 파서 정규식이라 산출물 비교가 필수다. 테스트의 `no-os-command-from-path`는 범위 끔이다.
- **VALIDATE**: 커밋마다 산출물 비교, 합격 기준.

### Task 8: Phase 3 인계 D1·D3

- **ACTION**: research.md D1과 D3 ①을 적용한다. 커밋 2개.
- **IMPLEMENT**:
  - `documentInvariants.grandfathering`: GF0·GF1과 변종 로더를 지우고 `STATUS_MATRIX`를 기대값 표 테스트로 바꾼다. GF3은 `documentInvariants.grandfathering.source-scan.test.ts`로 분리한다.
  - `parseVault.generatedAt` GA1은 `toHaveLength(1)`만 남기고 `callableArity`와 `sourceSyntax.test.ts`의 `함수 arity` describe를 지운다. 선택자는 Task 2에서 이미 켰다.
  - `seedExampleVault` 사본 두 곳과 `vaultFacts.ts`의 `isGitFailure`를 `git.ts` import로 바꾼다.
- **GOTCHA**: 건수가 줄어드니 이유를 커밋에 적는다.
- **VALIDATE**: 테스트 건수 변화 기록, 선택자 고의 위반이 빨간불인지 확인.

### Task 9: 방어 분기 테스트 보강 (D2)

- **ACTION**: research.md D2 "보강한다" 표의 분기를 테스트로 덮는다. 커밋 1~2개.
- **GOTCHA**: "보강하지 않는다" 항목에 스텁을 쓰지 않는다. `checkDocIds.ts:190`은 기존 케이스를 먼저 확인한다.
- **VALIDATE**: 관련 테스트, `pnpm run test:coverage` 하한 유지.

### Task 10: `harness/test-utils` 사본 4개 합치기

- **ACTION**: `payloadBuilders`(차이 203줄), `pollutedVault`(0줄), `seedExampleVault`(34줄), `tmpGitVault`(6줄)을 `scripts/test-utils` 쪽으로 합친다. 파일마다 커밋 하나다.
- **IMPLEMENT**: 합치는 방향은 `harness → scripts`다. 의존 방향이 그쪽이고 `scripts`는 `harness`를 import하지 못한다. 차이를 먼저 읽어 분류한다. 낡은 사본이면 지우고, harness 전용 기능이면 인자나 옵션으로 흡수한다.
- **GOTCHA**: `harness` 전용 동작이 흡수되지 않으면 사본을 억지로 없애지 말고 차이 표와 함께 사용자에게 올린다. `documentEnforcement.test.ts`의 복사 목록과 `harness/test-utils/vitestProbe.ts`의 의존을 확인한다.
- **VALIDATE**: `pnpm run test:harness`, `pnpm test`, 건수 변화 없음.

### Task 11: 승인 파일

- **ACTION**: `harness/enforce/`의 JSON을 만든다. `explicit-rules.json`, `restricted-messages.json`, `inline.grants.json`, `comment-restrictions.local.json`, `case-ids.json`, `test-targets.json`.
- **IMPLEMENT**: 값은 "규칙 정책"과 research.md A1·A3·C3이다. `explicit-rules`에는 `no-explicit-any`, `no-non-null-assertion`, `no-unsafe-type-assertion`, `no-floating-promises`, `only-throw-error`와 코어 `no-undef`(off), `no-fallthrough`(off)를 올린다. `derive.test.ts:359` 주석을 승인 형식으로 바꾼다. 승인표는 Git에 추적돼야 한다.
- **GOTCHA**: `$schema` 상대 경로는 `../common-ts/dist/schemas/…`다. 플러그인 규칙은 블록 `plugins`에 `import { plugin as tsPlugin } from 'typescript-eslint'`로 직접 쓴다. 이 파일들은 커밋 전에 Task 12의 사용자 확인에 항목별 표로 함께 올린다. 초기 승인 파일은 사용자가 내용을 확인한 뒤 들어간다.
- **VALIDATE**: 각 `common-ts … check` 종료 코드.

### Task 12: `eslint.config.ts` 묶음 2 (사용자 적용)

- **ACTION**: 공용 조각과 `commonPolicyConfig`, `no-restricted-paths` zones(research.md B3 수정본), 네이티브 억제 블록, `.skip` 금지 규칙을 넣는 변경안을 만들고 사용자가 적용한다.
- **MIRROR**: COMMON_CONFIG_ASSEMBLY, research.md A1 코드 블록과 "파일명 주의"·"네이티브 억제 정책"·"`eslint-comments` 이름공간".
- **IMPLEMENT**: `eslintComments.recommended`를 뺀다. `unicorn/filename-case`는 기본 블록에 직접 쓴다. `eslint.untyped.config.ts`에 `common-ts/filename-export-match`, `common-ts/relative-near-import` off를 더한다. 이 단계에서 공용 규칙은 위반 상태이고 Task 13~16이 해소한다.
- **GOTCHA**: 묶음 1과 같은 사용자 적용 지점이다. 이 시점에 판정 변경이 모였으면 함께 넣어 세 번째 묶음을 만들지 않는다. `pnpm test`는 영향이 없다. 집행 테스트 수집은 Task 17이기 때문이다.
- **VALIDATE**: 공용 위반 재측정표를 research.md C2와 대조한다. `rule-decisions` check 통과.

### Task 13: 별칭 도입과 치환

- **ACTION**: `package.json`에 `"imports": { "#scripts/*": "./scripts/*.ts", "#harness/*": "./harness/*.ts" }`를 넣고(커밋 1) 먼 상대 import 171건을 기계 치환한다(커밋 2). 치환 커밋은 `.git-blame-ignore-revs`에 넣는다.
- **IMPLEMENT**: 지정자에 확장자를 쓰지 않는다(`#scripts/lib/parse`). `vi.importActual`·`vi.doUnmock` 문자열 4건도 바꾼다.
- **GOTCHA**: 값이 `./scripts/*`이면 TS2877 163건이다. 값에 `.ts`를 쓴다. `documentEnforcement.test.ts`는 파일을 임시 프로젝트로 복사해 돌리므로, 복사 대상의 별칭이 풀리도록 임시 프로젝트 `package.json`에 `imports`를 넣거나 복사 대상은 상대 경로로 유지한다. `no-far-relative-import`가 후자를 막으면 전자다.
- **VALIDATE**: tsc 0, 전체 테스트(research에서 미측정이므로 필수), `common-ts aliases check`, 제품에서 `#scripts/test-utils/…`가 `no-restricted-paths`로 잡히는지 고의 확인.

### Task 14: Vitest 수명 주기 49건

- **ACTION**: `vitest.config.ts`에 `clearMocks`, `restoreMocks`, `unstubEnvs`, `unstubGlobals`를 true로 두고(커밋 1) `process.env.X =` 직접 쓰기 43건, `beforeAll`의 `stubEnv` 3건, 금지 메서드 3건을 고친다(커밋 2). `deadValues.guard.test.ts:315`의 `readdirSync`는 `listTrackedFiles`로 바꾼다.
- **GOTCHA**: 설정 변경이라 테스트 전체를 돌린다. `derive.test.ts` 시간 비율 실패는 옵션과 무관한 불안정으로 측정됐다. 반복 실패하면 보고한다.
- **VALIDATE**: 합격 기준.

### Task 15: 주석·제목 재작성

- **ACTION**: 주석 952건과 제목 157건, 추가 패턴(임시 문서 인용 20개, `tdd §` 약 206, `규범 X` 약 253)을 고친다. 폴더별 5~6커밋: `scripts/__tests__` 2, `scripts/lib/__tests__` 2, test-utils 1, harness·제품 1.
- **IMPLEMENT**: 지우는 것이 아니라 오래가는 설명으로 바꾼다. 작업 이력("v3 P2 이전에는 …")은 현재 동작과 이유로 쓰고, `파일:줄번호`는 심볼 이름으로 바꾼다. 결정 ID(`D20` 등)도 뜻이 드러나면 함께 정리한다. 배경이 코드만으로 복원되지 않으면 문장으로 옮긴다.
- **GOTCHA**: 제목을 바꾸면 소스 문자열을 읽는 테스트와 `readme`·문서 앵커가 깨질 수 있다. 제목 변경 전후 건수를 `vitest list`로 비교한다. 주석이 테스트 대상인 파일(GF3의 함수 도크 등)을 확인한다. `.prettierignore` 주석의 `P4 · RD2`는 린트 대상이 아니고 훅 보호 파일이라 건드리지 않는다.
- **VALIDATE**: `no-reference-patterns` 0, 제목 패턴 0, 테스트 건수 동일.

### Task 16: 사례 ID, `prettier-ignore`, 대상 목록, 표지

- **ACTION**: 항목별 커밋.
- **IMPLEMENT**:
  - 사례 ID: 겹치는 11~13개를 처리한다. 기본 패턴에 걸리는 한 글자 접두(`P`·`T`·`W`)를 바꾼다.
  - `prettier-ignore` 232건을 지우고 서식을 적용한다(별도 커밋, `.git-blame-ignore-revs` 등록). 표 형태 코드가 풀리는 곳은 그대로 받아들인다. 정말 필요한 곳이 있으면 근거와 함께 보고한다.
  - `test-targets.json`에 49건과 집행 테스트 항목을 쓴다. `generator.multiWriter`처럼 옮겨서 맞출 수 있는 것은 옮긴다.
  - `.source-scan` 표지는 `harness/enforce/__tests__/`에서 검사 결과로 정한다.
- **GOTCHA**: `prettier-ignore`를 지운 뒤 소스 줄을 읽는 테스트를 확인한다. `.husky/pre-push` 같은 확장자 없는 대상은 `targetOverrides`가 거부한다(후보 I7). 해당 테스트는 `exclude`로 빼고 이슈 후보로 남긴다.
- **VALIDATE**: `common-ts test-targets check`, `case-ids check` 통과.

### Task 17: 집행 테스트와 수집

- **ACTION**: `harness/enforce/__tests__/`에 research.md A2의 13개를 만들고 `documentRules.guard.test.ts`를 옮긴다. 수집을 바꾼다. 전부 녹색인 상태에서 수집에 넣으므로 테스트가 빨간 커밋이 생기지 않는다.
- **IMPLEMENT**:
  - `vitest.config.ts`: `export const enforceTests = ['harness/enforce/__tests__/*.test.ts']`, `include: ['scripts/**/*.test.ts', ...enforceTests]`. `documentGuardTests`를 지운다.
  - `vitest.harness.config.ts`: 제외 목록을 없앤다.
  - `testSelection.contract.test.ts`의 수집 단언을 새 경로로 고친다.
  - `trackedFiles.guard`: `.ts` 외 코드 금지(`.mjs` 껍데기 정확히 3개), 자기 코드 `*.d.ts`와 `types/` 폴더 금지, 설정 파일 `.ts`, `*.helpers.ts` 짝, 추적 JSON kebab, 의미 없는 파일 이름 `common`·`misc` 금지(`util`·`helper`는 공용 규칙이 잡는다), `__tests__` 안에 `.test.ts` 외 파일 금지, `harness/**/__tests__/*.test.ts`가 두 수집 집합 중 정확히 하나에 속함, "규칙 정책"의 vitest·tsconfig 고정값.
  - research.md A2의 13개에 `suppressionTools.guard`(`suppression-settings`, `suppression-invocations`)와 `citations.guard`(`documents: ['AGENTS.md']`)를 더한다. `aliases` 검사는 `paths.guard`가 부른다. `README.md`의 citations는 공용 #45 해소 뒤다.
  - `README.md`의 문서 집행 테스트·하네스 회귀 테스트·명령 설명을 새 수집 경로에 맞춘다.
  - `testUtilsConsumers.guard`: 직접 소비처가 둘 미만이면 실패, 허용 목록은 `atomicStress` 하나(근거: 자식 프로세스로 띄우는 드라이버).
- **MIRROR**: TEST_STRUCTURE, `sas-devc/src/harness/__tests__/`.
- **GOTCHA**: `documentRules.guard` 이동은 `documentEnforcement.test.ts`의 `guard` 경로와 복사 구조에 영향을 준다. 시간 의존 테스트가 ESLint를 도는 집행 테스트와 같은 `vitest run`에서 흔들릴 수 있다. 첫 전체 실행의 시간과 안정성을 재고, 나쁘면 sas-devc의 `projects`·`fileParallelism: false` 분리를 사용자에게 올린다. **`suppression.guard`는 #44 수정 전에는 4건 오탐으로 실패한다.** 상류가 고쳐졌으면 서브모듈과 설치본을 갱신하고 진행한다. 아니면 다른 집행 테스트까지 끝낸 뒤 멈춰 보고한다. 주석 문구를 바꿔 피하지 않는다.
- **VALIDATE**: `vitest list --filesOnly`로 `test`와 `test:coverage` 집합 동일, `test:harness`와 교집합 0, 빈 수집 exit 1 유지. research.md A2의 파일 수는 시범 구성의 값이니 기대값으로 쓰지 않고 첫 측정값을 적는다. 집행 테스트마다 고의 위반을 임시로 넣어 빨간불을 본다(원장 없는 억제, 사유 불일치, ID 중복, 허용 형태 밖 주석, 끌 수 없는 규칙 억제, 파일 경로 불일치, 죽은 승인, 이름 위반, 금지 경로 import, 주석 패턴, 끈 규칙 재활성, 소비처 미달 test-utils, `.mjs` 추가, tsconfig 완화, 임계 하향).

### Task 18: 공용 이슈 등록

- **ACTION**: research.md A6의 후보를 sas-devc 이슈로 등록하고 기존 이슈에 사례를 더한다. #44 사례는 2026-11-06에 이미 추가했다.
- **IMPLEMENT**: 새 후보 I1~I9에 둘을 더한다. (1) `no-unapproved-suppressions`의 메시지가 고정이라 "사용자 승인 뒤 승인표 등록" 안내를 소비자가 넣을 수 없다. (2) `suppression-settings`가 tsc 유효 설정을 지원하지 않는다. 형식은 #12(증상·원인·영향·제안·완료 조건)이고 공용 관점으로 쓴다.
- **GOTCHA**: I4·I5·I7·I8은 등록 전에 재현한다. 재현되지 않으면 올리지 않고 보고한다. 등록 전 검색으로 중복을 확인한다.
- **VALIDATE**: 이슈 URL 목록을 PRD 반영에 적는다.

### Task 19: 문서 정정과 R11 안내

- **ACTION**: research.md 부록 B의 문서 정정을 적용하고 `AGENTS.md`에 억제 절차를 적는다.
- **IMPLEMENT**:
  - `AGENTS.md`의 검증 실행 절에 "억제는 사용자 컨펌 뒤 `harness/enforce/inline.grants.json` 등록으로만 가능하다. 주석은 `[approval:<id>] <사유>` 형식이고 사유는 승인표와 같아야 한다"를 더한다.
  - `toolchain.md`: 4절 G1~G7과 판정표 형식을 G1·G5·G6 포기 결정대로, named export `typed` 설명을 default import로, 미결 표시를 확정값으로 고친다. 가드 회귀 시험 문장은 NOT Building 결정에 맞춘다.
  - `naming-rules.md`: 부록 B 항목과 7절 G1~G7 문장을 고치고 확정된 **미결** 표시를 지운다.
  - `exception-ledger.md`: 항목 형식, 주석 형식, 시간 규칙, 6절 G1·G2 문장을 공용 기준으로 고치고 확정된 **미결** 표시를 지운다.
  - 세 문서의 **미결**은 research.md C1 결정을 옮기고 남기는 것은 Phase 5·6 표시를 단다.
- **GOTCHA**: `AGENTS.md`가 훅에 막히면 `blocked-edit-fallback`으로 처리한다. `sas-devc` 설치가 이 파일을 덮는지 확인한다(공용 이슈 #16 참고).
- **VALIDATE**: `format:check`, `documentGuidance.contract`, `readme` 계약 테스트.

### Task 20: 최종 판정

- **ACTION**: Validation Commands 전부를 돌린다.
- **VALIDATE**: 판정 결과를 plan `### 구현 결과`에 적는다. 승인 파일 항목별 표(규칙, 설정, 사유)를 사용자 보고에 넣는다. 승인 기준 커밋은 유지 문서인 `harness/enforce/README.md`에 적고, PRD Phase 6 입력에도 적는다.

### Task 21: REFACTOR, 감사, PRD 반영

- `sas-tdd-implement --refactor`를 이 phase의 변경 전체로 부른다.
- 감사는 공용 구조와 설정의 영향이 넓어 `--full`을 예상하고 `--regression unit-integration`을 붙인다.
- PRD 반영과 complete 전이는 `sas-prp-task` 12~15단계다.

---

## Testing Strategy

### Unit Tests

| Test                 | Input                                                               | Expected Output                                            | Edge Case? |
| -------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------- | ---------- |
| 승인 없는 억제       | 승인표 없는 `eslint-disable-next-line`                              | 위반                                                       | 아니오     |
| 사유 불일치          | 승인표와 다른 사유                                                  | 위반                                                       | 예         |
| ID 중복              | 같은 `id` 두 항목                                                   | 스키마·승인 검증 오류                                      | 예         |
| 허용 형태 밖 주석    | `eslint-disable` 범위 형식, 인라인 `/* eslint rule: off */`         | `no-use` 보고                                              | 예         |
| 끌 수 없는 규칙 억제 | `coreRules` 규칙을 끄는 승인 주석                                   | 위반                                                       | 예         |
| 파일 경로 불일치     | 승인표의 `file`이 주석 위치와 다름                                  | 위반                                                       | 예         |
| 죽은 승인            | 주석 없는 승인 항목                                                 | `grants/unused`                                            | 예         |
| 고정 시각            | 승인 만료 경계(양 끝 포함, 1초 밖 위반), `timeoutSeconds` 3600 초과 | Phase 5의 pre-commit 배선 시험에서 고정 시각 주입으로 본다 | 예         |
| 금지 경로            | 제품 → `#scripts/test-utils/…`                                      | `no-restricted-paths` 보고                                 | 아니오     |
| 수집 소속            | 어느 집합에도 없는 harness 테스트                                   | `trackedFiles.guard` 실패                                  | 예         |
| `STATUS_MATRIX`      | 빈·수정·추가·삭제·rename·vault 밖                                   | 통과, 추가+삭제만 throw                                    | 예         |
| `generated-at-arity` | 2인자 선언, 0·2인자 호출                                            | 보고                                                       | 예         |

### Edge Cases Checklist

- [ ] 빈 입력: 필터 결과가 비면 가드가 실패한다
- [ ] 최대 입력: 승인 `timeoutSeconds` 3600 경계
- [ ] 잘못된 타입: 승인표 스키마 위반
- [ ] 동시 접근: 해당 없음
- [ ] 네트워크 실패: 해당 없음
- [ ] 권한 거부: `eslint.config.ts` 쓰기 차단은 사용자 적용으로 처리

---

## Validation Commands

### Static Analysis

```bash
pnpm exec tsc --noEmit
pnpm exec eslint . --max-warnings 0
pnpm exec eslint -c eslint.untyped.config.ts . --max-warnings 0
pnpm exec common-ts rule-decisions check --ledger harness/enforce/rule-decisions.json --eslint-config eslint.config.ts --format text
```

EXPECT: 타입 오류 0, 린트 0, 비타입 설정 0, 일지 pass

### Unit Tests

```bash
pnpm exec vitest run <관련 테스트>
```

EXPECT: 통과

### Full Test Suite

```bash
pnpm test
pnpm run test:harness
pnpm run test:coverage
pnpm run format:check
```

EXPECT: 전량 통과, 하한 86/76/92/89 유지. 건수 변화는 사유와 함께 보고한다. D1로 harness 2건 감소·7건 증가, `callableArity` 관련 scripts 감소, D2와 집행 테스트로 증가한다.

### 수집 집합

```bash
pnpm exec vitest list --filesOnly --json="$S/test.json"
pnpm exec vitest list --filesOnly --json="$S/harness.json" --config vitest.harness.config.ts
```

EXPECT: 교집합 0, `documentRules.guard`가 `test` 집합에 있다

### 산출물 동일성

`pnpm run build`와 `pnpm run build-dev` 산출물을 `logs/baseline/p2/`와 가변 필드를 빼고 비교한다.

EXPECT: 4종 동일

### Database Validation

N/A

### Browser Validation

N/A

### Manual Validation

- [ ] `node scripts/summary.ts --env dev`, `node scripts/feeds.ts --count 5`, `node scripts/wiki.ts --file <문서>`가 뜬다
- [ ] `node scripts/feeds.mjs`, `wiki.mjs`, `summary.mjs` 껍데기가 뜬다
- [ ] 사용자에게 승인 파일 항목별 표를 보고했다

---

## Acceptance Criteria

- [ ] 모든 Task 완료. `suppression.guard`가 #44에 묶이면 그 상태를 명시한다
- [ ] 활성 규칙과 판정 일지가 `rule-decisions`·`explicit-rules` 검사를 통과한다
- [ ] 이름 규칙 위반 0, 공용 규칙 위반 0, 린트 0, tsc 0
- [ ] 승인 없는 억제 0, 사유 불일치 0, 죽은 승인 0
- [ ] 집행 테스트가 `pnpm run test`에서 돌고 고의 위반 사례를 잡는다
- [ ] 테스트 전량 통과, coverage 하한 유지, 산출물 4종 동일
- [ ] `test`·`test:coverage` 수집 동일, `test:harness`와 겹침 없음, 빈 수집 실패 유지

## Completion Checklist

- [ ] 코드가 기존 패턴을 따른다
- [ ] 판정 일지의 `content`에 정본, 범위 차이, 재검토 조건이 있다
- [ ] 끄는 규칙마다 사유가 있다
- [ ] 코드·주석이 plan·research·PRD를 참조하지 않는다
- [ ] 문서 정정이 끝났다
- [ ] 후속 기록 위치가 PRD·plan에만 있지 않다

## Risks

| Risk                                            | Likelihood | Impact | Mitigation                                                   |
| ----------------------------------------------- | ---------- | ------ | ------------------------------------------------------------ |
| #44 수정 지연으로 `suppression.guard` 대기      | 중         | 중     | 다른 작업을 끝내고 멈춰 보고. 주석으로 피하지 않는다         |
| 제품 함수 11개 리팩터링의 동작 변화             | 중         | 높음   | 함수별 커밋, 특성 테스트 선행, 산출물 비교                   |
| 주석 재작성 중 소스 읽기 테스트 파손            | 중         | 중     | 폴더별 커밋, 건수 비교, 주석을 읽는 테스트 사전 확인         |
| 집행 테스트로 `pnpm test`가 느려지고 불안정해짐 | 중         | 중     | Task 17 첫 실행 측정, 나쁘면 프로젝트 분리를 사용자에게 올림 |
| 모든 조각을 켠 최종 위반 수가 합산과 다름       | 높음       | 낮음   | Task 2·12 재측정표로 범위 갱신                               |
| sonarjs 타입 규칙이 비타입 설정에서 오류        | 중         | 낮음   | Task 2에서 측정, 필요한 off 추가                             |
| 사본 합치기에서 harness 전용 동작 소실          | 중         | 중     | 파일별 차이 표, 흡수 불가면 사용자에게 올림                  |
| squash·rebase 병합으로 `baseline` 앵커 소멸     | 낮음       | 중     | 저장소 정책이 금지. 바뀌면 `grant`로 재등록                  |
| 사용자 적용 지점에서 자율 진행 정지             | 높음       | 낮음   | 묶음을 2회로 유지. 변경안과 명령을 한 번에 제시              |

## Notes

### 범위 변경 (2026-11-13)

사용자 결정으로 공용 하네스 전체를 다음 PRD 로 넘겼다. sas-devc 가 공용 하네스를 개선 중이다. 공용 결함 보고가 많고 #44 오탐 때문에 린트 0 과 게이트가 막히기 때문이다.

- 이 phase 에서 끝낸 것: Task 0~10(정본·보조 린트 위반 0, 판정 일지, 인지 복잡도, 사본 통합, 방어 분기 테스트), Task 13 별칭 치환, Task 14 Vitest 수명 주기, Task 15 의 주석·제목 재작성 일부(107개 파일, 남은 주석 235·제목 36).
- 다음 PRD 로 넘긴 것: Task 11 승인 파일의 사용(파일은 `harness/enforce/` 에 남김), Task 12 공용 조각(구성은 커밋 `7857fd8`), Task 15 나머지, Task 16~19, R11 원장과 AGENTS.md 안내.
- 다음 PRD 에서도 공용 하네스는 결함이 있어도 적용하고, 막히면 phase 를 완료 처리하지 않고 이슈를 기다린다.
- 남은 이 phase 의 일: Task 20 최종 판정과 Task 21 REFACTOR·감사·PRD 반영.

### 사용자 결정 (2026-11-06)

| 항목                    | 결정                                                                                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `eslint.config.ts` 쓰기 | 묶음마다 사용자 적용. 훅은 유지한다                                                                                                                                            |
| 주석·제목               | Phase 4에서 재작성, 패턴 추가                                                                                                                                                  |
| 먼 상대 import          | `package.json#imports` 도입. `tsconfig` `paths`는 Node가 읽지 않아 제외                                                                                                        |
| sonarjs                 | 채택. 정본은 공식 배포판, 겹치면 끈다                                                                                                                                          |
| 보조끼리 겹침           | 규칙별로 범위·자동 수정 기준, 동률이면 sonar                                                                                                                                   |
| `name-replacements`     | 허용 목록 24낱말로 켠다                                                                                                                                                        |
| 오탐 4건                | #44에 사례 추가, 상류 수정 대기                                                                                                                                                |
| `.source-scan`          | `harness/enforce`만 내용 판정                                                                                                                                                  |
| `prettier-ignore` 232건 | 별도 커밋으로 지운다                                                                                                                                                           |
| test-utils 사본 4개     | 넷 다 이번에 합친다                                                                                                                                                            |
| 일괄 확인 7건           | G1·G5·G6 포기, 사례 ID 유지, `documentRules.guard` 이동·`.self` 미사용, `no-null` 전역 끔, `test-targets` 예외 등록, unicorn 4규칙 권장안, 테스트 `@ts-expect-error` 원장 제외 |

### 리서치 요약

- 이름 규칙은 공용과 이미 맞는다. 파일명·폴더·역할 접미·export 일치·테스트 문법 위반 0(202파일, 테스트 141개).
- 어긋남은 이름 밖이다. 주석 952, 제목 157, 먼 상대 import 171, 수명 주기 49, 억제 표지 5, 저장소 열거 1, 대상 없는 테스트 49, 사례 ID 교차 11~13, 표지 누락 99.
- `eslint.config.ts`는 구조를 바꿔야 한다. `export default typed`는 `rule-decisions`가 못 읽고, `harness/common-*`를 ignore하지 않아 파싱 오류 292건, `.mjs` 껍데기 3건이 난다.
- unicorn 3,115건 대부분은 설정으로 사라진다. 끈 설정의 `--fix`는 70파일 +199/−214줄이고 tsc 0, 테스트 통과, 산출물 동일이다. 끄지 않으면 188파일 +6,099/−5,366줄에 소스 읽기 테스트 4건이 깨진다. 산출물을 바꾼 규칙은 없다.
- `vitest/valid-expect` 116건은 `maxArgs: 2` 한 줄로 0이다. `preserve-caught-error` 6건은 적용 뒤 테스트·산출물이 같다.
- `no-fallthrough`는 tsc가 정본이고, 서식 4종은 `eslint-config-prettier`가 끄며, import-x `named`·`namespace`·`default`·`export`는 끈다.
- 플러그인: regexp·`eslint-config-prettier`·resolver 채택, promise 보류, n 비채택. `stylisticTypeChecked`는 유지한다(빼도 위반 변화 0).
- `no-restricted-paths` 초안의 세 번째 영역은 설정 오류다. 수정본은 research.md B3이다.
- G1·G5·G6은 공용이 대체하지 않는다. G2·G3은 일부 대체, G4는 포기, G7은 소멸이다. 정확 버전 고정, 도구 갱신 PR 묶음, `explicit-rules`로 대신한다.
- `.source-scan`은 86개가 Git 인자 불명 보수 판정이라 전체 적용이 의미를 잃는다.
- 억제 인벤토리: `@ts-expect-error` 4, `eslint-disable` 1, `prettier-ignore` 232. 공용 Git 판정은 저장소 정책과 충돌하지 않으나 squash·rebase 병합, 얕은 clone, 앵커 뒤 개명에서 깨진다.
- 미결 항목 권장은 research.md C1이다. 근거 문구 정규화 없음, 원장 변경 서명 도입 안 함, `.skip`·`.todo` 금지, `__fixtures__` 하위 폴더 허용(데이터만), 데이터 JSON은 kebab, R-N13은 `test-utils`만, 보호 해제 중 초기 파일은 항목별 표 확인과 승인 기준 커밋, 복구 뒤 재확인.
- Phase 3 인계: GF0·GF1은 목적이 끝났고, GA1은 `no-restricted-syntax`로 옮긴다. 방어 분기는 닿는 자리만 보강하고, `isGitFailure`만 합친다.
- 공용 이슈 후보 9건, 기존 이슈 사례 추가 6묶음이다.
- 수동 작업 규모는 unicorn 약 270, 코어 9, vitest 8, typescript-eslint 12, regexp 43, sonarjs 86, 주석 952, 제목 157 이상, 별칭 171, 수명 주기 49, 사례 ID 11~13이다. 항목별 합산이고 전부 켠 상태로 잰 값은 아니다.
- 미측정: 최종 설정 전체 위반 수와 시간, 치환 전체의 전체 테스트, 집행 테스트 시간·안정성, 비타입 설정의 sonarjs 타입 규칙, `.mjs` 사이 import, PR 병합 설정, Windows 호스트, 뮤테이션.

### 리서치 뒤에 더한 것

- `tsconfig` `paths` 불가 근거를 Node·TypeScript 공식 문서와 sas-memo `electron.vite.config.ts`로 확인했다.
- sonar·unicorn 지표(npm 월간 1,686만 대 2,890만, 의존 패키지 920 대 2,859, 별 1,304 대 5,286, 메이저 4 대 79)를 확인해 사용자에게 보고했다.
- 리서치가 다루지 않은 `naming-rules.md` 6절 항목을 측정했다. `naming-convention` 0건, `no-barrel-files` 0건, `process.env` 제품 2곳(둘 다 경계 모듈)과 테스트 113건, JSDoc 타입 표기 0건이다.
- `no-unapproved-suppressions`의 메시지가 고정이라 PRD R11의 "에러 메시지 안내"는 `AGENTS.md`로 채우고 공용 이슈 후보로 올린다.

### 절차 메모

- 사용자 적용 지점은 Task 2, 12이고 자율 진행 중에도 입력을 기다린다. 초기 판정 일지와 승인 파일의 내용 확인도 이 두 지점에서 함께 받는다.
- 뮤테이션은 돌리지 않는다. 설정 변경 시 전체 실행 지침보다 사용자 지시가 우선한다.
- 보호 목록은 PRD 기간 해제 상태라 `harness/enforce/`에 쓸 수 있다. `harness/common-hooks`·`harness/common-scripts`는 막혀 있다.
- 범위 밖 사소한 결함의 기록 위치는 아직 미결이다(PRD Open Questions). 사본 4개는 이번에 합치므로 해당하지 않는다.

### 구현 결과

- 린트 위반 3,258건 → 0건(타입 인식·비타입), 판정 일지 81항목 검사 통과, tsc 0.
- 테스트 scripts 1,336건(107파일)·harness 285건(36파일) 통과. 건수 변화: GF0·GF1·callableArity 계열 −11, 표 테스트 +7, 방어 분기 +21, 감사 지적 정리 −3.
- coverage 91.1/85.55/95.86/92.07, 산출물 4종 동일.
- 계획과 달라진 것: 공용 하네스 전체를 다음 PRD 로 넘겼다(범위 변경 절 참조). 제품 수정은 파일군별이 아니라 한 번에 검증해 커밋했다. 전체 검증은 Windows 마운트 지연 때문에 Linux 복사본에서 돌렸다.
- full 감사: Medium 1(제품→test-utils 경계 누락), Low 4(feed 정규식 backtracking, 정규식 문자열 고정 테스트, GA1 중복, 옛 페이지 테스트). 모두 고쳤다.

### 다음 phase로 넘기는 것

- Phase 5: 게이트는 Prettier·ESLint·tsc·테스트만. 커밋 단계는 비타입 설정, 푸시·CI 는 타입 인식. `/workspace` 테스트 시간 실측을 반영한다.
- 다음 PRD: 공용 하네스(커밋 `7857fd8` 설정, `harness/enforce/` 승인 파일, Task 11~19), R11 원장, knip·jscpd·시크릿 검사, 남은 주석 235·제목 36건, `.source-scan` 범위 결정, sas-devc 이슈 등록.
