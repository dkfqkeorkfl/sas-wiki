# P3 strict-types 리서치

이 문서는 Phase 3 계획을 쓰기 위한 입력이다. 코드는 바꾸지 않았다. 실측은 모두 저장소 밖 스크래치패드의 사본에서 했다.

표기: **[사실]** 실측 또는 원문으로 확인한 것, **[추론]** 사실에서 끌어낸 것, **[의견]** 판단이 갈리는 권장이다. 측정 환경은 Node 24.22.1(amaro 1.1.11), TypeScript 6.0.3, typescript-eslint 8.72.0, ESLint 10.13.0, vitest 4.1.10, vite 8.1.4, @vitest/coverage-v8 4.1.10이다. 기준 커밋은 `6a4e430`이다.

## 0. 요약

| 질문           | 결론                                                                                                                                                                                                                                                      |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1 묶음        | 안전장치 S + 제품 6 + test-utils 2 + 테스트 7 + harness 2 + 루트 1, 모두 19묶음이다. 정적 import 순환은 0건이고, 모든 묶음의 누적 집합이 import 기준으로 닫혀 있다. 그래서 누적 파일만 넣은 tsconfig 로 `tsc` 종료 코드를 게이트로 쓸 수 있다.            |
| Q2 타입 모델   | 소유 모듈 동거, 새 의존 없음. JSON 스키마는 런타임 정본으로 두고 타입은 손으로 쓴다. 생성기는 판별 유니온을 `{ [k: string]: unknown }` 로 뭉갠다(실측).                                                                                                   |
| Q3 소스 텍스트 | 타입 선언만으로 런타임 검사 대상이 사라지는 곳이 실재한다(재현). 정적 그래프·주석 스캐너 세 벌·`options` 추출기·문자열 추출기·grandfathering 을 S 묶음에서 먼저 고친다. `ciArtifacts`·`hooks.prePush`·`vitestProbe`·`atomicStress` 는 지금 깨지지 않는다. |
| Q4 타입 제거   | 진짜 위험은 vitest 와 Node 의 차이다. vitest 는 `import { 타입 }`, `enum`, `.js` 확장자까지 통과시킨다. tsc 가 정적 방어선이고 자식 프로세스 테스트가 실행 방어선이다. 타입 표기만으로는 coverage 수치가 바뀌지 않는다.                                   |
| Q5 린트 측정   | 저장소 설정 그대로 돌려 JSON 의 `@typescript-eslint/` 규칙만 세면 strict 두 프리셋 측정과 정확히 일치한다(7,711건 전건 일치). 현재 `no-unsafe-*` 는 제품·테스트 모두 미타입 값에서 온다. 테스트 완화는 처음부터 넣지 않고 끝에서 남은 수로 판단한다.      |
| Q6 JSDoc       | TS7006 1,542건 중 JSDoc 에서 옮길 수 있는 것은 54건(3.5%)뿐이다. 자동화 값어치는 작다. TS 언어 서비스 codefix 를 초안 도구로만 쓴다.                                                                                                                      |
| Q7 불일치      | 이전 51건을 재현했고 옵션 포함 66건은 결함 0, 전부 타입으로 푼다. 그 밖에 제품 결함 2건과 낡은 테스트 옵션 29건을 찾았다. 결함은 고치지 않고 격리 표로 보고한다.                                                                                          |
| Q8 테스트 타입 | TS2353 463건 중 423건이 `writeDoc`·`feedCommit` 두 함수의 두 사본에서 나온다. 공통 타입으로 약 700~950건이 직접 풀린다(추정). 적대적 입력은 `unknown` 표가 먼저고, 억제는 테스트의 `@ts-expect-error` 만 쓴다.                                            |
| Q9 blame       | 기본은 등록 0건이다. 타입 제거 동일성 판정기로 "런타임 무변경" 커밋을 기계적으로 증명할 수 있으나, 손으로 쓴 타입 커밋은 기존 기준("이름·경로만 바꾼 기계적 커밋")에 맞지 않는다.                                                                         |
| Q10 분배       | 테스트 140개 중 111개가 자식 프로세스를 쓰므로 Codex 샌드박스 안 자체 검증은 믿을 수 없다. 작성은 맡겨도 판정은 호출자가 컨테이너에서 다시 돌린다.                                                                                                        |

---

## 1. Q1 묶음 설계

### 결론

19묶음을 아래 순서로 간다. 묶음 안에서 커밋을 최대 두 개로 나눈다(9절의 T 커밋과 R 커밋).

### 근거

**[사실]** TS 파서로 정적 import·재export·동적 `import()`·`new URL(…, import.meta.url)` 을 뽑아 그래프를 만들었다. 대상은 tsconfig 의 200파일이다.

- 정적 import 강결합 요소(SCC 크기 2 이상)는 0개다. 순환이 없다.
- 제품 코드가 `test-utils` 를 import 하는 곳은 0건이다.
- `harness` 쪽은 `scripts/lib` 를 일방향으로 쓴다. 역방향은 없다.
- 팬인이 큰 파일: `scripts/test-utils/tmpGitVault.ts` 66파일, `scripts/lib/git.ts` 30, `harness/test-utils/tmpGitVault.ts` 21, `harness/wiki-documents/documentIntegrity.ts` 20, `scripts/lib/schemaValidator.ts` 19.
- 동적 간선은 제품에 둘이다. `scripts/feeds.ts:205` → `generator.ts`, `scripts/lib/generator.ts:54,116` → `parseVault.ts`. 리터럴 `import()` 라 타입이 그대로 흐른다.

### 묶음표

건수는 기준 커밋의 측정값이다. tsc 합 3,289건, `@typescript-eslint/*` 합 7,711건과 일치한다. 린트 대상에서 빠지는 `eslint.config.ts`·`eslint.untyped.config.ts` 는 tsc 0건이다.

| 순서 | 묶음                                                                                                                                                                  | 파일 | tsc |  린트 |    줄 | 선행 조건                   |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---: | --: | ----: | ----: | --------------------------- |
| S    | 소스 텍스트 안전장치                                                                                                                                                  |  3절 |   0 |     0 |       | 없음. 타입 표기 전에 끝낸다 |
| L1   | 잎 모듈·검증기: `docId` `draft` `newDocId` `cliEnv` `atomic` `feedSurvival` `sanitizeSchema` `schemaValidator`                                                        |    8 |  52 |   172 |   540 | S                           |
| L2   | 파싱·렌더: `parse` `wikilinkPlugin` `slugPlugin` `render` `headState` `ignore`                                                                                        |    6 |  80 |   330 |   616 | L1, D3                      |
| L3   | `git`                                                                                                                                                                 |    1 |  92 |   345 |   742 | L2                          |
| L4   | 피드: `feed` `gitWalk` `feedCursor`                                                                                                                                   |    3 |  85 |   317 |   776 | L3                          |
| L5   | 페이로드·생성기: `payloads` `artifact` `derive` `parseVault` `generator` `summaryEndpoint`                                                                            |    6 |  90 |   315 |   812 | L4                          |
| F1   | CLI: `wiki` `checkDocIds` `feeds` `summary`                                                                                                                           |    4 |  45 |   109 |   685 | L5                          |
| U1   | test-utils 저장소 도우미: `tmpGitVault` `gitCountShim` `cursorVault` `driftedVault` `pollutedVault` `survivalVault` `payloadBuilders` `vaultFacts` `seedExampleVault` |    9 | 214 |   298 | 2,109 | F1                          |
| U2   | test-utils 나머지 11개                                                                                                                                                |   11 | 108 |   323 | 1,642 | U1                          |
| T1   | lib 테스트: 잎·파싱·스키마·아티팩트                                                                                                                                   |   25 | 160 |   350 | 3,576 | U2                          |
| T2   | lib 테스트: git·피드                                                                                                                                                  |   16 | 342 |   635 | 3,694 | T1                          |
| T3   | lib 테스트: 파생·볼트                                                                                                                                                 |    7 |  83 |   192 | 1,151 | T2                          |
| T4   | scripts 테스트: `build.*`                                                                                                                                             |   16 | 415 |   736 | 2,850 | T3                          |
| T5   | scripts 테스트: summary·serving·generator·runtimeSeparation                                                                                                           |   16 | 292 |   544 | 3,239 | T4                          |
| T6   | scripts 테스트: feeds·cursor                                                                                                                                          |    8 | 167 |   526 | 2,379 | T5                          |
| T7   | scripts 테스트 나머지 + `scripts/test-utils/__tests__`                                                                                                                |   16 | 374 | 1,118 | 5,258 | T6                          |
| H1   | harness test-utils 5 + 제품 5                                                                                                                                         |   10 | 253 |   632 | 2,102 | T7                          |
| H2   | harness 테스트                                                                                                                                                        |   36 | 435 |   769 | 4,252 | H1                          |
| R    | `vitest.config.ts` `vitest.harness.config.ts`                                                                                                                         |    2 |   2 |     0 |    59 | 없음. 순서 무관             |

- 순서는 지정된 제품 lib → 기능 → 테스트·test-utils → harness 를 따른다. 스크립트로 검증했다. 어떤 묶음도 뒤 묶음의 파일을 import 하지 않는다.
- T7 은 린트 1,118건으로 가장 크다. `readme.*`(506건)·`legacySweep`(204건)을 따로 빼면 나머지가 400건대가 된다. 나눌지는 실행 때 정한다 **[의견]**.
- 묶음의 건수는 줄어들기만 하지 않는다. 아래 "중간 상태" 참고.

### 중간 상태의 측정

**[사실]** 스크래치에서 누적 파일만 `files` 에 넣은 tsconfig 로 18단계를 돌렸다. 모든 단계에서 그 tsc 결과가 전체 tsc 를 파일로 거른 결과와 건수가 같았고, 집합 밖 파일의 오류는 0건이었다. 소요는 1~5초다. 전체 tsc 는 6초다.

```json
{
  "extends": "/workspace/tsconfig.json",
  "files": ["/workspace/scripts/lib/docId.ts"],
  "include": [],
  "exclude": [],
  "compilerOptions": { "typeRoots": ["/workspace/node_modules/@types"] }
}
```

- 이 파일은 저장소에 넣지 않고 스크래치에서 쓴다. 저장소 밖에 두면 `typeRoots` 가 필요하다(없으면 TS2688).
- 게이트는 **누적 집합 S_n 의 `tsc -p` 종료 코드 0** 이다. 건수 필터보다 강하다. import 로 닫혀 있으므로 집합 밖 파일이 끼어들면 그 자체가 순서 위반 신호다.
- 전체 오류 수의 단조 감소는 게이트로 쓰지 않는다. **[사실]** JSDoc 타입을 옮긴 스크래치 실험에서 전체는 3,289 → 3,221 로 줄었지만 TS2339 는 258 → 326, TS2322 는 92 → 114 로 늘었다. `any` 가 실제 타입이 되면 아직 안 고친 상위 파일에서 숨어 있던 오류가 드러난다. 전체 건수는 기록만 한다.

### 묶음별 합격 기준

1. 누적 집합 `tsc -p` 종료 코드 0.
2. 누적 집합의 린트에서 `@typescript-eslint/*` 0건(5절 방법).
3. `pnpm run test`·`pnpm run test:harness` 전량 통과. 기준 커밋 소요는 약 95초 + 6초라 매 커밋 돌려도 부담이 작다.
4. `prettier --check` 를 변경 파일에 실행.
5. 제품 묶음(L1~F1, H1)은 `pnpm run test:coverage` 로 하한 유지를 본다.
6. T 커밋은 타입 제거 동일성 판정기 통과(9절).
7. phase 끝에 전체 tsc 0, 전체 린트 0, `cache/*.json` 4종의 가변 필드 제외 동일성을 P2 기준 파일 `logs/baseline/p2/` 와 대조한다.

### 대안과 탈락 사유

| 대안                                           | 탈락 사유                                                    |
| ---------------------------------------------- | ------------------------------------------------------------ |
| 전체 tsc 를 파일명으로 거르기만 한다           | 건수는 같지만 순서 위반을 못 잡는다. 보조로만 쓴다           |
| `tsc --noCheck` 나 프로젝트 참조로 층을 나눈다 | 빌드가 없는 저장소에 설정이 는다. 사용자 결정 범위 밖이다    |
| 테스트를 제품 묶음과 같은 커밋에 넣는다        | 지정 순서와 다르고 한 커밋의 규모가 수백 건으로 커진다       |
| 파일 하나씩 커밋한다                           | 200커밋이 된다. 타입 공유 때문에 파일 단위로는 닫히지 않는다 |

### 위험

- L2 가 `Frontmatter` 타입을 정해야 뒤가 풀린다. 12절 D3 이 먼저 정해져야 한다.
- `scripts/test-utils/tmpGitVault.ts` 시그니처가 틀리면 66개 파일이 영향받는다. U1 에서 시그니처를 정하기 전에 T 묶음의 호출 형태를 표본으로 확인한다.

---

## 2. Q2 타입 모델

### 결론

- **위치**: 데이터를 소유하는 구현 모듈에 함께 둔다. 소유 모듈은 의존 방향의 가장 아래쪽이다. `*.types.ts`, `types/` 폴더, 자기 코드 `*.d.ts` 는 만들지 않는다.
- **스키마와의 관계**: `scripts/schema/*.json` 은 런타임 정본으로 유지한다. 타입은 손으로 쓰고, 둘의 어긋남은 키 표와 기존 값 수준 테스트로 막는다.
- **검증과 타입의 연결**: 기존 `validateItem` 을 재사용해 `isX`·`assertX` 경계 함수를 둔다. 그 뒤로는 도메인 타입만 흐른다.
- **새 의존**: 런타임·타입 생성 의존은 넣지 않는다. `@types/hast`·`@types/mdast` 의 직접 선언만 사용자 결정으로 올린다(D8).

### 소유 위치

**[사실]** `scripts/test-utils/staticImportGraph.ts:91-92` 의 정규식은 `import type { A } from './x.ts'` 도 간선으로 센다. 그래서 `payloads.ts` 가 `derive.ts` 에서 타입을 가져오면 런타임 의존이 없어도 FC1(`scripts/__tests__/summary.importGraph.test.ts:122-132`)이 실패한다. 폐쇄 금지 대상은 summary 쪽 `parseVault`·`render`, feeds 쪽 `parseVault`·`render`·`derive`·`generator` 다. 이것이 소유 규칙을 정한다.

| 소유 모듈                        | 타입                                                                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `scripts/lib/cliEnv.ts`          | `Env` (이 모듈은 import 0개를 유지)                                                                                           |
| `scripts/lib/payloads.ts`        | `SummaryPayload` `SummaryDoc` `ActiveDoc` `DisableStub` `TreeNode` `BodyPayload` `BodyDoc` `FeedsPayload` `FeedItem` `DocRef` |
| `scripts/lib/git.ts`             | `RunGit`, 커밋·문서 상태·히스토리 레코드                                                                                      |
| `scripts/lib/parse.ts`           | `ParsedMarkdown` `Frontmatter`                                                                                                |
| `scripts/lib/headState.ts`       | `HeadDocState`                                                                                                                |
| `scripts/lib/feedCursor.ts`      | 커서 페이지·옵션                                                                                                              |
| `scripts/lib/ignore.ts`          | `IgnoreEntry`                                                                                                                 |
| `scripts/lib/schemaValidator.ts` | `JsonSchema`, `isPlainObject` export                                                                                          |

둘 이상이 쓰는데 어디에 두어도 금지 간선이 생기면 그때만 `<도메인>Types.ts` 타입 전용 파일을 허용한다. `x.types.ts` 는 공용 `filename-role-suffix` 위반이고, PascalCase 는 `filename-export-match` 위반이다. 타입 전용 파일은 coverage 에 0/0 으로 잡혀 하한에 영향이 없다(실측).

