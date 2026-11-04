# 이름 규칙 정본

이 문서는 ts-strict-lint-migration PRD가 확정하는 이름 규칙의 정본이다. 부모 규칙 문서(`convention-harness-unification/rules.md`)가 이 저장소에 없고, 기존 합의(R-B1·R-B2a·R-B2b·R-B2c·R-N14·R-N15·R-N17 등)의 문장과 저장소 실물만으로 재구성했다. 전환으로 확장자는 `.mjs`→`.ts`, `.test.mjs`→`.test.ts`가 된다. 이 문서를 채택하면 부모 규칙 참조는 끊어야 한다.

표기: **확정**은 사용자가 정한 것, **초안**은 조사로 재구성한 안이며 phase plan에서 확정한다, **미결**은 사용자 판단이 남은 항목(기본안 포함)이다.

## 0. sas-devc 우선 기준 (2026-11-04)

Phase 4의 강제 수단은 sas-devc 공용 하네스(`harness/common-ts`)다. 이 문서의 강제 수단·정규식과 어긋나면 공용 규칙이 우선한다. 규칙의 뜻과 소비자 값(루트, 종류 낱말, 금지 낱말)은 이 문서가 계속 소유한다. Phase 2 결정으로 아래 항목이 이 문서의 뒤 절보다 우선한다.

| 항목                      | 이전                              | 이후                                                                                  |
| ------------------------- | --------------------------------- | ------------------------------------------------------------------------------------- |
| 하네스 파일 표기(R-B1)    | kebab-case                        | camelCase. kebab은 폴더에만 쓴다. 3절 KEBAB 정규식은 쓰지 않는다                      |
| 테스트 주제 조각          | 하네스는 kebab 허용               | 영문자·숫자만(공용 `test-filename` 고정)                                              |
| `__fixtures__`(R-N14)     | 이름 예외                         | 린트 대상 코드를 두지 않는다. JSON 같은 데이터만 둔다(공용 폴더 예외는 `__tests__`뿐) |
| 자식 프로세스 대상(R-N15) | 미결                              | `scripts/test-utils/atomicStress.ts` 예외 1건                                         |
| 금지 낱말                 | `smoke`·`plumbing` 등             | `probe`·`hardening` 추가                                                              |
| 테스트 이름 강제 수단     | `vitest/consistent-test-filename` | 공용 `test-filename`. 같은 범위에 둘을 함께 켜지 않는다                               |
| 집행 테스트 위치          | `harness/<분야>/` 미정            | `harness/enforce/`. sas-devc `src/harness/`는 작성 예제일 뿐이다                      |
| 도우미 수(1절)            | 21개 + 1개                        | 20개 + 1개(실측 정정)                                                                 |

## 1. 확정 사항

| 항목        | 내용                                                                                                                                                                                                                              |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 적용 범위   | 계약 R-B1·R-B2a를 **엄격 적용**한다. 일반 테스트의 대상·주제는 camelCase이며, 현실의 kebab 주제를 허용하도록 규칙을 개정하지 않는다                                                                                               |
| 개명 대상   | `scripts` 테스트 위반 76개(103개 중 27개만 통과), `scripts/lib`의 kebab 모듈 13개와 CLI `check-doc-ids`, `scripts/__tests__/helpers` 도우미 21개 + `scripts/lib/__tests__/helpers` 1개. harness 쪽은 보호 해제 후 측정해 포함한다 |
| 도우미 처리 | 2개 이상 테스트가 쓰면 `test-utils/`, 하나만 쓰면 해당 테스트 안으로 옮긴다                                                                                                                                                       |
| 자동화      | 린트로 가능한 것은 린트, 파일 간 대조가 필요한 것은 가드 테스트                                                                                                                                                                   |
| 정본 위치   | 이 문서. 규칙이 바뀌면 이 문서와 강제 수단(린트 설정·가드)을 같이 바꾼다                                                                                                                                                          |

