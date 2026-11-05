# Plan: Phase 3 strict-types

## Summary

전체 코드에 엄격 타입을 붙여 `tsc --noEmit`과 typescript-eslint `strictTypeChecked`·`stylisticTypeChecked`, 그리고 이번에 켜는 `no-unsafe-type-assertion`을 오류 0으로 만든다. 소스 글자를 읽는 테스트를 먼저 고치고, 찾은 결함 2건을 고친 뒤, 19묶음을 제품 lib → 기능 → test-utils → 테스트 → harness 순으로 직렬 처리한다.

## User Story

As a sas-wiki 유지보수자,
I want 코드 전체가 엄격 타입과 타입 인식 린트를 통과하기를,
So that 잘못된 값이 실행 전에 잡히고 Phase 4 규칙과 Phase 5 게이트를 오류 0 상태에서 켤 수 있다.

## Problem → Solution

코드는 `.ts` 확장자의 평문 JS다. tsc 오류 3,289건(187파일), `@typescript-eslint/*` 위반 7,711건이고 그중 87%가 `no-unsafe-*`다 → tsc 0, 린트 0, 기존 동작 유지, coverage 하한 유지. 의도한 동작 변경은 결함 2건 수정뿐이다.

## Metadata

- **Complexity**: XL
- **Source PRD**: `docs/prds/ts-strict-lint-migration/prd.md`
- **PRD Phase**: Phase 3 strict-types
- **Estimated Files**: 약 200파일
- **Dependency**: Phase 2 complete(`6a4e430`)
- **기준선**: tsc 3,289건, `@typescript-eslint/*` 7,711건, 단언 규칙 0건(코드에 `as` 없음), 테스트 1,104건(105파일)·279건(35파일), coverage 줄 90.77 / 구문 89.67 / 함수 94.39 / 분기 83.85

---

## UX Design

### Before

N/A — internal change

### After

N/A — internal change

### Interaction Changes

| Touchpoint               | Before           | After | Notes                                                         |
| ------------------------ | ---------------- | ----- | ------------------------------------------------------------- |
| CLI 출력·`cache/*.json`  | 현재             | 같음  | 결함 2건은 `__proto__` 키와 상속 프로퍼티 입력에서만 달라진다 |
| 편집기                   | tsc 오류 3,289건 | 0건   |                                                               |
| `pnpm exec tsc --noEmit` | 실패             | 통과  | 게이트 연결은 Phase 5                                         |

---

## Mandatory Reading

| Priority | File                                                             | Lines                 | Why                                           |
| -------- | ---------------------------------------------------------------- | --------------------- | --------------------------------------------- |
| P0       | `docs/prds/ts-strict-lint-migration/P3.strict-types/research.md` | 전체                  | 묶음표, 소스 텍스트 위험, 규칙표, 16절의 결정 |
| P0       | `docs/prds/ts-strict-lint-migration/toolchain.md`                | 전체                  | 린트·타입 도구 기준                           |
| P0       | `docs/prds/ts-strict-lint-migration/exception-ledger.md`         | 1절, 4절, 표 16번     | 억제 금지 범위                                |
| P1       | `docs/prds/ts-strict-lint-migration/naming-rules.md`             | 전체                  | 새 파일 이름                                  |
| P1       | `scripts/__tests__/serving.costProfile.test.ts`                  | 250-345               | 런타임 로드 관측 패턴                         |
| P1       | `scripts/test-utils/runtimeLoad.ts`                              | 전체                  | `runCliWithLoadLog`                           |
| P1       | `scripts/test-utils/trackedScan.ts`                              | 전체                  | 스캐너 통합 대상                              |
| P2       | `docs/prds/ts-strict-lint-migration/P2.rename-convert/plan.md`   | 구현 결과, 다음 phase | 넘겨받은 항목                                 |

## External Documentation

| Topic              | Source                                                                         | Key Takeaway                                                                |
| ------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Node 타입 제거     | https://nodejs.org/docs/latest-v24.x/api/typescript.html                       | `import type` 필수, enum·namespace·매개변수 프로퍼티 금지. 24.12부터 Stable |
| typescript-eslint  | https://typescript-eslint.io/rules/                                            | `no-unsafe-type-assertion`은 `all`에만 있어 직접 켠다                       |
| `@ts-expect-error` | https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-9.html | 오류가 사라지면 tsc가 알려 준다                                             |
| Vitest coverage    | https://github.com/vitest-dev/vitest/blob/v4.1.12/docs/guide/coverage.md       | AST remap. 타입 표기는 수치를 바꾸지 않는다                                 |

---

## Patterns to Mirror

### COMMIT_MESSAGE

```text
refactor(P3): L1 잎 모듈에 타입을 붙인다 (T)

<무엇을 왜. 판정기 결과, 억제·단언 건수 변화를 본문에 적는다>

PRP-Auto: true
Claude-Session: https://claude.ai/code/session_019io2QWNTeuEj8jETFUg8Nn
```

타입은 P2 규칙을 잇는다. 동작 불변은 `refactor(P3)`, 결함 수정은 RED `test(P3)` + GREEN `fix(P3)`, 설정은 `chore(P3)`, 문서는 `docs(P3)`, 감사 수정은 `fix(audit)`다. 제목 끝의 `(T)`·`(R)`은 아래 커밋 구분이다.

### RUNTIME_LOAD_ASSERTION

```ts
// SOURCE: scripts/__tests__/serving.costProfile.test.ts:306-309
expect(hitFeeds.loadedUrls.length).toBeGreaterThan(0)
expect(countUrls(hitFeeds, RENDER)).toBe(0)
expect(countUrls(hitFeeds, DERIVE)).toBe(0)
```

앞줄이 앵커다. 관측기가 빈 목록을 내도 뒤 단언이 공허하게 통과하지 않게 막는다. 새 단언도 이 형태를 따른다.

### CLI_ENTRY_GUARD

```ts
// SOURCE: scripts/summary.ts 끝. 조건 문자열을 바꾸지 않는다.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
```

### TYPE_BOUNDARY

```ts
// 외부 값은 unknown 으로 받아 경계에서 좁힌다.
const data: unknown = JSON.parse(text)
if (!isPlainObject(data)) return fallback

// 필수 캡처: 구조분해 기본값. 단언·`!`·`??` 를 쓰지 않는다.
const [, head = '', tail = ''] = match

// 키 표는 타입에 묶는다.
const ACTIVE_DOC_KEYS = ['id', 'title'] as const satisfies readonly (keyof ActiveDoc)[]
```

### ADVERSARIAL_INPUT

```ts
// 잘못된 구조를 표로 넘길 때만 쓴다. 대부분의 입력은 `unknown` 표로 풀린다.
function callWithBad(input: unknown) {
  // @ts-expect-error 일부러 잘못된 구조를 넣어 거절을 확인한다
  return consume(input)
}
```

---

## 타입 규칙

위임 프롬프트에 그대로 넣는다.