### 스키마와의 중복

**[사실]** 세 가지를 실측했다.

1. `json-schema-to-typescript` 16.0.0 을 스키마 6종에 돌렸다. `summary.schema.json` 의 `if/then` 판별 유니온은 `export type SummaryDoc = { [k: string]: unknown }` 로, `wiki-doc` 도 인덱스 시그니처로 뭉개졌다. 핵심 타입을 잃는다. 생성물을 쓰려면 이 저장소의 `discriminator`·`if/then` 표현을 바꿔야 한다.
2. JSON import 는 리터럴을 넓힌다. `import d from './d.json' with { type: 'json' }` 뒤 `const a: 1 = d.a` 는 TS2322 다. `json-schema-to-ts` 는 `as const` 스키마 객체가 있어야 하므로, `.json` 정본을 쓰려면 스키마를 TS 로 복제해야 한다.
3. `json-schema-to-ts` 마지막 npm 릴리스는 3.1.1(2024-08-29)이다. TS 6 컴파일은 통과했으나 공식 호환 선언은 찾지 못했다.

### 연결 방식

- `const data: unknown = JSON.parse(text)` 뒤 경계 함수로 좁힌다. any 를 unknown 으로 받는 대입은 린트 통과다(실측).
- 키 표는 타입에 묶는다. `const ACTIVE_DOC_KEYS = [...] as const satisfies readonly (keyof ActiveDoc)[]` 형태다. `as const`·`satisfies` 는 Node 에서 그대로 제거된다(실측). 다만 임의 문자열을 판정하는 표는 `.includes` 가 TS2345 가 되므로 `readonly string[]`·`ReadonlySet<string>` 으로 둔다.
- 타입 술어는 거짓일 때 "T 가 아님"이 참일 때만 쓴다. 정규식 판정을 `value is string` 으로 쓰면 거짓 분기가 `never` 가 된다(실측 TS2339). `isCursorFormat` 은 `boolean`, `isDocId` 는 브랜드 `value is DocId` 를 권한다(7절).

### `unknown` 경계 목록

| 경계                     | 위치                                                                                        | 표준                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `JSON.parse` (제품 3곳)  | `scripts/lib/artifact.ts:114` `scripts/lib/ignore.ts:63` `scripts/lib/schemaValidator.ts:4` | `unknown` 으로 받아 스키마 검증 또는 `isPlainObject` |
| 스키마 파일              | `loadSchema`                                                                                | `JsonSchema` 로 좁히는 경계 하나                     |
| 프론트매터               | `parseFrontmatterYaml` 결과                                                                 | D3                                                   |
| catch 변수 (제품 24곳)   | `ignore.ts:65` `artifact.ts:109` `headState.ts:24` `parseVault.ts:123` `git.ts:597,705`     | `instanceof Error` 또는 `isErrnoError` 류 가드       |
| `.catch` 콜백            | `feeds.ts:269` `wiki.ts:56` `checkDocIds.ts:250`                                            | `(error: unknown) =>`                                |
| `process.env` (제품 2곳) | `parseVault.ts:71` `checkDocIds.ts:214`                                                     | `string \| undefined` 를 받아 `parseX`               |
| `process.argv`           | CLI 4개                                                                                     | 인자 파서 경계. `noUncheckedIndexedAccess` 대응      |
| 자식 프로세스 출력       | `git.ts:124,224-233,267-268`                                                                | `encoding` 이 있으면 `string`. `parseX` 로 레코드화  |
| 정규식 그룹·토큰         | `parse.ts:218-221` `wikilinkPlugin.ts:26-27`                                                | `const [, a = ''] = match` 또는 분기. `!` 금지       |
| unified 트리             | `wikilinkPlugin.ts` `slugPlugin.ts`                                                         | 라이브러리 `Root`·`Element` 타입 (D8)                |

### 대안과 탈락 사유

| 대안                        | 탈락 사유                                                                                                                        |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 공용 `types.ts` 하나        | 금지 간선을 만들기 쉽고 모듈이 한 파일에 묶인다. 공용 규칙 취지와도 어긋난다                                                     |
| `x.types.ts`                | `filename-role-suffix` 위반                                                                                                      |
| `json-schema-to-ts`         | 스키마 복제가 필요하다. 런타임 의존 `@babel/runtime`·`ts-algebra` 가 딸려 온다(타입 전용 import 면 실행은 안 되지만 설치는 된다) |
| `json-schema-to-typescript` | 판별 유니온을 잃는다(실측). 생성물 신선도 가드가 또 필요하다                                                                     |
| ajv `JSONSchemaType`        | 단방향이고 공식 문서가 유니온 지원 한계를 밝힌다. 자체 검증기를 대체하면 범위가 커진다                                           |
| zod·valibot·typebox         | 스키마 정본을 옮기는 일이다. 동작·의존이 바뀐다. zod 의 `fromJSONSchema` 는 experimental 이다                                    |

### 위험

- 손으로 쓴 타입과 스키마가 어긋나도 tsc 는 모른다. **[추론]** 값 수준 테스트가 있지만 타입 쪽 드리프트는 못 잡는다. 키 표 `satisfies` 가 잡는 범위는 키 이름까지다.

---

## 3. Q3 소스 텍스트에 기대는 테스트

### 결론

- **타입 표기만 넣어도 런타임 검사 대상이 사라지는데 테스트는 통과하는 곳이 있다.** S 묶음에서 타입 표기 전에 고친다.
- 고정 줄 번호 단언, `fn.toString()`, 소스 해시·크기 단언, `@param`·`@typedef` 태그 추출은 찾지 못했다. 위험은 "몇 번째 줄인가"가 아니라 **줄의 정확한 모양과 블록 경계**에 있다.
- 복사·자식 프로세스 쪽은 예상보다 안전하다. `.ts` 를 `.mjs` 로 복사하는 곳은 grandfathering 하나뿐이다. `ciArtifacts`·`hooks.prePush`·`vitestProbe`·`atomicStress` 는 지금 깨지지 않는다.

조사 범위는 `scripts`, `harness/test-utils`, `harness/wiki-documents`, `.husky`, `.github/workflows`, `package.json` 이다. `readFileSync|readFile|copyFile|cpSync|spawn|execFile|--input-type|--eval|toString|import\.meta|\.mjs` 를 169파일 1,164줄에서 호출별로 분류했다. 파일:줄은 Codex(솔) 조사 결과이고, 대표 다섯 곳(`feedsOptionKeys`, `readme.contract` 의 `.slice(0, 4)`, `summary.generator` 의 `}) {`, grandfathering 의 `.mjs`, `stripCStyleComments`)은 코드로 대조했다.

### 재현된 조용한 누락

**[사실]** 파일을 만들지 않는 메모리 안 프로브로 재현했다.