## 2. 규칙 표

| ID        | 규칙 문장(.ts 반영)                                                                                                                                                                                                                                                            | 강제 수단                                                                                                                                                                                                                                                                                                                                       | 예외                                                                                                                                                                                                                                                      | 분류                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| **R-B1**  | 일반 모듈(`scripts/**`, CLI 진입점, `scripts/test-utils` 포함)은 camelCase, 하네스 파일(`harness/**`)은 kebab-case, 폴더는 모두 kebab-case. `__tests__`·`__fixtures__`는 이름 예외                                                                                             | 파일명: `unicorn/filename-case`를 `files` 별로 — scripts `{ case: 'camelCase', checkDirectories: false }`, harness `{ case: 'kebabCase', ignore: [/^__(tests\|fixtures)__$/] }`. 폴더 kebab: 가드 테스트(unicorn 옵션은 파일명·폴더명에 같이 걸려 camel 파일과 kebab 폴더를 규칙 하나로 표현할 수 없다)                                         | 도구가 이름을 정하는 파일(`eslint.config.*`·`vitest*.config.*`·`knip.config.*`·`tsconfig.json`·`package.json`)은 단어 하나라 통과. 데이터 JSON(`scripts/schema/*.schema.json` 등)의 케이스는 **미결**(기본안: 현행 유지). 허용 목록은 가드 한 곳에만 둔다 | 파일명=린트, 폴더명=가드      |
| **R-B4**  | `helpers` 폴더 금지                                                                                                                                                                                                                                                            | `vitest/consistent-test-filename`의 `allTestPattern`이 `__tests__` 하위 폴더를 잡고, 파일 트리 가드로 `**/helpers/` 금지                                                                                                                                                                                                                        | 없음                                                                                                                                                                                                                                                      | 린트+가드                     |
| **R-B2a** | 테스트 파일명 `<대상>(.helpers)?(.<주제>)*(.<종류>)*.test.ts`. 종류는 render·contract·source-scan·guard·seam·flow·build·i18n·a11y만, source-scan은 맨 끝. 일반 테스트의 대상·주제는 camelCase, 하네스 테스트는 kebab-case. 종류 낱말과 종류처럼 보이는 낱말은 주제로 쓰지 못함 | `vitest/consistent-test-filename`(`pattern`·`allTestPattern`, 전체 경로에 정규식 적용 — Windows 호스트 훅에서는 `[\\/]` 필요). 정규식 초안은 3절. 규칙은 모든 `.ts`에 등록해야 `__tests__` 밖의 `x.test.ts`도 잡는다                                                                                                                            | 하네스의 kebab 대상·주제. 금지 낱말 목록의 범위는 **미결**(문법상 `.smoke` 등도 "한 낱말 주제"로 합법이기 때문)                                                                                                                                           | 린트                          |
| **R-B2b** | 단일 소스 테스트의 `<대상>`은 소스 기본 이름과 대소문자까지 일치. 여러 소스를 다루는 테스트는 확인하는 일로 명명                                                                                                                                                               | 가드 테스트(파일 사이 대조): ① 대상이 모듈 이름과 대소문자 무시로 같은데 정확히는 다르면 실패 ② 대상이 모듈 이름과 같으면 그 테스트가 해당 모듈을 import 하는지 확인 ③ 대상이 모듈 이름이 아니면 여러 소스로 간주. import 경로 대소문자는 tsc `forceConsistentCasingInFileNames`가 정본(Windows 호스트 파일시스템은 대소문자를 구분하지 않는다) | 하네스의 대상 이름 예외(해석 **미결**). "단일 소스" 판정 방식도 **미결**                                                                                                                                                                                  | 가드+사람 판단                |
| **R-B2c** | 계획 단계·진행 이력 식별자(P3, v3p1, Phase, Task n 등)를 테스트 파일명과 `describe/it/test` 제목에 넣지 않음                                                                                                                                                                   | 파일명: 정규식 부정 전방탐색. 제목: `vitest/valid-title`의 `mustNotMatch`. 주석·문자열(임시 문서 인용 금지 포함)은 배포된 규칙이 없어(`unicorn/comment-content`는 치환 목록 방식) 커스텀 가드 필요                                                                                                                                              | 오탐은 가드 허용 목록에 근거와 함께. 사례 ID(`LS1:` 등, 제목 약 299개)가 금지 대상인지, 본문 주석의 임시 문서 인용과 제품 코드 주석까지 포함하는지 **미결**                                                                                               | 린트(파일명·제목)+가드(주석)  |
| **R-N13** | 한 기능만 쓰는 코드는 그 기능 옆, 실제 소비처 둘 이상일 때만 공용 위치. 의미 없는 `util(s)`·`helper(s)`·`common`·`misc` 파일 금지                                                                                                                                              | 이름 금지: 파일 트리 가드. 소비처 2개 이상: import 그래프 가드(적용 위치 **미결**). 소비처 0: knip                                                                                                                                                                                                                                              | `test-utils`(고정 이름)                                                                                                                                                                                                                                   | 가드+사람 판단                |
| **R-N16** | 한 기능의 보조 함수 모음은 `<이름>.helpers.ts`로 `<이름>.ts` 옆에. 책임 이름이 있는 모듈을 일괄 helpers로 개명하지 않음                                                                                                                                                        | 가드: `*.helpers.ts`마다 같은 폴더에 `<이름>.ts` 존재. 일괄 개명 금지는 사람 리뷰                                                                                                                                                                                                                                                               | 없음                                                                                                                                                                                                                                                      | 가드+사람 판단                |
| **R-N14** | 테스트는 대상 분야 옆 `__tests__/` 바로 아래에 종류 구분 없이. `__tests__` 안 하위 폴더 금지, `.test.ts`는 `__tests__` 밖에 두지 않음. 정적 테스트 데이터는 대상 옆 `__fixtures__/`(`__tests__`와 형제)                                                                        | `.ts`: `consistent-test-filename`의 `allTestPattern`. 린트 밖 파일(json 등): 파일 트리 가드                                                                                                                                                                                                                                                     | `__fixtures__` 안 하위 폴더 허용 여부 **미결**. `.prettierignore`의 픽스처 경로 갱신 필요                                                                                                                                                                 | 린트+가드                     |
| **R-N15** | 한 테스트만 쓰는 도우미는 파일 안, 둘 이상이 공유하면 `scripts/test-utils/` 또는 `harness/test-utils/`. `__tests__` 안 도우미 파일 금지. 제품 코드→테스트 도우미 import 금지. 기능 테스트→하네스 import 금지. 테스트끼리 import 금지                                           | import 방향: `import-x/no-restricted-paths` zones(4절). 공유 수 2개 이상: 가드(knip은 "2개 이상"을 판정하지 못한다). `__tests__` 안 도우미: `consistent-test-filename`                                                                                                                                                                          | 정당한 예외 후보: 자식 프로세스로 띄우는 드라이버·PATH shim은 소비 테스트가 하나여도 별도 파일이 필요(예: 동시성 스트레스 드라이버). `test-utils`에 두고 가드 허용 목록에 "spawn 대상" 근거를 기록하는 안 — **미결**                                      | 린트+가드                     |
| **R-N17** | 소스 원문을 읽어 검사하는 테스트에는 종류 `.source-scan`을 맨 끝에. 하네스 예외 유지                                                                                                                                                                                           | 위치(맨 끝): 정규식. "원문을 읽으면 `.source-scan`"은 커스텀 가드(휴리스틱)                                                                                                                                                                                                                                                                     | "범위 규칙" 원문 부재 → 내용과 하네스 예외의 뜻 **미결**                                                                                                                                                                                                  | 린트+가드+사람 판단           |
| **R-N18** | 보호된 하네스 소유 원칙: `harness/**`는 분야별로 사용자가 소유, 에이전트는 쓰지 않음, 새 검사 분야도 `harness/<분야>/`                                                                                                                                                         | 에이전트 쪽: 기존 경로 보호 훅. 사람 쪽: 리뷰. 선택: 원장·하네스를 바꾸는 커밋에 사용자 서명을 요구하고 CI가 검증하는 안 — **미결**(새 절차)                                                                                                                                                                                                    | 없음                                                                                                                                                                                                                                                      | 기계적 판별 불가(훅으로 일부) |