| 항목               | 규칙                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 위치               | 데이터를 소유하는 모듈에 둔다. `*.types.ts`, `types/`, 자기 코드 `*.d.ts` 금지. 어디에 두어도 순환이 생기면 그때만 `<도메인>Types.ts`                                                                                                                                                                                                                                                                                                  |
| 소유표             | `cliEnv.ts` `Env`(import 0개 유지), `payloads.ts` 페이로드·`SummaryDoc`·`FeedItem`, `git.ts` `RunGit`·레코드, `parse.ts` `ParsedMarkdown`·`Frontmatter`, `headState.ts` `HeadDocState`, `feedCursor.ts` 커서, `ignore.ts` `IgnoreEntry`, `schemaValidator.ts` `JsonSchema`·`isPlainObject`                                                                                                                                             |
| 스키마             | `scripts/schema/*.json`은 런타임 정본이다. 타입은 손으로 쓴다. 새 런타임·생성 의존 없음                                                                                                                                                                                                                                                                                                                                                |
| `interface`/`type` | 타입 이름은 PascalCase. 객체 모양은 `interface`, 유니온·튜플·함수는 `type`. 오버로드 둘 이상이면 `interface`(`RunGit`)                                                                                                                                                                                                                                                                                                                 |
| 반환 타입          | `export` 함수는 쓴다. 내부 함수는 재귀·타입 가드에만. 콜백은 추론에 맡긴다                                                                                                                                                                                                                                                                                                                                                             |
| `readonly`         | 읽기만 하는 배열 입력은 `readonly T[]`. 일부러 바꾸는 `stats`는 예외                                                                                                                                                                                                                                                                                                                                                                   |
| 경계 함수          | `isX`(거짓이면 T가 아님이 참일 때만), `assertX`(`function` 선언), `parseX`, `readX`. 제네릭 `assertSchema<T>`는 쓰지 않는다                                                                                                                                                                                                                                                                                                            |
| `isDocId`          | 브랜드 `value is DocId`. 소비자 매개변수는 `string`을 유지한다. 픽스처를 브랜드로 묶지 않는다                                                                                                                                                                                                                                                                                                                                          |
| `null`/`undefined` | 런타임 값을 그대로 적는다. JSON 계약은 `T \| null`, 입력 옵션은 `foo?: T \| undefined`, 새 내부 값의 "없음"은 `undefined`                                                                                                                                                                                                                                                                                                              |
| 금지               | `any`, `!`, `<T>x`, 값 축소 `as`, `as unknown as`, `import { type X }`(모듈이 실제 로드된다). 허용은 `as const`, `satisfies`, `import type`                                                                                                                                                                                                                                                                                            |
| 억제               | 제품·test-utils 0건. 테스트는 `@ts-expect-error <사유 10자 이상>`만, `[approval:]` 태그 없음. `eslint-disable`·`@ts-ignore`·`@ts-nocheck`, 인라인 린트 설정, `--suppress-all`, 커버리지 무시 주석, 새 `.skip`·`.todo`를 쓰지 않음. 기존 1건(`scripts/lib/__tests__/derive.test.ts:336`)은 유지                                                                                                                                         |
| 금지 토큰          | 타입 표기에도 금지 낱말을 쓰지 않는다. `typeof import('node:crypto')` 불가                                                                                                                                                                                                                                                                                                                                                             |
| `\|\|`→`??`        | 기계 치환 금지(`prefer-nullish-coalescing` 제품 28곳). 자리마다 본다. 빈 문자열이 다음 값으로 넘어가는 뜻이면 `x === undefined \|\| x === ''`로 풀어 쓴다. 이 규칙에 `--fix`와 제안 적용 금지                                                                                                                                                                                                                                          |
| 방어 코드          | `no-unnecessary-condition`이 잡아도 호출자를 확인하기 전에 지우지 않는다. 실제 입력이 오면 타입을 넓혀 방어를 유지한다                                                                                                                                                                                                                                                                                                                 |
| `async`            | `require-await` 수정은 호출부(`main().catch`)와 함께 본다. `wiki`·`checkDocIds`·`feeds` 3곳                                                                                                                                                                                                                                                                                                                                            |
| 주석               | 새 주석, 테스트 제목, 파일 이름에 작업 참조(`P3`, `Task`, `docs/prds/`, `.ts:123`)를 넣지 않는다                                                                                                                                                                                                                                                                                                                                       |
| JSDoc              | 타입은 코드로 옮기고 `{…}`를 지운다. 설명은 남긴다. 설명 없는 태그는 삭제. `@template`은 제네릭으로. 타입 없는 설명 블록은 그대로 둔다. `documentInvariants.ts`의 `checkCommitConventions` 앞 주석은 정책 근거라 지우지 않는다                                                                                                                                                                                                         |
| Node 직접 실행     | 문자열로 넘기는 코드(`--input-type=module -e`, `vitestProbe` 생성 설정, CI heredoc)에는 타입을 넣지 않는다                                                                                                                                                                                                                                                                                                                             |
| 오류·입력 경계     | catch 변수는 `unknown`이고 오류 가드 하나(`isErrnoError` 류)로 좁힌다. 제각각인 `error?.code`·`error.status` 접근을 이 가드로 모으되, `null`이나 객체가 아닌 값이 던져져도 터지지 않는 현재 동작과 재던지기는 유지한다. `.catch` 콜백은 `(error: unknown) =>`. `process.env`는 `string \| undefined`로 받아 `parseX`, `process.argv`는 인자 파서 경계다. 자식 프로세스 출력은 `encoding`이 있으면 `string`이고 `parseX`로 레코드화한다 |
| import 지정자      | 상대 import는 `.ts`를 쓴다. `.js`와 확장자 생략 금지                                                                                                                                                                                                                                                                                                                                                                                   |
| 의존 방향          | 제품은 `test-utils` 타입을 import하지 않는다. harness 제품·테스트가 scripts 소유 타입을 쓸 때는 기존 `../../` 경로의 `import type`을 쓴다. 타입 복사는 `harness/test-utils` 사본에만 한다. 늘어난 `../../` 건수는 Phase 4 `no-far-relative-import` 판단에 넘긴다                                                                                                                                                                       |
| 복사 목록          | 새 런타임 의존이 생기면 `ciArtifacts`·`hooks.prePush`·`documentEnforcement`·`testSelection`의 복사 목록을 갱신한다. 타입 파일을 `*.test.ts`로 이름 짓지 않는다                                                                                                                                                                                                                                                                         |
| `delete`           | `no-dynamic-delete` 6건(4곳이 `delete process.env[…]`)을 `x[k] = undefined`로 바꾸지 않는다. 키가 남아 뜻이 달라진다. 키를 뺀 새 객체나 `Reflect.deleteProperty`를 시험하고, 통과하는 표기를 T1에서 정한다                                                                                                                                                                                                                             |
| `_` 위치 인자      | 미사용 변수를 지울 때 `_` 접두 위치 인자는 뒤 인자의 위치를 바꾼다(`scripts/lib/derive.ts:221,240`). 유지 방법을 먼저 본다                                                                                                                                                                                                                                                                                                             |
| `unbound-method`   | 현재 0건이다. 위반이 나오면 `vitest/unbound-method` 대체를 사용자에게 제안한다(설정 변경이라 사용자 적용)                                                                                                                                                                                                                                                                                                                              |

### 단언 금지의 테스트 대응

`no-unsafe-type-assertion`을 테스트까지 켜므로 아래 관용구를 쓰지 않는다. 아래 표는 T1 표본에서 확정한 표기다. 필드를 읽는 가드는 제네릭이 아닌 `assertX`로 쓰고 `scripts/test-utils/payloadBuilders.ts`에 모았다. harness 쪽은 같은 가드를 복사했다.