| 입력                                                         | 결과                                                                                                 |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| ``type Path = `a${`b/*c`}d` `` 뒤의 코드                     | `stripCStyleComments` 가 뒤의 실제 코드까지 주석으로 지운다. 개행은 남아 줄 수 하한이 통과할 수 있다 |
| 같은 타입 선언 뒤의 `import { value } from './forbidden.ts'` | `staticRelativeImports` 가 0건을 돌려준다. Node 타입 제거 결과에는 import 가 남는다                  |
| 런타임 설정 앞의 `type Shape = { options: … }`               | `feedsOptionKeys` 가 타입의 키만 읽고 실제 설정의 `from` 을 놓친다                                   |
| `FEED_REF_REASONS` 앞의 같은 문자열 유니온                   | 런타임 배열이 `['deleted']` 뿐이어도 추출 결과가 정상 4종이다                                        |
| `deriveGeneratedAt<Doc>(docs)`                               | 호출 정규식이 0건이다. 매개변수 타입 `Map<string, Doc>` 의 쉼표는 인자 둘로 센다                     |

중첩 템플릿 리터럴 타입은 이 저장소에서 쓸 일이 드물다 **[추론]**. 하지만 뒤 세 건은 평범한 타입 선언으로 일어난다.

### S 묶음: 타입 표기 전에 고칠 것

| 파일:줄                                                                                                  | 입력                                   | 깨지는 방식                                                              | 처리안                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/test-utils/staticImportGraph.ts:38,91,129`                                                      | 진입점의 상대 import 폐쇄              | 공허·오탐. 타입 문자열 안 import 모양도 코드로 본다                      | 자체 주석 제거 대신 TS 구문으로 import·재export 추출. 타입 선언 뒤 실제 의존을 잡는 감도 사례 추가. `import { type X }` 는 간선으로 유지 |
| `scripts/test-utils/trackedScan.ts:80,127,294`                                                           | `scanTracked` 호출자 파일, 특히 Tier T | 공허·오탐. `as Box<number> / …` 뒤 정규식 따옴표로도 틀어진다            | TS 파일은 TS 토큰으로 주석을 벗긴다. Tier T 는 비TS 텍스트가 섞이므로 확장자로 나눈다                                                    |
| `scripts/__tests__/feeds.envLeak.test.ts:88,263`                                                         | 고정 테스트 8개                        | 지역 `codeOnly` 의 같은 결함                                             | 공용 스캐너로 합친다                                                                                                                     |
| `scripts/__tests__/feeds.artifactConsumer.test.ts:120,223`                                               | `feeds.ts`, `lib/feedCursor.ts`        | 지역 `stripComments` 의 같은 결함. `(items.slice as SliceFn)(0, …)` 누락 | 공용 스캐너. 런타임 호출에 결속                                                                                                          |
| `scripts/__tests__/cursor.cli.contract.test.ts:362`, `scripts/__tests__/readme.payloadShape.test.ts:726` | `feeds.ts`                             | 공허·오탐·실패. 첫 `options:` 블록을 값으로 오인                         | 실제 `parseArgs` 호출 인자에서 키를 뽑는다. 타입 블록을 앞에 둔 반례 추가                                                                |
| `scripts/__tests__/readme.contract.test.ts:68`                                                           | `lib/feedSurvival.ts`                  | 공허. 앞 4개 문자열만 쓴다                                               | `FEED_REF_REASONS` 값 선언 초기화식으로 한정                                                                                             |
| `scripts/lib/__tests__/parseVault.generatedAt.test.ts:91`                                                | `lib/parseVault.ts`                    | 실패·부분 누락                                                           | 선언과 호출을 구분하고 인자 노드 수를 본다                                                                                               |
| `harness/wiki-documents/__tests__/documentInvariants.grandfathering.test.ts:64,89`                       | `documentInvariants.ts` 전체           | 큰 소리로 실패. 원문이 `with-line.mjs` 로 저장돼 `:` 하나로 SyntaxError  | 합성 사본 이름을 `.ts` 로. 변이 전후 같은 로딩 경계. 상대 의존 재작성(`rebase`)도 확인                                                   |

- 공용 도우미는 `typescript` 를 직접 쓴다. 이미 devDependency 이고 새 의존이 아니다.
- 스캐너가 세 벌이다(`trackedScan`, `feeds.envLeak`, `feeds.artifactConsumer`). 이 묶음에서 하나로 모은다. 공용만 고치면 지역 사본이 사각지대로 남는다.

### 해당 소스 타입화와 같은 커밋에서 고칠 것

| 파일:줄                                                                                              | 입력                                       | 깨지는 조건                                                                                                      | 처리안                                                                                                          | 고치는 묶음 |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------- |
| `harness/wiki-documents/__tests__/documentInvariants.grandfathering.test.ts:20,67,81`                | `documentInvariants.ts`                    | `const statuses = getCommitDocStatuses(` 정확 문자열. `statuses: Status[]` 로 소실                               | 변이 대상을 구조로 찾고 정확히 한 곳 변이 검증                                                                  | H1          |
| 같은 파일 `:162`                                                                                     | `checkCommitConventions` 앞 주석           | 함수 앞 JSDoc 삭제, 사이 타입 선언 삽입. **이 주석은 정책 근거라 지우면 안 된다**                                | 타입 표기만 지우고 주석 위치 유지                                                                               | H1          |
| `scripts/__tests__/summary.generator.test.ts:342`                                                    | `lib/generator.ts`                         | `}) {` 종료 토큰. `}: Input): Promise<…> {` 면 소실(실측)                                                        | 실제 매개변수 구조를 본다                                                                                       | L5          |
| `scripts/__tests__/readme.contract.test.ts:195`, `scripts/__tests__/readme.payloadShape.test.ts:337` | `lib/payloads.ts`                          | `SCHEMA_VERSION = (\d+)`. `: number = 1` 이면 0건                                                                | 타입 표기를 달지 않는다(리터럴 추론으로 충분) 또는 초기화식 결속                                                | L5          |
| `scripts/__tests__/readme.payloadShape.test.ts:536,572`                                              | `wiki.ts`                                  | 마지막 `return {`. 반환 객체 `as T`·`satisfies T`. 함수 반환 타입만이면 안전                                     | 반환 객체 단언을 쓰지 않는다. 필요하면 대상 식별 변경                                                           | F1          |
| `scripts/lib/__tests__/feed.prefixClosure.test.ts:59,74`                                             | `scripts/`·`scripts/lib/` 직속             | `FEED_SUBJECT_RE =` 앵커. `: RegExp` 로 소실                                                                     | 타입 표기 생략(추론됨) 또는 값 선언 결속                                                                        | L4          |
| `scripts/lib/__tests__/git.test.ts:101`                                                              | `lib/git.ts` `makeGitRunner`               | `execFileSync('git', args,` 앵커. 단언을 거치면 소실                                                             | 호출을 단언으로 감싸지 않는다                                                                                   | L3          |
| `scripts/lib/__tests__/artifact.read.test.ts:410`                                                    | `artifact.ts` `feeds.ts` `wiki.ts`         | `^export function readArtifact\(`. 제네릭이면 실패                                                               | 제네릭으로 만들지 않는다 또는 앵커 조정                                                                         | L5          |
| `harness/wiki-documents/__tests__/documentGuidance.contract.test.ts:33,53`                           | `documentInvariants.ts` `documentState.ts` | `fail(` 뒤 문자열 추출, 첫 `export function` 앞 대문자 문자열 전수 추출. 앞에 ReasonCode 유니온을 두면 중복 집계 | 유니온은 값 배열에서 파생(`typeof REASON_CODES[number]`)하고 `export function` 뒤에 둘 수 없으면 추출 범위 조정 | H1          |
| `harness/wiki-documents/__tests__/documentGuidance.contract.test.ts:58,74`                           | `documentRules.guard.test.ts`              | 라벨 문자열 중복                                                                                                 | 실제 출력에 결속                                                                                                | H2          |
| `scripts/__tests__/legacySweep.test.ts:93,124`                                                       | 자기 파일, 예외 레지스트리                 | `it('마커`, 정확한 `  })` 줄. 콜백 반환 타입·줄 분리로 범위 변화                                                 | 테스트 파일에 `it<T>` 와 콜백 반환 타입을 쓰지 않는다                                                           | T7          |
| `scripts/__tests__/feeds.envLeak.test.ts:253`                                                        | 고정 8개                                   | `it(`·`it.each(` 텍스트 개수                                                                                     | 같다                                                                                                            | T6          |
| `scripts/lib/__tests__/artifact.test.ts:79,124`                                                      | summary·artifact 원문                      | 타입의 `'cache'` 리터럴도 센다                                                                                   | 타입에 그 리터럴을 쓰지 않는다                                                                                  | L5          |

**[의견]** 여러 앵커는 테스트를 고치지 않고 **타입을 그렇게 쓰지 않는 것**으로 피할 수 있다. `SCHEMA_VERSION`·`FEED_SUBJECT_RE` 는 값에서 추론되므로 표기가 필요 없다. 구현 지침으로 넘긴다. 앵커 수정은 피할 수 없는 곳만 한다.

### 금지 토큰 음성 검사

| 파일:줄                                                     | 입력                            | 영향                                                   |
| ----------------------------------------------------------- | ------------------------------- | ------------------------------------------------------ |
| `scripts/__tests__/legacySweep.test.ts:80,253,351`          | `scripts/**` 생산 소스 + Tier T | 타입 안의 금지 토큰도 잡는다                           |
| `scripts/__tests__/deadValues.guard.test.ts:502,551`        | `scripts/**`, 추적 텍스트 전역  | `typeof import('node:crypto')` 같은 타입 쿼리도 잡는다 |
| `scripts/__tests__/cursor.cli.contract.test.ts:350,375,400` | 생산 소스, `package.json`       | 타입 문자열·필드도 잡는다                              |
| `scripts/__tests__/serving.costProfile.test.ts:157,173,368` | 생산 소스 재귀, 테스트 두 트리  | 타입 참조의 금지 심볼도 잡는다                         |

이들은 **오탐일 수도 정상일 수도 있다**. 원문 금지로 읽으면 타입에 그 토큰을 쓰지 못하는 것이 맞다. 결정은 D2 다. 어느 쪽이든 `*.types.ts` 같은 파일을 통째로 제외하지 않는다.

### 지금 깨지지 않는 곳

| 파일:줄                                                                                                 | 판정                                                                  | 조건                                         |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------- |
| `harness/wiki-documents/__tests__/ciArtifacts.contract.test.ts:37,55`                                   | 같은 `.ts` 로 복사해 영향 없음. `import type` 은 제거되어 복사 불필요 | 새 **런타임** 의존이 생기면 복사 목록 갱신   |
| `scripts/__tests__/hooks.prePush.test.ts:23,31`                                                         | `.ts` 유지. `scripts/lib`·`schema` 재귀 복사                          | harness 쪽 새 런타임 모듈은 명시 목록에 추가 |
| `harness/test-utils/vitestProbe.ts:50,60`                                                               | 생성 설정은 JS 문자열, `copy` 는 파일명 유지                          | 문자열 안에 타입을 넣지 않는다               |
| `harness/wiki-documents/__tests__/documentEnforcement.test.ts:24`, `testSelection.contract.test.ts:115` | 복사 + stub                                                           | 새 런타임 의존이 생기면 fixture 누락         |
| `scripts/test-utils/generatorRace.ts:39,113`                                                            | `--input-type=module -e` 문자열은 JS                                  | 문자열 안에 타입을 넣으면 SyntaxError        |
| `scripts/lib/__tests__/git.historyRunner.test.ts:58,64`                                                 | 확장자 없는 shim, eval 문자열                                         | 같다                                         |
| `.github/workflows/ci.yml:51`                                                                           | JS heredoc                                                            | 같다                                         |
| `scripts/test-utils/atomicStress.ts:171,205`                                                            | 소스 원문을 eval 하지 않는다. 옵션 없는 `node -e` 는 타입도 받는다    | 변경 불필요                                  |
| `scripts/test-utils/runtimeLoad.ts:60,93`                                                               | V8 coverage URL 만 수집                                               | 변경 불필요                                  |
| `harness/wiki-documents/__tests__/testSelection.contract.test.ts:7,57`                                  | 일반 `.ts` 는 제외                                                    | 타입 파일을 `*.test.ts` 로 이름 짓지 않는다  |

모든 lib 모듈에 대응 테스트를 요구하거나 모든 `.ts` 에 CLI 가드를 요구하거나 런타임 export 를 전수 열거하는 검사는 없다. 타입 전용 파일 추가로 깨지는 곳은 없다.

### 주의: 기본 게이트가 잡지 못한다

**[사실]** `pre-push` 와 CI 는 `test:harness` 를 돌리지 않는다. 문서 guard 만 기본 수집에 들어가고 나머지 35개 테스트는 수동이다. grandfathering 은 수동 쪽이다. 그래서 묶음마다 `pnpm run test:harness` 를 명시적으로 돌린다.

---

## 4. Q4 Node 타입 제거 제약

### 결론

- 이 저장소에서 터질 수 있는 것은 넷이다. 타입을 값 import 로 가져오기, `.mjs`·`--input-type=module` 로 타입 소스를 돌리기, `import { type X }` 의 런타임 로드, `.ts` 확장자 누락이다.
- `class` 선언은 0건, `enum`·`namespace`·데코레이터 사용도 0건이다. 클래스 필드 부작용과 `accessor` 는 해당이 없다.
- vitest 통과는 Node 호환의 근거가 아니다.
- 타입 표기는 coverage 수치를 바꾸지 않는다.

### 안정성

**[사실]** Node 24 문서 이력표: "v24.12.0 Type stripping is now stable", "v24.3.0 no longer emits an experimental warning". engines `>=24.15.0` 이면 Stable 이고 경고가 없다. 24.22.1 실측에서 stderr 경고는 없었다.

### 문법별 결과 (Node 24.22.1 직접 실행)

| 결과                                | 문법                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 된다                                | 타입 표기, `as`, `satisfies`, `as const satisfies`, `!`, 제네릭 화살표 `<T,>`, 오버로드 시그니처, `this` 매개변수, `implements`, 접근 제어자, `override`, `abstract`, `declare`(필드·const·function·global·module·enum), 타입만 있는 `namespace`, `using`, `await using`, `import type`, `import { type X }`, `export type { X } from`, `export *`(타입 전용 모듈), `/// <reference>`, 인덱스 접근 타입 |
| `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` | `enum`, `const enum`, 런타임 `namespace`, 매개변수 프로퍼티, `import x = require`, `export =`, `<T>expr`                                                                                                                                                                                                                                                                                                |
| `SyntaxError`(파서)                 | 데코레이터, `accessor`                                                                                                                                                                                                                                                                                                                                                                                  |
| `SyntaxError`(링크 시점)            | `import { 타입 }`, `export { 타입 } from`. 안 써도 터진다                                                                                                                                                                                                                                                                                                                                               |
| `ERR_MODULE_NOT_FOUND`              | 값 import 의 확장자 생략, `.js` 지정                                                                                                                                                                                                                                                                                                                                                                    |

- `import type { A } from './types'` 처럼 확장자를 뺀 타입 import 는 지워지므로 Node 는 통과한다. tsc 설정이 지켜 준다.
- `.mjs`·`.js`(타입 표기 포함)는 `SyntaxError: Missing initializer in const declaration` 이다. `--input-type=module -e` 도 같다. `--input-type=module-typescript` 는 되고, 옵션 없는 `-e` 는 타입 표기가 있어도 돌았다. 그래서 `atomicStress` 의 `node -e` 는 안전하고 `generatorRace` 의 `--input-type=module -e` 문자열에는 타입을 넣으면 안 된다.
- 줄 번호는 유지된다. 인터페이스 뒤 `throw` 가 원본 줄(6:9)로 보고됐다. 공식 문서도 공백 치환을 근거로 소스맵이 불필요하다고 적는다.
- `import { type A } from './x.ts'` 는 지워진 뒤 `import {} from` 이 남아 모듈을 실제로 로드한다. 런타임 로드를 재는 TR3′ 이 있는 저장소라 **타입만 가져올 때는 `import type` 만 쓴다.**
- 저장소의 `"type": "module"` 아래에서 타입 전용 모듈의 namespace 는 비어 있다(`Object.keys` 0). 타입 전용 파일을 동적 import 해도 값은 없다.

### vitest 와의 차이

**[사실]** 같은 tsconfig 로 vitest 4.1.10(vite 8, Oxc)에서 돌렸다.

| 코드                                        | vitest | Node                 | 정적 방어    |
| ------------------------------------------- | ------ | -------------------- | ------------ |
| `import { A } from './types.ts'`(A 는 타입) | 통과   | SyntaxError          | TS1484       |
| `import { A, value }`                       | 통과   | SyntaxError          | TS1484       |
| `export { A } from`                         | 통과   | SyntaxError          | TS1205       |
| `enum`                                      | 통과   | ERR_UNSUPPORTED      | TS1294       |
| 런타임 `namespace`                          | 통과   | ERR_UNSUPPORTED      | TS1294       |
| 매개변수 프로퍼티                           | 통과   | ERR_UNSUPPORTED      | TS1294       |
| 확장자 없는 값 import                       | 통과   | ERR_MODULE_NOT_FOUND | tsc nodenext |
| `.js` 지정 import                           | 통과   | ERR_MODULE_NOT_FOUND | tsc nodenext |
| 데코레이터                                  | 실패   | SyntaxError          | 없음         |

- **[추론]** 그래서 tsc 가 모든 묶음의 전제다. 자식 프로세스로 `node scripts/*.ts` 를 띄우는 테스트가 마지막 방어선이다. `scripts/test-utils/atomicStress.ts`·`generatorRace.ts` 처럼 Node 로 직접 뜨는 파일은 vitest 로 import 만 되는 파일과 위험이 다르다.
- `erasableSyntaxOnly` 는 `accessor`·데코레이터를 막지 못한다(TS 5.8 공지가 나열한 대상도 enum·namespace·매개변수 프로퍼티·`import =` 뿐이다). 저장소에 쓰임이 없어 위험은 낮다 **[추론]**.

### coverage

**[사실]**

- vitest 4 는 AST 기반 remap 이 유일한 방식이다("`coverage.experimentalAstAwareRemapping` is removed. This option is now enabled by default"). 실행 코드는 타입이 지워진 뒤의 JS 다.
- 평문과 타입 표기판을 같은 테스트로 돌렸다. 인터페이스, 타입 별칭, `as`, 기본값, 오버로드, 제네릭, `import type` 을 넣었다. 문장 16, 분기 13, 함수 7, 줄 13 의 분자·분모가 모두 같았다. 타입 전용 파일은 0/0 이었다.
- 저장소 사본에서 JSDoc 타입을 옮긴 판(32파일 130곳)과 원본으로 `scripts/lib` 테스트를 돌렸다. 559건 전부 통과했고 28개 측정 파일의 네 지표가 전부 같았다(문장 1,080/1,414, 분기 716/1,028, 함수 190/232, 줄 945/1,225). 이 수치는 `scripts/lib` 테스트만 돌린 값이라 전체 수치와 다르다.

**[추론]** 수치가 움직이는 때는 타입을 맞추려고 런타임 코드를 넣는 경우다. `isX` 가드, `?? 기본값`, 방어 분기가 안 닿으면 분기가 준다. 현재 여유는 줄 90.77/89, 구문 89.67/86, 함수 94.39/92, 분기 83.85/76 이다. 제품 묶음마다 재는 이유다.

### 문서상 주의

- Vitest 4.1 coverage 문서는 변환기를 esbuild 로 적지만 vite 8 에서는 Oxc 다. 문서가 낡았다.
- Vitest 의 `experimental.viteModuleRunner: false` 는 Node 네이티브 import 로 돌게 해 차이를 없앤다. 그러나 experimental 이고 alias·플러그인 제약이 있어 이 phase 에는 쓰지 않는다 **[의견]**.

---

## 5. Q5 린트 측정

### 결론

- **측정 방법**: 저장소 설정 그대로 `eslint -f json` 을 돌려 `ruleId` 가 `@typescript-eslint/` 로 시작하는 것만 센다. `eslint.config.ts` 를 건드리지 않는다.
- **테스트 완화**: 지금 넣지 않는다. T·H 묶음이 끝난 뒤 남은 수를 재서 결정한다. 후보는 `no-unsafe-assignment` 하나다.
- **`test-utils`**: 완화 범위에 넣지 않는다.
- **`no-unsafe-type-assertion`**: 이 phase 성공 기준에 넣지 않는다. 프리셋에 없다. 스크래치로 재기만 한다.
- **`no-floating-promises` 의 `ignoreVoid`**: 기본값 `true` 를 그대로 둔다. 설정을 바꿀 일이 없다. 저장소에 `void` 연산자는 0건이고 위반은 1건이다.

### 측정 방법의 검증

**[사실]** 두 프리셋만 켠 스크래치 설정과 저장소 설정을 같은 파일에 돌려 `파일:줄:규칙` 집합을 비교했다. strict 전용 실행 7,712건 중 7,711건이 `@typescript-eslint/*` 이고 두 쪽 차집합은 0건이다. 나머지 1건은 strict 전용 설정에 unicorn 이 없어서 생긴 `Definition for rule` 메시지(`scripts/lib/__tests__/derive.test.ts:336` 의 기존 억제 주석)다.

```bash
pnpm exec eslint -f json -o "$SCRATCH/lint.json" <누적 파일 목록>
node -e '...ruleId?.startsWith("@typescript-eslint/") 만 센다...'
```

- 소요는 전체 약 30초다. 파일 목록을 주면 `.mjs` 껍데기 3개의 파싱 오류를 피한다. 디렉터리째 주면 `(null)` 3건이 나온다. 껍데기는 tsc 범위 밖이므로 판정에서 제외한다(D4).
- 프리셋이 켠 규칙은 91개다. 그 밖에 코어 `no-var`·`prefer-const`·`prefer-rest-params`·`prefer-spread` 가 프리셋 안에 있다. 이들의 현재 위반은 0건이다. 그러므로 `@typescript-eslint/` 필터가 프리셋 전체와 같다. 다만 코어 네 규칙이 나중에 위반을 내면 필터가 놓치므로 phase 끝에 strict 전용 설정으로 1회 대조한다.
- 코어 `js.configs.recommended`·unicorn·import-x·vitest 위반은 세지 않는다. 저장소 설정 기준으로 unicorn 2,831, vitest 118, 코어 9건이 있다. 이것은 다음 phase 몫이다.

### 현재 규칙별 위반

`lib`=`scripts/lib`, `cli`=CLI 4개, `hp`=harness 제품, `tu`=test-utils(scripts+harness), `test`=테스트.

| 규칙                                                                                                                                                                                                  |    합 | lib | cli |  hp |  tu |  test | 자동 수정 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----: | --: | --: | --: | --: | ----: | --------: |
| `no-unsafe-member-access`                                                                                                                                                                             | 2,720 | 535 |  11 | 177 | 218 | 1,779 |         0 |
| `no-unsafe-assignment`                                                                                                                                                                                | 1,503 | 316 |  41 |  68 | 167 |   911 |         0 |
| `no-unsafe-call`                                                                                                                                                                                      | 1,380 | 313 |   5 |  53 | 107 |   902 |         0 |
| `restrict-template-expressions`                                                                                                                                                                       |   606 |  90 |  18 |  74 | 135 |   289 |         0 |
| `no-unsafe-return`                                                                                                                                                                                    |   575 |  77 |   6 |  18 |  38 |   436 |         0 |
| `no-unsafe-argument`                                                                                                                                                                                  |   552 |  88 |  15 |  32 |  85 |   332 |         0 |
| `no-confusing-void-expression`                                                                                                                                                                        |   110 |   0 |   4 |   0 |  32 |    74 |       110 |
| `restrict-plus-operands`                                                                                                                                                                              |    98 |  22 |   1 |   3 |  33 |    39 |         0 |
| `no-unused-vars`                                                                                                                                                                                      |    48 |   1 |   0 |   0 |   0 |    47 |         0 |
| `prefer-nullish-coalescing`                                                                                                                                                                           |    33 |  27 |   1 |   0 |   0 |     5 |         0 |
| `no-unnecessary-condition`                                                                                                                                                                            |    22 |   6 |   0 |   0 |   9 |     7 |         0 |
| `use-unknown-in-catch-callback-variable`                                                                                                                                                              |    22 |   0 |   3 |   0 |   1 |    18 |         0 |
| `require-await`                                                                                                                                                                                       |    16 |   0 |   3 |   0 |   0 |    13 |         0 |
| `prefer-regexp-exec`                                                                                                                                                                                  |     7 |   1 |   0 |   0 |   0 |     6 |         7 |
| `no-dynamic-delete`                                                                                                                                                                                   |     6 |   0 |   0 |   0 |   0 |     6 |         0 |
| 기타(`prefer-optional-chain` 3, `no-deprecated` 3, `no-empty-function` 2, `dot-notation` 1, `prefer-includes` 1, `no-misused-spread` 1, `no-floating-promises` 1, `no-unnecessary-type-conversion` 1) |    13 |   3 |   1 |   2 |   1 |     6 |         3 |

합 7,711건 중 `no-unsafe-*` 다섯 규칙이 6,730건(87%)이다. 자동 수정 가능은 120건뿐이다.

### 두 번째 물결

**[사실]** 현재 수치는 `any` 가 가린 값이다. 타입이 생기면 다른 규칙이 드러난다. `inferFromUsage` 로 대충 타입을 붙인 제품 사본을 측정하면 `no-explicit-any` 309, `unified-signatures` 211 같은 생성물 잡음을 빼고도 `restrict-template-expressions` 144, `no-unnecessary-condition` 14, `no-deprecated` 8, `no-empty-object-type` 11 이 남았다. 이 수치는 품질 낮은 타입의 값이라 예측치가 아니라 경향으로만 읽는다.

**[사실]** 프로브로 확인한 판정:

| 코드                                          | 판정                                                                |
| --------------------------------------------- | ------------------------------------------------------------------- |
| `` `${n}` `` (number)                         | `restrict-template-expressions`. `String(n)` 필요                   |
| `'a' + n`                                     | `restrict-plus-operands`                                            |
| `a \|\| 'd'` (a: `string \| undefined`)       | `prefer-nullish-coalescing`                                         |
| `a \|\| 'd'` (a: `string`)                    | 통과                                                                |
| `if (a === null)` (a: `string`)               | `no-unnecessary-condition`                                          |
| `typeof a !== 'string'` (a: `string`)         | 통과                                                                |
| `a[0]!`                                       | `no-non-null-assertion`                                             |
| `() => console.log(1)` 를 `() => void` 자리에 | `no-confusing-void-expression`                                      |
| `async () => 1`                               | `require-await`                                                     |
| `readJsonAs<T>(text): T`                      | `no-unnecessary-type-parameters`                                    |
| `delete env[k]`                               | `no-dynamic-delete`. `env[k] = undefined` 는 통과하나 의미가 다르다 |
| `catch (e)` 미사용                            | `no-unused-vars`. `catch {` 로 바꾼다                               |

**이 저장소에서 동작 위험이 있는 규칙은 `prefer-nullish-coalescing` 이다.** 제안대로 `||` 를 `??` 로 바꾸면 `''`·`0`·`false` 에서 값이 달라진다. 제품 28곳(`derive.ts` 10, `wikilinkPlugin.ts` 6, `parse.ts` 4, `git.ts` 4, `feed.ts` 2, `slugPlugin.ts` 1, `wiki.ts` 1)이다.

- `x || ''`, `map.get(k) || 0` 처럼 대체값이 왼쪽의 거짓 값과 같으면 안전하다.
- `displayRaw.trim() || undefined` 는 왼쪽이 `string` 이 되면 규칙이 보고하지 않는다. 그대로 둔다.
- `display || target || anchor || ''` (`derive.ts:240`), `promisorRemote || 'origin'` (`git.ts:86`), `primaryFilter || filter` (`git.ts:108`), `doc.filePath || doc.relPath` (`derive.ts:64`) 는 빈 문자열이 다음 값으로 넘어가는 뜻일 수 있다. 자리마다 확인하고, 뜻이 다르면 `??` 로 바꾸지 않고 `x === undefined || x === ''` 처럼 풀어 쓴다.

### 테스트 완화 후보

**[사실]** `no-unsafe-*` 6,730건의 `any` 근원을 타입 검사기로 추적했다(표현식 왼쪽 끝 식별자의 선언을 따라갔다. 추적이 끊긴 것이 상당수라 비율은 대략이다).

| 근원                   | test(4,360) | tu(615) | 제품(1,755) | 해소 수단                                      |
| ---------------------- | ----------: | ------: | ----------: | ---------------------------------------------- |
| 타입 없는 매개변수     |         824 |     170 |         455 | 타입 표기                                      |
| 지역 함수 반환 any     |         423 |      38 |          60 | 타입 표기                                      |
| `import(new URL(…))`   |         251 |       - |           - | `as typeof import('../x.ts')` 로 타입만 잇는다 |
| test-utils 도우미      |         158 |       - |           - | U1·U2                                          |
| `JSON.parse`           |         136 |      18 |           - | `as T` 또는 `unknown`                          |
| vitest `expect.any` 류 |          14 |       0 |           0 | 아래 참고                                      |
| `.mock.calls` 류       |           0 |       0 |           0 | 프로브에서 통과                                |

**[사실]** 테스트 관용구 프로브 결과다.

| 관용구                                                 | 판정                                             |
| ------------------------------------------------------ | ------------------------------------------------ |
| `JSON.parse(x) as Doc`                                 | 통과                                             |
| `const p: unknown = JSON.parse(x)`                     | 통과                                             |
| `expect(JSON.parse(x)).toEqual({})`                    | 통과                                             |
| `const p = JSON.parse(x); p.a`                         | `no-unsafe-assignment`·`no-unsafe-member-access` |
| `await import('../target.ts')`                         | 통과                                             |
| `await import(new URL(…).href)`                        | `no-unsafe-assignment`·`call`·`member-access`    |
| `(await import(url)) as typeof import('../target.ts')` | 통과. 런타임 토큰이 그대로다                     |
| `toEqual({ a: expect.any(Number) })`                   | `no-unsafe-assignment`                           |
| `toEqual({ a: expect.any(Number) as number })`         | 통과                                             |
| `toEqual([expect.objectContaining({ a: 1 })])`         | 통과                                             |
| `const m = expect.objectContaining(…)`                 | `no-unsafe-assignment`                           |
| `vi.fn()` 뒤 `f.mock.calls[0]?.[0]`                    | 통과                                             |
| `expect(api.meth).toBeDefined()`                       | `unbound-method`                                 |
| `expect(p).resolves.toBe(1)` await 없음                | `no-floating-promises`                           |

동적 import 는 리터럴로 바꿔도 지연 로딩은 유지되지만 런타임 토큰이 바뀐다. `typeof import` 표기는 T 커밋에 들어가고 지정자 오타도 tsc 가 잡는다. 후자를 권한다 **[의견]**.

**[추론]** 구조적으로 피할 수 없는 `no-unsafe-*` 는 객체 리터럴 안의 비대칭 매처뿐이다. 저장소에 `expect.any` 류는 18줄이고 그마저 `as number` 로 풀린다. 그래서 파일 범위 완화가 필요 없을 가능성이 높다.

**[의견]** 완화 후보 순서는 다음과 같다. `no-unsafe-assignment` 만 후보다. `no-unsafe-member-access`·`call`·`return`·`argument` 는 `JSON.parse` 와 동적 import 를 고치면 남을 근원이 없어 넣지 않는다. 완화를 넣으면 `toolchain.md` 기준대로 `__tests__/*.test.ts` 범위로만 쓴다. `eslint.config.ts` 는 사용자가 적용한다.

`unbound-method` 는 공식 대안이 있다. 테스트 파일에서 `@typescript-eslint/unbound-method` 를 끄고 `vitest/unbound-method` 를 켠다. 현재 위반은 0건이라 지금 넣을 필요는 없다.

### `test-utils`

**[사실]** test-utils 의 `no-unsafe-*` 근원에 vitest 고유 값은 0건이다. 위 표대로 타입 표기와 `JSON.parse` 처리로 풀린다. 66개 파일이 쓰는 도우미라 `any` 가 새면 호출부 전체로 번진다. `toolchain.md` 기준도 완화를 `__tests__/*.test.ts` 에 한정한다. 공용 하네스의 sas-devc 설정에도 `no-unsafe-*` 완화 항목이 없다.

### `no-unsafe-type-assertion`

**[사실]** 설치된 8.72.0 플러그인 설정에서 이 규칙은 `all` 에만 있다. strict·stylistic 에 없다(`--print-config` 값도 없음). `JSON.parse(x) as T`, `unknown as T`, `as unknown as T` 가 모두 통과한다. 그러므로 `exception-ledger.md` 16번의 "`no-unsafe-*` 가 `as unknown as T` 를 규율한다"는 서술은 현재 설정에서 틀렸다.

**[의견]** 이 phase 성공 기준은 두 프리셋이다. 규칙을 켜지 않는다. 대신 제품·test-utils 의 단언 수를 스크래치로 재서 다음 phase 입력으로 넘긴다. 공식 문서는 테스트 스텁이 많으면 경고가 많다고 밝히므로, 켠다면 제품·test-utils 범위다.

### `no-floating-promises`

**[사실]** 기본값 `ignoreVoid: true` 다. 프리셋 값은 옵션 없음(`[2]`)이다. 위반은 `scripts/summary.ts:93` 의 `main()` 1건이다. 저장소에 `void` 연산자는 0건이다. `summary.ts` 의 `main` 은 내부 `try/catch` 로 모든 오류를 잡아 `process.exitCode` 를 정한다. 다른 CLI 셋은 `main().catch(…)` 다.

- `void main()`: 동작이 같고 규칙을 통과한다(프로브). 하지만 `void` 연산자를 저장소에 처음 들인다.
- `await main()`: 동작이 같고 다음 phase 의 `unicorn/prefer-top-level-await` 과도 맞는다. 이 규칙은 CLI 4곳을 이미 보고한다. **권장안이다 [의견]**. 진입 가드 문자열은 바뀌지 않는다.
- `main().catch(…)`: 다른 셋과 같지만 닿지 않는 분기가 생긴다.

테스트 쪽은 `await` 183곳이 이미 있다. 동적 import 가 타입을 얻으면 숨어 있던 위반이 나올 수 있다. 그때는 `void` 가 아니라 `await` 를 붙인다. 테스트에서 `void` 를 허용하면 미완료 단언을 숨긴다. 프리셋 옵션은 바꾸지 않고 코드 규칙으로 금지한다 **[의견]**.

### 대안과 탈락 사유

| 대안                                         | 탈락 사유                                                             |
| -------------------------------------------- | --------------------------------------------------------------------- |
| 스크래치 strict 전용 설정만 쓴다             | 결과는 같지만 사본 유지 비용이 있다. phase 끝 대조에만 쓴다           |
| `--rule` 로 끈다                             | 플러그인 규칙 수백 개를 나열해야 한다                                 |
| `--suppress-all` 로 기준선을 만든다          | 금지 대상(`exception-ledger.md` 4절 3번)이고 저장소에 파일이 남는다   |
| 지금 테스트에 `no-unsafe-*` 다섯 규칙을 끈다 | 근거가 없다. 위반 대부분이 타입 없는 값이라 끄면 미타입 코드가 숨는다 |

---

## 6. Q6 JSDoc

### 결론

- 타입은 코드로 옮기고 JSDoc 의 `{…}` 는 지운다. 설명문은 남긴다.
- TS7006 을 JSDoc 에서 기계적으로 옮길 수 있는 비율은 **3.5%(54/1,542)** 다. 제품만 보면 11.2%(39/349)다. 나머지는 손으로 쓰거나 문맥 추론으로 풀린다.
- 자동화는 TS 언어 서비스 codefix `annotateWithTypeFromJSDoc` 하나만 초안 도구로 쓴다. 의존으로 넣지 않고 스크래치 스크립트로 돌린다.

### 실측

**[사실]** TS7006·TS7031 위치마다 그 매개변수에 타입 있는 JSDoc `@param` 이 있는지 TS 파서로 봤다.

| 구분                                   | 제품 | test-utils | 테스트 |  합 |  비율 |
| -------------------------------------- | ---: | ---------: | -----: | --: | ----: |
| TS7006 JSDoc 타입 있음                 |   39 |         13 |      2 |  54 |  3.5% |
| TS7006 JSDoc 있으나 매개변수 타입 없음 |  143 |        150 |    224 | 517 | 33.5% |
| TS7006 문서 없음                       |  110 |        128 |    344 | 582 | 37.7% |
| TS7006 호출 인자 안의 콜백             |   57 |          8 |    324 | 389 | 25.2% |
| TS7031 JSDoc 타입 있음                 |   17 |         12 |      0 |  29 | 18.0% |
| TS7031 나머지                          |   65 |         19 |     48 | 132 | 82.0% |

타입 있는 JSDoc 태그는 전부 133개다. 제품 `@param` 55·`@returns` 25, test-utils 28·20, 테스트 2·3. `@typedef`·`@type` 은 0개다. `@template` 2개, `@throws` 2개가 있다. JSDoc 블록은 640개인데 대부분 설명문이다. 이 작업의 대상은 태그 133개와 블록 안의 표기뿐이다.

호출 인자 안의 콜백 389건은 위쪽 타입이 정해지면 문맥 추론으로 풀리는 몫이다 **[추론]**. `.map((x) => …)`, `it.each(…)` 가 대표다.

### 도구 시험

| 수단                                      | 결과                                                                                                                                                    | 판정                                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `annotateWithTypeFromJSDoc` (TS 6.0.3 LS) | 진단 61건, 32파일 130곳 수정. TS7006 1,542 → 1,464, 전체 3,289 → 3,221. 타입 제거 결과는 198파일 전부 동일. 테스트 559건 통과, coverage 동일            | 초안으로 쓴다. JSDoc 은 남기고 `'dev'\|'prod'` 처럼 붙여 써서 Prettier 가 필요하다. 표기가 틀리면 틀린 채 옮긴다(`git.ts` 에 `[unknown,unknown]`) |
| `inferFromUsage` (TS 6.0.3 LS)            | 비테스트 코드에 555곳 수정, 그중 244곳(44%)에 `any` 가 들어갔다. `git.ts` 에서 `Debug Failure` 로 죽는다(파일 단위로 건너뛰어 측정). 전체 3,289 → 2,816 | 일괄 적용하지 않는다. `no-explicit-any` 309건을 새로 만든다. 편집기 힌트로만 쓴다                                                                 |
| ts-migrate (airbnb)                       | npm 최신 0.1.35(2022-11-08). archived 는 아니나 사실상 정체. README 가 `@ts-expect-error`·`any` 를 많이 만든다고 밝힌다                                 | 탈락. 이미 `.ts` 인 파일과 맞지 않고 억제 주석을 양산한다                                                                                         |
| ts-morph                                  | 28.0.0(2026-04-12), TS 6 지원                                                                                                                           | 의존으로 넣지 않는다. 필요하면 TS API 로 충분하다                                                                                                 |
| jscodeshift                               | 17.4.0, 유지 중. 구문 변환만 한다                                                                                                                       | 해당 없음                                                                                                                                         |

TS 7 은 프로그램 API 없이 나왔고 두 codefix 구현은 네이티브 소스에서 찾지 못했다(미확인). typescript-eslint 8.72 peer 가 `<6.1.0` 이라 저장소는 어차피 6.0.3 이다. codefix 는 이 phase 동안 쓸 수 있다.

### JSDoc 처리 기준

| 원문                                      | 처리                                              |
| ----------------------------------------- | ------------------------------------------------- |
| `@param {string} name 설명`               | `@param name 설명`                                |
| `@param {string} name` (설명 없음)        | 태그 삭제                                         |
| `@returns {string} 설명`                  | `@returns 설명`                                   |
| `@returns {string}`                       | 태그 삭제                                         |
| `@param {{ a: string }} opts` + 필드 설명 | `interface` 로 옮기고 설명은 필드 JSDoc 으로      |
| `@template T`                             | 제네릭으로 옮기고 태그 삭제                       |
| `@throws {Error} 설명`                    | 설명 유지. 타입 표기는 TS 가 쓰지 않으므로 지운다 |
| 태그 없는 설명 블록                       | 그대로 둔다                                       |

- 같은 타입 커밋 안에서 처리한다. 태그가 133개뿐이라 별도 패스의 값어치가 작다.
- 주석만 바꾼 변경은 타입 제거 판정기에서 동일로 나온다.
- 새로 쓰는 주석에는 `P3`·`T3`·`.ts:123`·`docs/prds/` 같은 참조를 넣지 않는다. 다음 phase 공용 `no-reference-patterns` 위반이 된다. 기존 주석의 옛 `.mjs` 이름은 이 phase 범위가 아니다.

### 대안과 탈락 사유

| 대안                       | 탈락 사유                           |
| -------------------------- | ----------------------------------- |
| JSDoc 타입을 그대로 둔다   | 코드 타입과 두 정본이 되어 어긋난다 |
| 모든 JSDoc 삭제            | 설명문 640블록이 저장소 지식이다    |
| 끝에 한 커밋으로 일괄 제거 | 133개뿐이고 어긋난 상태가 길어진다  |

---

## 7. Q7 타입이 드러낸 불일치

### 결론

- JSDoc 이 드러낸 제품 불일치 66건은 **실제 결함 0, 타입으로 푸는 것 66, 동작을 꼭 바꿔야 하는 것 0** 이다. 현재 `.ts` 진단에서 추가로 본 48건도 같다.
- 다만 이 분류는 "런타임을 고정하고 타입으로 표현할 수 있다"는 뜻이다. 공용 단언 규칙을 지키면 약 13곳은 런타임 토큰을 건드리는 R 커밋이 된다. 관찰 가능한 동작은 바뀌지 않는다.
- 조사 중 **66건 밖에서 제품 결함 2건**과 **테스트의 무시되는 옵션 29건**을 찾았다. 이 phase 에서 고치지 않고 격리한다.

### 측정

**[사실]** 코드를 `.js` 로 복사해 JSDoc 을 살린 checkJs 를 돌렸다. `.js` 의 줄 번호는 `.ts` 와 같다.

| 설정                                              | 제품 오류 | 비고                                            |
| ------------------------------------------------- | --------: | ----------------------------------------------- |
| strict 끔                                         |        25 | `scripts` 만 23                                 |
| strict, `noImplicitAny` 끔                        |        55 | **`scripts` 만 51. 이전 측정 51건이 이 값이다** |
| 위 + `noUncheckedIndexedAccess` 등 이 저장소 옵션 |        66 | 분류 대상                                       |

### 66건 분류

분류는 Codex(솔)가 코드를 읽어 냈다. `L/` 은 `scripts/lib/`, `H/` 는 `harness/wiki-documents/` 다. `×N` 은 같은 줄의 진단 수다.

| 위치                                                                                                                                                                                                       | 건수 | 원인                                                   | 처리                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---: | ------------------------------------------------------ | -------------------------------------------------------- |
| `H/documentIntegrity.ts:58`, `scripts/feeds.ts:211,218`, `scripts/summary.ts:30`                                                                                                                           |    4 | `string` 으로 넓어진 env                               | 검증 뒤 값을 `Env` 로 표현                               |
| `H/documentIntegrity.ts:74`                                                                                                                                                                                |    1 | 기본 콜백 `() => {}` 에서 인자 0개 추론                | `onReport?` 시그니처 선언                                |
| `H/documentIntegrity.ts:118,119`, `L/artifact.ts:109`(`code`), `L/atomic.ts:93`, `L/git.ts:406×3,474×2,597×2,738×3`, `L/gitWalk.ts:302×3`, `L/headState.ts:24`, `L/ignore.ts:65,66`, `L/parseVault.ts:123` |   21 | catch 의 `unknown` 과 오류 필드 접근                   | 오류 가드. 기존 `?.`·재던지기 유지                       |
| `scripts/checkDocIds.ts:84`, `L/git.ts:554,557`                                                                                                                                                            |    3 | 러너의 `input`·encoding·반환형 누락                    | string·Buffer 오버로드                                   |
| `scripts/checkDocIds.ts:111`, `L/atomic.ts:37`                                                                                                                                                             |    2 | `mode` 옵션 표기 누락. `atomic.ts:52` 에서 실제로 쓴다 | `mode?: number \| undefined`                             |
| `scripts/checkDocIds.ts:114`                                                                                                                                                                               |    1 | `isDocId` 성공이 문자열임을 말하지 않음                | 아래 충돌 참고                                           |
| `scripts/checkDocIds.ts:170`                                                                                                                                                                               |    1 | `entry → isFile → worktree` 상관관계                   | 불변식 표현                                              |
| `scripts/feeds.ts:104`, `L/generator.ts:127`                                                                                                                                                               |    2 | 선택 필드에 `undefined` 전달                           | `field?: T \| undefined`                                 |
| `scripts/feeds.ts:202`                                                                                                                                                                                     |    1 | 검증 함수가 존재를 좁히지 않음                         | 검증 직후 정제. `??` 추가 금지                           |
| `L/artifact.ts:109`(반환형), `:116,121,122`                                                                                                                                                                |    4 | `fresh: false` 가 boolean 으로 넓어짐                  | `stale()` 반환형 선언                                    |
| `L/cliEnv.ts:33`                                                                                                                                                                                           |    1 | `unknown` 을 `string[]#includes` 에 전달               | 입력의 `unknown` 유지. 표를 `readonly unknown[]` 로 본다 |
| `L/derive.ts:152,164`                                                                                                                                                                                      |    2 | `docs: []` 의 `never[]`                                | 재귀 트리 노드 타입                                      |
| `L/feedCursor.ts:157,206`                                                                                                                                                                                  |    2 | 필수 의존성과 기본 `{}` 불일치                         | 아래 "타입만으로 안 풀릴 수 있는 곳"                     |
| `L/git.ts:187`                                                                                                                                                                                             |    1 | 틀린 `string \| null` JSDoc                            | `unknown` 으로 정정                                      |
| `L/git.ts:246`, `L/gitWalk.ts:30×3`                                                                                                                                                                        |    4 | `{}` 로 추론된 옵션                                    | 옵션 선언                                                |
| `L/git.ts:289×3`                                                                                                                                                                                           |    3 | 비어 있지 않은 history 추론 한계                       | 구조로 표현                                              |
| `L/git.ts:422×2,633`                                                                                                                                                                                       |    3 | `previous: null` 시작 누적 객체                        | `previous` 타입 선언                                     |
| `L/git.ts:517`                                                                                                                                                                                             |    1 | JSDoc 매개변수 대응 오류                               | 타입으로 대체                                            |
| `L/parse.ts:189,237,238,241×2,269,272,278`                                                                                                                                                                 |    8 | 정규식 필수 캡처가 optional 원소                       | 아래 "캡처 처리"                                         |
| `L/render.ts:25`                                                                                                                                                                                           |    1 | 플러그인 타입이 `.use()` 체인으로 전파                 | mdast·hast 플러그인 선언(D8)                             |

**현재 `.ts` 진단 추가 48건**(checkJs 와 줄이 겹치지 않는 것)도 모두 타입 선언으로 푼다. `H/documentIntegrity.ts:62,66,78,79,88,113`, `H/documentInvariants.ts:108`, `H/documentState.ts:172`, `scripts/feeds.ts:78×3,80,105×2,106,107,108,206`, `L/generator.ts:128`, `L/feed.ts:72,73,80,81,85`, `L/git.ts:56×2,272,330,553×2,574×2`, `L/gitWalk.ts:65×3`, `L/headState.ts:45`, `L/parseVault.ts:23×2,40`, `L/schemaValidator.ts:46×2`, `L/wikilinkPlugin.ts:41`, `scripts/summary.ts:31,83`, `scripts/wiki.ts:21,22`, `vitest.harness.config.ts:10,12`.

### 충돌과 판단

**`isDocId` 술어.** Codex 는 `value is string`, 거버넌스는 `boolean` 을 권했다. **[사실]** 프로브에서 `value is string` 은 `string` 입력의 거짓 분기를 `never` 로 만들어 TS2339 가 났다. `boolean` 이면 `checkDocIds.ts:114` 가 풀리지 않는다. 브랜드 타입 `value is DocId` (`DocId = string & { readonly brand: 'DocId' }`)는 tsc·린트를 모두 통과했고, 거짓 분기가 `string` 으로 남는다. 런타임 코드도 없다. **권장안이다 [의견]**. 소비자 매개변수는 `string` 으로 두고 테스트 픽스처를 브랜드로 묶지 않는다.

**캡처 처리.** Codex 는 필수 캡처를 튜플·국소 단언으로 풀자고 했고 거버넌스는 제품의 축소 `as` 와 `!` 를 금지한다. **[사실]** 분기 coverage 를 재 보았다. 입력은 같고 도달 불가 대체값만 다르다.

| 표현                           | 문장 | 분기 |
| ------------------------------ | ---: | ---: |
| 평문 `m[1] + m[2]`             |  4/4 |  2/2 |
| `const [, a = '', b = ''] = m` |  5/5 |  4/4 |
| `(m[1] ?? '') + (m[2] ?? '')`  |  4/4 |  4/6 |
| `if (a === undefined …) throw` |  6/7 |  5/6 |

구조분해 기본값은 도달 불가 분기를 coverage 손실 없이 표현한다. 린트도 통과한다. **권장안이다 [의견]**. 런타임 토큰은 바뀌지만 기본값이 쓰이지 않으므로 동작은 같다. 해당 곳은 `parse.ts` 8건, `git.ts:289` 3건, `feeds.ts:202`, `checkDocIds.ts:170` 약 13건이다(D5).

### 타입만으로 안 풀릴 수 있는 곳

`L/feedCursor.ts:157,206`, `L/parseVault.ts:23` 의 `= {}` 기본값이다. **[사실]** 의존성 미주입 시 관측값은 다음과 같다.

| 호출                                  | 현재 결과                                   |
| ------------------------------------- | ------------------------------------------- |
| `resolveCursorCommit('bad')`          | `null`                                      |
| `resolveCursorCommit('abcdef123456')` | `null`. 호출 오류가 기존 catch 에 흡수      |
| `resolveCursorCommit(undefined)`      | `TypeError: runGit is not a function`       |
| resolver 없이 빈 history              | 빈 페이지                                   |
| resolver 없이 커밋 반환               | `TypeError: resolveItems is not a function` |

Codex 는 공개 시그니처를 오버로드로 필수화하고 구현 기본값을 유지하면 B 라고 분류했다. **[추론]** 구현 시그니처 안에서는 의존성이 optional 이라 호출 지점이 TS2722 가 될 수 있다. 계획 단계에서 재확인한다. 기본값 삭제나 새 가드는 위 관측을 바꾸므로 동작 변경이다.

### 격리할 결함과 불일치

| 구분        | 위치                                                                                                      | 재현                                                                                                                                                                                                                                    | 처리                                                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 결함        | `scripts/lib/parse.ts:61` 부근 동적 키 대입                                                               | `parseFrontmatterYaml('__proto__:\n  meta: {secret: inherited}\nstatus: active')` 의 own key 는 `status` 뿐인데 `fm.meta` 가 `{ secret: 'inherited' }` 이고 프로토타입이 바뀐다. 전역 `Object.prototype` 오염은 아니다. **직접 재현함** | 타입으로 가리지 않는다. D9                                                                                                               |
| 결함        | `scripts/lib/schemaValidator.ts:38` `matchesCondition` 의 `in`                                            | `allOf` 의 `if.required` 가 상속 프로퍼티에 맞아 `Object.create({ kind: 'x' })` 는 오류를 내고 같은 own 데이터 `{}` 는 통과한다. 일반 `required` 의 own 정책과 다르다. **직접 재현함**                                                  | 같다                                                                                                                                     |
| 호출 불일치 | `inspectVault({ out, … })` 28건. `harness/wiki-documents/documentIntegrity.ts:35` 는 `out` 을 받지 않는다 | `documentIntegrity.draftSchema.test.ts:93,97`, `documentIntegrity.conventions.test.ts:127` 외. `reportDir` 없으면 보고서를 쓰지 않는다                                                                                                  | `out` 을 타입에 추가하지 않는다. 무시되는 인자이므로 테스트에서 지운다(R 커밋). `reportDir` 로 바꾸면 파일 쓰기가 생기므로 바꾸지 않는다 |
| 호출 불일치 | `scripts/__tests__/build.ignoreFeeds.test.ts:61`                                                          | `generatePayloads()` 가 `out` 을 무시                                                                                                                                                                                                   | 같다                                                                                                                                     |
| 의도적 입력 | `harness/wiki-documents/__tests__/documentIntegrity.exclusion.test.ts:65` `maxExcluded: 2`                | 무시됨을 확인하는 시험                                                                                                                                                                                                                  | 유지. 변수로 빼면 초과 프로퍼티 검사를 받지 않아 억제 없이 통과한다(프로브)                                                              |

### 격리·보고 방식

- 타입은 **현재 동작을 그대로 적는다.** 결함을 고치려고 타입을 좁히거나, 숨기려고 단언하지 않는다.
- 묶음마다 동작 변경 후보를 plan 의 격리 표에 쌓는다. 열: 위치, 재현, 현재 동작, 제안, 영향 테스트.
- T 커밋은 판정기로 런타임 불변을 증명한다. R 커밋은 왜 동작이 같은지 커밋 본문에 쓴다.
- 동작 변경이 없으면 타입이 안 맞는 곳이 나오면 멈추고 보고한다. 억제로 넘기지 않는다.
- phase 끝에 표를 사용자에게 올린다. 표는 완료 후 보관되는 plan 에만 두지 않는다. 기록 위치는 D9 다.

### 대안과 탈락 사유

| 대안                                      | 탈락 사유                                     |
| ----------------------------------------- | --------------------------------------------- |
| 타입 작업 중 결함도 고친다                | 동작 변경이 섞이면 T 커밋 판정이 무의미해진다 |
| `out` 을 타입에 추가한다                  | 죽은 옵션을 계약으로 굳힌다                   |
| `@ts-expect-error` 로 `out` 호출을 넘긴다 | 낡은 호출을 숨긴다                            |

---

## 8. Q8 테스트 타입 전략

### 결론

- TS2353 463건은 적대적 입력이 아니다. **423건이 두 `tmpGitVault` 사본의 `writeDoc`·`feedCommit` 에서 나온다.** 타입 두 개로 약 439건을 직접 줄인다.
- 공통 계약과 상위 도우미로 테스트·test-utils 2,729건 중 **약 700~950건**이 직접 풀린다고 추정한다. 나머지는 파일별 선언 작업이다.
- 적대적 입력 284개 이상은 대부분 억제 주석 없이 처리된다. 표는 `unknown` 입력, 불량 객체는 `Record<string, unknown>` 으로 받는다.
- 이 phase 의 억제는 **테스트 파일의 `@ts-expect-error` 만** 허용한다. 제품·test-utils 는 0건이다.

### 규모

**[사실]** 3,289건을 재집계했다. 테스트 파일 2,268, 테스트 아닌 test-utils 461, 제품·설정 560이다.

| 코드          |  전체 | 테스트 | 주 원인                                                 |
| ------------- | ----: | -----: | ------------------------------------------------------- |
| TS2353        |   463 |    417 | 기본값 객체로 굳은 옵션, 낡은 옵션                      |
| TS7006        | 1,542 |    894 | 로컬 도우미 매개변수, any 콜백                          |
| TS7031        |   161 |     48 | 구조분해 매개변수·콜백                                  |
| TS7005·TS7034 |   276 |    260 | cleanup 배열, 호출 기록, hook 변수                      |
| TS2339        |   258 |    143 | 동적 builder 메서드, `{}`·null 로 굳은 상태             |
| TS2345        |   132 |    108 | 선택 인자의 필수 추론, 실제 nullable                    |
| TS18047       |   116 |    115 | hook 초기 상태 슬롯 94, `parsed`·`post` 14, 정규식 등 7 |

TS2353 내역: `scripts` `writeDoc` 266, `harness` `writeDoc` 85, `scripts` `feedCommit` 64, `harness` `feedCommit` 8, `inspectVault` 낡은 `out` 28, 로컬 `runCli` 4, 로컬 `writeWikiDoc` 3, `walkCursorPage` 2, `generatePayloads` `out` 1, `maxExcluded` 1, `writeFileAtomic.mode` 1.

테스트 TS7006·TS7031 942건: 로컬 도우미 자신의 매개변수 527, 콜백 400, 객체 메서드 15. **[추론]** 제품 타입이 붙어도 527건은 그대로 남는다.

### 원인별 감소 추정

**[추론]** 표본 30개 이상 파일을 읽은 추정이다. 원인끼리 전파가 있어 합산하지 않는다.

| 원인                             | 감소 추정 |
| -------------------------------- | --------: |
| 도우미 기본값 객체의 좁은 추론   |   420~460 |
| 타입 없는 도우미에서 온 콜백 any |   200~280 |
| 제품 타입이 생기면 자동 해소     |    80~140 |
| `JSON.parse` any                 |     30~70 |
| 로컬 선언·상태·좁히기            | 독립 작업 |

### 상위 도우미

직접 연결 건수다. 순감소는 아니다. 가려진 오류가 새로 나올 수 있다.

| 순위 | 위치                                                              |    건수 |
| ---: | ----------------------------------------------------------------- | ------: |
|    1 | `scripts/test-utils/tmpGitVault.ts:167` `writeDoc`                |     271 |
|    2 | `harness/test-utils/tmpGitVault.ts:167` `writeDoc`                |      90 |
|    3 | `scripts/test-utils/tmpGitVault.ts:95` `feedCommit`               |      67 |
|    4 | `scripts/test-utils/runtimeLoad.ts:45` `runCliWithLoadLog`        | 31 이상 |
|    5 | `scripts/test-utils/payloadBuilders.ts:187` `builder`             |   약 28 |
|    6 | `scripts/__tests__/summary.cliExit.test.ts:70` `runCli`           |      28 |
|    7 | `scripts/test-utils/generatorRace.ts:246` `runGeneratorOnce`      | 26 이상 |
|    8 | `scripts/lib/__tests__/gitWalk.test.ts:63` `seedFeed`             |      24 |
|    9 | `scripts/lib/__tests__/git.specialPaths.test.ts:17` `withHistory` |      19 |
|   10 | `harness/test-utils/payloadBuilders.ts:187` `builder`             |   약 14 |

### 공통 타입

Codex 는 `scripts/test-utils/types.ts` 를 제안했으나 소유 모듈 동거 규칙(2절)과 어긋난다. 각 도우미 파일이 소유하고 export 한다.

| 타입                                                    | 소유                                              |         효과 추정 |
| ------------------------------------------------------- | ------------------------------------------------- | ----------------: |
| `WriteDocOptions`, `FeedCommitSpec`                     | 각 `tmpGitVault.ts`                               |            약 439 |
| `Builder<T, Extras>`, `Buildable<T>`                    | 각 `payloadBuilders.ts`                           |             60~70 |
| `RunGit`, `GitRunOptions`, `GitFailure`                 | `scripts/lib/git.ts`                              |             35~70 |
| `CliRunOptions`, `CliObservation`, `GeneratorChildSpec` | 소비 도우미(`runtimeLoad.ts`, `generatorRace.ts`) |            80~110 |
| `ProbeContext`, `FixtureCallback<T>`                    | `harness/test-utils/vitestProbe.ts` 등            |             45~70 |
| `SummaryPayload` 등 제품 타입                           | `scripts/lib/payloads.ts`                         |            재사용 |
| `RawFixture = Record<string, unknown>`                  | 쓰는 테스트 국소 또는 `payloadBuilders.ts`        |    억제 주석 방지 |
| suite 상태 타입, `string[]`, `string[][]`               | 각 테스트 국소                                    | TS7005·7034 260건 |

- `FeedCommitSpec` 에는 `fix` 를 넣는다. JSDoc 의 `'breaking'|'highlight'|'normal'` 을 그대로 옮기면 `scripts/__tests__/build.contract.test.ts:102` 의 정상 입력을 거절한다.
- `id` 를 UUID 브랜드로 묶지 않는다. 픽스처 문자열이 많다.
- `let ctx = null` 슬롯은 `let ctx: Ctx` 로 쓰면 hook 에서 채운 뒤 클로저 사용이 tsc·린트를 통과한다(프로브). 초기값이 `undefined` 로 바뀌므로 `if (ctx)` 를 쓰는 곳만 확인한다. TS18047 94건이 이 패턴이다.
- 동적 import 는 `(await import(url)) as typeof import('../lib/x.ts')` 로 런타임을 유지한 채 타입을 잇는다(5절). 테스트의 표현식 import 는 48곳, 38파일이다.

### 두 `test-utils` 사본

**[사실]** 네 쌍을 비교했다. `payloadBuilders` 는 주석 1줄 차이, `tmpGitVault` 는 주석만 차이, `pollutedVault` 는 바이트 동일, `seedExampleVault` 는 harness 에 `createExampleVault`, `tmpdir` import, `timeout: 120000` 이 더 있다.

- 타입도 양쪽에 같이 둔다. 지금 harness → `scripts/test-utils` 간선은 0건이고, 공용 `no-far-relative-import` 판단도 다음 phase 에 있다. 런타임 사본이 이미 둘이라 타입 중복은 같은 수준의 비용이다 **[의견]**.
- 런타임 통합은 이 phase 범위가 아니다. `tmpGitVault` 의 `tick` 은 모듈별 상태라 합치면 커밋 날짜·SHA 가 달라질 수 있다.
- `harness` 쪽 사본은 `scripts` 쪽 타입을 복사하면 건수의 큰 몫이 풀린다. H1 은 예상보다 작을 수 있다.

### 적대적 입력

**[사실]** 고정 입력 변형을 최소 284개 찾았다. `it.each`·반복을 펼쳐 셌고 동적 생성은 빠졌다. 큰 묶음은 문서 규칙 85, payload 33, 문서 ID 23, 커서 20, 문서 불변식 12, 깨진 레코드 12, ID·frontmatter 12, CLI 11, tombstone 11, CI 산출물 10이다. 대표 위치는 `scripts/lib/__tests__/schema.test.ts:51`, `harness/wiki-documents/__tests__/documentRules.test.ts:19`, `scripts/lib/__tests__/docId.test.ts:22`, `scripts/lib/__tests__/feedCursor.test.ts:52` 다.

| 패턴                                                                | 표기                                                                                         |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 검증 함수에 임의 값 전달(`validateItem`, `isDocId`, `envEnumError`) | 제품 입력을 `unknown` 으로 받으므로 표기 불필요                                              |
| 깨진 JSON·YAML·CLI 문자열·경로·HTML                                 | 그냥 `string`. 내용만 적대적이다                                                             |
| 유효 객체의 키 삭제·변형(스키마 시험)                               | `RawFixture` 를 만들어 검증기에 넘긴다                                                       |
| 혼합 불량 입력 표                                                   | `[label: string, input: unknown][]`                                                          |
| 필수 인자에 `undefined` 등 정적 금지 호출                           | 그 줄에 `@ts-expect-error <사유>`                                                            |
| 엄격한 소비자에 불량 구조를 표로 넘김                               | **`unknown` 받는 로컬 래퍼 안의 `@ts-expect-error` 한 곳** (프로브 통과). 행마다 달지 않는다 |
| 제거된 옵션 무시 시험                                               | 변수로 뺀 객체                                                                               |
| `Error` 에 `status`·`stderr`·`code` 부착                            | `Error & Partial<GitFailure>`. 억제 아님                                                     |

### 억제 기준

**[사실]** 공용 `core/pure/suppressionMarkers.ts:357-367`: `@ts-expect-error` 는 사유가 비면 금지, `testFiles` 에 맞으면 승인 불필요, 그 밖은 승인 대상이다. `@ts-ignore`·`@ts-nocheck` 는 금지다. `@typescript-eslint/ban-ts-comment` 는 strict 에서 설명 10자 이상을 요구한다.

제안:

1. 제품·test-utils: 새 억제 0건. 필요하면 멈추고 보고한다. `test-utils` 가 `testFiles` 패턴에 드는지는 다음 phase 설정에 달렸다.
2. 테스트: `@ts-expect-error <사유 10자 이상>` 만 쓴다. 한 호출, 한 원인. 사유는 왜 일부러 틀리는지를 쓴다.
3. 승인 형식 `[approval:<id>]` 나 `[SUP-0001]` 태그는 쓰지 않는다. 테스트는 승인 대상이 아니다.
4. `eslint-disable` 은 새로 쓰지 않는다. 기존 1건(`scripts/lib/__tests__/derive.test.ts:336`)은 유지한다.
5. `@ts-ignore`, `@ts-nocheck`, `any` 는 쓰지 않는다.
6. 묶음마다 `@ts-expect-error` 건수를 보고한다.

**`@ts-expect-error` 대 `as unknown as`.** 거버넌스는 `as unknown as` 금지, Codex 는 경계 한 곳 허용을 권했다. 공식 문서는 `@ts-expect-error` 를 "you're writing test code where you actually want the type system to error" 경우로 들고, 오류가 사라지면 tsc 가 알려 준다고 밝힌다. `as unknown as T` 는 그런 신호가 없고, 공용 억제 규칙에도 프리셋에도 안 잡힌다(프로브). **[의견]** 위 래퍼 방식이면 두 의견의 관심사(행마다 달지 않는다, 눈에 띄게 남긴다)를 함께 만족한다. D6 이다.

`expect(value).toBeDefined()` 는 타입을 좁히지 않는다. 좁히려고 새 단언을 넣으면 테스트 실행 코드가 바뀌므로 의도적으로만 한다.

### 대안과 탈락 사유

| 대안                               | 탈락 사유                                             |
| ---------------------------------- | ----------------------------------------------------- |
| 공용 `scripts/test-utils/types.ts` | 소유 규칙과 어긋나고 `filename-role-suffix` 판정 위험 |
| 런타임 사본 통합                   | `tick` 상태와 timeout 차이로 동작이 바뀐다            |
| 테스트마다 `@ts-expect-error`      | 284개 이상 양산된다                                   |
| `*.test-d.ts` 타입 테스트 도입     | `--typecheck` 설정이 늘어난다. 이번 범위가 아니다     |

---

## 9. Q9 커밋과 blame

### 결론

- `.git-blame-ignore-revs` 에 타입 커밋을 **기본으로 넣지 않는다**.
- 묶음을 T 커밋과 R 커밋으로 나눈다. 기계적 판정은 할 수 있다.

### 근거

**[사실]**

- 파일 첫 줄의 기준은 "내용 변경 없이 이름·경로만 바꾼 기계적 커밋"이다. 손으로 쓴 타입은 이 기준에 맞지 않는다.
- git 문서: "Lines that were changed or added by an ignored commit will be blamed on the previous commit that changed that line or nearby lines." 새로 추가한 인터페이스 선언도 이웃 줄의 이전 커밋으로 붙는다. 타입 선언의 작성 이력이 틀린 곳을 가리키게 된다 **[추론]**.
- 타입 제거 판정기 시제품을 만들었다. 파일을 `ts.transpileModule` 로 타입·주석 제거 후 토큰열로 비교한다. 줄바꿈, 꼬리 쉼표, 세미콜론 차이는 무시한다.
  - `||` 를 `??` 로 바꾸면 다르다고 판정한다. `` `${n}` `` 을 `` `${String(n)}` `` 로 바꿔도 다르다고 판정한다.
  - 인라인 `import { type A }` 는 간선이 남으므로 다르다고 판정한다.
  - codefix 를 적용한 사본 198파일(텍스트가 바뀐 파일 32개, 56개)에서 전부 동일로 판정했다.
  - 한계: 모듈 구문이 `import type` 하나뿐인 파일은 `export {}` 표지 때문에 다르다고 나온다. 저장소 파일은 전부 값 import·export 가 있어 해당이 없다. 시제품이므로 계획에서 다듬는다.

### 커밋 구분

| 구분   | 내용                                                                                                                                                                                               | 판정기    | blame 무시                   |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ---------------------------- |
| T 커밋 | 타입 표기, `import type`, 타입 선언, JSDoc 표기 제거                                                                                                                                               | 동일      | 등록하지 않음                |
| R 커밋 | 런타임 토큰이 바뀌지만 동작은 같은 것: `String(n)`, `catch {`, `no-confusing-void-expression` 수정, `prefer-regexp-exec`, 구조분해 기본값, 경계 가드, `no-unused-vars` 삭제, 낡은 테스트 옵션 삭제 | 다름      | 등록하지 않음                |
| B 항목 | 관찰 가능한 동작이 바뀌는 것                                                                                                                                                                       | 해당 없음 | 이 phase 에서 하지 않음(7절) |

R 커밋이 먼저인지 T 커밋이 먼저인지는 묶음마다 다르다. 타입이 있어야 R 이 드러나므로 기본 순서는 T → R 이다. 다만 T 커밋에서 묶음의 tsc 가 0 이 되지 않을 수 있다. 커밋마다 테스트·포맷 통과가 조건이고 tsc 0 은 묶음의 마지막 커밋 조건이다.

### 기계적 부분의 분리

기계적으로 나눌 수 있는 것은 작다.

| 대상                                     | 규모          | 등록 가치                     |
| ---------------------------------------- | ------------- | ----------------------------- |
| JSDoc → 표기 codefix                     | 61선언, 130곳 | 낮다. 시그니처 줄 약 60줄이다 |
| `no-confusing-void-expression` 자동 수정 | 110곳         | 런타임 토큰이 바뀐다          |
| `prefer-regexp-exec` 자동 수정           | 7곳           | 런타임 토큰이 바뀐다          |

P2 개명은 199파일이었지만 이번에 기계적으로 분리되는 커밋은 시그니처 수십 줄이다. **[추론]** 등록하면 타입 변경의 작성 이력을 가리는 비용이 얻는 값보다 크다. 사용자가 원하면 codefix 전용 커밋 하나만 등록하는 안이 있다(D7).

---

## 10. Q10 작업 분배

### 결론

- 타입 작성은 위임할 수 있다. **통과 판정은 호출자가 컨테이너에서 직접 다시 돌린다.**
- 동시 작성은 하지 않는다. 묶음은 직렬이고 뒤 묶음이 앞 묶음의 타입을 쓴다.
- 커밋은 메인이 한다.

### 근거

**[사실]**

- 테스트 140개 중 111개가 직간접으로 `node:child_process` 를 쓴다. Codex 샌드박스에서 돌릴 수 있는 것은 29개다. 묶음별로 보면 T1 25개 중 20개, T2 2개, T3 0개, T4 0개, T5 1개, T6 0개, T7 3개, H2 3개가 자식 프로세스 없이 돈다.
- tsc·ESLint·Prettier 는 자식 프로세스의 git 이 필요 없다. 다만 샌드박스에서 ESLint 를 돌려 본 실측은 없다(미확인).
- 전체 테스트는 약 100초, tsc 는 6초, 린트는 30초다. 묶음마다 호출자가 다시 돌려도 3분이 안 된다.
- 전역 ECC 훅 `pre:bash:commit-quality` 는 스테이징된 `.ts` 에 ESLint 를 돌린다. 자동 메모리 기준으로 이 전환 기간에 사용자가 끄기로 했다. 끈 상태인지는 이 조사에서 확인하지 않았다(미확인). 꺼져 있지 않으면 커밋이 막힌다. unicorn 위반이 남아 있어서 strict 를 통과해도 막힌다.

### 분배안

| 묶음      | 작성                                               | 이유                                                 |
| --------- | -------------------------------------------------- | ---------------------------------------------------- |
| S         | 메인 또는 Sonnet                                   | 소스 텍스트 판정의 의미를 이해해야 한다. 규모가 작다 |
| L1~L5, F1 | 솔(`/cc-suite:implement`) 또는 `sas-tdd-implement` | 타입 모델 판단이 있다. 묶음 하나씩 순서대로          |
| U1, U2    | 솔                                                 | 시그니처가 66개 파일에 번진다                        |
| T1~T7     | 표본 1묶음을 솔로 해 보고 패턴을 정한 뒤 나머지    | 기계적 비중이 크다                                   |
| H1, H2    | 솔                                                 | 보호 해제 범위 안에서만                              |
| 전 묶음   | 판정은 호출자                                      | 아래 절차                                            |

- 프로젝트 기본 경로는 그 밖의 코딩이 솔(`/cc-suite:implement`)이다. 위임 중에는 `/cc-suite:*` 를 한 번에 하나만 쓴다.
- 작업 트리를 공유하므로 묶음 병렬화는 하지 않는다. T4~T7 은 서로 import 하지 않지만 도우미 시그니처 조정이 겹칠 수 있다. 병렬이 꼭 필요하면 worktree 로 나누고 합칠 때 tsc 를 다시 돈다 **[의견]**.

### 호출자의 묶음별 검증

1. `git diff --stat` 로 범위 밖 파일이 없는지 본다. 특히 `eslint.config.ts`, `tsconfig.json`, `harness/common-*`, `.prettierrc`.
2. 억제 주석 증가를 본다. `eslint-disable`, `@ts-expect-error`, `@ts-ignore`, `as unknown as`, `as any`, `!`, `: any` 의 건수를 묶음 전후로 비교한다. Codex 가 "통과"라고 말해도 믿지 않는 이유가 이것이다.
3. 누적 `tsc -p` 종료 코드 0.
4. 누적 린트 필터 0건.
5. `pnpm run test`, `pnpm run test:harness`.
6. T 커밋 판정기 통과.
7. 제품 묶음은 `test:coverage`.
8. 인라인 `import { type` 0건.

위임 프롬프트에는 "샌드박스 안 테스트 실패는 EPERM 일 수 있으니 보고만 하고, 테스트를 고쳐 맞추지 마라"를 넣는다.

---

## 11. 실무 규칙

`sas-governance-guide` 판별 결과다. 9개 항목 모두 기존 규칙의 확장이고 경쟁 규칙은 없다. 표기의 "강제"는 이 phase 에서 기계가 잡는지를 뜻한다.

### 타입 위치와 이름

2절을 따른다. `interface`·`type` 이름은 PascalCase 다. 타입 전용 파일이 꼭 필요할 때만 `<도메인>Types.ts`.

- 강제: 공용 `filename-role-suffix`(다음 phase), 기존 IG1·IG6·FC1·PU1.

### `interface` 대 `type`

객체 모양은 `interface`, 유니온·교차·매핑·유틸리티·튜플·함수 시그니처는 `type`.

- 호출 시그니처 하나면 `type` 이고 오버로드가 둘 이상이면 `interface` 다. `RunGit` 은 `git.ts:481` 에서 반환이 string 과 Buffer 로 갈려 오버로드 `interface` 가 맞다.
- 인덱스 시그니처뿐이면 `Record<K, V>`.
- `interface` 값은 `Record<string, unknown>` 매개변수에 넘어가지 않는다(TS2345). 공용 함수는 `object` 나 제네릭으로 받는다.
- 강제: `consistent-type-definitions`, `prefer-function-type`, `consistent-indexed-object-style`.

### `readonly`

읽기만 하는 배열 입력은 `readonly T[]`, 반환값·출력 레코드·지역 변수는 mutable. 프로퍼티 `readonly` 수식자는 쓰지 않는다. `ReadonlyArray<T>`, `Array<T>` 표기 금지.

- 예외: 의도적으로 바꾸는 입력(`feed.ts:65,84`, `gitWalk.ts:182` 의 `stats`). 모듈 상수표는 `as const` 또는 `ReadonlySet<string>`.
- 강제: `array-type`, tsc. 붙였는지 여부는 리뷰.

### 반환 타입 명시

`export` 함수는 반드시 쓴다. 내부 함수는 재귀·타입 가드·형태 고정이 필요할 때만 쓴다. 콜백은 문맥 추론에 맡긴다.

- 재귀 내부 함수는 쓰지 않으면 TS7023 이다(`derive.ts:167`).
- 강제: 이 phase 에는 없다. 다음 phase 에 `explicit-module-boundary-types` 추가를 권장한다. 스크래치로 측정만 한다.

### `unknown` 경계

외부 값은 `unknown` 으로 받아 경계 함수 한 곳에서 좁힌다.

| 이름                                 | 뜻                                                       |
| ------------------------------------ | -------------------------------------------------------- |
| `isX(value): value is T`             | 부수효과 없음. 거짓이면 T 가 아님이 참일 때만            |
| `isX(value): boolean`                | 형식만 본다                                              |
| `assertX(value): asserts value is T` | 위반 시 throw. `function` 선언으로 쓴다(화살표는 TS2775) |
| `parseX(raw): T`                     | 원문을 값으로 변환                                       |
| `readX`·`loadX`                      | 입출력을 포함한 읽기                                     |

제네릭 `assertSchema<T>` 는 `no-unnecessary-type-parameters` 에 걸린다. 비제네릭 `function assertX` 만 통과한다.

- TS 5.5 릴리스 노트: "Explicit type predicates are no safer than a type assertion". 술어 구현은 단위 테스트로 지킨다.
- 강제: tsc strict, `no-unsafe-*`, `use-unknown-in-catch-callback-variable`.

### `any`

제품·test-utils·테스트 모두 쓰지 않는다. 정해 둔 예외는 없다. 라이브러리가 `any` 를 돌려주면 그 자리에서 타입을 붙인다.

- `findAndReplace` 콜백은 매개변수에 타입을 쓰면 위반 0이다(`wikilinkPlugin.ts:26-27`).
- `Function` 표기는 `RunGit` 으로 바꾼다(`parseVault.ts:17`, `generator.ts:31,95`).
- 강제: `no-explicit-any`, `no-unsafe-*`, `no-unsafe-function-type`, `noImplicitAny`.

### `null` 대 `undefined`

기존 런타임 값을 바꾸지 않고 그대로 타입을 적는다.

| 상황                              | 표기                   | 예                                         |
| --------------------------------- | ---------------------- | ------------------------------------------ |
| JSON 계약의 nullable              | `foo: T \| null`       | `nextCursor`, `excluded[].id`              |
| 출력 레코드에서 키가 없을 수 있음 | `foo?: T`              | `git.ts:271-272` 의 `oldPath`              |
| 키는 항상 있고 값이 없을 수 있음  | `foo: T \| undefined`  | `parse.ts:217-222`                         |
| 입력 옵션 객체                    | `foo?: T \| undefined` | `feeds.ts:104-111`, `generator.ts:127-136` |
| 함수 선택 매개변수                | `foo?: T`              | `feedCursor.ts:157`                        |

- 새 내부 함수의 "없음"은 `undefined`, JSON 계약은 `null` 이다.
- `foo?: T` + 호출부 조건부 전개는 호출부 런타임을 바꾸므로 입력 옵션에 쓰지 않는다. 출력 레코드에는 `git.ts:559-563` 처럼 쓴다.
- `no-unnecessary-condition` 이 방어 코드를 잡으면 지우기 전에 호출자를 확인한다. 실제로 그런 입력이 오면 **타입을 넓혀 런타임 방어를 유지한다**(`feedSurvival.ts:8-9`).
- 강제: `strictNullChecks`, `exactOptionalPropertyTypes`, `no-unnecessary-condition`, `no-duplicate-type-constituents`.

### 타입 단언

| 표기                    | 제품·test-utils          | 테스트                    |
| ----------------------- | ------------------------ | ------------------------- |
| `as const`, `satisfies` | 허용                     | 허용                      |
| `as T` 축소             | 금지                     | `JSON.parse` 결과, 스텁만 |
| `{…} as T`              | 금지. `const x: T = {…}` | 스텁만                    |
| `<T>x`                  | 금지                     | 금지                      |
| `!`                     | 금지                     | 금지                      |
| `as unknown as T`       | 금지                     | 8절 기준                  |

- 제품의 유일한 `as` 후보는 `Object.create(null) as Record<string, BodyDoc>`(`payloads.ts:44`)다. `__proto__` 방어라 동작을 유지한다.
- `x as string`(`string \| undefined`)은 `non-nullable-type-assertion-style`, `x!` 는 `no-non-null-assertion` 이 잡는다. 둘이 서로 막아 실제 좁히기만 남는다. 의도한 결과다.
- `!` 대체는 구조 변경과 구조분해 기본값을 먼저 쓴다. `?? 기본값` 은 안 닿는 분기를 만든다(7절 실측). 대상: `feeds.ts:148`, `parseVault.ts:91`, `feedCursor.ts:283,285`, `git.ts:289`.
- 강제: `no-non-null-assertion`, `non-nullable-type-assertion-style`. **축소 `as` 금지는 프리셋이 못 잡는다.** 호출자 리뷰와 건수 비교로 지킨다.

### 공용 규칙 대조

공용 규칙은 12개이고 `no-type-suppressions` 는 없다. 위 규칙과 어긋나는 곳은 없다.

| 공용 규칙                                       | 관계                                                                                                                                                                          |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-unapproved-suppressions`                    | 제품은 `[approval:<id>] <사유>`, 테스트의 `@ts-expect-error` 는 사유만으로 된다. `@ts-ignore`·`@ts-nocheck` 금지. `exception-ledger.md` 1절의 `[SUP-0001]` 형식은 쓰지 않는다 |
| `filename-role-suffix`, `filename-export-match` | 동거 권장안은 통과. `x.types.ts`, PascalCase 타입 파일은 위반                                                                                                                 |
| `no-reference-patterns`                         | 새 주석에 작업 참조를 넣지 않는다                                                                                                                                             |
| `no-far-relative-import`                        | harness→scripts 의 `../../` 타입 import 가 늘 수 있다. 다음 phase 별칭 결정과 맞춘다(동작 미확인)                                                                             |
| `no-test-utilities-import`                      | 제품 코드는 `test-utils` 타입을 가져오지 않는다                                                                                                                               |

sas-devc 는 `strictTypeChecked` 만 쓰고 이 저장소는 stylistic 까지 쓴다. sas-devc tsconfig 에는 `exactOptionalPropertyTypes`·`noUncheckedIndexedAccess` 도 없다. sas-devc 코드가 그렇게 쓴다는 것은 이 저장소 기준의 증거가 아니다.

### 함께 고칠 통일 대상

- `isEmptyHistory` 가 두 곳에 있다(`git.ts:720`, `feedCursor.ts:339`).
- 오류 객체 접근이 제각각이다(`error?.code`, `error.status`). 가드 하나로 모은다.

첫째는 범위 확대라 D9 로 올린다.

---

## 12. 사용자 결정 필요 항목

**계획 전에 필요한 결정**은 D1, D2, D3, D5, D6, D9 다. 나머지는 권장안을 기본으로 진행해도 된다.

### D1 `staticImportGraph` 가 `import type` 을 셀 것인가

- 배경: S 에서 파서를 TS 구문 기반으로 바꾸는 것은 필수다(조용한 누락). 그 김에 `import type` 을 계속 셀지 정한다. 거버넌스는 그대로, Codex 는 런타임 간선만 세기를 권했다.

| 안                       | 장점                                                           | 단점                                        |
| ------------------------ | -------------------------------------------------------------- | ------------------------------------------- |
| **(a) 계속 센다 (권장)** | 가드가 지금보다 느슨해지지 않는다. 타입 의존도 아래로 유지된다 | 런타임 의존이 없어도 빨간불이 날 수 있다    |
| (b) 런타임 간선만 센다   | 그래프가 Node 동작과 일치한다. 소유 위치가 자유롭다            | 가드 의미가 바뀌고 층이 타입으로 샐 수 있다 |

어느 쪽이든 `import { type X }` 는 실제 로드되므로 센다.

### D2 금지 토큰 음성 검사의 뜻

- 배경: `legacySweep`, `deadValues.guard`, `cursor.cli.contract`, `serving.costProfile` 은 원문을 검사해 타입 안의 토큰도 잡는다. 검사 의도가 코드에 명시되지 않았다.

| 안                              | 장점                                             | 단점                                               |
| ------------------------------- | ------------------------------------------------ | -------------------------------------------------- |
| **(a) 원문 금지로 유지 (권장)** | 고칠 것이 없다. 타입에도 낡은 이름이 못 들어온다 | `typeof import('node:crypto')` 같은 표기를 못 쓴다 |
| (b) 런타임 금지로 재해석        | 판정이 정확해진다                                | 검사 네 곳을 AST 로 바꿔야 한다                    |

### D3 `Frontmatter` 좁히기

- 배경: 제품 경로는 문서 스키마 검증을 돌리지 않는다. `derive.ts:55,87,93,98,99` 는 값이 맞다고 가정한다. L2 의 선행 조건이다.

| 안                                            | 장점                    | 단점                                                     |
| --------------------------------------------- | ----------------------- | -------------------------------------------------------- |
| **(a) 필드별 `typeof` + 기존 폴백 (권장)**    | 유효 문서의 동작이 같다 | 비정상 입력 동작이 조금 바뀔 수 있다. 자리마다 확인 필요 |
| (b) 파싱 경계에서 `wiki-doc.schema.json` 검증 | 가장 정확하다           | 동작·비용이 바뀌어 범위를 넘는다                         |
| (c) 유효하다고 단언 한 곳                     | 코드가 작고 동작이 같다 | 제품 축소 `as` 금지를 어긴다. 사실과 다른 타입이 흐른다  |

(a) 가 동작을 바꾼다고 판명되면 (c) 를 예외로 승인받는 것이 차선이다 **[의견]**.

### D4 "오류 0" 판정 범위와 테스트 완화

- 배경: `.mjs` 껍데기 3개는 프로젝트 서비스 파싱 오류가 난다. 테스트 완화는 `eslint.config.ts` 수정이라 사용자가 적용한다.
- 권장: 판정 범위는 tsconfig 안 `.ts` 다. 껍데기 3개는 제외한다. 테스트 완화는 넣지 않고 시작한다. H2 뒤에 남은 `no-unsafe-*` 수를 재서 필요할 때만 `no-unsafe-assignment` 하나를 `__tests__/*.test.ts` 범위로 제안한다.
- 다른 안: 처음부터 다섯 규칙을 끄면 작업은 쉽지만 미타입 코드가 숨는다.

### D5 도달 불가 대체값 표현

- 배경: `as`·`!` 금지 아래서 정규식 필수 캡처 등 약 13곳을 어떻게 쓰는가.

| 안                                                         | 장점                                    | 단점                                                               |
| ---------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------ |
| **(a) 구조분해 기본값 (권장)**                             | 단언이 없다. coverage 손실이 없다(실측) | 런타임 토큰이 바뀌어 R 커밋이다                                    |
| (b) `as RegExpExecArray & [string, string]` 국소 단언 허용 | T 커밋 유지. 런타임 무변경              | 제품 축소 `as` 예외가 생긴다. 다음 phase 규칙에서 승인 항목이 된다 |
| (c) `?? ''`                                                | 흔한 표현                               | 분기 2개가 안 닿는다(실측)                                         |

### D6 적대적 입력 표기

- 배경: 8절의 충돌이다.

| 안                                                    | 장점                                       | 단점                                 |
| ----------------------------------------------------- | ------------------------------------------ | ------------------------------------ |
| **(a) `unknown` 래퍼 안의 `@ts-expect-error` (권장)** | 오류가 사라지면 tsc 가 알린다. 건수가 작다 | 파일마다 작은 래퍼가 는다            |
| (b) 경계의 `as unknown as T` 허용                     | 줄이 짧다                                  | 신호가 없다. 어떤 규칙에도 안 잡힌다 |
| (c) 행마다 `@ts-expect-error`                         | 명시적이다                                 | 수백 건이 된다                       |

### D7 blame 무시 등록

| 안                             | 장점                                     | 단점                                      |
| ------------------------------ | ---------------------------------------- | ----------------------------------------- |
| **(a) 등록 0건 (권장)**        | 기준이 그대로다. 타입 작성 이력이 남는다 | 시그니처 줄 blame 이 타입 커밋을 가리킨다 |
| (b) codefix 전용 커밋 1개 등록 | 약 60줄의 blame 이 이전 커밋을 가리킨다  | 기준 문구를 넓혀야 한다. 값이 작다        |

### D8 `@types/hast`·`@types/mdast` 직접 선언

- 배경: `nodeLinker: hoisted` 라 지금도 해석된다. 하지만 전이 의존을 직접 import 하는 셈이다.

| 안                                             | 장점                                                     | 단점                                        |
| ---------------------------------------------- | -------------------------------------------------------- | ------------------------------------------- |
| **(a) devDependency 로 선언 (권장)**           | 매니페스트가 사실과 맞는다. 다음 phase 의 knip 과 맞는다 | 매니페스트·락파일이 바뀌어 전체 검증이 든다 |
| (b) `Parameters<typeof toString>[0]` 류로 유도 | 의존 변경이 없다                                         | 읽기 어렵다                                 |

### D9 결함과 통일 대상의 처리

- 배경: 결함 2건(`parse.ts`, `schemaValidator.ts`), `isEmptyHistory` 중복, 테스트 낡은 옵션 29건이 있다.

| 안                                                                                | 장점                             | 단점                                |
| --------------------------------------------------------------------------------- | -------------------------------- | ----------------------------------- |
| **(a) 결함은 phase 뒤 별도 작업으로 기록, 낡은 옵션은 이 phase 에서 지움 (권장)** | 이 phase 의 불변 원칙이 지켜진다 | 결함이 그동안 남는다                |
| (b) 결함을 이 phase 안 별도 커밋으로 수정                                         | 빨리 고친다. 둘 다 규모가 작다   | 동작 변경이 섞여 범위 합의와 다르다 |

기록 위치도 정해야 한다. plan 같은 임시 문서는 완료 후 보관되므로 그것만으로는 부족하다. `docs/memory` 또는 이슈 중 고른다. `isEmptyHistory` 통일은 범위 밖으로 둔다.

### D10 `no-unsafe-type-assertion`

- 권장: 이 phase 성공 기준에서 뺀다. 스크래치로 제품·test-utils 위반 수를 재서 다음 phase 입력으로 넘긴다. 다음 phase 에 제품·test-utils 범위로 켜면 `payloads.ts:44` 가 승인 1건이 된다.

---

## 13. 위험

| 위험                                              | 영향                                                    | 대응                                                           |
| ------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------- |
| 소스 텍스트 검사가 타입 표기 뒤 조용히 공허해진다 | 금지 의존·옵션 재도입을 못 잡는다                       | S 묶음을 먼저 끝낸다. 감도 사례를 넣는다                       |
| vitest 는 통과하는데 Node 에서 터진다             | 배포 CLI 실패                                           | 누적 tsc 게이트, 자식 프로세스 테스트, phase 끝 산출물 대조    |
| 전체 tsc 수치가 중간에 늘어난다                   | 진행을 오판한다                                         | 누적 집합 종료 코드로 본다                                     |
| `prefer-nullish-coalescing` 기계 적용             | `''`·`0` 에서 값이 달라진다                             | 자리별 판단. `--fix` 금지. 규칙은 제안만 낸다                  |
| `no-unnecessary-condition` 을 따라 방어 코드 삭제 | 비정상 입력 동작이 바뀐다                               | 호출자 확인. 입력이 오면 타입을 넓힌다                         |
| `restrict-template-expressions` 의 `String(n)`    | 건수가 많다. 현재 606건 중 숫자 비중은 미상             | 프리셋 그대로 간다. sas-devc 설정에도 완화가 없다. R 커밋      |
| 런타임 코드 추가로 분기 coverage 하락             | 하한 76 여유 7.85                                       | 구조분해 기본값을 쓰고 제품 묶음마다 잰다                      |
| `require-await` 수정으로 `async` 제거             | 반환이 Promise 가 아니게 된다. `main().catch` 가 깨진다 | `wiki.ts`·`checkDocIds.ts`·`feeds.ts` 3곳은 호출부와 함께 본다 |
| `no-unused-vars` 의 `_` 접두 인자                 | 삭제 시 위치 인자 의미가 바뀐다                         | 위치 인자는 유지 방법을 먼저 본다                              |
| 위임자가 `as`·`@ts-expect-error` 로 통과시킨다    | 타입이 거짓말한다. 프리셋이 못 잡는다                   | 호출자 건수 비교(10절)                                         |
| Codex 샌드박스 EPERM 으로 테스트를 잘못 고친다    | 테스트 훼손                                             | 프롬프트에 금지. 호출자 재실행                                 |
| `pre-push`·CI 가 `test:harness` 를 안 돌린다      | harness 회귀가 숨는다                                   | 묶음마다 수동 실행                                             |
| 전역 훅이 커밋을 막는다                           | 진행 정지                                               | 사용자에게 훅 상태를 먼저 확인                                 |
| 스키마와 손으로 쓴 타입의 어긋남                  | 타입이 사실과 달라진다                                  | 키 표 `satisfies`, 기존 값 테스트                              |
| TS 7 전환                                         | codefix·typescript-eslint 호환 없음                     | 이 phase 는 6.0.3 고정                                         |

---

## 14. 미확인 항목

- 타입 적용 뒤의 순감소량, 두 번째 물결 규칙의 실제 건수. 사본 실험은 경향만 준다.
- `restrict-template-expressions` 606건 중 타입이 생긴 뒤 남을 숫자 건수.
- `no-floating-promises` 가 동적 import 타입 연결 뒤 새로 낼 건수. 지금 1건은 `any` 가 가린 값일 수 있다.
- Node 24.15.0 하한 바이너리 실행. 실측은 24.22.1 이다.
- `feedCursor.ts`·`parseVault.ts` `= {}` 기본값의 타입 전용 해법 성립 여부.
- 호출자 전수 확인: `refs: undefined` 등 방어 코드 대상 입력.
- 공용 `no-far-relative-import`·`no-test-utilities-import` 의 `import type` 실제 동작. 소스·문서만 읽었다.
- 공용 `testFiles` 패턴이 `test-utils` 를 포함하는지. 다음 phase 설정에 달렸다.
- 샌드박스 안 ESLint 실행 가능 여부.
- 전역 훅 `pre:bash:commit-quality` 의 현재 상태.
- Vite 8 Oxc 에서 `v8 ignore` 주석 보존 조건.
- `json-schema-to-ts`·ajv·typebox 의 TS 6 공식 호환 선언. 컴파일 통과만 확인했다.
- TS 7 의 두 codefix 부재를 유지보수자가 명시한 문장.
- `as unknown as T` 를 직접 서술한 TS 공식 문장, typescript-eslint 의 테스트 전용 지침. 찾지 못했다.
- 적대적 입력의 동적 생성 총수. 284 는 고정 입력 최소값이다.
- Windows 호스트. 이 phase 의 모든 실측은 컨테이너다.

### 조사 절차 기록

- Serena 심볼 도구는 위임 프롬프트에 명시했으나 거버넌스 실행에는 도구가 없었고, 메인은 TS 컴파일러 API·`rg` 로 그래프를 만들었다.
- 파일:줄 표는 위임 결과다. 대표 지점과 결함 2건은 메인이 직접 대조·재현했다. 전 항목 대조는 아니다.

---

## 15. 출처

- Node.js TypeScript 문서: https://nodejs.org/docs/latest-v24.x/api/typescript.html
- amaro: https://github.com/nodejs/amaro
- swc `swc_ts_fast_strip`: https://github.com/swc-project/swc/tree/main/crates/swc_ts_fast_strip
- TypeScript 5.8: https://devblogs.microsoft.com/typescript/announcing-typescript-5-8/
- TypeScript 6.0: https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/
- TypeScript 7.0: https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/
- TypeScript 3.9 `@ts-expect-error`: https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-9.html
- TypeScript Everyday Types: https://www.typescriptlang.org/docs/handbook/2/everyday-types.html
- `exactOptionalPropertyTypes`: https://www.typescriptlang.org/tsconfig#exactOptionalPropertyTypes
- `annotateWithTypeFromJSDoc` 소스: https://github.com/microsoft/TypeScript/blob/main/src/services/codefixes/annotateWithTypeFromJSDoc.ts
- typescript-go 이슈 #4005: https://github.com/microsoft/typescript-go/issues/4005
- typescript-eslint 설정: https://typescript-eslint.io/users/configs/
- typescript-eslint 규칙: https://typescript-eslint.io/rules/
- typescript-eslint 의존 버전: https://typescript-eslint.io/users/dependency-versions/
- typescript-eslint 파서: https://typescript-eslint.io/packages/parser/
- @vitest/eslint-plugin `unbound-method`: https://github.com/vitest-dev/eslint-plugin-vitest/blob/main/docs/rules/unbound-method.md
- Vitest 마이그레이션: https://github.com/vitest-dev/vitest/blob/v4.1.12/docs/guide/migration.md
- Vitest coverage: https://github.com/vitest-dev/vitest/blob/v4.1.12/docs/guide/coverage.md
- Vitest 타입 테스트: https://github.com/vitest-dev/vitest/blob/v4.1.12/docs/guide/testing-types.md
- ast-v8-to-istanbul: https://github.com/AriPerkkio/ast-v8-to-istanbul
- Vite 기능: https://github.com/vitejs/vite/blob/main/docs/guide/features.md
- Oxc 변환기: https://oxc.rs/docs/guide/usage/transformer/typescript.html
- ts-migrate: https://github.com/airbnb/ts-migrate
- ts-morph 이슈 #1621: https://github.com/dsherret/ts-morph/issues/1621
- jscodeshift: https://github.com/meta/jscodeshift
- json-schema-to-ts: https://github.com/ThomasAribart/json-schema-to-ts
- json-schema-to-typescript: https://github.com/bcherny/json-schema-to-typescript
- ajv: https://github.com/ajv-validator/ajv
- zod JSON Schema: https://github.com/colinhacks/zod/blob/v4.6.7/packages/docs/content/json-schema.mdx
- typebox: https://github.com/sinclairzx81/typebox
- valibot: https://github.com/open-circle/valibot
- git blame: https://git-scm.com/docs/git-blame
- dependency-cruiser 규칙 문서: https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md

---

## 16. 리서치 뒤 결정과 추가 실측

12절 결정 결과다. 이 절이 앞 절과 다르면 이 절이 우선한다.

| 항목 | 결과                                                                          |
| ---- | ----------------------------------------------------------------------------- |
| D1   | **정적 의존 검사를 지우고 런타임 로드 검사로 합친다.** 12절의 두 안이 아니다  |
| D2   | (a) 원문 금지 유지                                                            |
| D3   | (a) 필드별 `typeof` + 기존 폴백                                               |
| D4   | 권장안. `.mjs` 껍데기 3개 제외, 완화 없이 시작                                |
| D5   | (a) 구조분해 기본값                                                           |
| D6   | (a) `unknown` 래퍼 안의 `@ts-expect-error`                                    |
| D7   | (a) 등록 0건                                                                  |
| D8   | (a) devDependency 로 선언                                                     |
| D9   | **(b) 결함 2건을 이 phase 안 별도 커밋으로 수정한다.** 7절의 격리 처리를 대체 |
| D10  | **`no-unsafe-type-assertion` 을 테스트까지 전부 켠다.** 권장안과 다르다       |

### D1 재검토

**[사실]** `import-x/no-restricted-paths`(4.17.1)를 실제로 돌렸다. 대상은 `render.ts` 를 금지한 진입점 다섯 형태다.

| 형태                         | 판정    |
| ---------------------------- | ------- |
| 정적 import                  | 잡음    |
| 재export                     | 잡음    |
| `import type`                | 잡음    |
| 동적 `await import()`        | 잡음    |
| 건너건너(entry → mid → 금지) | 못 잡음 |

- 이 저장소는 동적 import 를 의도해서 쓴다(`scripts/feeds.ts:205`, `scripts/lib/generator.ts:54,116`). 전이 폐쇄가 목적인 검사를 이 규칙만으로 대신할 수 없다. 직접 간선 금지의 보완재로는 쓸 수 있다.
- **[사실]** dependency-cruiser 규칙 문서는 `reachable: true` 로 건너건너 의존을 막는 예를 든다. `via`·`viaOnly` 의 `dependencyTypesNot` 은 순환 규칙에서 설명한다. 동적 import 를 빼는 조합이 `reachable` 에 되는지는 확인하지 못했다.
- **[사실]** `scripts/__tests__/serving.costProfile.test.ts` 의 TR3′·TR5′ 는 자식 프로세스의 V8 coverage URL 로 실제 로드를 잰다. TR3′ 은 `feeds` 히트 실행에서 `render`·`derive`·`parseVault`·`node_modules` 0건을 단언한다.
- **[추론]** ESM 정적 import 는 실행 전에 모두 로드되므로, 어떤 실행의 로드 집합이든 진입점의 정적 폐쇄를 포함한다(`import type` 은 지워진다). 그래서 FC1 은 TR3′ 이 이미 덮는다. 변이 시험으로 확인하는 것이 구현 과제다.
- **[사실]** `summary` 는 `runSummaryGenerator` 로 정상 실행마다 `parseVault`·`render` 를 로드한다. PU3 이 이를 요구한다. IG1·IG6 이 아끼는 경로는 인자 오류로 일찍 끝나는 실행뿐이다.
- 잃는 것은 실패 메시지의 사슬 표시와 타입 간선 감시다.

### D10 범위 실측

**[사실]** 기준 커밋에서 규칙을 얹어 재면 위반 0건이다(198파일). 코드에 단언이 없어서다. 프로브에서는 다음이 모두 위반이었다.

| 코드                                                  | 메시지 요지     |
| ----------------------------------------------------- | --------------- |
| `JSON.parse(text) as Doc`                             | any 에서의 단언 |
| `value as Doc` (`value: unknown`)                     | 더 좁은 타입    |
| `value as unknown as Doc`                             | 더 좁은 타입    |
| `(await import(url)) as typeof import('./render.ts')` | any 에서의 단언 |
| `Object.create(null) as Record<string, Doc>`          | any 에서의 단언 |

`as const`, `satisfies` 는 통과했다. 그러므로 5절·8절·11절의 테스트 관용구 `JSON.parse(x) as T`, `typeof import` 표기, `expect.any(…) as T` 는 쓸 수 없고, `scripts/lib/payloads.ts:44` 는 대안을 찾거나 사용자 판단이 필요하다. `as unknown as` 금지는 범위 안에서 기계가 잡는다.