추가 미결: 폴더 kebab 강제를 가드로 둘지 `eslint-plugin-check-file`(3.3.2, 글롭별 패턴·폴더 규칙 지원)을 들일지. 기본안은 가드(판정 중복을 피하려 도구를 더 들이지 않는다).

## 3. R-B2a 정규식 초안과 현실 대조

`vitest/consistent-test-filename`에 넣을 문자열(JS `RegExp.source`):

```text
ALL (allTestPattern, 두 영역 공통)
(?:^|[\\/])__tests__[\\/]|\.(?:test|spec)\.[cm]?[jt]sx?$

GENERAL (scripts/** 의 pattern)
(?:^|[\\/])__tests__[\\/](?![^\\/]*(?:^|[.\-])(?:[pP]\d+|v\d+p\d+|[pP]hase\d*|[tT]ask\d+)(?=[A-Z.\-]|$))[a-z][a-zA-Z0-9]*(?:\.helpers)?(?:\.(?!(?:render|contract|guard|seam|flow|build|i18n|a11y|source-scan|helpers|smoke|plumbing|verify|regression|e2e|unit|integration|spec|tests?)\.)[a-z][a-zA-Z0-9]*)*(?:\.(?:render|contract|guard|seam|flow|build|i18n|a11y))*(?:\.source-scan)?\.test\.ts$

KEBAB (harness/** 의 pattern): GENERAL 과 같고 대상·주제 조각만 [a-z][a-z0-9]*(?:-[a-z0-9]+)*
```