| 금지                                        | 대체                                                                                                                                                                                        |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JSON.parse(x) as Doc`                      | `const parsed: unknown = JSON.parse(x)` 뒤 `expect(parsed).toEqual(…)`. 필드를 읽어야 하면 제품의 `isX`·`assertX`, 없으면 test-utils의 비제네릭 `parseSummaryJson(text): SummaryPayload` 류 |
| `(await import(url)) as typeof import('…')` | 리터럴 `await import('../lib/x.ts')`. 지연 로딩은 유지된다. `.catch` 패턴도 유지. 런타임 토큰이 바뀌므로 R 커밋                                                                             |
| `{ a: expect.any(Number) as number }`       | `const anyNumber: unknown = expect.any(Number)` 뒤 사용, 또는 필드별 단언                                                                                                                   |
| `{…} as T` 스텁                             | 필드를 다 채우거나 도우미 매개변수를 `Pick<T, …>`로 좁힌다                                                                                                                                  |

### 커밋 구분

| 구분 | 내용                                                                                                                                                                                                                                                              | 판정기                                                                      |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| T    | 타입 표기, `import type`, 타입 선언, JSDoc 표기 제거                                                                                                                                                                                                              | 동일이어야 한다                                                             |
| R    | 런타임 토큰이 바뀌지만 동작은 같은 것: `String(n)`, `catch {`, 구조분해 기본값, 경계 가드, 미사용 변수 삭제, 리터럴 동적 import, 낡은 옵션 삭제, `no-confusing-void-expression`(110곳)과 `prefer-regexp-exec`(7곳) 수정. 자동 수정은 이 두 규칙으로 좁혀서만 쓴다 | 다름. 동작이 같은 이유를 커밋 본문에 쓴다                                   |
| B    | 관찰 가능한 동작이 바뀌는 것                                                                                                                                                                                                                                      | Task 4의 결함 2건 외에는 하지 않는다. 나오면 멈추고 격리 표에 적어 보고한다 |

기본 순서는 T → R이다. 모든 커밋은 테스트·포맷 통과가 조건이고, tsc 0은 묶음의 마지막 커밋 조건이다. `.git-blame-ignore-revs`에는 등록하지 않는다.

### 격리 표

구현 중 찾은 동작 변경 후보를 이 표에 쌓아 phase 끝에 사용자에게 올렸다. 사용자가 결함 7건을 모두 이번 phase에서 고치기로 했다(2026-11-06).

| 위치                                | 입력                                       | 이전 동작                          | 처리                                       |
| ----------------------------------- | ------------------------------------------ | ---------------------------------- | ------------------------------------------ |
| `schemaValidator.ts` `resolveRef`   | `$ref`가 `false`나 스키마 아닌 값을 가리킴 | 통과, `null`은 TypeError           | `4bcb10c`. `false`는 위반, 그 외 오류      |
| `schemaValidator.ts` 조건           | `then: false`, `else: false`               | 통과                               | `4bcb10c`, `92f626a`, `8633032`, `9cf3393` |
| `git.ts` 스테이징 목록              | 상태 칸이 없거나 빔                        | TypeError, `undefined` 상태가 흐름 | `21e0380`. 이유를 밝혀 멈춤                |
| `git.ts` 인덱스 수정                | 태그 조회 결과가 빔                        | 인덱스를 고친 뒤 멈춤              | `21e0380`. 고치기 전에 멈춤                |
| `git.ts` blame                      | `filename` 줄 없음                         | 경로 `null`로 조회                 | `21e0380`. 이유를 밝혀 멈춤                |
| `git.ts` 인용 경로                  | 모르는 이스케이프, 잘린 표기               | 0바이트로 변환                     | `21e0380`. 거절                            |
| `git.ts` history                    | 시각 없는 헤더                             | TypeError                          | `21e0380`. 이유를 밝혀 멈춤                |
| `git.ts`, `feedCursor.ts`           | `isEmptyHistory` 중복                      | 두 벌                              | `2874263`. 같은 판정이라 합침              |
| `documentState.ts` `'created' in …` | 상속 속성                                  | 없음                               | 결함 아님. 고정 이름이라 오판 없음         |

---

## 판정 도구

세 도구는 저장소에 넣지 않고 세션 스크래치패드(`.../scratchpad/p3/`)에 둔다. 사라지면 아래 정의로 다시 만든다.

- **누적 tsc:** 묶음까지의 파일만 `files`에 넣은 tsconfig로 `tsc -p`. `extends`는 저장소 tsconfig, `include: []`, `exclude: []`, `compilerOptions.typeRoots: ["/workspace/node_modules/@types"]`. 게이트는 종료 코드 0이다. 전체 오류 수는 줄어들지 않을 수 있어(타입이 생기면 숨은 오류가 드러난다) 기록만 한다. 묶음 목록은 `bundles.json`이다.
- **린트 집계:** `pnpm exec eslint -f json -o <out> <누적 파일 목록>` 뒤 `ruleId`가 `@typescript-eslint/`로 시작하는 건만 센다. 파일 목록을 주면 `.mjs` 껍데기의 파싱 오류를 피한다. unicorn·vitest·코어 위반은 Phase 4 몫이다. phase 끝에 strict 전용 설정으로 1회 대조한다(코어 `no-var` 등 4규칙이 필터 밖이라서).
- **타입 제거 판정기:** 파일마다 `ts.transpileModule`로 타입·주석을 지운 뒤 토큰열을 커밋 전후로 비교한다. 줄바꿈, 꼬리 쉼표, 세미콜론 차이는 무시한다. 시제품은 `erase.mjs`다. 한계: 모듈 구문이 `import type` 하나뿐인 파일은 `export {}` 때문에 다르다고 나온다.

### 묶음별 합격 기준

1. `git diff --stat`에 범위 밖 파일이 없다. 특히 `eslint.config.ts`, `tsconfig.json`, `harness/common-*`, `.prettierrc`.
2. 묶음 전후의 `eslint-disable`, `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`, 인라인 린트 설정(`/* eslint …`), `as unknown as`, `as any`, `: any`, 후위 `!`, 축소 `as`, `.skip`, `.todo`, 커버리지 무시 주석 건수를 비교해 본문에 적는다.
3. 인라인 `import { type` 0건.
4. 누적 `tsc -p` 종료 코드 0.
5. 누적 린트 집계 0건.
6. `pnpm test`, `pnpm run test:harness` 전량 통과. `pre-push`와 CI가 `test:harness`를 돌리지 않으므로 묶음마다 직접 돌린다.
7. 변경 파일 `prettier --check`.
8. T 커밋은 판정기 동일.
9. 제품 묶음(L1~F1, H1)은 `pnpm run test:coverage`로 하한 86/76/92/89를 본다. phase 끝에는 `logs/baseline/p2/coverage-post.json`과 파일별로 비교하고, 줄어든 파일은 런타임 코드 추가로 설명한다.

---

## Files to Change

| File                                                                                                                                                                   | Action              | Justification                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------- |
| `eslint.config.ts`                                                                                                                                                     | UPDATE(사용자 적용) | `no-unsafe-type-assertion`              |
| `package.json`, `pnpm-lock.yaml`                                                                                                                                       | UPDATE              | `@types/hast`, `@types/mdast` 직접 선언 |
| `scripts/test-utils/staticImportGraph.ts`                                                                                                                              | DELETE              | 런타임 로드 검사로 합침                 |
| `scripts/__tests__/summary.importGraph.test.ts`                                                                                                                        | DELETE              | 위와 같다                               |
| `scripts/__tests__/serving.costProfile.test.ts`, `summary.cliExit.test.ts`                                                                                             | UPDATE              | 런타임 단언                             |
| `scripts/test-utils/trackedScan.ts`, `feeds.envLeak.test.ts`, `feeds.artifactConsumer.test.ts`                                                                         | UPDATE              | 스캐너 하나로                           |
| `cursor.cli.contract.test.ts`, `readme.payloadShape.test.ts`, `readme.contract.test.ts`, `parseVault.generatedAt.test.ts`, `documentInvariants.grandfathering.test.ts` | UPDATE              | 소스 추출기를 구문 기반으로             |
| `scripts/lib/parse.ts`, `scripts/lib/schemaValidator.ts` + 대응 테스트                                                                                                 | UPDATE              | 결함 2건                                |
| `scripts/**`, `harness/wiki-documents/**`, `harness/test-utils/**`의 `.ts`                                                                                             | UPDATE              | 타입                                    |
| `vitest.config.ts`, `vitest.harness.config.ts`                                                                                                                         | UPDATE              | 묶음 R                                  |
| `docs/prds/ts-strict-lint-migration/exception-ledger.md`                                                                                                               | UPDATE              | 표 16번 정정                            |
| `docs/prds/ts-strict-lint-migration/naming-rules.md`                                                                                                                   | UPDATE              | 6절 미결 칸을 결정 결과로               |
| `README.md`                                                                                                                                                            | UPDATE(필요 시)     | 타입 검사 명령                          |

## NOT Building

- 게이트 연결(훅, CI의 tsc·lint 단계) - Phase 5.
- 이름 규칙, unicorn·import-x·vitest·코어 린트 위반 처리, 공용 하네스 규칙 - Phase 4.
- `explicit-module-boundary-types`, `no-import-type-side-effects` - 건수만 재서 Phase 4에 넘긴다.
- 테스트 규칙 완화 - H2 뒤 남은 `no-unsafe-*`가 있을 때만 `no-unsafe-assignment` 하나를 `__tests__/*.test.ts` 범위로 사용자에게 제안한다.
- 런타임 사본 통합(`tmpGitVault` 등 test-utils 두 벌) - `tick` 상태와 timeout 차이로 동작이 바뀐다. 타입은 양쪽에 둔다.
- `isEmptyHistory` 통일 - 범위 밖이다.
- 스키마를 타입 생성기·zod 등으로 옮기는 일.
- `.mjs` 껍데기 3개의 타입 - tsc·판정 범위 밖이다.
- 옛 `.mjs` 이름이 남은 기존 주석 정리 - Phase 6.
- `noPropertyAccessFromIndexSignature` 채택 - 사용자 판단 보류.
- `pnpm test:harness`를 CI에 넣는 일 - 기존 결정(H3) 유지.

---

## Step-by-Step Tasks

위임은 `sas-tdd-implement`를 따른다. 묶음은 직렬이고 동시 작성하지 않는다. 구현자가 샌드박스 안 테스트 실패를 보면 EPERM일 수 있으니 보고만 하고 테스트를 고쳐 맞추지 않는다. **통과 판정은 호출자가 컨테이너에서 다시 돌린다.** 테스트 140파일 중 111파일이 자식 프로세스를 써서 Codex 안의 결과는 믿을 수 없다.

### Task 0: 시작 준비

- **ACTION**: 훅 상태 확인, 규칙 켜기, 타입 패키지 선언.
- **IMPLEMENT**:
  1. 사용자에게 `ECC_DISABLED_HOOKS=pre:bash:commit-quality` 적용과 재시작을 확인한다. 안 되어 있으면 `.ts` 커밋은 사용자 `!` 실행이다.
  2. `eslint.config.ts`의 `rules`에 `'@typescript-eslint/no-unsafe-type-assertion': 'error'`를 더한다. 이 파일은 전역 훅이 막으므로 `blocked-edit-fallback`으로 변경안을 만들고 사용자가 적용한다.
  3. `pnpm add -D -E @types/hast @types/mdast`로 정확히 고정한다. 버전은 이미 쓰이는 전이 의존 버전에 맞춘다. `@types/unist`를 직접 import하게 되면 함께 선언한다.
- **GOTCHA**: 코드에 `as`가 아직 없어 규칙을 켜도 위반은 0이다. `eslint.untyped.config.ts`의 `disableTypeChecked`가 이 규칙을 끄는지 확인한다. 안 끄면 비타입 실행이 실패하므로 변경안에 포함해 사용자에게 올린다.
- **VALIDATE**: 프로브 파일로 규칙이 실제로 도는지 확인, 비타입 설정 실행, 의존성이 바뀌었으므로 `pnpm test`, `pnpm run test:harness`, `pnpm run test:coverage` 전체. 커밋 `chore(P3)`.

### Task 1: S1 정적 의존 검사를 런타임 로드 검사로 합친다

- **ACTION**: 정적 그래프 파서와 그 테스트를 지우고 같은 계약을 런타임 관측으로 옮긴다.
- **IMPLEMENT**:
  - `serving.costProfile.test.ts`의 PU1 정적 단언을 런타임으로 바꾼다. `countUrls(hitFeeds, GENERATOR)`와 `countUrls(hitWiki, GENERATOR)`가 0이다. `cliEnv`·`headState`·`parse` 양성 앵커는 로드 관측으로 유지한다.
  - IG1·IG6을 대신해 `runCliWithLoadLog('summary.ts', ['--bogus'], { vault })`를 추가한다. 종료 코드 2, `loadedUrls` 비어 있지 않음, `lib/render.ts`·`lib/parseVault.ts` 0건을 단언한다. `summary` 정상 실행은 렌더를 로드하는 것이 계약(PU3)이므로 이 인자 오류 실행이 대상이다.
  - `summary.cliExit.test.ts`의 OT6을 `--out` 실행의 로드 관측에서 `lib/atomic.ts`가 1건 이상인 단언으로 바꾼다.
  - FC1은 TR3′이 이미 덮으므로 옮기지 않는다.
  - `scripts/test-utils/staticImportGraph.ts`, `scripts/__tests__/summary.importGraph.test.ts`를 지운다.
  - 이 검사를 가리키는 주석을 고친다. `scripts/summary.ts` 머리말, `scripts/feeds.ts:17`, `scripts/lib/cliEnv.ts:14`, `serving.costProfile.test.ts:14`, `feeds.artifactConsumer.test.ts:18,239`, `summary.generator.test.ts:153`, `summary.cliExit.test.ts:132`, `scripts/test-utils/trackedScan.ts:46,59`, `scripts/test-utils/runtimeLoad.ts:3,6`.
- **MIRROR**: RUNTIME_LOAD_ASSERTION
- **GOTCHA**: 정적 import는 프로그램 시작 때 모두 로드되므로 런타임 관측이 정적 간선을 포함한다. `import type`은 지워져 세지 않는다. 타입 소유 위치 제약은 이 변경으로 풀린다.
- **VALIDATE**: 저장소 밖 사본에서 변이 4건이 모두 빨간불인지 본다. (1) `feeds.ts`에 `import './lib/render.ts'`, (2) `feeds.ts`에 `import './lib/generator.ts'`, (3) `summary.ts`에 `import './lib/render.ts'`, (4) `generator.ts`의 `parseVault` 동적 import를 정적으로. 하나라도 초록이면 멈춘다. 커밋 `test(P3)`.

### Task 2: S2 주석 스캐너를 하나로

- **ACTION**: `trackedScan`, `feeds.envLeak`의 `codeOnly`, `feeds.artifactConsumer`의 `stripComments`를 공용 하나로 모으고 TS 토큰 기반으로 바꾼다.
- **IMPLEMENT**: 공용 도우미는 이미 devDependency인 `typescript`를 쓴다. `.ts`는 TS 스캐너로 주석을 벗기고, Tier T의 비TS 텍스트는 확장자로 나눠 기존 방식을 유지한다. `feeds.artifactConsumer`의 `slice` 검사는 런타임 호출에 결속한다.
- **GOTCHA**: 지역 사본을 남기면 사각지대가 된다. 스캔 시간이 제곱으로 돌아오지 않는지 재 본다(741파일 약 0.2초가 기준).
- **VALIDATE**: 재현 사례를 감도 테스트로 넣는다. ``type Path = `a${`b/*c`}d` `` 뒤의 코드가 지워지지 않는다. 타입 선언 뒤의 금지 토큰이 잡힌다. 커밋 `test(P3)`.

### Task 3: S3 소스 추출기를 구문 기반으로

- **ACTION**: 타입 표기로 조용히 공허해지는 추출기를 고친다.
- **IMPLEMENT**:

| 파일                                                                 | 고칠 것                                                                                       |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `cursor.cli.contract.test.ts:362`, `readme.payloadShape.test.ts:726` | 첫 `options:` 대신 실제 `parseArgs` 호출 인자에서 키를 뽑는다                                 |
| `readme.contract.test.ts:68`                                         | `.slice(0, 4)` 대신 `FEED_REF_REASONS` 값 선언 초기화식으로 한정                              |
| `parseVault.generatedAt.test.ts:91`                                  | 선언과 호출을 구분하고 인자 노드 수를 본다                                                    |
| `documentInvariants.grandfathering.test.ts:64,89`                    | 합성 사본 이름을 `with-line.mjs`에서 `.ts`로. 변이 전후 같은 로딩 경계, 상대 의존 재작성 확인 |

- **GOTCHA**: `.mjs`로 저장되는 합성 사본은 타입 표기 하나로 SyntaxError가 난다. 합성 데이터의 `./x.mjs`, vitest-probe 임시 설정도 이때 본다. 생성 설정은 JS 문자열이라 지금 깨지지 않는다는 것이 조사 결론이니 실측으로 확인만 한다.
- **VALIDATE**: 타입 블록을 앞에 둔 반례 테스트를 추가한다. `FEED_REF_REASONS` 앞의 같은 문자열 유니온, `deriveGeneratedAt<Doc>(docs)`, 런타임 설정 앞의 `type Shape = { options: … }`. 커밋 `test(P3)`.

### Task 4: 결함 2건 수정 (RED → GREEN)

- **ACTION**: 이 phase의 유일한 동작 변경이다. 타입 작업과 섞지 않으려고 타입 전에 끝낸다.
- **IMPLEMENT**:
  - **`scripts/lib/parse.ts`:** `parseFrontmatterYaml`의 동적 키 대입(`result[key]` 3곳, `nested[…]` 1곳)이 `__proto__` 키에서 프로토타입을 바꾼다. 일반 데이터 키로 저장한다(자기 프로퍼티로 정의). RED는 `parseFrontmatterYaml('__proto__:\n  meta: {secret: inherited}\nstatus: active')`의 프로토타입이 그대로이고 `meta`가 상속되지 않음을 단언한다.
  - **`scripts/lib/schemaValidator.ts`:** `matchesCondition`의 `req in data`를 같은 파일의 `hasOwnField`로 바꾼다. RED는 `Object.create({ kind: 'x' })`와 `{}`의 판정이 같음을 단언한다. `properties`의 `data[key]`도 같은 기준이어야 하는지 RED에서 확인한다.
- **GOTCHA**: `__proto__` 키가 있는 실제 문서는 없을 것으로 보여 `cache/*.json`은 그대로여야 한다. 달라지면 멈춘다.
- **VALIDATE**: RED 실패 확인 후 GREEN, mini 감사. 산출물 4종 비교. 커밋은 결함마다 `test(P3)` + `fix(P3)`.

### Task 5: 묶음 L1~F1 제품 코드

- **ACTION**: 아래 순서로 묶음마다 T, R 커밋을 만든다.
- **IMPLEMENT**:

| 묶음 | 파일                                                                                           | 함께 할 것                                                                                                                                                                   |
| ---- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1   | `docId` `draft` `newDocId` `cliEnv` `atomic` `feedSurvival` `sanitizeSchema` `schemaValidator` | `isDocId` 브랜드. `cliEnv`는 import 0개 유지. `atomic`의 `mode?: number \| undefined`. `isPlainObject` export                                                                |
| L2   | `parse` `wikilinkPlugin` `slugPlugin` `render` `headState` `ignore`                            | `Frontmatter`를 필드별 `typeof`와 기존 폴백으로 좁힌다. 동작이 달라지는 자리가 나오면 멈춰 보고한다. 정규식 캡처는 구조분해 기본값. `.use()` 체인에 mdast·hast 플러그인 타입 |
| L3   | `git`                                                                                          | `RunGit` 오버로드 `interface`. `git.test.ts:101`의 `execFileSync('git', args,` 호출을 단언으로 감싸지 않는다                                                                 |
| L4   | `feed` `gitWalk` `feedCursor`                                                                  | `FEED_SUBJECT_RE`에 타입 표기를 달지 않는다. `feedCursor.ts:157,206`의 `= {}` 기본값은 오버로드 시도 뒤 TS2722가 나면 멈춰 보고한다                                          |
| L5   | `payloads` `artifact` `derive` `parseVault` `generator` `summaryEndpoint`                      | 아래 앵커 표. `payloads.ts:44`                                                                                                                                               |
| F1   | `wiki` `checkDocIds` `feeds` `summary`                                                         | `summary.ts:93`은 `await main()`. 진입 가드 문자열은 유지. `wiki.ts`의 마지막 `return {`에 `as`·`satisfies`를 쓰지 않는다                                                    |

- L5 소스 앵커: `summary.generator.test.ts:342`의 `}) {` 토큰은 실제 매개변수 구조를 보도록 고친다. `SCHEMA_VERSION`에 타입 표기를 달지 않는다. `readArtifact`를 제네릭으로 만들지 않는다. `artifact.test.ts:79,124`가 세는 `'cache'` 리터럴을 타입에 쓰지 않는다.
- **GOTCHA**: `payloads.ts:44`의 `Object.create(null) as Record<string, BodyDoc>`는 단언 규칙에 걸린다. `__proto__` 방어라 동작은 유지해야 한다. 대안을 먼저 찾고, 없으면 억제하지 말고 멈춰 사용자에게 보고한다. `parseVault.ts:23`의 `= {}`도 `feedCursor`와 같다. 타입을 맞추려고 넣은 런타임 코드는 분기 coverage를 깎는다.
- **VALIDATE**: 묶음별 합격 기준. 묶음마다 mini 감사.

### Task 6: 묶음 U1, U2 test-utils

- **ACTION**: 도우미 타입을 정한다.
- **IMPLEMENT**: `WriteDocOptions`, `FeedCommitSpec`(`fix` 포함), `Builder<T, Extras>`, `CliRunOptions`, `CliObservation`, `GeneratorChildSpec`, `ProbeContext`를 각 도우미가 소유하고 export한다. `RunGit`·`GitFailure`는 `git.ts`에서 가져온다. `Error`에 `status`·`stderr`·`code`를 붙이는 곳은 `Error & Partial<GitFailure>`로 쓴다(억제가 아니다). 공용 `types.ts`를 만들지 않는다.
- **GOTCHA**: `tmpGitVault` 시그니처가 틀리면 66파일이 영향받는다. 정하기 전에 T 묶음의 호출 형태를 표본으로 본다. `id`를 브랜드로 묶지 않는다. U1이 있어야 TS2353 423건이 풀린다.
- **VALIDATE**: 묶음별 합격 기준. test-utils는 억제 0건이다.

### Task 7: 묶음 T1~T7 테스트

- **ACTION**: T1을 표본으로 패턴을 정한 뒤 나머지를 간다.
- **IMPLEMENT**:

| 묶음 | 범위                                                        | 파일 |
| ---- | ----------------------------------------------------------- | ---: |
| T1   | lib 테스트: 잎·파싱·스키마·아티팩트                         |   25 |
| T2   | lib 테스트: git·피드                                        |   16 |
| T3   | lib 테스트: 파생·볼트                                       |    7 |
| T4   | scripts 테스트: `build.*`                                   |   16 |
| T5   | scripts 테스트: summary·serving·generator·runtimeSeparation |   16 |
| T6   | scripts 테스트: feeds·cursor                                |    8 |
| T7   | scripts 테스트 나머지 + `scripts/test-utils/__tests__`      |   16 |

- hook 슬롯은 `let ctx: Ctx`로 쓴다. 초기값이 `undefined`로 바뀌므로 `if (ctx)`를 쓰는 곳만 확인한다.
- 혼합 불량 입력 표는 `[label: string, input: unknown][]`, 유효 객체 변형은 `RawFixture = Record<string, unknown>`이다.
- 틀린 입력은 `unknown` 표가 먼저고, ADVERSARIAL_INPUT 래퍼가 그다음이다. 행마다 표시하지 않는다. 필수 인자에 `undefined`를 넣는 단일 호출처럼 정적으로 금지된 호출 하나는 그 줄에 `@ts-expect-error <사유>`를 쓴다.
  - `expect(value).toBeDefined()`는 타입을 좁히지 않는다. 좁히려고 새 단언을 넣으면 실행 코드가 바뀌므로 의도적으로만 한다.
- 낡은 옵션을 지운다. `inspectVault({ out })` 28건, `build.ignoreFeeds.test.ts:61`의 `generatePayloads` 1건. `reportDir`로 바꾸지 않는다(파일 쓰기가 생긴다). `documentIntegrity.exclusion.test.ts:65`의 `maxExcluded`는 무시됨을 시험하는 입력이므로 변수로 빼서 유지한다.
- **GOTCHA**: `legacySweep.test.ts:93,124`, `feeds.envLeak.test.ts:253`이 `it(` 텍스트를 세므로 테스트에 `it<T>`와 콜백 반환 타입을 쓰지 않는다. T7은 린트 1,118건으로 가장 크다. `readme.*`와 `legacySweep`을 나눌 수 있다. 단언 금지로 T 묶음이 추정보다 커질 수 있다. T1 뒤에 건수·시간을 재서 사용자에게 보고한다.
- **VALIDATE**: 묶음별 합격 기준. T1 끝에 단언 대체표를 고치고 다음 위임 프롬프트에 반영한다.

### Task 8: 묶음 H1, H2 harness, R 설정

- **ACTION**: harness 코드와 vitest 설정에 타입을 붙인다.
- **IMPLEMENT**: H1은 `harness/test-utils` 5개와 `harness/wiki-documents` 제품 5개, H2는 harness 테스트 36개, R은 `vitest.config.ts`·`vitest.harness.config.ts`(오류 2건, 순서 무관)다. `harness/test-utils` 사본은 `scripts` 쪽 타입을 복사한다.
- **GOTCHA**: `grandfathering`의 `getCommitDocStatuses` 정확 문자열은 구조로 찾도록 고친다. `documentGuidance.contract.test.ts`의 문자열 추출 때문에 ReasonCode 유니온은 값 배열에서 파생하고(`typeof REASON_CODES[number]`) `export function` 앞에 문자열을 늘리지 않는다. 라벨 중복(`:58,74`)은 실제 출력에 결속한다. `harness/common-*`은 건드리지 않는다.
- **VALIDATE**: 묶음별 합격 기준. `harness/wiki-documents` 제품은 coverage 대상을 본다.

### Task 9: 마무리 판정

- **ACTION**: phase 전체를 판정하고 문서를 맞춘다.
- **IMPLEMENT**:
  1. 전체 `tsc --noEmit` 0, 전체 린트 집계 0, strict 전용 설정 1회 대조(코어 4규칙 포함).
  2. H2 뒤 `no-unsafe-*`가 남았는지 본다. 남으면 멈추고 사용자에게 `no-unsafe-assignment` 완화를 제안한다.
  3. `cache/*.json` 4종의 가변 필드 제외 동일성을 `logs/baseline/p2/`와 대조한다.
  4. coverage 하한과 파일별 비교, 실행 시간. `.ts` 상태의 타입 인식 ESLint 전체 시간과 상위 규칙 단독 시간을 다시 재서 PRD에 남긴다(Phase 1 측정은 `.mjs` 상태였다).
  5. `explicit-module-boundary-types`, `no-import-type-side-effects`, harness→scripts `../../` 타입 import 건수를 재서 PRD에 남긴다.
  6. `exception-ledger.md` 표 16번을 고친다. 이전 서술은 `no-unsafe-*`가 `as unknown as`를 규율한다고 했으나 그 일은 이번에 켠 `no-unsafe-type-assertion`이 한다.
  7. 격리 표를 사용자에게 올리고 기록 위치(`docs/memory` 또는 이슈)를 함께 정한다. plan에만 남기지 않는다.
  8. `naming-rules.md` 6절의 미결 칸을 고친다. 단언 규칙은 테스트까지 켬, `ignoreVoid`는 기본값, 완화는 없음이거나 승인된 범위, `void` 표기 문장도 맞춘다.
- **VALIDATE**: 아래 Validation Commands.

### Task 10: REFACTOR, 감사, PRD 반영

- `sas-tdd-implement --refactor`를 이 phase의 변경 전체로 부른다. 스코프는 plan 커밋 이후 전부다.
- 감사 타입은 전체 코드가 바뀌므로 `--full`을 예상한다. `--regression unit-integration`을 붙인다.
- PRD 반영과 complete 전이는 `sas-prp-task` 12~15단계다. "단계(phase)마다 확인" 모드이므로 complete 뒤 사용자에게 진행을 묻는다.

---

## Testing Strategy

### Unit Tests

| Test                | Input                          | Expected Output               | Edge Case? |
| ------------------- | ------------------------------ | ----------------------------- | ---------- |
| 인자 오류 로드 관측 | `summary.ts --bogus`           | 종료 2, render·parseVault 0건 | 예         |
| 생성기 부재         | `feeds`·`wiki` 히트 실행       | `generator` 0건               | 아니오     |
| 원자 쓰기 결속      | `summary --out`                | `atomic` 1건 이상             | 아니오     |
| 스캐너 감도         | 중첩 템플릿 타입 뒤의 코드     | 코드가 남는다                 | 예         |
| `options` 추출      | 타입 블록 뒤의 실제 설정       | 실제 키                       | 예         |
| `FEED_REF_REASONS`  | 같은 문자열 유니온 뒤의 배열   | 실제 배열 값                  | 예         |
| `__proto__` 키      | 위 입력                        | 프로토타입 불변, 상속 없음    | 예         |
| 상속 프로퍼티 조건  | `Object.create({ kind: 'x' })` | `{}`와 같은 판정              | 예         |

### Edge Cases Checklist

- [x] 빈 입력, 빈 history
- [x] `''`·`0`·`false`에서 `||`와 `??`의 차이
- [x] 의존성 미주입 관측값 유지(`resolveCursorCommit` 표)
- [x] 비정상 머리말 값
- [x] `node`로 직접 뜨는 파일(`atomicStress`, `generatorRace`)의 타입 제거 실행

---

## Validation Commands

### Static Analysis

```bash
pnpm exec tsc --noEmit
pnpm exec eslint -f json -o "$SCRATCH/lint.json" $(git ls-files scripts harness/wiki-documents harness/test-utils vitest.config.ts vitest.harness.config.ts | grep '\.ts$')
```

EXPECT: 타입 오류 0, `@typescript-eslint/*` 0건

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

EXPECT: 전량 통과, 하한 86/76/92/89 유지. 테스트 수는 PRD 하한 scripts 1,093건, harness 279건 이상이다. `summary.importGraph` 삭제로 약 11건이 줄고 새 단언이 더해지므로 변화를 보고한다.

### 산출물 동일성

`pnpm run build`와 `pnpm run build-dev` 산출물을 `logs/baseline/p2/`와 가변 필드(`sourceCommit` 등)를 빼고 비교한다.

EXPECT: 4종 동일

### Database Validation

N/A

### Browser Validation

N/A

### Manual Validation

- [x] `node scripts/summary.ts --env dev`, `node scripts/feeds.ts --count 5`, `node scripts/wiki.ts --file <문서>`가 타입 표기 뒤에도 뜬다
- [x] 격리 표 보고

---

## Acceptance Criteria

- [x] `tsc --noEmit` 0
- [x] `strictTypeChecked`·`stylisticTypeChecked`·`no-unsafe-type-assertion` 위반 0(`.mjs` 껍데기 3개 제외)
- [x] 테스트 규칙 완화 없음, 또는 사용자가 승인한 범위만
- [x] 런타임 로드 검사가 정적 그래프의 계약을 잇고 변이 4건에서 실패함
- [x] 결함 2건과 사용자가 추가 승인한 격리 결함 7건 수정, 그 밖의 동작 변경 없음
- [x] 기존 테스트 전량 통과(삭제·교체분 제외), coverage 하한 유지
- [x] `cache/*.json` 4종 동일
- [x] `import type` 준수, enum·namespace·매개변수 프로퍼티 없음, 진입 가드 유지
- [x] 제품·test-utils 억제 0건

## Completion Checklist

- [x] 모든 T 커밋 판정기 동일
- [x] JSDoc 타입 표기 제거, 설명 유지
- [x] 묶음별 억제·단언 건수 기록
- [x] 새 주석에 작업 참조 없음
- [x] `exception-ledger.md` 표 16번 정정
- [x] 격리 표 사용자 보고

## Risks

| Risk                                                 | Likelihood | Impact | Mitigation                                                 |
| ---------------------------------------------------- | ---------- | ------ | ---------------------------------------------------------- |
| 단언 금지로 테스트 작업량이 크게 는다                | 높음       | 중     | T1 표본 뒤 건수·시간 보고, 대체표 확정                     |
| 소스 텍스트 검사가 조용히 공허해진다                 | 중         | 높음   | Task 1~3을 타입 전에 끝내고 감도 사례를 넣는다             |
| vitest 통과, Node 실패                               | 중         | 높음   | 누적 tsc 게이트, 자식 프로세스 테스트, 산출물 대조         |
| 전체 tsc 수치가 중간에 늘어난다                      | 높음       | 낮음   | 누적 집합 종료 코드로 판단                                 |
| `prefer-nullish-coalescing` 기계 적용                | 중         | 높음   | 자리별 판단, 이 규칙에 `--fix`와 제안 적용 금지            |
| 방어 코드 삭제                                       | 중         | 높음   | 호출자 확인, 타입을 넓힌다                                 |
| 위임자가 억제로 통과시킨다                           | 중         | 높음   | 호출자 건수 비교                                           |
| Codex 샌드박스 EPERM으로 테스트를 잘못 고친다        | 중         | 높음   | 프롬프트 금지, 호출자 재실행                               |
| `payloads.ts:44`, `= {}` 3곳이 규칙 안에서 안 풀린다 | 중         | 중     | 멈춰 사용자 보고, 억제하지 않는다                          |
| 런타임 코드 추가로 분기 coverage 하락                | 중         | 중     | 구조분해 기본값, 묶음마다 측정                             |
| 전역 훅이 커밋을 막는다                              | 높음       | 중     | Task 0 확인. 안 풀렸으면 사용자 `!` 커밋                   |
| `restrict-template-expressions`의 `String(n)` 작업량 | 중         | 낮음   | 프리셋 그대로 간다. R 커밋. 현재 606건 중 숫자 비중은 미상 |
| 스키마와 손으로 쓴 타입의 어긋남                     | 중         | 중     | 키 표 `satisfies`와 기존 값 테스트. 키 이름까지만 잡힌다   |
| 컨텍스트 소진                                        | 높음       | 낮음   | 묶음이 끝날 때마다 커밋이 남아 재개할 수 있다              |

## Notes

### 사용자 결정

| 항목              | 결정                                                                                                                                                                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 정적 의존 검사 | 파서와 테스트를 지우고 런타임 로드 검사로 합친다. 사용자가 의미와 린트 대체를 재검토하라고 지시했고, `no-restricted-paths`는 건너건너 의존을 못 잡고 동적 import를 위반으로 잡는 것을 실측했다. 잃는 것은 실패 메시지의 사슬 표시와 타입 간선 감시다 |
| D2 금지 토큰      | 원문 금지 유지                                                                                                                                                                                                                                       |
| D3 머리말         | 필드별 `typeof`와 기존 폴백                                                                                                                                                                                                                          |
| D4 판정 범위      | `.mjs` 껍데기 3개 제외, 완화 없이 시작                                                                                                                                                                                                               |
| D5 필수 값        | 구조분해 기본값                                                                                                                                                                                                                                      |
| D6 틀린 입력      | `unknown` 래퍼 안의 `@ts-expect-error`                                                                                                                                                                                                               |
| D7 blame          | 등록하지 않는다                                                                                                                                                                                                                                      |
| D8 타입 패키지    | `@types/hast`·`@types/mdast` 직접 선언                                                                                                                                                                                                               |
| D9 결함 2건       | 이번 phase 안에서 별도 커밋으로 수정한다. PRD의 "기능 변경 없음"에 대한 사용자 승인 예외다. `isEmptyHistory` 통일은 범위 밖                                                                                                                          |
| D10 단언 규칙     | `no-unsafe-type-assertion`을 테스트까지 전부 켠다                                                                                                                                                                                                    |

### 리서치 요약

`research.md` 전체가 근거다. 핵심만 적는다.

- **묶음:** 정적 import 순환 0건이고 어떤 묶음도 뒤 묶음을 import하지 않는다. 누적 파일 tsconfig의 종료 코드를 게이트로 쓸 수 있고, 18단계 전부 파일 필터 값과 건수가 같았다. 전체 건수의 단조 감소는 게이트가 아니다.
- **타입 모델:** 소유 모듈 동거, 새 의존 없음. `json-schema-to-typescript`는 판별 유니온을 뭉개고(실측), `json-schema-to-ts`는 스키마 복제가 필요하다. 스키마는 런타임 정본으로 두고 `isX`·`assertX` 경계로 잇는다.
- **소스 텍스트:** 타입 선언만으로 런타임 검사 대상이 사라지는 곳을 재현했다. `ciArtifacts`, `hooks.prePush`, `vitestProbe`, `atomicStress`는 지금 깨지지 않는다. 고정 줄 번호 단언과 `fn.toString()`은 없다.
- **타입 제거:** vitest는 `import { 타입 }`, `enum`, `.js` 지정까지 통과시키지만 Node는 실패하므로 tsc가 정적 방어선이다. `import { type X }`는 모듈을 실제 로드한다. 타입 표기는 coverage 수치를 바꾸지 않는다. 구조분해 기본값은 손실이 없고 `??`는 분기를 깎는다.
- **린트:** 저장소 설정의 JSON에서 `@typescript-eslint/`만 세면 두 프리셋 측정과 일치한다(7,711건, 차집합 0). 위반의 87%가 `no-unsafe-*`다. `test-utils`는 완화하지 않는다. `ignoreVoid` 기본값을 유지하고, `void`는 쓰지 않으며 `summary.ts:93`은 `await main()`이다. `prefer-nullish-coalescing` 제품 28곳은 값이 달라질 수 있어 자리별로 본다.
- **JSDoc:** TS7006 중 JSDoc에서 옮길 수 있는 것은 54/1,542건(3.5%)이고 타입 있는 태그는 133개뿐이다. `annotateWithTypeFromJSDoc`는 초안 도구로만 쓴다(`git.ts`에 틀린 표기가 있다). `inferFromUsage`는 44%에 `any`를 넣어 쓰지 않는다. ts-migrate는 탈락이다.
- **불일치:** 이전 51건을 재현했고 옵션 포함 66건은 결함 0, 전부 타입으로 푼다. 약 13곳은 R 커밋이다. 그 밖에 결함 2건, 낡은 테스트 옵션 29건이 있다.
- **테스트:** TS2353 463건 중 423건이 두 `tmpGitVault` 사본에서 나온다. 공통 타입으로 약 700~950건이 풀린다고 추정한다(표본 기반). 적대적 입력은 최소 284개이며 대부분 `unknown`·`RawFixture`로 풀린다. 공용 규칙상 테스트의 `@ts-expect-error`는 승인 대상이 아니다.
- **blame:** T·R 커밋으로 나누고 판정기로 T를 기계적으로 증명한다.
- **분배:** 테스트 140파일 중 111파일이 자식 프로세스를 써서 Codex 샌드박스 안에서 믿을 수 있는 것은 29파일이다. 작성은 맡기고 판정은 호출자가 한다. 묶음은 직렬이다. S는 메인 또는 소넷, L·U·H는 솔, T는 T1 표본 뒤 패턴을 정해 진행한다.
- **미확인:** 타입 적용 뒤 실제 건수, `= {}` 3곳의 타입 전용 해법, 샌드박스 안 ESLint, Node 24.15 하한 실행, 공용 `testFiles`가 `test-utils`를 포함하는지, 동적 import에 타입이 붙은 뒤 `no-floating-promises` 새 건수, 방어 코드 대상 입력의 호출자 전수 확인, 공용 규칙의 `import type` 실제 동작, Vite 8에서 `v8 ignore` 주석 보존 조건, Windows 호스트.

### 리서치와 달라진 것

사용자 결정으로 다음이 research.md 본문과 다르다. 16절에 같은 내용이 있다.

- 정적 그래프 재작성(S 묶음)은 삭제와 런타임 이관으로 바뀌었다. 타입 소유 위치의 FC1 제약도 사라진다.
- 테스트의 `JSON.parse(x) as T`, `typeof import` 표기, `expect.any(…) as T`는 쓰지 않는다.
- 결함 2건을 격리하지 않고 이 phase에서 고친다.
- `no-unsafe-type-assertion`은 측정이 아니라 성공 기준이다.

### 절차 메모

- 묶음의 T 커밋은 합격 기준 통과 뒤 바로 남기고, mini 감사는 묶음당 한 번 T·R을 합쳐 본다. `sas-prp-task`의 "감사 뒤 커밋"과 순서가 다르다. T와 R을 별도 커밋으로 남기려면 T 상태를 먼저 고정해야 해서다. 결함은 `fix(audit)`로 고친다.
- 단일 묶음의 RED는 대부분 없다. 동작을 보존하는 일이어서 기존 테스트와 합격 기준이 판정한다. RED가 있는 곳은 Task 1~4다.
- `harness` 보호는 이 PRD 동안 풀려 있다. `harness/common-hooks/config/protectedPaths.json`의 미커밋 변경은 커밋하지 않는다. 커밋은 경로를 명시해 stage한다.

### 구현 결과

| 항목       | 결과                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------- |
| 커밋       | `1382ea4` 뒤 55개. 묶음마다 T·R, 결함은 `fix(P3)`, 감사 수정은 `fix(audit)`, REFACTOR `2874263`                           |
| 타입       | `tsc --noEmit` 0건(시작 3,289건)                                                                                          |
| 린트       | `@typescript-eslint/*` 0건(시작 7,711건), strict 전용 대조 0건. 테스트 규칙 완화 없음                                     |
| 억제       | 제품·`test-utils` 0건. `@ts-expect-error`는 거부 시험 4건, `eslint-disable`은 기존 `derive.test.ts` 1건                   |
| 테스트     | scripts 1,329건(106파일), harness 280건(35파일)                                                                           |
| coverage   | 90.39 / 84.03 / 94.23 / 91.46, 하한 86 / 76 / 92 / 89 통과. 기준선은 89.67 / 83.85 / 94.39 / 90.77                        |
| 산출물     | `cache/*.json` 4종이 `logs/baseline/p2/`와 가변 필드 제외 동일                                                            |
| CLI        | `summary --env dev`, `feeds --count 5`, `wiki --file` 정상 종료                                                           |
| 린트 시간  | `.ts` 201파일 타입 인식 전체 30~34초. `import-x/namespace`가 약 41%, `no-floating-promises`가 약 6%                       |
| 타입 측정  | `explicit-module-boundary-types` 0건, `no-import-type-side-effects` 0건, harness→scripts `../../` 타입 import 29건        |
| 남은 린트  | unicorn 3,114건, vitest 126건, 코어 12건(`preserve-caught-error` 6건 등). Phase 4 몫                                      |
| phase 감사 | full 9차원과 추가 3항목. Critical·High 0건, Medium 1건과 Low 1건 해소, 재감사의 Medium 1건 해소, Low 2건은 Phase 4로 넘김 |

계획과 달라진 점:

- 사용자 결정으로 격리 결함 7건을 이 phase에서 고쳤다. 위 격리 표에 커밋을 적었다.
- 그 수정 범위에서 감사가 결함을 세 번 잡았다. `if: false`가 형제 키워드를 건너뛴 것(`92f626a`), 공통 검증기의 `const` 누락(`8633032`), `const`·`enum`의 참조 비교(`9cf3393`)다. 저장소 스키마는 해당 형태를 쓰지 않아 산출물은 달라지지 않았다.
- mini 감사는 시간을 줄이려고 뒤쪽 묶음을 둘씩 묶어 돌렸다(T2+T3, T4+T5, T6+T7, U1+U2, H1+H2+R).
- 측정은 코드가 확정된 REFACTOR 뒤로 옮겼다. 측정 값이 한 번으로 끝나서다.
- `Git 메모이저` 결함(`91d41cc`)은 REFACTOR 중 찾은 가벼운 수정이라 별도 커밋으로 처리했다.
- 파일별 coverage는 24항목이 0.5포인트 넘게 내려갔다. 표본 5파일에서 원인은 이번에 더한 방어 분기였다(`isErrnoError`가 아니면 다시 던지기, `isIgnoreEntries` 검증 등). 전체 값과 하한은 지켰다.
- 뮤테이션은 사용자 지시로 PR 직전까지 돌리지 않는다.

### 다음 phase로 넘기는 것

- Phase 4: 감사 Low 2건. `documentInvariants.grandfathering`의 전환 검증(GF0·GF1)과 전용 변종 로더 정리, `parseVault.generatedAt`의 인자 개수 검사를 `no-restricted-syntax`로 이관.
- Phase 4: 타입 경계로 더한 방어 분기 중 실제로 닿는 자리의 테스트 보강(`ignore.ts`의 `isIgnoreEntries` 등).
- Phase 4: 나머지 오류 가드 통합 여부. 판정 기준이 달라 이번에는 Git 계열만 합쳤다.
- 공용 하네스의 제약은 sas-devc 이슈 #13~#16으로 등록했다.