- 실측(스크래치 스크립트): 현재 `scripts`의 `*.test.mjs` 103개를 `.ts`로 바꿔 넣으면 27개 통과, 76개 실패. 실패 대부분은 일반 테스트의 kebab 주제·대상(예: `git.special-paths`, `feed-cursor`, `cli-contract`, `build.entry-guard`), 접미 위반 17개(`plumbing` 6, `smoke` 3, `verify` 8), 계획 식별자 5개(`build.p3~p6-plumbing`, `build.v3p1-plumbing`; camelCase로 바꿔도 잡힌다).
- 합법 예: `derive.filenameTitle`, `git.historyRunner`, `wikiDocSchema.contract.source-scan`, `deadValues.guard`, `derive.render.seam`(종류 두 개).
- 하네스 쪽 알려진 12개 이름(예: `document-integrity.deadlinks`, `document-state.audit-boundary`, `document-rules.guard`, `test-selection.contract`, `git-hooks.contract`)은 KEBAB에 대입하면 모두 합법이다. `document-rules.source-scan.guard`는 source-scan이 맨 끝이 아니라 위반이다.
- 이 정규식은 초안이다. 금지 낱말 목록(`smoke|plumbing|verify|regression|e2e|unit|integration|spec|tests?`)의 범위가 미결이므로 Phase 4에서 확정하고, 확정 전에 현재 파일 전체와 harness 파일 목록에 대입해 통과 수를 다시 센다.

## 4. `import-x/no-restricted-paths` zones 초안 (R-N15)

```ts
zones: [
  {
    target: './scripts',
    from: './harness',
    message: '기능·기능 테스트는 하네스를 import 하지 않는다',
  },
  {
    target: ['./scripts/*.ts', './scripts/lib/*.ts'],
    from: [
      './scripts/test-utils',
      './scripts/__tests__',
      './scripts/lib/__tests__',
      './scripts/__fixtures__',
    ],
    message: '제품 코드에서 테스트 도우미 import 금지 (R-N15)',
  },
  {
    target: './harness/!(test-utils)/*.ts',
    from: ['./harness/test-utils', './harness/*/__tests__/**'],
  },
  { target: ['./scripts/test-utils/**', './harness/test-utils/**'], from: ['./**/__tests__/**'] },
  {
    target: './**/__tests__/**',
    from: './**/*.test.ts',
    message: '테스트끼리 import 금지: 공유는 test-utils (R-N15)',
  },
]
// 하네스 → scripts 의 파서·Git·렌더 import 는 허용
```

`from`이 glob뿐이면 `except`도 glob이어야 한다. import 해석에 의존하므로 해석 실패 import는 조용히 무시된다. `.ts` 경로 해석에 TS resolver가 필요한지는 검증되지 않았다(Phase 4에서 실측).

## 5. 개명 실행 원칙 (Phase 2 입력)

- 개명은 `.mjs`→`.ts` 확장자 전환과 한 커밋에서 하되 "개명 + 경로 지정자 기계 치환, 타입 작업 없음"이다. 시뮬레이션(scripts 154개)에서 git rename 유사도는 최저 80%였다.
- R-B2b에 맞추려면 `scripts/lib` kebab 모듈을 camelCase로 개명할 때 해당 모듈을 대상으로 삼는 테스트의 `<대상>`도 같이 바꾼다.
- 도우미 이동·인라인은 내용 변경이 커서 rename 감지를 해친다. 개명 커밋과 분리하는 방안을 phase plan에서 확정한다.
- 기계 치환은 따옴표로 끝나는 리터럴·import/export 지정자·`new URL`·동적 import로 한정한다. 남는 주석 약 490줄과 코드 줄 약 66건(`'node scripts/feeds.mjs --count 40'` 같은 단언 문자열, `/\.mjs/` 정규식, 테스트 제목)은 사람이 검토한다.

## 6. 이번 전환으로 새로 정하는 컨벤션

타입 도입으로 생기는 규칙은 아직 정본이 없다. 아래는 권장 문장이며 강제 수단은 린트 판정표(Phase 4)로 고정한다. 순위는 P0 필수, P1 권장, P2 선택이다.

| 순위 | 결정                             | 권장 문장                                                                                                                                                                                                                | 강제                                                                                                                                   |
| ---- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| P0   | 타입 전용 import                 | 타입만 쓰는 import·export는 `import type`/`export type`. 정본은 tsc `verbatimModuleSyntax`                                                                                                                               | tsc + `consistent-type-imports`(autofix 목적으로 둘 다 켬)                                                                             |
| P0   | `any`·단언·`!`                   | 명시적 `any` 금지, `!` 금지, 외부 데이터는 `unknown`으로 받아 검증                                                                                                                                                       | `no-explicit-any`, `no-non-null-assertion`(strict), `consistent-type-assertions`. 선택: `no-unsafe-type-assertion`(프리셋 밖) **미결** |
| P0   | 오류 타입                        | catch 변수 `unknown`, Error만 throw·reject                                                                                                                                                                               | tsc strict, `use-unknown-in-catch-callback-variable`, `only-throw-error`, `prefer-promise-reject-errors`                               |
| P0   | 무시된 프로미스                  | await·return·`void` 표기 중 하나. 테스트의 비동기 expect는 반드시 await                                                                                                                                                  | `no-floating-promises`(`ignoreVoid` **미결**), `no-misused-promises`, `vitest/valid-expect`, `valid-expect-in-promise`                 |
| P0   | 테스트의 `no-unsafe-*` 완화 경계 | 완화는 `**/__tests__/*.test.ts`에만, `test-utils`는 완화하지 않고 타입이 있는 읽기 도우미를 둔다. 대상 규칙은 전환 후 실측해 최소화(후보: `no-unsafe-assignment`·`no-unsafe-member-access`). 원장에 설정형 항목으로 등록 | `eslint.config`의 `files` 범위 + 원장 가드                                                                                             |
| P0   | 설정 파일 확장자                 | 모든 설정 `.ts`(`vitest*.config.ts`, `knip.config.ts`). `eslint.config.ts`는 `jiti >= 2.2.0`이 필요하며 Node 네이티브 TS 설정 로딩은 unstable 플래그다. 안정 경로는 `eslint.config.mjs` 유지 또는 jiti 추가 — **미결**   | 파일 트리 가드                                                                                                                         |
| P1   | 타입 선언 위치                   | 쓰는 모듈 안, 둘 이상이 쓰면 R-N13에 따라 공용. `types/` 폴더·자기 코드 `*.d.ts` 금지                                                                                                                                    | 파일 트리 가드, `triple-slash-reference`, `no-namespace`                                                                               |
| P1   | type 대 interface                | 객체 모양은 `interface`(`stylisticTypeChecked` 기본), union·매핑은 `type`                                                                                                                                                | `consistent-type-definitions`                                                                                                          |
| P1   | 이름 규약                        | 타입류 PascalCase, 변수·함수 camelCase, 모듈 상수 UPPER_CASE 허용(기존 관행)                                                                                                                                             | `@typescript-eslint/naming-convention`(프리셋 밖, 직접 설정)                                                                           |
| P1   | `process.env` 접근               | 경계 모듈 한 곳에서만 읽고 타입이 있는 값으로 넘김(현재 두 곳)                                                                                                                                                           | 코어 `no-restricted-properties` + 허용 파일 원장                                                                                       |
| P1   | JSON                             | 런타임 JSON은 기존대로 fs로 읽고 스키마 검증, 정적 import 속성은 쓰지 않음                                                                                                                                               | `unicorn/prefer-json-import`가 켜져 있으면 끄고 사유 기록                                                                              |
| P1   | 배럴 파일                        | 다시 내보내기만 하는 파일 금지                                                                                                                                                                                           | `unicorn/no-barrel-files`(`recommended`에서는 꺼져 있어 직접 켬)                                                                       |
| P2   | JSDoc 타입 표기                  | 전환 뒤 JSDoc 중괄호 타입 금지(현재 31개 파일 134개)                                                                                                                                                                     | `eslint-plugin-jsdoc` 또는 가드(새 도구, 판별 필요)                                                                                    |
| P2   | `null`                           | API payload의 `null`은 유지(제품 129곳)                                                                                                                                                                                  | `unicorn/no-null`을 끄고 사유 기록                                                                                                     |
| P2   | CLI 종료                         | CLI 진입점만 `process.exit` 허용                                                                                                                                                                                         | `unicorn/no-process-exit` + 허용 경로                                                                                                  |
| P2   | 주석 스타일                      | 기존 한국어 수동 줄바꿈과 `/** 한 줄 */` 유지                                                                                                                                                                            | `single-line-block-comment-style`을 끄고 사유 기록                                                                                     |

## 7. 가드 테스트와 린트의 분담 원칙

- 이름·위치처럼 정적으로 강제할 수 있는 것은 테스트가 아니라 린트·가드 한 곳에서만 검사한다. 같은 제약을 테스트 단언으로 중복 검증하지 않는다.
- 파일 간 대조(R-B2b), 파일 트리(폴더 kebab, `helpers` 금지, `*.helpers.ts` 짝), import 그래프(소비처 수)는 `harness/`의 가드 테스트로 둔다. 가드의 허용 목록은 근거와 함께 한 곳에만 둔다.
- 가드는 필터 결과가 비었을 때 통과하지 않도록 `length > 0` 단언을 둔다.
- 가드와 린트 설정의 변경은 규칙 판정표(G1~G7)와 R11 원장의 대상이다([toolchain.md](toolchain.md), [exception-ledger.md](exception-ledger.md)).
