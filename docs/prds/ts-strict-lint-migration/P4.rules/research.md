# Phase 4 rules 구현 리서치

조사일 2026-11-06. 기준 커밋 `8a75cbb`(브랜치 `feat/ts-strict-lint-migration`), 공용 하네스 sas-devc `dd5bb4d`. 대상은 ESLint 10.13, TypeScript 6.0.3, typescript-eslint 8.72, eslint-plugin-unicorn 79.0.0, `@vitest/eslint-plugin` 1.6.28이다.

표기: **[사실]** 파일·문서에서 읽은 것, **[실측]** 이번에 돌려 확인한 것, **[추론]** 사실에서 이끈 판단, **[의견]** 선택 권고다. 사용자 판단이 남은 곳은 `U번호`로 표시하고 2절에 모았다.

측정은 저장소가 아니라 `git -c safe.directory='*' clone /workspace <dir>`로 만든 스크래치패드 복사본에서 했다. 복사본의 `node_modules`는 저장소 쪽 심볼릭 링크이고, 파생 설정은 `harness/common-{ts,hooks,scripts}`를 ignore한다. 재현 명령은 부록 C에 있다.

**주의 [실측]**: 복사본에서 `pnpm exec`·`pnpm run`을 쓰면 pnpm이 의존성 상태 검사로 `pnpm install`을 돌려 modules 디렉터리를 지우려 한다(`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`). 심볼릭 링크라 실제 `node_modules`가 대상이다. TTY가 없어 멈췄지만 `CI=true`를 주면 지워질 수 있다. 복사본에서는 `./node_modules/.bin/<도구>`만 부른다.

## 1. 결론 요약

1. **이름 규칙은 이미 공용과 맞는다.** 소비자 값으로 돌리면 파일명·폴더·역할 접미·export 일치·테스트 문법 위반이 모두 0건이다(202파일, 테스트 141개).
2. **어긋남은 이름 밖에 있다.** 공용 규칙 위반은 주석 952, 테스트 제목 157(사례 ID 패턴까지 넣으면 549), 먼 상대 import 171, Vitest 수명 주기 49, 억제 표지 5, 저장소 열거 1건이다. 저장소 검사는 대상 없는 테스트 49, 파일을 건너 겹치는 사례 ID 11~13, 소스 읽기 표지 누락 99건이다.
3. **G1·G5·G6 전수 잠금은 공용 철학과 충돌한다.** `rule-decisions`는 선별 일지이지 전수 잠금이 아니다. 권장은 포기하고 정확 버전 고정과 `explicit-rules`로 목적을 대신하는 것이다(U1).
4. **`eslint.config.ts`는 구조를 바꿔야 한다.** 지금의 `export const typed = …; export default typed`는 `rule-decisions`가 읽지 못한다. `harness/common-*`를 ignore하지 않아 파싱 오류 292건이 나고, `.mjs` 껍데기 3개도 파싱 오류를 낸다.
5. **unicorn 3,115건 중 대부분은 설정으로 사라진다.** 끔·옵션 변경 뒤 자동 수정 대상은 70파일 +199/−214줄이고 tsc 0, 테스트 1,329+280 통과, 산출물 11종이 같다[실측]. 끄지 않고 `--fix`를 돌리면 188파일 +6,099/−5,366줄이고 소스 읽기 테스트 4건이 깨진다.
6. **플러그인**: regexp·`eslint-config-prettier`·`eslint-import-resolver-typescript`는 채택, sonarjs는 사용자 판단(U10), promise는 보류, n은 비채택을 권장한다. `stylisticTypeChecked`는 유지한다.
7. **Phase 4의 수동 작업 규모 [추론]**: unicorn 약 270, 코어 9, vitest 8, typescript-eslint 12, regexp 43, sonarjs 86(채택 시), 주석 952, 제목 157 이상, 별칭 치환 171, 수명 주기 49, 사례 ID 처리 11~13. 항목별 합산이고 전부 켠 상태로 잰 값은 아니다.
8. **공용 결함 후보는 9건**이다(A6). 기존 이슈에 사례를 더할 것은 따로 적었다.

## 2. 사용자 확인이 필요한 결정

각 항목은 배경, 선택지별 결과, 권장 순서다.

### U1. G1·G5·G6 전수 잠금 포기

- **배경**: 활성 규칙 전부를 판정표와 맞추는 자체 설계가 공용 일지 설계와 반대다. 공용 문서는 기록 없는 규칙을 허용한다("not an approval lock or a census"). 지금 성공 신호는 `G1~G7 통과`다.
- **A(권장) 포기**: 공용 도구만으로 끝나고 갱신마다 lock을 고칠 일이 없다. 대신 프리셋이 규칙을 조용히 빼거나 옵션을 약하게 바꾸면 `explicit-rules`에 등록한 규칙만 잡는다. 새 규칙 추가는 위반으로 드러나므로 잠금 없이도 보인다.
- **B 소비자 스냅샷 유지**: 드리프트를 다 잡는다. 대신 자체 검사기가 생겨 "자체 가드 제작 제외" 결정과 어긋나고 업그레이드마다 lock 갱신이 든다.
- A를 고르면 성공 신호, `toolchain.md` 4절, `naming-rules.md` 7절을 고친다.

### U2. 먼 상대 import와 별칭

- **배경**: `no-far-relative-import`는 거리 옵션이 없어 두 단계 이상 위를 모두 신고한다. 171건(66파일)이고 제품 `scripts/*`는 0건이다. 내역은 harness→scripts/lib 79, harness 테스트→`harness/test-utils` 51, `scripts/lib/__tests__`→`scripts/test-utils` 39, 기타 2다. 상대 경로로는 해소할 수 없다.
- **A(권장) 켜고 `package.json#imports` 도입**: `"#scripts/*": "./scripts/*.ts"`, `"#harness/*": "./harness/*.ts"`, 지정자는 `#scripts/lib/parse`(확장자 없음). 실측으로 168건 치환 뒤 tsc 0, Node 로드 통과, 표본 Vitest 통과, 설정 파일 해석 통과다. 남은 4건은 `vi.importActual`·`vi.doUnmock` 문자열이고 같은 방식으로 풀린다. `near`(`relative-near-import`)와 `aliases` 검사도 켤 수 있다. 부작용은 상대는 `.ts` 있음, 별칭은 없음으로 표기가 둘이 된다는 점이다. 전체 테스트 실행은 치환본에서 하지 않았다.
- **비권장 표기**: 값 `./scripts/*`에 지정자 `.ts`는 `rewriteRelativeImportExtensions` 때문에 TS2877 163건이다.
- **B 켜지 않음**: 변경이 없다. 대신 sas-devc 구성과 달라지고 경계 강제가 `no-restricted-paths`만 남는다. `near`·`aliases`는 쓰지 못한다.

### U3. 주석·제목 재작성 시점과 추가 패턴

- **배경**: 자동 수정이 없다. 주석은 기본 3패턴 952건(work-history 827, numeric-source 125, 임시 문서 경로 0)이고 제목은 157건(RED/GREEN/REFACTOR 146)이다. 뒤의 정리 phase가 "낡은 주석 갱신"을 맡기로 돼 있다.
- **A(권장) Phase 4에서 재작성**: 규칙을 error로 켠 채 게이트로 넘어간다. 작업이 커지지만 예외가 남지 않는다.
- **B 정리 phase로 미룸**: 지금은 가볍지만 그동안 규칙을 끄거나 예외를 둬야 한다.
- **추가 패턴 승인**: `comment-restrictions.local.json`에 임시 문서 이름(`\b(?:plan|research|prd)\.md\b`, `\bPRD\b`), `tdd(?:\.md)?\s*§`, `규범\s+[A-Z]\b`를 더하는 안이다. 임시 문서 인용 주석은 20개(14파일), `tdd §` 약 206, `규범 X` 약 253이다(뒤의 둘은 문자열 포함 `rg` 값). 결정 ID(`D20`, 약 310)는 사례 ID와 구별할 수 없어 패턴에 넣지 않고 재작성 때 함께 정리한다.

### U4. 사례 ID(`LS1:` 등)

- **배경**: 제목 1,553개 중 접두 사례 ID가 412개(62파일)다. 공용은 사례 ID를 정식 개념으로 둔다(`case-ids`).
- **A(권장) 유지하고 유일성 강제**: 주석 교차 참조가 살아 있다. 파일을 건너 겹치는 11~13개(패턴 차이)는 같은 계약이면 원장, 다르면 개명한다. 기본 패턴에 걸리는 한 글자 접두(`P`·`T`·`W`)는 바꾼다.
- **B 전부 제거**: 제목이 평문이 되지만 주석도 함께 고쳐야 하고 추적이 약해진다.

### U5. `.source-scan` 내용 판정 범위

- **배경**: 전체에 켜면 141개 중 99개가 누락이다. 86개가 Git 인자 불명 보수 판정이고 그중 28개는 그것만으로 분류됐다. reader contract는 효과를 더하기만 한다. 공용 문서는 뮤테이션 분리용으로 설명한다.
- **A(권장) `harness/enforce`만 켠다**: 판정이 정확한 곳에서 쓴다. scripts는 표지 위치만 강제하고 내용은 리뷰한다. 공용 이슈 #38~#41이 풀리면 넓힌다.
- **B 전체 + 99개 개명**: 기계 판정이지만 표지가 70%에 붙어 의미를 잃는다.
- **C `pending` 원장 99건**: 임시 원장이 오래 남을 위험이 있다. 시범 담당은 이쪽을 첫 도입 완충으로 봤고 거버넌스 담당은 비권장이다.

### U6. `documentRules.guard` 이동과 `.self`

- **배경**: 두 담당의 판정이 갈렸다. 거버넌스는 실제 저장소를 보는 집행 테스트이므로 옮기자고 하고, 시범 담당은 같은 이름 소스가 옆에 있어 `test-targets`를 그대로 통과하니 두자고 한다.
- **A(권장) 옮기고 `.self` 미사용**: `harness/enforce/__tests__/documentRules.guard.source-scan.test.ts`. 폴더가 자동·수동을 가르므로 수집 글롭이 하나가 되고 `test:harness` 제외 목록이 없어진다. override 1건이 늘고 "대상 옆 테스트"에서 벗어난다.
- **B 그대로**: 변경이 없고 override도 없다. 수집 글롭이 둘이고 집행 테스트 위치 결정과 어긋난다.
- **C 옮기고 합성 테스트 약 30개에 `.self`**: `createHarnessTestPatterns`를 쓰고 sas-devc와 같아진다. 실제 저장소를 보는 `.contract` 5개가 자동 집행에 들어가 "푸시에서 harness 제외" 결정을 다시 해야 한다. 생성 패턴이 `{test,spec}`로 고정이라 금지 낱말 `spec`과도 어긋난다.

### U7. `unicorn/no-null`

- **배경**: 193건(제품 56, 테스트·test-utils 126, harness 11, 60파일). 자동 수정 없음. 제안대로 `undefined`로 바꾸면 JSON 키가 사라진다. 두 담당이 갈렸다.
- **A(권장) 전역 끔**: `naming-rules.md` 6절 문장 그대로다. 코드 변경이 없어 동일성 위험이 없다. 내부 표지 혼용은 남는다.
- **B 계약 모듈만 끄고 나머지 수동 수정**: 혼용이 줄고 sas-devc 방식에 가깝다. 대신 `feedCursor` 등 상태 코드의 `null`→`undefined` 수정이 제품 경로를 건드린다. 판별 기준은 "JSON 스키마나 내보낸 타입에 `null`이 있다"다.

### U8. `unicorn/name-replacements`

- **배경**: 1,380건(변수 1,358, 파일명 22). 두 담당의 결론이 정반대다. 거버넌스는 `doc`·`document` 혼용을 통일 대상으로 보고 켜자고 하고, 분해 담당은 자동 수정 품질과 계약 이름 충돌을 들어 끄자고 한다.
- **A 끔**: 작업 0건. 축약어 검사를 잃는다.
- **B(권장, 신뢰도 중간) 허용 목록으로 켬**: `doc docs env envs dev prod tmp temp util utils args arg ref refs rel repo dir dirs ctx i idx opts pkg`를 `replacements`에서 `false`로 둔다. 위반 24건 수동(`fn`·`ext`·`acc`·`req`·`prev`·`dest`·`mod`·`res`·`dst` 등)이고 새 축약어는 계속 잡는다. "옵션을 먼저 본다"는 판정 절차에 맞다. 분해 담당은 "규칙 실익이 거의 남지 않는다"며 비권고했다. 목록을 판정표로 유지해야 한다.
- **C 전면 적용**: 자동 914건, 수동 466건, 파일 22개 개명이다. `args→arguments_`, `doc→document_` 같은 밑줄 이름이 생기고 88파일 재서식, 소스 읽기 테스트 3건 파손이 실측됐다. 계약 이름(`cliEnv`, `docId`, `checkDocIds`, `tmpGitVault`)과 테스트 대상 이름이 함께 바뀐다.

### U9. `test-targets`와 R-B2b 의미 차이

- **배경**: `naming-rules.md`는 "대상이 모듈 이름이 아니면 여러 소스로 간주"인데 공용은 항상 같은 이름 소스를 요구한다. 141개 중 49개가 `missing-target`이다(scripts/**tests** 36, scripts/lib/**tests** 7, wiki-documents 6). 새 집행 테스트도 건마다 +1이다.
- **A(권장) 쓰고 `targetOverrides`에 등록**: 공용이 우선이고 sas-devc도 같은 방식이다. 항목마다 실제 대상 파일과 "무엇을 확인하는가"를 쓴다. 49건 이상의 목록을 유지해야 한다. `generator.multiWriter`처럼 옮겨서 맞출 수 있는 것은 옮긴다.
- **B `excludeKinds`로 좁힘**: guard 제외 48건, contract+guard 제외 38건이다. 그 종류 전체가 검사에서 빠진다.
- **C 쓰지 않음**: 목록 유지가 없다. 대소문자 불일치 검사(R-B2b ①)를 잃거나 자체 가드가 필요해 공용 우선과 어긋난다.

### U10. `eslint-plugin-sonarjs` 채택

- **배경**: 판정표 정리 뒤 추가 위반 86건이다. 고유 가치는 `cognitive-complexity` 16(제품 11, 최대 70), `no-nested-assignment` 8, `no-nested-template-literals` 8 등이고 `no-os-command-from-path` 37은 36건이 테스트·픽스처다. 규칙 시간의 약 1/3을 쓴다. 라이선스 LGPL-3.0-only(개발 의존성이라 배포물에 들어가지 않는다). 판정표 항목 56개 중 약 40개가 이 플러그인 보조 끔이다.
- **A(권장) 채택**: sas-devc와 구성이 같아지고 복잡도 신호를 얻는다. 제품 함수 11개 리팩터링이 phase에 더해지며, 동일성 위험이 그만큼 는다. 테스트의 `no-os-command-from-path`는 sas-devc처럼 범위 끔을 둔다.
- **B 비채택**: 판정표에서 약 40항목이 빠지고 위반 86건이 없다. 복잡도 신호를 잃고 sas-devc와 달라진다.
- 비타입 파생 설정에서 sonarjs 타입 인식 규칙 처리는 미측정이다(A5).

### U11. unicorn 판단 묶음

위반 수와 권장을 묶었다. 근거는 B4 표에 있다.

| 규칙                                  | 건수 | 권장                                      | 대안                              |
| ------------------------------------- | ---- | ----------------------------------------- | --------------------------------- |
| `consistent-boolean-name`             | 38   | 끔(규약이 저장소에 없음)                  | 켜면 자동 23건 + 수동 15건        |
| `no-top-level-assignment-in-function` | 44   | 테스트·test-utils 범위 끔                 | 22파일을 클로저 팩토리로 재작성   |
| `no-exports-in-scripts`               | 19   | 끔(CLI가 `main`을 내보내 테스트가 import) | 진입점과 라이브러리 분리 리팩터링 |
| `no-unnecessary-parameters`           | 31   | 켜고 수동                                 | 테스트 범위 끔                    |

### U12. `prettier-ignore` 232건

- **배경**: 63파일, 212건이 줄 끝이다. 공용 판별에서 `nonapproval`이라 승인·금지 어디에도 걸리지 않는다.
- **A(권장) 별도 커밋으로 지우고 서식 적용**: 억제가 줄고 `.git-blame-ignore-revs`로 흐름을 지킨다.
- **B 그대로**: 범위가 늘지 않는다. 원장 밖 억제가 남는다. 공용 이슈 후보로만 둔다.

### U13. `harness/test-utils` 사본 4개

`payloadBuilders`(차이 203줄), `pollutedVault`(0줄), `seedExampleVault`(34줄), `tmpGitVault`(6줄)가 `scripts/test-utils`와 이름이 같다. 같은 역할 모듈 둘이라 통일 대상이다. `pollutedVault`는 바로 합칠 수 있고 나머지는 차이 원인을 먼저 본다. Phase 4에 넣을지 뒤로 미룰지 정한다. 권장은 `pollutedVault`만 이번에 합치고 나머지는 후속 기록이다.

### U14. `@ts-expect-error` 4건의 원장 등록

- **A(권장) 공용 기본(sas-devc 방식)**: `testFiles`를 주면 테스트의 `@ts-expect-error`는 승인 대상이 아니다. 승인표는 `eslint-disable` 1건뿐이다. 4건은 `ban-ts-comment`의 사유 10자 이상으로 규율된다.
- **B 전부 등록**: `testFiles`를 빼면 "허용 항목은 원장 등록"이라는 원장 문구대로 4건이 올라간다. 주석 수정 4곳이 더 든다. 항목은 C3에 있다.

### U15. `--ignore`로 시작하는 주석 4건

`no-unapproved-suppressions`와 `suppression-grants`가 정상 주석 4곳을 금지 표지로 오판한다(`feeds.ts:143`, `generator.ts:182`, `feeds.cursorPaging.test.ts:288`, `wiki.fileArg.test.ts:8`). 이 상태로는 위반 0을 만들 수 없다.

- **A(권장) 공용 이슈 #44에 사례를 더해 고친 뒤 설치본을 갱신**: 끼워 맞춤이 없다. phase가 상류 수정에 묶인다.
- **B 주석 문구를 바꿔 임시로 피함**: phase가 막히지 않는다. 소비자 쪽 끼워 맞춤이라 지금 방침과 어긋난다.

### U16. `eslint.config.ts` 쓰기 방식

처리 방식은 사용자가 정한다. 이 문서는 필요한 수정 횟수와 묶음만 E2에 적었다.

## A. 공용 하네스 적용 설계

### A1. 조각과 검사의 사용 여부와 소비자 값

공통 값: `basePath = import.meta.dirname`, 코드 범위 `code = ['{scripts,harness}/**/*.ts']`, `ignores`에 `harness/common-*`(전역 ignore로 처리), 테스트 범위 `tests = ['{scripts,harness}/**/*.test.ts']`, 도우미 범위 `testSupport = ['{scripts,harness}/test-utils/**/*.ts']`.

위반 수는 공용 규칙만 켠 실측이다. 재현은 부록 C.

| 항목                          | 사용   | 소비자 값                                                                                                                                                                          | 실측 위반                                                                                 | 이유                                                                                                                 |
| ----------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `createNamingConfig` 파일명   | 쓴다   | `filenameCase: { cases: ['camelCase'] }`                                                                                                                                           | 0                                                                                         | R-B1. 공용이 테스트·`.d.ts`를 뺀다(아래 주의)                                                                        |
| 폴더                          | 쓴다   | `directoryNames: { roots: ['scripts','harness'], allowTestUtils: ['{scripts,harness}/test-utils'], forbiddenNames: ['utils','util','common','misc'] }`                             | 0                                                                                         | 폴더 kebab과 `helpers` 금지를 맡는다. 정확 일치라 `common-ts`는 안 걸린다                                            |
| 역할 접미                     | 쓴다   | `filenameRoles: { roleSuffixes: ['helpers'], allowFiles: [] }`                                                                                                                     | 0                                                                                         | 추가 낱말이 필요한 파일이 없다                                                                                       |
| export 일치                   | 쓴다   | `checkExportMatch: true`                                                                                                                                                           | 0                                                                                         | 타입 정보 필요. 비타입 설정에서 끈다(A5)                                                                             |
| 테스트 문법                   | 쓴다   | 아래 코드                                                                                                                                                                          | 0                                                                                         | R-B2a. `source-scan`은 종류가 아니라 꼬리 표지다                                                                     |
| `createPathConfig` boundaries | U2     | `zones: ['scripts','harness'], aliasHint: 'a package import alias'`                                                                                                                | 171                                                                                       | 별칭이 없으면 켤 수 없다                                                                                             |
| near                          | U2     | `zones` 같음, `exclude: []`, `runtime: { kind: 'rawNodeTS', conditions: [] }`                                                                                                      | 별칭 필요                                                                                 | 별칭 소유자가 없으면 구성 오류다                                                                                     |
| noTestUtils                   | 쓴다   | `true`                                                                                                                                                                             | 0                                                                                         | 제품→test-utils 정본                                                                                                 |
| aliases                       | U2     | `source: { kind: 'packageImports', file: 'package.json' }`, `tools: [{ kind: 'node', file: 'package.json' }]`                                                                      | -                                                                                         | `typescript`·`vitest`를 넣으면 "소유자 미참조" 위반이다[실측]                                                        |
| `createCommentConfig`         | 쓴다   | `patterns`: `loadCommentPatterns({ optionalAdditionalFile })`, `titlePatterns`: 같은 값 + `%p` 금지, `vitestPlugin`, 추가 파일은 `harness/enforce/comment-restrictions.local.json` | 952 / 157                                                                                 | R-B2c. `vitest/valid-title`을 소유하므로 `mustNotMatch`를 직접 쓰지 않는다                                           |
| `createVitestConfig`          | 쓴다   | `files: tests`, `globals: false`, `vitestPlugin`                                                                                                                                   | 49                                                                                        | 수명 주기 46, 금지 메서드 3. `vitest.config.ts`에 `restoreMocks`·`unstubEnvs`·`unstubGlobals`·`clearMocks` true 필요 |
| `createRepositoryScanConfig`  | 쓴다   | `files: ['{scripts,harness}/**/*.guard{,.source-scan}.test.ts']`                                                                                                                   | 1                                                                                         | `deadValues.guard.test.ts:315`의 `readdirSync`. `listTrackedFiles`로 바꾼다                                          |
| `createSuppressionConfig`     | 쓴다   | `files: code`, `testFiles: tests`, `grants`, `projectKind: 'app'`, `coreRules`(공용 조각의 규칙 전부 + 아래 네이티브), `eslintCommentsPlugin`                                      | 5                                                                                         | 4건 오탐(U15), 1건 승인 필요                                                                                         |
| `rule-decisions`              | 쓴다   | `--ledger harness/enforce/rule-decisions.json --eslint-config eslint.config.ts`                                                                                                    | 형태 위반                                                                                 | `export default defineConfig(...)`와 이름 붙인 블록이 전제다                                                         |
| `explicit-rules`              | 쓴다   | `harness/enforce/explicit-rules.json`, API `collectExplicitRules`, 대표 파일 지정                                                                                                  | 0                                                                                         | U1의 대체 수단. 플러그인 규칙은 블록에 `plugins`를 직접 등록해야 한다                                                |
| `restricted-messages`         | 쓴다   | 코어 `no-restricted-imports`·`globals`·`syntax`·`properties`, `{ provider: 'eslint-plugin-import-x', namespace: 'import-x', rule: 'no-restricted-paths' }`                         | 0                                                                                         | 제한 규칙의 메시지 공백 방지                                                                                         |
| `suppression-grants`          | 쓴다   | full·index(집행 테스트), pre-commit(Phase 5), `--assigned-type eslint typescript knip jscpd coverage`, `--complete-kind inline`, `--forbidden-type secretlint`                     | C3                                                                                        | R11의 본체                                                                                                           |
| `suppression-tools`           | 부분   | `suppression-invocations`(package.json 스크립트), `suppression-settings`는 vitest `coverage.exclude`·`coverage.enabled`와 ESLint 대표 파일만                                       | 0                                                                                         | 나머지(knip·jscpd 보고서)는 Phase 5                                                                                  |
| `citations`                   | 조건부 | `documents: ['AGENTS.md']`, `configComments`: 설정 파일. `README.md`는 공용 #45 해소 뒤                                                                                            | README error 14                                                                           | 커밋 접두 인라인 코드를 인용으로 오인한다                                                                            |
| `declarations`                | 안 씀  | -                                                                                                                                                                                  | -                                                                                         | 자기 코드에 `.d.ts`가 없고 빈 선택은 오류다. 금지는 `trackedFiles.guard`가 맡는다                                    |
| `source-scan`                 | U5     | `harness/enforce/__tests__/*.test.ts` 대상, `readerContracts`에 공용 API 3개 등록                                                                                                  | 전체 99                                                                                   | `.guard`는 파일을 수집해야 하고, 공용 API를 부르는 가드는 계약 등록이 필요하다                                       |
| `aliases` CLI                 | U2     | 위와 같음                                                                                                                                                                          | -                                                                                         | 별칭 도입 시만                                                                                                       |
| `test-targets`                | U9     | `sourceExtensions: ['ts']`(JSON 대상은 `json`, CI는 `yml` 추가), `excludeKinds: []`, `e2ePatterns: []`, `targetOverrides`는 `harness/enforce/test-targets.json`                    | 49                                                                                        | R-B2b를 맡는다                                                                                                       |
| `case-ids`                    | U4     | `idPattern: '^[A-Z]{1,5}[0-9]+[a-z]?(?=[:\\s]                                                                                                                                      | $)'`, `callNames: ['describe','it','test','suite']`, 원장 `harness/enforce/case-ids.json` | 11~13                                                                                                                | 패턴에 따라 11(`:` 한정) 또는 13이다 |
| `lint-bypass`                 | 쓴다   | `blockedRuleIds`: 공용 정책 규칙, `blockedRulePrefixes: ['common-ts/','eslint-comments/']`, callers: package.json의 eslint 스크립트                                                | 0                                                                                         | 26초. Vitest 안에서는 같은 설정 객체를 ESLint에 넘긴다                                                               |
| 공용 `recommended`·`strict`   | 안 씀  | -                                                                                                                                                                                  | -                                                                                         | 프로젝트 값이 없는 규칙만 있어 위 조각이 대체한다                                                                    |

테스트 문법 값이다. 금지 패턴은 낱말 전체에 맞으므로 camelCase 합성까지 덮는다. 실측으로 현행 141개 위반 0, `build.p3Plumbing`·`build.apiSmoke`·`build.phase2` 거부, `uuidv7` 통과다.

```ts
tests: {
  roots: ['scripts', 'harness'].map((pattern) => ({
    pattern,
    extensions: ['ts'],
    targetCase: 'identifier',
    selfTail: false,
    sourceScanTail: true,
  })),
  placement: 'testsDir',
  kinds: ['render', 'contract', 'guard', 'seam', 'flow', 'build', 'i18n', 'a11y'],
  roleSuffixes: ['helpers'],
  forbiddenPatterns: [
    'smoke', 'plumbing', 'verify', 'regression', 'e2e', 'unit', 'integration', 'spec', 'tests?',
    'probe', 'hardening',
    '(?:[Pp]|[Ww]|[Tt])[0-9]+(?:[A-Z].*)?',
    '[Vv][0-9]+(?:[Pp][0-9]+)?(?:[A-Z].*)?',
    '(?:[Pp]hase|[Ss]tep|[Tt]ask)[0-9]*(?:[A-Z].*)?',
    '.*[a-z0-9](?:Smoke|Plumbing|Regression|Hardening|P[0-9]+|Phase[0-9]*|Task[0-9]+|Step[0-9]+)(?:[A-Z].*)?',
  ],
},
```

**파일명 주의 [실측]**: `createNamingConfig` 조각은 테스트를 ignore한다. `unicorn.configs.recommended`의 kebab 기본값이 테스트에 남아 141건이 신고된다. 기본 블록에 `'unicorn/filename-case': ['error', { cases: { camelCase: true }, checkDirectories: false, multipleFileExtensions: true }]`를 직접 쓴다. 이 값으로 204파일을 재면 위반 0이다. sas-devc `eslint.config.mjs:266-273`과 같은 방식이고 공용 #36 계열이다.

**네이티브 억제 정책**: `createSuppressionConfig` 뒤에 sas-devc처럼 이름 붙인 블록을 둔다. `eslint-comments/no-use`는 `allow: ['eslint-disable-next-line']`만 준다. 제품 `@typescript-eslint/ban-ts-comment`의 `ts-expect-error`는 `descriptionFormat: '^\\s*(?::\\s*)?\\[approval:[^\\s\\[\\]]+\\][ \\t]+(?=\\S.{9,}$)\\S(?:.*\\S)?$'`이고 테스트는 `'allow-with-description'`과 `minimumDescriptionLength: 10`이다.

**`eslint-comments` 이름공간 [실측]**: 공용 조각은 `eslint-comments/*`, 공식 프리셋은 `@eslint-community/eslint-comments/*`로 등록해 같은 지시어가 두 이름으로 보고된다. 프리셋 5규칙은 공용 조각에 모두 있으므로 `eslintComments.recommended`를 뺀다. 이슈 후보 I4.

### A2. `harness/enforce/` 구성과 수집

파일 구성이다. 이름은 sas-devc `src/harness/`와 같게 하고 JSON은 kebab, 테스트 대상은 camelCase다.

```text
harness/enforce/
  rule-decisions.json              판단이 필요했던 규칙 일지(부록 A)
  explicit-rules.json              프리셋에 맡기지 않는 규칙(A3)
  restricted-messages.json         제한 규칙 메시지 정책
  inline.grants.json               억제 승인(C3)
  comment-restrictions.local.json  주석·제목 추가 패턴(U3)
  case-ids.json                    교차 파일 사례 ID 원장(U4)
  test-targets.json                targetOverrides {test, targets, reason}(U9)
  __tests__/
    naming.guard.source-scan.test.ts
    paths.guard.source-scan.test.ts
    commentPatterns.guard.source-scan.test.ts
    suppression.guard.source-scan.test.ts
    explicitRules.guard.source-scan.test.ts
    restrictedMessages.guard.test.ts
    repositoryChecks.guard.source-scan.test.ts   test-targets·case-ids·lint-bypass·rule-decisions
    repositoryScan.guard.source-scan.test.ts
    vitest.guard.source-scan.test.ts
    sourceScan.guard.source-scan.test.ts
    trackedFiles.guard.source-scan.test.ts       소비자 전용
    testUtilsConsumers.guard.source-scan.test.ts 소비자 전용
    documentRules.guard.source-scan.test.ts      이동(U6)
```

- 표지 순서는 `.guard` 다음 `.source-scan`이다[실측 통과]. 소스를 읽지 않는 테스트는 `.source-scan`을 뺀다. 최종 표지는 `source-scan` 검사 결과로 정한다.
- `.guard`는 파일을 수집해야 한다. 아니면 `non-collecting-guard` 위반이다. 공용 API를 부르는 가드는 `readerContracts` 3개 등록으로 해소됐다[실측].
- 공유 도우미는 `harness/test-utils/`에 둔다. `allowTestUtils`를 넓히지 않는다.
- 같은 이름 소스가 없으므로 집행 테스트마다 `test-targets.json` 항목이 필요하다. sas-devc도 같다.
- 승인표와 설정은 Git에 추적돼야 한다. 추적되지 않은 승인표는 "No grant table matched"다[실측].
- 시범 3개 실행은 16초였고 대부분 `suppression` full 검사다. `lint-bypass` 26초, 전체 `source-scan` 46초다.

수집 설계 [실측 `vitest list --filesOnly --json=<파일>`]:

| 시점    | `test` | `test:coverage` | `test:harness` | test∩harness |
| ------- | ------ | --------------- | -------------- | ------------ |
| 현행    | 106    | 106             | 35             | 0            |
| 변경 후 | 109    | 109             | 35             | 0            |

```ts
// vitest.config.ts
export const enforceTests = ['harness/enforce/__tests__/*.test.ts']
// test.include: ['scripts/**/*.test.ts', ...enforceTests]
// documentRules.guard 를 옮기지 않으면(U6-B) documentGuardTests 를 유지해 함께 넣는다.
```

```ts
// vitest.harness.config.ts: include 는 그대로 harness/wiki-documents/__tests__/*.test.ts
// U6-A 면 exclude 가 필요 없고, U6-B 면 documentGuardTests 를 그대로 뺀다.
```

- `test`와 `test:coverage`는 같은 설정이라 수집이 같다. `test:harness`는 폴더가 달라 겹치지 않는다. 빈 수집은 두 설정의 `passWithNoTests: false`로 exit 1을 유지한다[실측]. `--passWithNoTests`(값 없음)는 `suppression-invocations`가 위반으로 잡는다.
- `harness/wiki-documents/__tests__/testSelection.contract.test.ts:100-105`가 수집 경로를 단언하므로 같이 고친다.
- `createHarnessTestPatterns`는 쓰지 않는다. `{test,spec}`이 고정이고 `__tests__/*.test.ts`를 표현하지 못하며, `roots: ['harness']`로 쓰면 wiki-documents까지 모아 144파일로 겹친다[실측]. `.self`도 쓰지 않으므로(`selfTail: false`) 쓸 곳이 없다.
- 새 하네스 폴더가 조용히 빠지지 않도록 `trackedFiles.guard`에 "모든 `harness/**/__tests__/*.test.ts`가 두 집합 중 정확히 하나에 속한다"는 단언을 둔다[의견].

**위험 [추론]**: 시간 의존 테스트 2종(`derive.test.ts` 선형성, `render.wikilink.test.ts` ReDoS)이 고부하에서 실패했고 한가한 상태에서는 통과했다[실측]. ESLint를 도는 집행 테스트가 같은 `vitest run`에 들어가면 이 불안정이 커질 수 있다. sas-devc는 `projects`와 `sequence.groupOrder`, `fileParallelism: false`로 집행을 따로 돌린다. 이 저장소에서 프로젝트 분리가 필요한지는 미측정이다. plan의 첫 집행 테스트 커밋에서 전체 실행 시간과 안정성을 재고, 나쁘면 사용자에게 올린다.

### A3. G1~G7

| ID                              | 공용 대체                                            | 권장                                                                                                                         |
| ------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| G1 활성 집합 일치               | 없음                                                 | 포기(U1)                                                                                                                     |
| G2 `off` 재활성 실패            | `rule-decisions`가 기록 블록의 직접 선언 비교        | 대체. 다른 블록이 다시 켜면 못 잡는다. 필요한 규칙만 `suppression-settings`로 유효값 확인                                    |
| G3 쌍 정본·`scopeDelta`         | 끈 쪽은 `rule-decisions`, 정본 쪽은 `explicit-rules` | 대체. `scopeDelta`는 `content` 문장으로. 형식 검사는 잃고 리뷰 책임이 된다                                                   |
| G4 deprecated·`extendsBaseRule` | 없음                                                 | 포기. 현재 활성 규칙 중 deprecated 0개, `extendsBaseRule` 활성 ts 10개는 대응 코어가 모두 꺼져 있다[실측]. 갱신 때 수동 확인 |
| G5 규칙 우주 잠금               | 없음                                                 | 포기. 정확 버전 고정과 갱신 PR의 신규 위반 확인                                                                              |
| G6 프리셋 옵션 잠금             | `explicit-rules`                                     | 포기하고 대체. P0 규칙을 이름 붙인 블록에 직접 쓰고 등록한다                                                                 |
| G7 `pairedWith` 존재            | 필드 소멸                                            | 소멸                                                                                                                         |

대체 못 하는 것의 처리 [의견]: 프리셋 변동 잠금은 만들지 않는다. 대신 다음 셋을 둔다. ① 린트 도구 묶음 갱신은 한 PR로 하고 자동 병합을 금지한다. ② `explicit-rules`에 다음을 등록한다: `@typescript-eslint/no-explicit-any`, `no-non-null-assertion`, `no-unsafe-type-assertion`, `no-floating-promises`, `only-throw-error`와 코어 `no-undef`(off), `no-fallthrough`(off). 플러그인 규칙은 `import { plugin as tsPlugin } from 'typescript-eslint'`로 가져와 그 블록의 `plugins`에 직접 쓴다(`tseslint.plugin` 표기는 실패한다, I5). ③ 소비처 수와 남은 `.mjs` 가드는 공용에 없으므로 소비자 집행 테스트로 둔다(`testUtilsConsumers.guard`, `trackedFiles.guard`).

### A4. `document-rules.guard`와 `.self`

`.self`는 `harness/enforce/`에 두지 않는다. 공용 문서가 소비자 테스트는 `.self`가 없다고 적는다(`composition.md:188`). wiki-documents 합성 테스트에도 도입하지 않는다(`selfTail: false`). 이동 여부는 U6이다.

기존 가드와 공용 규칙이 겹치는 곳이다. 문서 내용 검사(`documentRules`·`documentIntegrity`)는 겹치지 않는다.

| 기존                                       | 공용                                            | 처리                                         |
| ------------------------------------------ | ----------------------------------------------- | -------------------------------------------- |
| `testSelection.contract`의 `readdirSync`   | `no-repository-enumeration`, `listTrackedFiles` | 수동 회귀에 남으면 범위 밖                   |
| `scripts/test-utils/trackedScan.ts`        | `listTrackedFiles`                              | 미추적 파일까지 보는 차이가 있어 이번엔 유지 |
| `readme.anchors`                           | `citations`                                     | 역할이 달라 유지                             |
| `gitHooks.contract`, `ciPipeline.contract` | `suppression-invocations`                       | Phase 5 판별                                 |
| `sourceSyntax.ts`                          | `collectSourceComments`                         | 역할이 달라 유지                             |

옮기지 않는 기준 [의견]: 제품 동작·산출물 검사는 대상 옆, 저장소 규칙·파일 트리 검사는 enforce다. `deadValues.guard`는 앞이고 `legacySweep`은 뒤 후보다.

### A5. `eslint.untyped.config.ts`와 공용 조각

- 타입 정보가 필요한 공용 규칙은 둘이다[사실]: `common-ts/filename-export-match`(parser services 없으면 throw), `common-ts/relative-near-import`.
- `tseslint.configs.disableTypeChecked`는 공용 규칙을 끄지 않아 ESLint 실행이 중단된다[실측: `Error while loading rule 'common-ts/filename-export-match'`].
- 해법은 파생 설정에 두 규칙 off를 쓰는 것이다. 이렇게 하면 오류 없이 돌고 타입 설정과 같은 위반 172건을 낸다[실측].
- 파생 설정은 default import로 바꾼다.

```ts
import typed from './eslint.config.ts'

export default defineConfig([
  ...typed,
  {
    name: 'sas-wiki/untyped',
    files: ['**/*.{js,mjs,ts}'],
    extends: [tseslint.configs.disableTypeChecked],
    rules: {
      'unicorn/no-non-function-verb-prefix': 'off',
      'common-ts/filename-export-match': 'off',
      'common-ts/relative-near-import': 'off',
    },
  },
])
```

- 공용 규칙이 늘면 이 목록도 늘려야 한다. 공용 문서가 "분석 없음은 구성 오류"를 의도로 밝히므로 이슈로 올리지 않는다.
- sonarjs를 채택하면 recommended 안 타입 인식 규칙 57개가 이 파생 설정에서 어떻게 동작하는지 미측정이다. 첫 적용 때 확인한다.

### A6. 공용 제약·결함 후보

이슈 #1~#49를 목록 조회해 대조했다. 등록은 하지 않았다. 형식은 #12(증상·원인·영향·제안·완료 조건)다.

새로 올릴 후보 9건이다. I4·I5·I7·I8은 거버넌스 담당의 실측이고 시범 담당은 재현하지 않았으니 등록 전에 한 번 더 재현한다. #3·#4·#10·#12·#20~#49는 본문을, 나머지는 제목을 봤다.

**I1. `restricted-messages`가 같은 설정 항목의 진단을 파일마다 반복한다**

- 증상: 메시지가 빠진 항목 하나가 199건, 항목 4개가 796건이다. 진단 `path`는 첫 토큰(파일)만 다르다.
- 원인(추정): 파일별 유효 설정을 계산한 뒤 같은 항목을 합치지 않는다.
- 영향: 설정 한 줄을 고칠 일이 수백 줄 출력에 묻힌다.
- 제안: (규칙, 옵션 위치, 항목) 단위로 합치고 영향 파일 수와 대표 파일만 남긴다.
- 완료 조건: 위 입력에서 항목당 진단이 1건이고 영향 파일 수가 메시지에 나온다. 블록별로 효과 설정이 다르면 따로 남는다.

**I2. `suppression-grants`의 baseline 앵커 실패가 git 명령 문구로만 나온다**

- 증상: 앵커가 조상이 아니거나 OID가 없으면 `Command failed: git merge-base --is-ancestor …`와 `path: ""`만 나온다(exit 2).
- 원인: `core/collect/suppressionGit`의 `checkFixedBaseline`과 `checkRange`가 `git()` 실패를 그대로 입력 오류로 올린다.
- 영향: 병합 방식을 바꾼 소비자가 어느 승인 항목이 원인인지 찾지 못한다. squash·rebase·가짜 OID 세 시뮬레이션에서 확인했다.
- 제안: 도달 불가·객체 부재를 별도 진단 코드로 내고 승인 `id`와 `baseline.commit`을 `path`에 담는다. 이력 재작성 뒤 앵커를 새로 잡으라는 안내를 문서에 적는다.
- 완료 조건: 세 입력이 승인 id와 원인을 말한다. 얕은 clone 문구는 유지된다.

**I3. `prettier-ignore`를 승인하거나 금지할 수단이 없다**

- 증상: `// prettier-ignore` 232줄이 `nonapproval`이라 승인표·금지 목록 어디에도 걸리지 않는다.
- 원인: `classifyComment`가 이 표지를 바로 `nonapproval`로 돌린다. `assignedTypes`에 prettier가 없고 `forbiddenTypes`는 `secretlint`뿐이다.
- 영향: 서식 억제가 주석 한 줄로 공용 census 밖에 있다.
- 제안: `prettier`를 `assignedTypes`나 `forbiddenTypes`로 고를 수 있게 한다.
- 완료 조건: 소비자가 승인 대상 또는 금지를 고를 수 있고 고르지 않으면 지금과 같다.

**I4. `createSuppressionConfig`의 이름공간 차이로 이중 보고된다**

- 증상: 프리셋과 함께 쓰면 `/* eslint-disable */` 하나에 `no-unlimited-disable`·`disable-enable-pair`가 두 이름으로 보고된다.
- 원인: 팩토리는 `eslint-comments`, 공식 프리셋은 `@eslint-community/eslint-comments`로 등록한다.
- 영향: 보호 목록을 두 이름으로 유지해야 한다.
- 제안: 공식 이름공간을 쓰거나 이름공간을 입력으로 받는다.
- 완료 조건: 프리셋과 함께 켜도 한 번만 보고되는 self 테스트.

**I5. `explicit-rules`가 `tseslint.plugin` 표기를 공급자로 인식하지 못한다(낮음)**

- 증상: `plugins: { '@typescript-eslint': tseslint.plugin }`은 실패, `import { plugin }`은 통과다.
- 원인: 공급자를 가져온 바인딩 이름으로만 찾는다.
- 영향: 일반 표기를 쓰는 소비자가 설정을 바꿔야 한다.
- 제안: 기본 바인딩의 `.plugin` 속성을 인식한다.
- 완료 조건: 두 표기가 같은 공급자로 판정되는 self 테스트.

**I6. `rule-decisions`와 `explicit-rules`의 설정 위치 판단이 다르다(낮음)**

- 증상: 같은 원문 `export const typed = defineConfig(...); export default typed`가 `explicit-rules`는 pass, `rule-decisions`는 violation이다.
- 원인: 두 수집기의 설정 위치 규칙이 다르다. `rule-decisions`의 제약은 문서에 있다.
- 영향: 다른 설정이 named import하는 구조에서 한쪽만 쓸 수 없다. 이 저장소는 어차피 구조를 바꾸므로 막히지 않는다. 거버넌스 담당은 문서화된 제약이라 이슈로 보지 않았고 시범 담당은 후보로 봤다.
- 제안: 위치 찾기 모듈을 공유하거나 차이의 이유를 문서에 적는다.
- 완료 조건: 위 입력에서 두 검사가 같은 결과를 낸다.

**I7. `targetOverrides`가 확장자 없는 추적 파일을 대상으로 쓰지 못한다**

- 증상: `targets: ['.husky/pre-push']`가 `override-target` 오류다.
- 원인: `isTargetSource`가 `.확장자` 끝맺음만 인정한다.
- 영향: Git 훅, `Dockerfile`, `Makefile`을 검사하는 테스트가 실제 대상을 적지 못한다. `gitHooks.contract`가 해당한다.
- 제안: override 대상은 추적 파일이면 확장자 검사를 면제한다.
- 완료 조건: 확장자 없는 추적 파일은 통과, 미추적·오타 경로는 실패하는 self 테스트.

**I8. source-scan의 reader contract가 효과를 낮추지 못한다**

- 증상: 141개 중 86개가 Git 인자 불명 보수 판정이고 28개는 그것만으로 분류된다.
- 원인: 인자를 정적으로 못 풀면 보수 판정한다. `textRead: false` 계약을 등록해도 결과가 같았다.
- 영향: 임시 저장소 픽스처가 있는 프로젝트는 표지가 구분 의미를 잃는다.
- 제안: 판정을 낮추는 부정 계약이나 저장소 밖 cwd 구분. #39의 효과 출처 노출이 받아들여지면 필요가 줄 수 있다.
- 완료 조건: 선언한 도우미 테스트는 읽기로 분류되지 않고 미선언은 보수 판정되는 self 테스트.

**I9. `createHarnessTestPatterns`가 접미와 하위 제외를 정하지 못한다(낮음)**

- 증상: 패턴이 항상 `{test,spec}`을 포함하고 `roots: ['harness']`는 별도 분야 폴더까지 모은다(144 대 109, 35 중복).
- 원인: 입력이 `roots`·`extensions`뿐이다.
- 영향: `spec`을 금지한 소비자도 그 접미를 수집한다. 결국 글롭을 손으로 쓴다.
- 제안: `suffixes`와 root별 제외를 옵션으로 둔다. 기본값은 지금과 같다.
- 완료 조건: `suffixes: ['test']`로 줄고 제외 경로를 줄 수 있다.

기존 이슈에 사례만 더할 것:

- #44: `isUnknownPrefix`의 `\S+[-:]ignore` 갈래가 `` `--ignore` ``로 시작하는 주석을 표지로 읽는다. 이 저장소 4건(U15). 정규식은 `/^(?:oxlint-disable|biome-ignore|\S+[-:]ignore(?:-start)?\b|\S+-disable\b)/u`다.
- #45: `README.md`의 `` `feed:` `` 14건이 `unsupported-citation`이다.
- #36: `filename-case` 조각이 테스트를 빼서 프리셋 기본값과 부딪힌다.
- #38~#41: 수치 99/141, Git 불명만 28, `helperInclude`를 좁히면 `helper-snapshot` 8건, API를 부르는 가드는 `readerContracts` 필요.
- #32: `common-ts --help`가 exit 2다.
- #13·#14·#23: 경로 보호 훅 오탐이 이 세션에서 재현됐다.

이슈로 올리지 않는 문서화된 제약: `near`·`aliases`는 별칭 소유자가 필요하다. 금지 낱말은 낱말 전체 일치다. `explicit-rules`는 프리셋 상속 규칙을 인정하지 않는다. range 모드는 중간 커밋을 모두 판정한다.

## B. 플러그인과 프리셋

### B1. 질문 7: 플러그인 채택

추가 위반은 `recommended`를 켠 raw 값과 sas-devc 식으로 끈 뒤의 값이다[실측, 206파일].

| 패키지                              | 권장            | 버전·유지                                                                              | 호환                                                                       | 추가 위반               | 코어·typescript-eslint와의 중복                                                                                                                   |
| ----------------------------------- | --------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `eslint-plugin-regexp`              | 채택            | 3.3.3(2026-11-01), 활발                                                                | peer `eslint>=9.38.0`, flat `flat/recommended`                             | 43 → 43                 | 전부 고유. 프리셋이 코어 `no-empty-character-class`·`no-invalid-regexp`·`no-useless-backreference`를 스스로 끈다(regexp 문서가 확장판이라 밝힌다) |
| `eslint-config-prettier`            | 채택            | 10.1.8(2025-07-18, 16개월 무릴리스, deprecated·archived 아님)                          | flat `eslint-config-prettier/flat`                                         | −28                     | 서식 4종을 끈다. 부작용으로 코어 `no-unexpected-multiline`도 끄므로 뒤에 되살린다                                                                 |
| `eslint-import-resolver-typescript` | 채택(옵션 지정) | 4.4.5(2026-06-01)                                                                      | import-x `typescript` 프리셋이 요구. `unrs-resolver` 빌드는 이미 거부 설정 | 직접 0                  | 옵션 없이는 `.js` 구멍을 가린다(아래)                                                                                                             |
| `eslint-plugin-sonarjs`             | U10             | 4.2.2(2026-09-28), 정본 저장소 `SonarSource/SonarJS`, 옛 저장소는 moved, LGPL-3.0-only | peer `eslint ^8\|\|^9\|\|^10`, 의존 `typescript >=5 <6.1.0`                | 248 → 220, 판정표 뒤 86 | 134건이 unicorn과 중복. 약 40개를 판정표로 끈다                                                                                                   |
| `eslint-plugin-promise`             | 보류            | 7.3.0(2026-04-27), 직전 릴리스와 17개월 공백                                           | flat 지원                                                                  | 0 → 0                   | `catch-or-return`이 `no-floating-promises`와 같은 위치 2/2. 고유 검출 0                                                                           |
| `eslint-plugin-n`                   | 비채택          | 18.5.0(2026-10-18)                                                                     | peer `eslint>=8.57.1`                                                      | 15 → 12                 | 고유 검출 0. `hashbang` 7·`no-process-exit` 5는 CLI 노이즈, `no-missing-import` 3은 import-x 중복                                                 |

린트 시간 [실측, TIMING 상대 비중, 부하 탓에 벽시계는 쓰지 않음]: 현재 설정에서 import-x가 규칙 시간의 약 28~30%이고 대부분 `import-x/namespace`다. 비용은 namespace 고유가 아니라 외부 모듈 export 지도를 만드는 비용이라 namespace만 끄면 `default`가 대신 쓴다. resolver와 `typescript` 프리셋을 쓰면 import-x 비중이 1.6%로 내려간다. 최종 후보에서 sonarjs 32.5%, regexp 1.3%, promise 0.5%이고 총 규칙 시간은 비슷했다.

**import-x 설정 4종 [실측 `import-x/*` 위반]**:

| 설정                                     | 결과                                                                                                      |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 현재                                     | 2건(`import importX` 기본 import. `import { importX }`로 해소)                                            |
| resolver만                               | 0건                                                                                                       |
| `typescript` 프리셋만                    | 2,020건. 프리셋이 레거시 resolver를 심는데 패키지가 없다                                                  |
| resolver + `typescript` 프리셋(sas-devc) | 76건, 전부 `no-named-as-default-member`. `import ts from 'typescript'` 류라 끈다(CJS named export 미보장) |

**지정자 구멍 [실측]**: 이 저장소는 180파일이 `.ts` 지정자를 쓰고 `.js` 지정자·확장자 없는 상대 import는 0건이다.

| 지정자                | tsc      | resolver 없음 | resolver 기본값 | `extensionAlias` + `fullySpecified` |
| --------------------- | -------- | ------------- | --------------- | ----------------------------------- |
| `./x.ts`              | 통과     | 통과          | 통과            | 통과                                |
| `./x.js`(실존은 x.ts) | **통과** | 보고          | **통과**        | 보고                                |
| `./x`                 | TS2835   | 보고          | **통과**        | 보고                                |
| 없는 파일             | TS2307   | 보고          | 보고            | 보고                                |

권장 설정이다.

```ts
settings: {
  'import-x/resolver-next': [
    createTypeScriptImportResolver({
      project: './tsconfig.json',
      extensionAlias: { '.js': ['.js'], '.ts': ['.ts'] },
      fullySpecified: true,
    }),
  ],
},
```

**별칭과의 조합 [실측]**: U2-A 상태(`#scripts/*`→`./scripts/*.ts`)에서 위 옵션 그대로 동작한다. 새 옵션이 필요 없다.

| 지정자                              | 결과                                                                 |
| ----------------------------------- | -------------------------------------------------------------------- |
| `#scripts/lib/docId`                | 통과                                                                 |
| `#scripts/lib/nope`                 | `no-unresolved` 보고. 별칭이 실제로 해석된다                         |
| `#scripts/lib/docId.ts`             | `no-unresolved` 보고(값에 이미 `.ts`가 있다). tsc TS2877과 같은 방향 |
| `./docId`, `./docId.js`             | 보고. 구멍은 계속 막힌다                                             |
| 제품 파일의 `#scripts/test-utils/…` | `no-restricted-paths` 보고. 영역이 별칭 지정자도 잡는다              |

`extensionAlias`를 빼면 `./x.js`가, `fullySpecified`를 빼면 `./x`가 통과하므로 둘 다 필요하다. 별칭 해석과 영역 판정은 두 옵션과 무관하고 `conditionNames`도 필요 없다. 값을 `./scripts/*`로 쓰면 별칭이 해석되지 않아 영역도 잡지 못한다. 영역의 `from`은 폴더 문자열만 시험했다.

resolver를 쓰지 않는 길도 있다. `typescript` 프리셋을 쓰지 않고 `named`·`namespace`·`default`·`export`를 직접 끄면 비용은 비슷하다(규칙 시간 13.8초 대 14.5초). 거버넌스 측정에서 `createNodeResolver`에 `.ts`를 준 설정도 상대·별칭이 동작했다. sas-devc와 맞추려고 resolver를 권장한다.

외부 근거:

- regexp: <https://github.com/ota-meshi/eslint-plugin-regexp>, <https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-invalid-regexp.html>, <https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-useless-backreference.html>
- sonarjs: <https://github.com/SonarSource/SonarJS>, <https://cdn.jsdelivr.net/npm/eslint-plugin-sonarjs@4.2.0/README.md>, <https://github.com/sonarsource/eslint-plugin-sonarjs>
- n: <https://github.com/eslint-community/eslint-plugin-n>
- promise: <https://github.com/eslint-community/eslint-plugin-promise>
- eslint-config-prettier: <https://github.com/prettier/eslint-config-prettier>
- resolver: <https://github.com/import-js/eslint-import-resolver-typescript>, <https://github.com/un-ts/eslint-plugin-import-x>

### B2. 질문 8: `stylisticTypeChecked`

**유지한다[의견]. 사용자 확인이 필요 없다.**

- 빼도 위반은 3,258 → 3,258로 변화가 없다[실측]. 활성 규칙 21개만 빠지고 21개 모두 위반 0이다. 타입 인식 8개도 규칙별 시간 상위 40위 밖이다.
- 빠지는 규칙: `adjacent-overload-signatures`, `array-type`, `ban-tslint-comment`, `class-literal-property-style`, `consistent-generic-constructors`, `consistent-indexed-object-style`, `consistent-type-assertions`, `consistent-type-definitions`, `dot-notation`, `no-confusing-non-null-assertion`, `no-empty-function`, `no-inferrable-types`, `non-nullable-type-assertion-style`, `prefer-find`, `prefer-for-of`, `prefer-function-type`, `prefer-includes`, `prefer-nullish-coalescing`, `prefer-optional-chain`, `prefer-regexp-exec`, `prefer-string-starts-ends-with`.
- 합성 코드로 본 손실[실측]: `Array<T>`, 인덱스 시그니처, `type T = {...}`, `o && o.a`, `x["a"]`, 빈 함수 등은 빼면 보고하는 규칙이 없어진다. 정확성 규칙은 `strictTypeChecked`에 남는다.
- 유지 이유: 지금 비용이 없고 사용자 확정 이력이 있으며, unicorn 보조(`prefer-string-starts-ends-with`, `prefer-logical-operator-over-ternary`, `no-for-loop`)를 끄는 근거다. typescript-eslint 공식 구성 문서(Context7 `/typescript-eslint/typescript-eslint` v8.72.1)도 strict에 stylistic을 추가하는 구성을 권한다. sas-devc는 `strictTypeChecked`만 쓴다는 차이는 판정표에 남긴다.
- 반대 의견: 빼면 `non-nullable-type-assertion-style`과 `no-non-null-assertion`의 충돌, `consistent-type-definitions`와 `consistent-indexed-object-style`의 이중 지적이 사라진다.

### B3. 질문 9: 규칙별 판정표

대표 파일 활성 규칙 수[실측 `calculateConfigForFile`]:

| 파일                                     | 합계 | 구성                                                                                   |
| ---------------------------------------- | ---- | -------------------------------------------------------------------------------------- |
| 제품·진입점·test-utils·harness 제품·설정 | 492  | 코어 49, ts 92, unicorn 338, eslint-comments 5, import-x 8                             |
| 테스트(scripts·harness)                  | 509  | 위 + vitest 17                                                                         |
| `.mjs` 껍데기                            | 505  | 코어 62(TS 확장으로 꺼져야 할 13개가 남음). 타입 인식 규칙이 켜져 파싱 오류의 원인이다 |

파일 종류별 차이는 테스트의 vitest 17뿐이라 지금 완화가 전혀 없다. 활성 규칙 중 deprecated·`replacedBy`는 0개다. 최종 후보(n 제외)는 제품 733, 테스트 750이다.

co-fire 실측 [실측]: 후보 전체로 206파일을 린트해 같은 `line:column`(17쌍)이나 같은 줄(84쌍)에 둘 이상 보고한 쌍을 모았다. 저장소 코드가 깨끗해 대부분 쌍이 0이므로, 쌍마다 위반 코드를 직접 쓴 코퍼스 74파일을 복사본에 넣어 다시 쟀다. tsc가 얽힌 쌍은 `tsc --noEmit`과 대조했다. "저장소"는 저장소 코드 건수, "코퍼스"는 P(같은 위치)·L(같은 줄)이고 "판독"은 코퍼스가 닿지 못해 메타·문서로 읽은 쌍이다.

| 정본                                        | 보조                                              | 저장소    | 코퍼스 | 처리                                                                 |
| ------------------------------------------- | ------------------------------------------------- | --------- | ------ | -------------------------------------------------------------------- |
| ts `require-array-sort-compare`(직접 켬)    | unicorn 같은 이름, sonarjs `no-alphabetical-sort` | 134·28·28 | P      | 보조 끔. ts 7건 대 unicorn 135건 대 sonarjs 134건                    |
| ts `prefer-string-starts-ends-with`         | unicorn 같은 이름                                 | 0         | P 3/3  | 보조 끔                                                              |
| ts `prefer-includes`                        | unicorn `prefer-includes`                         | 0         | L 2/2  | 둘 다 켬(이중 보고 인지)                                             |
| ts `prefer-find`                            | unicorn `prefer-array-find`                       | 0         | L 2/2  | 둘 다 켬(범위 차이는 판독)                                           |
| ts `prefer-regexp-exec`                     | sonarjs 같은 이름                                 | 0         | P 2/2  | 보조 끔                                                              |
| ts `prefer-regexp-exec`                     | unicorn `prefer-regexp-test`                      | 0         | L      | 둘 다 켬. 불리언 문맥에서 제안이 다르다. 수렴은 추론                 |
| ts `prefer-nullish-coalescing`              | unicorn `prefer-logical-operator-over-ternary`    | 0         | P      | 보조 끔(`??` 대 `\|\|` 반대 방향)                                    |
| ts `no-this-alias`                          | unicorn `no-this-assignment`                      | 0         | P      | 보조 끔                                                              |
| ts `no-extraneous-class`                    | unicorn `no-static-only-class`                    | 0         | L      | 보조 끔                                                              |
| ts `prefer-for-of`                          | unicorn `no-for-loop`                             | 0         | P      | 보조 끔. unicorn만 `--fix`가 있으나 전용성이 먼저다                  |
| ts `await-thenable`                         | unicorn `no-unnecessary-await`                    | 0         | P 3/3  | 보조 끔                                                              |
| ts `no-unnecessary-template-expression`     | unicorn `no-useless-template-literals`            | 0         | L      | 보조 끔                                                              |
| ts `no-unnecessary-type-conversion`         | unicorn `no-useless-coercion`                     | 0         | P 2/2  | 보조 끔                                                              |
| ts `no-unnecessary-boolean-literal-compare` | unicorn `no-unnecessary-boolean-comparison`       | 0         | P      | 보조 끔                                                              |
| ts `no-array-constructor`                   | unicorn `no-new-array`                            | 0         | 서로소 | 둘 다 켬                                                             |
| ts `no-require-imports`                     | unicorn `prefer-module`                           | 0         | ts만   | 둘 다 켬. `prefer-module` 무반응 원인 미확인                         |
| ts `no-deprecated`                          | sonarjs `deprecation`                             | 0         | P      | 보조 끔                                                              |
| tsc `verbatimModuleSyntax`                  | ts `consistent-type-imports`                      | 0         | 동시   | 둘 다 켬(autofix), `fixStyle: 'separate-type-imports'`               |
| import-x `no-duplicates`                    | 코어 `no-duplicate-imports`                       | 0         | P/L    | 코어는 켜지 않는다(`import type`도 오탐)                             |
| eslint-comments `no-unlimited-disable`      | unicorn `no-abusive-eslint-disable`               | 0         | P 2/2  | 보조 끔                                                              |
| ts `no-unused-vars`                         | sonarjs `no-unused-vars`·`unused-import`          | 0         | P      | 보조 끔                                                              |
| ts `no-floating-promises`                   | promise `catch-or-return`                         | 0         | P 2/2  | 보조 끔(채택 시)                                                     |
| ts `no-floating-promises`                   | vitest `valid-expect`                             | 0         | P      | 둘 다 켬                                                             |
| 코어                                        | sonarjs 코어 복제 6종                             | 줄 2      | P/L    | 보조 끔                                                              |
| regexp                                      | sonarjs 정규식 규칙 9종, 코어 3종(프리셋이 끔)    | 3, 줄 11  | P/L    | 보조 끔. `/a\|b/`는 sonarjs만 보고한다                               |
| ts 타입 규칙                                | sonarjs 4종                                       | 0         | P      | 보조 끔. `no-gratuitous-expressions`는 범위가 다르나 위반 0이라 감수 |
| unicorn                                     | sonarjs `prefer-single-boolean-return` 등 3종     | 1         | P      | 보조 끔                                                              |
| vitest                                      | sonarjs 테스트 규칙 7종                           | 0         | P/L    | 보조 끔                                                              |
| 코어 `no-useless-escape`                    | regexp `no-useless-escape`                        | 코어 1    | 판독   | 둘 다 켬(코어는 문자열 포함)                                         |

**지정 쌍 결론**:

1. **`no-fallthrough` 대 `noFallthroughCasesInSwitch`: tsc가 정본이고 `.ts`에서 코어를 끈다.** `// falls through` 주석이 있어도 tsc는 TS7029로 막고 코어는 통과시킨다[실측]. 이 저장소에 `switch`는 0개다. 근거: TypeScript tsconfig 문서, ESLint `no-fallthrough` 문서(Context7 `/eslint/eslint`).
2. **서식 4종: `eslint-config-prettier`로 끈다.** `empty-brace-spaces`·`number-literal-case`·`no-nested-ternary`·`template-indent`가 모두 꺼진다[실측]. 위반 28건이 사라진다. Prettier가 `0x5C`→`0x5c`, 중첩 삼항 괄호 제거를 하므로 규칙을 켜면 서식 도구와 싸운다[실측]. 판정표에 직접 끄면 공식 충돌 목록을 손으로 복제하게 된다. 마지막 릴리스가 2025-07이라 이후 생긴 unicorn 서식 규칙은 덮지 못하니 unicorn 갱신 때 확인한다.
3. **import-x `named`·`namespace`·`default`·`export`: 모두 끈다.** `named`는 `typescript` 프리셋이 끈다. 합성 결함에서 tsc는 TS2305·TS1192·TS2339·TS2323을 모두 내고 import-x는 보고가 없거나 중복이다[실측]. `.mjs` 사이 import는 측정하지 못했다.

**문서 정정 [실측]**: `no-restricted-paths` 초안의 세 번째 영역은 글롭과 비글롭을 섞어 "must contain either only glob patterns or none" 린트 오류를 낸다. `['./harness/test-utils/**','./harness/*/__tests__/**']`로 고치면 동작한다. 나머지 영역은 위반 import를 넣어 모두 보고됐고 오탐이 없었다. resolver 없이도 동작한다.

최종 zones다(`no-test-utilities-import`가 test-utils를 맡으므로 두 번째 영역에서 뺐다. 메시지는 모두 필수다).

```ts
zones: [
  {
    target: './scripts',
    from: './harness',
    message: '기능·기능 테스트는 하네스를 import 하지 않는다',
  },
  {
    target: ['./scripts/*.ts', './scripts/lib/*.ts'],
    from: ['./scripts/__tests__', './scripts/lib/__tests__', './scripts/__fixtures__'],
    message: '제품 코드에서 테스트 자산을 import 하지 않는다',
  },
  {
    target: './harness/!(test-utils)/*.ts',
    from: ['./harness/test-utils/**', './harness/*/__tests__/**'],
    message: '하네스 제품 코드에서 테스트 자산을 import 하지 않는다',
  },
  {
    target: ['./scripts/test-utils/**', './harness/test-utils/**'],
    from: ['./**/__tests__/**'],
    message: 'test-utils 는 테스트를 import 하지 않는다',
  },
  {
    target: './**/__tests__/**',
    from: './**/*.test.ts',
    message: '테스트끼리 import 하지 않는다. 공유는 test-utils',
  },
]
```

판정표 초안은 부록 A다. 판정표는 끈 규칙과 옵션을 바꾼 규칙만 담는다. 상위 폴더 `research.md` 4절의 38쌍 판독과 대조하면 대부분 일치하고, 8번(`no-for-loop`)은 갈린다. 이전 판독 정정: `unicorn/expiring-todo-comments`는 기본 `checkDates: false`라 시간 의존이 아니고 코퍼스에서 무반응이다. 다만 사용자 지정 후보라 명시 off는 유지한다.

### B4. 질문 10: unicorn `recommended`에서 끌 규칙

3,115건은 74규칙이다[실측].

| 분류                   | 규칙 수 | 건수  |
| ---------------------- | ------- | ----- |
| 끔                     | 9       | 2,239 |
| 옵션 변경              | 1       | 375   |
| 범위 한정 끔           | 2       | 78    |
| 켜고 자동 수정         | 26      | 155   |
| 켜고 수동              | 24      | 179   |
| 켜고 수동(제안만 있음) | 12      | 89    |

U8을 A로 정한 경우의 표다. B면 `name-replacements`는 옵션 변경, 24건 수동이다.

**끔·옵션·범위 끔** (영역은 제품/테스트/harness):

| 규칙                                           | 건수 | 영역        | 처리                      | 근거                                                                                               |
| ---------------------------------------------- | ---- | ----------- | ------------------------- | -------------------------------------------------------------------------------------------------- |
| `name-replacements`                            | 1380 | 221/1087/72 | U8                        | 이름별 표는 아래                                                                                   |
| `single-line-block-comment-style`              | 375  | 34/327/14   | `['error','single-line']` | 옵션으로 위반 0[실측]. 기본값은 375곳을 3줄로 펼친다. 끄는 대신 관행을 고정한다. sas-devc는 기본값 |
| `no-asterisk-prefix-in-documentation-comments` | 261  | 95/165/1    | 끔                        | 표준 JSDoc 줄머리를 부정하고 2,042줄을 바꾼다. 도크를 읽는 GF3이 깨진다[실측]. sas-devc도 끔       |
| `no-null`                                      | 193  | 56/126/11   | U7                        |                                                                                                    |
| `filename-case`                                | 185  | 14/166/5    | 끔이 아니라 옵션 지정     | `__tests__` 폴더 141건 + camelCase 파일 44건. A1의 값으로 0건                                      |
| `require-array-sort-compare`                   | 135  | 2/133/0     | 끔 + ts 정본              | 135→7. unicorn 제안 `localeCompare`는 로케일 의존이다                                              |
| `no-top-level-assignment-in-function`          | 44   | 0/44/0      | 범위 끔(U11)              | 모듈 수준 `tick`·`idSeq` 카운터. 객체로 감싸면 규칙만 피하는 편법이다                              |
| `consistent-boolean-name`                      | 38   | 17/21/0     | 끔(U11)                   | 접두 규약이 없다(`finished`, `intact`). `spy` 오탐. 상위 비용 규칙                                 |
| `no-thenable`                                  | 34   | 0/34/0      | 파일 끔                   | 전부 `schemaValidator.test.ts`의 JSON Schema `then` 키워드                                         |
| `number-literal-case`·`no-nested-ternary`      | 28   | 5/23/0      | 끔(Prettier)              | B3                                                                                                 |
| `no-exports-in-scripts`                        | 19   | 9/10/0      | 끔(U11)                   | 해시뱅 파일 7곳. CLI가 `main`을 내보내 테스트가 import하고 진입 가드가 부작용을 막는다             |

위반 0이지만 선제로 끄는 것: `expiring-todo-comments`, `no-abusive-eslint-disable`, `empty-brace-spaces`, `template-indent`(마지막 둘은 prettier 설정이 처리), 판정표의 unicorn 보조(`no-unnecessary-boolean-comparison`, `no-useless-template-literals` 등).

**켜 두는 규칙의 판단**:

| 규칙                                         | 판단                                                                                                                                                        |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-process-exit`                            | 켠다. `.ts` 진입점은 해시뱅으로 통과한다(위반 0). sas-devc가 끈 이유는 `n/no-process-exit` 정본인데 이 저장소에는 n이 없다. 걸리는 곳은 `.mjs` 껍데기뿐이다 |
| `prefer-json-import`                         | 판단할 것이 없다. `recommended`에서 꺼져 있다[실측]. `naming-rules.md` 6절의 조건문을 지운다. `no-barrel-files`도 꺼져 있어 쓰려면 직접 켠다                |
| `no-array-reduce`                            | 1건(`documentInvariants.prefix.test.ts:31`). 켜고 수동. sas-devc도 켠다                                                                                     |
| `no-array-sort`                              | 30건. `toSorted`로 수동. 제품은 이미 `toSorted`를 쓴다                                                                                                      |
| `consistent-function-scoping`                | 34건. 외부 변수를 안 쓰는 도우미를 밖으로 옮긴다                                                                                                            |
| `no-incorrect-template-string-interpolation` | 3건 전부 git `${rev}^{commit}` 오탐. 제안은 리비전 문법을 깬다. 상수 `PEEL_COMMIT = '^{commit}'`로 분리한다. 상류 보고 후보                                 |
| `prefer-type-error`                          | 35건 자동. 테스트 22파일                                                                                                                                    |

**`name-replacements` 이름별 상위**(대체어가 여럿이면 자동 수정이 없다. 전체 295종):

| 이름       | 건수 | 자동 | 이름               | 건수  | 자동 | 이름          | 건수 | 자동 |
| ---------- | ---- | ---- | ------------------ | ----- | ---- | ------------- | ---- | ---- |
| `doc`      | 144  | 144  | `repoDir`          | 44    | 0    | `ctx`         | 17   | 17   |
| `args`     | 133  | 132  | `docs`             | 34    | 0    | `relFilePath` | 12   | 0    |
| `rel`      | 75   | 0    | `ref`              | 33    | 33   | `docPath`     | 11   | 10   |
| `writeDoc` | 65   | 63   | `vaultDir`         | 26    | 0    | `extraEnv`    | 10   | 10   |
| `repo`     | 54   | 54   | `Env`              | 22    | 21   | `dev`·`prod`  | 8·8  | 8·8  |
| `env`      | 54   | 48   | `relDoc`·`relPath` | 17·17 | 0    | `pkg`         | 4    | 4    |
| `dir`      | 47   | 0    |                    |       |      |               |      |      |

파일명 22건: `cliEnv.ts`, `docId.ts`, `newDocId.ts`, `checkDocIds.ts`, `tmpGitVault.ts`(2곳)와 테스트 16건이다. 폴더 `test-utils`는 지적되지 않는다(파일 기본 이름만 본다)[실측]. 이름 규칙이 먼저 정한 이름이 많아 전면 적용은 개명 연쇄를 부른다.

**`--fix` 실측** [`eslint --fix` 복사본, 대상 `scripts`·`harness/wiki-documents`·`harness/test-utils`·루트 설정]:

| 항목             | A: `recommended` 그대로 | B: 끌 후보 15개 끔 |
| ---------------- | ----------------------- | ------------------ |
| 수정 전 위반     | 3,258                   | 610                |
| 수정 파일        | 188                     | 70                 |
| 줄 변경          | +6,099 / −5,366         | +199 / −214        |
| unicorn 위반     | 3,115 → 1,369           | 467 → 323          |
| 2차 `--fix` 변경 | 0                       | 0                  |
| `tsc`            | 0                       | 0                  |
| vitest           | 1,328/1,329             | 1,329/1,329        |
| harness          | 277/280                 | 280/280            |
| 산출물 11종      | 동일                    | 동일               |
| Prettier 재서식  | 103/188파일             | 22/70파일          |

B의 끈 목록은 `name-replacements`, `single-line-block-comment-style`, `no-asterisk-prefix-in-documentation-comments`, `no-null`, `filename-case`, `number-literal-case`, `no-nested-ternary`, `empty-brace-spaces`, `template-indent`, `expiring-todo-comments`, `no-abusive-eslint-disable`, `no-exports-in-scripts`, `consistent-boolean-name`, `no-thenable`, `require-array-sort-compare`다.

자동 수정은 한 번에 수렴한다. 대신 B 기준 새 위반이 순증 12건 드러난다: `prefer-logical-operator-over-ternary` 5(판정표로 꺼진다), `no-empty-function` 3, `prefer-nullish-coalescing` 2, `prefer-includes-over-repeated-comparisons` +1, `prefer-set-methods` +1. `wiki.ts:27`의 `Boolean(meta) ? meta : {}`는 `meta ?? {}`로 바꾸면 falsy 비널 값에서 달라지니 타입을 보고 `meta || {}`를 검토한다.

B 수정 뒤 남는 위반은 357건이다: unicorn 323, vitest 8, 코어 9, import-x 2, typescript-eslint 12, 파싱 3[실측, vitest 옵션 적용].

**sas-devc와 다른 결론과 이유**:

| 규칙                              | sas-devc     | 여기               | 이유                                            |
| --------------------------------- | ------------ | ------------------ | ----------------------------------------------- |
| `no-process-exit`                 | 끔           | 켬                 | n이 없어 대체 담당이 없다                       |
| `name-replacements`               | 켬           | U8                 | 이 저장소는 이름이 먼저 확정돼 1,380건 충돌한다 |
| `no-null`                         | 켬(4파일 끔) | U7                 | `null` 쓰는 파일이 60개다                       |
| `single-line-block-comment-style` | 기본         | `single-line`      | 한 줄 블록 주석이 관행이다                      |
| `require-array-sort-compare`      | unicorn 유지 | ts 정본            | 문자열 배열 제외로 135→7이고 정본 우선이다      |
| 정규식 코어 3종                   | 코어 되살림  | regexp 프리셋 유지 | regexp가 확장판이라고 공식 문서가 밝힌다        |
| `consistent-boolean-name` 등      | 기본         | U11                | 위반 집중과 규약 부재                           |

**켜고 자동 수정(26규칙)**: `prefer-type-error` 35, `prefer-unicode-code-point-escapes` 20, `numeric-separators-style` 17, `prefer-ternary` 14, `prefer-split-limit` 13, `no-negated-array-predicate` 7, `escape-case` 7, `no-useless-undefined` 5, `prefer-set-has` 4, `prefer-early-return` 4, `prefer-continue` 4, `prefer-string-raw` 3, `no-for-each` 3, `prefer-minimal-ternary` 2, `prefer-array-from-map` 2, `prefer-direct-iteration` 2, `prefer-promise-try` 2, `consistent-conditional-object-spread` 2, `prefer-combined-guards` 2, 그리고 1건씩 `explicit-length-check`, `prefer-smaller-scope`, `prefer-export-from`, `no-negated-condition`, `prefer-global-number-constants`, `no-unnecessary-string-trim`, `prefer-string-replace-all`.

**켜고 수동(24규칙)**: `consistent-function-scoping` 34, `no-unnecessary-parameters` 31, `max-nested-calls` 27, `prefer-await` 23, `no-unreadable-for-of-expression` 14, `no-unsafe-string-replacement` 10, `prefer-simple-condition-first` 9, `no-declarations-before-early-exit` 4, `no-unreadable-array-destructuring` 4, `no-incorrect-template-string-interpolation` 3, `no-await-expression-member` 3, `prefer-top-level-await` 3, `no-duplicate-if-branches` 2, `prefer-includes-over-repeated-comparisons` 2, 그리고 1건씩 `no-array-reduce`, `no-return-array-push`, `no-unused-builtin-method-return`, `no-duplicate-loops`, `prefer-native-coercion-functions`, `no-break-in-nested-loop`, `prefer-object-iterable-methods`, `prefer-set-methods`, `no-unreadable-object-destructuring`, `no-useless-recursion`.

**켜고 수동·제안만(12규칙)**: `no-array-sort` 30, `prefer-iterator-to-array` 12, `prefer-then-catch` 10, `prefer-number-is-safe-integer` 7, `no-computed-property-existence-check` 7, `prefer-number-coercion` 7, `no-array-callback-reference` 6, `no-immediate-mutation` 3, `no-unnecessary-array-flat-map` 2, `no-array-reverse` 2, `prefer-default-parameters` 2, `prefer-switch` 1.

**실결함 후보 [실측]**: `scripts/__tests__/build.conventionScope.test.ts:15-23`의 `Array.of(…).join('\n')`은 결과를 쓰지 않는 문장이다(`no-unused-builtin-method-return`). 상수가 사라진 흔적으로 보인다.

### B5. 질문 11: vitest 126건, 코어 12건, 기타

| 규칙                                    | 건수 | 위치                                                                                                                                                                                   | 처리                                                                                                                                                                                                |
| --------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vitest/valid-expect`                   | 116  | 31파일(`summary.cliExit` 16, `deadValues.guard` 9 등)                                                                                                                                  | `['error', { maxArgs: 2 }]` 한 줄로 0[실측]. 코드가 `expect(값, 메시지)`를 쓰고 Vitest가 공식 지원한다(Context7 `/vitest-dev/vitest` `docs/api/expect.md`). sas-devc `eslint.config.mjs:362`와 같다 |
| `vitest/expect-expect`                  | 2    | `git.optionTermination.test.ts:131`, `git.recordFraming.test.ts:181`                                                                                                                   | `{ assertFunctionNames: ['expect', 'expectSeamPresent'] }`로 0[실측]                                                                                                                                |
| `vitest/no-conditional-expect`          | 5    | `documentReport.test.ts:121`, `gitHooks.contract.test.ts:75`, `schemaValidator.test.ts:370-373`                                                                                        | 수동. 분기마다 케이스를 나누거나 단언을 무조건으로                                                                                                                                                  |
| `vitest/no-standalone-expect`           | 3    | `readme.contract.test.ts:142`, `serving.costProfile.test.ts:104-105`                                                                                                                   | 수동. 도우미가 던지게 하거나 첫 `it`로 옮긴다                                                                                                                                                       |
| `preserve-caught-error`                 | 6    | `harness/test-utils/seedExampleVault.ts:548`, `scripts/test-utils/seedExampleVault.ts:523`, `readme.payloadShape.test.ts:318`, `git.ts:194`, `parseVault.ts:157`, `cursorVault.ts:213` | `new Error(msg, { cause: error })`                                                                                                                                                                  |
| `no-regex-spaces`                       | 2    | `ciArtifacts.contract.test.ts:36,118`                                                                                                                                                  | 자동 수정                                                                                                                                                                                           |
| `no-extra-boolean-cast`                 | 1    | `wiki.ts:27`                                                                                                                                                                           | 수동(B4의 주의)                                                                                                                                                                                     |
| `no-unsafe-finally`                     | 1    | `git.historyRunner.test.ts:116`                                                                                                                                                        | 정리 로직을 도우미로 빼고 finally에서 throw를 없앤다                                                                                                                                                |
| `no-useless-escape`                     | 1    | `git.specialPaths.test.ts:149`                                                                                                                                                         | 백슬래시 하나 제거(값 동일)                                                                                                                                                                         |
| `no-irregular-whitespace`               | 1    | `trackedScan.ts:172` 주석의 U+200B                                                                                                                                                     | 문구를 바꿔 제거. `skipComments`는 쓰지 않는다                                                                                                                                                      |
| `import-x/no-named-as-default(-member)` | 2    | `eslint.config.ts:7,31`                                                                                                                                                                | `import { importX } from 'eslint-plugin-import-x'`(사용자 적용)                                                                                                                                     |
| 파싱 오류                               | 3    | `scripts/{feeds,summary,wiki}.mjs`                                                                                                                                                     | 아래                                                                                                                                                                                                |

**`preserve-caught-error` 동작 동일성 [실측·코드]**: `cause`는 own 비열거 속성이라 `message`·`JSON.stringify`에 나타나지 않는다. 6곳 모두 소비처가 `error.message`만 출력한다. 저장소에 `{ cause: error }` 선례가 7곳 있고 `.cause`를 단언하는 테스트는 없다. `parseVault.ts:157`은 잡힌 값이 `null`·`undefined`인 분기라 `{ cause: undefined }`가 되며 관측 영향이 없다. 6건 적용 뒤 tsc 0, 테스트 1,329+280, 산출물 11종 동일이다. 위험은 앞으로 `toEqual(new Error(…))` 비교를 쓸 때 Vitest가 `cause`까지 본다는 점이다[추론].

**`.mjs` 껍데기 3개 [충돌 병기]**: tsconfig가 포함하지 않아 타입 인식 규칙이 파싱 오류를 낸다. 비타입으로 재면 unicorn 6건이 나온다(`feeds.mjs`·`wiki.mjs` 각 `prefer-await`·`prefer-top-level-await`·`no-process-exit`).

- 거버넌스: 비타입 블록(`disableTypeChecked`, `projectService: false`)으로 린트하고 해시뱅을 단다. 도구 설정 원칙이 ".mjs는 코어 규칙 그룹으로 둔다"이고 `ignores`는 억제 수단이다.
- 분해 담당: `globalIgnores`에 넣는다. tsconfig가 이미 제외하고 곧 지울 임시물이다.
- 권장 [의견]: 비타입 블록이다. 8줄 파일 두 개를 `try { await main() } catch (error) { …; process.exit(1) }`로 바꾸고 해시뱅을 단다. 부모 저장소 구동은 미검증이니 `cli.legacyEntrypoints` 테스트로 확인한다. 정확히 3파일을 `trackedFiles.guard`로 고정한다.

### B6. 질문 12: 동작을 바꿀 수 있는 수정

`prefer-at`·`prefer-spread`는 위반 0건이다. `no-array-for-each`는 v79에서 `no-for-each`(3건, 테스트)로 이름이 바뀌었다. `no-await-expression-member`는 3건이지만 수정이 붙지 않았다[실측].

규칙별 격리 실행(변경이 생긴 32규칙 전부)에서 깨진 것은 둘이다[실측]:

| 원인 규칙                                      | 깨진 테스트                                                            | 원인                                                               |
| ---------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `name-replacements`                            | `git.test.ts`(1건), `documentInvariants.grandfathering`의 GF0·GF1(2건) | 소스 문자열 `execFileSync('git', args,`와 `statuses` 앵커를 읽는다 |
| `no-asterisk-prefix-in-documentation-comments` | 같은 파일 GF3(1건)                                                     | 함수 도크를 줄 단위로 읽는다                                       |

나머지 30규칙은 tsc 0, 테스트 전량, 산출물 동일이다. **산출물을 바꾼 규칙은 없다.** 한계: 산출물은 현재 `wiki/` 한 벌과 현재 이력 기준이다.

자동 수정이 붙고 위험이 있는 규칙:

| 규칙                                                                                                                              | 제품 위치                                                                                                                                                                               | 위험                                                                             | 실측      |
| --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------- |
| `prefer-split-limit`                                                                                                              | `git.ts:507,628,840`, `documentRules.ts:68`                                                                                                                                             | `limit`은 나머지를 버린다. N이 구조분해 개수와 같으면 동일                       | 통과·동일 |
| `prefer-continue`·`prefer-early-return`·`prefer-ternary`·`prefer-combined-guards`·`prefer-minimal-ternary`·`no-negated-condition` | `gitWalk.ts:318`, `checkDocIds.ts:275`, `slugPlugin.ts:20`, `feeds.ts:152`, `cliEnv.ts:39`, `derive.ts:123,331`, `git.ts:797,823`, `ignore.ts:32`, `parse.ts:158,371,379`, `feed.ts:56` | 단락 평가·부수효과 순서. `feed.ts:56`(피드 정렬)과 `derive.ts:123`이 산출물 경로 | 통과·동일 |
| `prefer-promise-try`                                                                                                              | `feeds.ts:88`                                                                                                                                                                           | 동기 throw가 거절로 같다                                                         | 통과·동일 |
| `prefer-array-from-map`·`prefer-direct-iteration`·`prefer-set-has`·`prefer-export-from`                                           | `gitWalk.ts:239`, `documentState.ts:170,254`, `derive.ts:191`, `artifact.ts:33`                                                                                                         | 콜백 인자 수. 이번 콜백은 무관                                                   | 통과·동일 |
| `consistent-conditional-object-spread`                                                                                            | `git.ts:763-764`                                                                                                                                                                        | `false` 전개는 무시되어 동치                                                     | 통과·동일 |
| `no-negated-array-predicate`                                                                                                      | `feedCursor.ts:279`, `schemaValidator.ts:53,198,274,304`                                                                                                                                | 빈 배열도 동치                                                                   | 통과·동일 |

제안만 있어 수동 적용 때 동작이 바뀔 수 있는 규칙:

| 규칙                                         | 제품 위치                                               | 위험                                                                                                     | 권고                            |
| -------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `prefer-number-coercion`                     | `feeds.ts:230,279`, `parse.ts:394`, `parseVault.ts:110` | `''`→0, `'12abc'`→NaN, `'1e3'`→1000. 지금은 앞단 검증으로 동치. `parseVault.ts:110`은 `generatedAt` 경로 | 가드를 유지하며 수동            |
| `prefer-number-is-safe-integer`              | `feeds.ts:280`, `schemaValidator.ts:165`                | 큰 정수의 스키마 `integer` 판정이 변한다                                                                 | 의도 확인 뒤 수동               |
| `prefer-default-parameters`                  | `derive.ts:350`, `schemaValidator.ts:40`                | `??`는 `null`도 대체, 기본 인자는 `undefined`만                                                          | 호출처 확인                     |
| `prefer-simple-condition-first`              | `git.ts:303`, `schemaValidator.ts:203-221`              | 순서가 바뀌면 `new RegExp`·`Date.parse` 예외가 달라진다                                                  | 순서 유지가 안전                |
| `prefer-top-level-await`·`prefer-await`      | `checkDocIds.ts:296`, `feeds.ts:294`, `wiki.ts:69`      | 종료 코드·stderr 계약                                                                                    | 진입 가드 안 `try/await`로 수동 |
| `prefer-iterator-to-array`                   | `derive.ts:191,271,277`, `gitWalk.ts:101`               | 순서는 같다. 요약 트리 경로                                                                              | 적용 뒤 산출물 비교 필수        |
| `no-array-callback-reference`                | `derive.ts:271,277`                                     | 콜백 추가 인자. `toArray`는 1인자라 안전                                                                 | 수동                            |
| `no-incorrect-template-string-interpolation` | `feedCursor.ts:363`, `vaultFacts.ts:82`                 | 제안이 리비전 문법을 깬다                                                                                | 제안 적용 금지, 상수 분리       |

`cache/*.json` 경로에 닿는 제품 위반: 정렬(`feed.ts:56`, `derive.ts:191,271,277`), 날짜(`parseVault.ts:110,121`, `feeds.ts:164`), 직렬화(`no-null` 위치 전부), Git 출력 파싱(`git.ts:262,304,363,507,628,840,851,876-883,887`), frontmatter 파싱(`parse.ts:55,84,158,371,379,394`), 스키마(`schemaValidator.ts:165,203-221`). 이 파일을 건드리는 커밋은 산출물 비교를 한다. regexp 위반 제품 13건(`no-super-linear-backtracking` 5 등)도 파서 정규식이라 같은 검증이 필요하다[추론].

`feeds.ts:164`, `parseVault.ts:121`의 `timestamps.sort()`는 ISO-8601 UTC 문자열이라 코드 유닛 순서가 시간순이다. ts 정본은 문자열 배열을 지적하지 않으므로 그대로 둔다.

## C. 이름 규칙과 R11의 미결

### C1. 질문 13: 미결 항목 권장

`[공용]`은 공용 하네스가 이미 답한 항목이다.

**`naming-rules.md`**

| 항목                                    | 권장                                                                                                                                                                                                                           | 근거                                                                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| 금지 낱말 목록                          | A1의 `forbiddenPatterns`                                                                                                                                                                                                       | 낱말 전체 일치라 camelCase 합성을 패턴으로 덮는다. 실측 위반 0                                                           |
| R-B2b 단일 소스 `[공용]`                | `test-targets`가 판정한다. `__tests__`의 부모에 같은 이름 소스가 있으면 단일, 없으면 `targetOverrides`. 자체 가드 ②③은 버린다. 의미 차이는 U9                                                                                  | `repository-checks.md:51-68`                                                                                             |
| 하네스 대상 이름 예외                   | 폐지                                                                                                                                                                                                                           | camelCase 단일. 위반 0                                                                                                   |
| R-B2c 파일명 `[공용]`                   | `forbiddenPatterns`                                                                                                                                                                                                            |                                                                                                                          |
| R-B2c 제목·주석 `[공용]`                | `createCommentConfig`가 코드 전체와 제목에 건다. 제품 주석 포함. 기본 패턴은 더할 수만 있다                                                                                                                                    | `no-reference-patterns.md:42-46,94`                                                                                      |
| 사례 ID                                 | 금지 대상이 아니다. 유일성을 강제한다(U4)                                                                                                                                                                                      | `repository-checks.md:107-140`                                                                                           |
| 주석 인용                               | 임시 문서 인용은 추가 패턴으로 금지(U3)                                                                                                                                                                                        | 저장소에 없는 문서는 근거를 따라갈 수 없다[추론]                                                                         |
| R-N13 적용 위치                         | `scripts/test-utils/`·`harness/test-utils/`만. `scripts/lib`는 기능 모듈 폴더로 정의한다. 강제는 `testUtilsConsumers.guard`: 직접 소비처(`*.test.ts` 또는 다른 test-utils)가 둘 미만이면 실패, 허용 목록은 `atomicStress` 하나 | `scripts/lib`에 비테스트 소비처 1개 이하 모듈이 8개이고 위반이 아니다. test-utils는 `atomicStress` 외 모두 둘 이상[실측] |
| R-N14 `__fixtures__` 하위 폴더 `[공용]` | 허용, 데이터만. 코드를 넣으면 `directory-name-case`가 잡는다                                                                                                                                                                   |                                                                                                                          |
| R-N15                                   | `atomicStress.ts` 예외 1건. knip `entry`는 Phase 5                                                                                                                                                                             | 확정 사항                                                                                                                |
| R-N16 짝                                | `trackedFiles.guard`. `*.helpers.ts`는 현재 0개                                                                                                                                                                                |                                                                                                                          |
| R-N17 범위 규칙                         | 위치는 `test-filename`이 정한다`[공용]`. 하네스 예외 폐지. 내용 판정은 U5                                                                                                                                                      | `test-filename.md:7-10`                                                                                                  |
| 폴더 kebab `[공용]`                     | `directory-name-case`. 자체 가드도 `eslint-plugin-check-file`도 들이지 않는다. 한계는 린트되는 파일의 부모만 본다는 점이다                                                                                                     |                                                                                                                          |
| 데이터 JSON 케이스                      | kebab-case, `trackedFiles.guard`로 강제                                                                                                                                                                                        | 추적 JSON 13개 전부 kebab. 공용 규칙은 JSON을 보지 않는다                                                                |

**`exception-ledger.md`**

| 항목                      | 권장                                                                                                                                                                                                                                           | 근거                                       |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 파일 형식·위치 `[공용]`   | JSON, `*.grants.json`, `harness/enforce/`                                                                                                                                                                                                      | `suppression-grants.md:26`                 |
| 근거 문구 정규화 `[공용]` | 없음. 양끝 공백만 빠지고 정확히 일치, 한 줄                                                                                                                                                                                                    | `no-unapproved-suppressions.md:11`         |
| prettier-ignore `[공용]`  | 원장에 넣지 않는다. 232건은 U12                                                                                                                                                                                                                | 공용 판별이 `nonapproval`                  |
| knip 태그 `[공용]`        | 넣는다. `assignedTypes`에 `knip`. 앱은 `@public`·`@beta` 금지. 현재 0건                                                                                                                                                                        |                                            |
| `.skip`/`.todo`           | 금지. `vitest/no-disabled-tests`를 error로(프리셋은 warn), `vitest/warn-todo`를 켠다. 불가피하면 next-line 억제 + grant. 현재 0건, `it.skipIf(IS_ROOT)` 1건은 환경 분기라 대상이 아니다                                                        | 공용 대장에 없다                           |
| 나머지 수단               | 커버리지·TS·jscpd는 inline 대장, 시크릿은 `--forbidden-type secretlint`, 설정 완화는 `suppression-settings`, 스크립트 완화는 `suppression-invocations`, bulk suppression은 `lint-bypass`. 배선은 Phase 5                                       | `suppression-grants-cli.md:17-19`          |
| 끌 수 없는 규칙           | `coreRules` = 공용 정책 조각의 규칙 전부. 팩토리가 `common-ts/no-unapproved-suppressions`, `eslint-comments/*` 8종, `ban-ts-comment`를 더한다. `lint-bypass`는 같은 목록 + 접두 둘. P0 타입 규칙은 넣지 않는다(사용자 승인 경로가 남아야 한다) | sas-devc `eslint.config.mjs:151-158`       |
| 원장 변경 서명            | 도입하지 않는다(R-N18 포함)                                                                                                                                                                                                                    | 공용이 승인 파일 보호를 기존 계약에 맡긴다 |

**보호 해제 중 초기 원장·판정표의 신뢰 절차(권장)**:

1. 에이전트는 `harness/enforce/` 승인 파일을 변경안으로 만들고 항목별 표(규칙, 설정, 사유, 근거)를 사용자에게 보인다.
2. 사용자가 검토해 적용하고 그 커밋 SHA를 승인 기준 커밋으로 유지 문서에 기록한다. 완료 후 보관되는 문서에만 두지 않는다.
3. 기존 억제는 `baseline`, 새 억제만 `grant`를 쓴다.
4. 보호 복구 뒤 `git diff <승인 기준 커밋> HEAD -- harness/enforce`를 사용자가 확인하고 `suppression-grants check --mode range --base <승인 기준 커밋> --head HEAD`와 full 모드를 돌리며 쓰기 차단을 확인한다.

**[사실]** 지금 작업 트리의 보호 목록은 `harness/common-hooks`·`harness/common-scripts`만 막는다. `harness/enforce/`는 이 해제 상태에서 쓸 수 있고, 전체 복구는 정리 phase에 사용자가 한다.

### C2. 질문 14: 공용 규칙 실제 위반 수

| 항목                    | 위반                                          | 비고                                                                   |
| ----------------------- | --------------------------------------------- | ---------------------------------------------------------------------- |
| 파일 이름               | 0                                             | `filename-case`, `filename-role-suffix`, `filename-export-match`       |
| 테스트 파일 문법        | 0(141개)                                      | 종류 사용: contract 12, guard 2, seam 1, render 1, `.source-scan` 1    |
| 폴더                    | 0                                             |                                                                        |
| 경로                    | far 171, test-utils 0                         | U2                                                                     |
| 주석 기본 패턴          | 952                                           | work-history 827(125파일), numeric-source 125(59파일), temporary-doc 0 |
| 주석 추가 패턴          | `\bPRD\b` 14(10파일), `prd.md` 5, `plan.md` 1 | 임시 문서 인용 주석 20개/14파일(TypeScript 파서로 주석만 추출)         |
| 계획 식별자 주석        | 650개/125파일(합집합)                         | `RED` 204, `GREEN` 82, `P1~P6` 약 364, `Task N` 143, `T1~T6` 20        |
| 제목 기본 패턴          | 157(47파일)                                   | RED/GREEN/REFACTOR 146, numeric 2, temporary-doc 0                     |
| 계획 식별자 제목        | 25(21파일), `P\d+`만 22(19파일)               |                                                                        |
| 사례 ID 제목            | 접두 412(62파일), 낱말 689(85파일)            | `naming-rules.md`의 "약 299개"는 갱신 필요                             |
| 전부 합친 `valid-title` | 549(72파일)                                   | 사례 ID 금지안까지 넣은 값. U4-A면 해당 없음                           |
| Vitest 수명 주기        | 46 + 금지 메서드 3                            | `process.env.X=` 직접 쓰기 43, `beforeAll`의 `stubEnv` 3               |
| 저장소 열거             | 1                                             | `deadValues.guard.test.ts:315`                                         |
| 억제 표지               | 5                                             | 오탐 4 + 승인 필요 1                                                   |
| test-targets            | 49                                            | U9                                                                     |
| source-scan             | 99 누락                                       | U5                                                                     |

정리 영역별 work-history 분포: `scripts/__tests__` 428, `scripts/lib/__tests__` 263, `scripts/test-utils` 59, wiki-documents 테스트 30, `scripts/lib` 29, `harness/test-utils` 15, scripts 루트 2, wiki-documents 1. 제품 코드는 소수이고 테스트가 대부분이다.

Vitest 정리 설정 영향[실측]: `clearMocks`·`restoreMocks`·`unstubEnvs`·`unstubGlobals`를 켠 전체 실행은 1,331/1,332 통과이고, 실패 1건은 `derive.test.ts` 시간 비율 단언이다. 같은 설정의 반복 실행에서 통과와 실패가 섞였고 옵션 단독 적용은 모두 통과해 옵션과 무관한 불안정으로 판단한다[추론].

### C3. 질문 15: 억제 인벤토리와 grants

인벤토리 [실측 `rg`]: `@ts-expect-error` 4(모두 테스트: `cli.contract.test.ts:291,298`, `documentRules.test.ts:67`, `artifact.feeds.test.ts:75`), `eslint-disable` 1(`derive.test.ts:359`), `prettier-ignore` 232, 그 밖의 표지 0.

U14-A의 승인표다. `eslint-disable` 한 건만 등록한다.

```json
{
  "$schema": "../common-ts/dist/schemas/grants.schema.json",
  "items": [
    {
      "id": "derive-json-roundtrip-keys",
      "kind": "inline",
      "type": "eslint",
      "file": "scripts/lib/__tests__/derive.test.ts",
      "targets": ["unicorn/prefer-structured-clone"],
      "reason": "JSON 직렬화 경계에서 배송되는 키를 검증한다.",
      "lines": 1,
      "count": 1,
      "baseline": { "commit": "8a75cbb6bead0ae0e155cb372aadb063179e33ae" }
    }
  ]
}
```

주석은 다음처럼 바꾼다. 사유는 승인표와 글자까지 같아야 한다.

```text
// eslint-disable-next-line unicorn/prefer-structured-clone -- [approval:derive-json-roundtrip-keys] JSON 직렬화 경계에서 배송되는 키를 검증한다.
```

U14-B면 다음 세 항목을 더하고 `testFiles`를 뺀다. `type: "typescript"`, `targets: []`, `lines: 1`, 같은 `baseline`이다.

| id                                   | file                                                     | count | reason                                              |
| ------------------------------------ | -------------------------------------------------------- | ----- | --------------------------------------------------- |
| `cli-contract-summary-missing-vault` | `scripts/__tests__/cli.contract.test.ts`                 | 2     | 필수 vault를 생략했을 때의 거부 계약을 확인한다     |
| `document-rules-meta-as-of`          | `harness/wiki-documents/__tests__/documentRules.test.ts` | 1     | 날짜가 아닌 메타 값을 넣어 검사기의 거절을 확인한다 |
| `artifact-feeds-path-escape`         | `scripts/lib/__tests__/artifact.feeds.test.ts`           | 1     | 열거값 밖의 경로 입력으로 탈출 방어를 확인한다      |

주석은 `// @ts-expect-error [approval:<id>] <reason>`이다.

모드별 실측 결과:

| 상황                                                  | 결과                                                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| full, 승인표 + 주석 수정(오탐 4건 제외)               | pass, 1.5초                                                                                 |
| full, `testFiles` 켬 + 4항목 승인표                   | violation 3(`grants/unused`)                                                                |
| full, `testFiles` 없음 + eslint만                     | violation 4(`grants/missing`)                                                               |
| pre-commit, 새 grant(300초)                           | 시작 전 1초 violation, 시작·중간·끝 pass, 끝 뒤 1초 violation. `+09:00`도 정상. 양 끝 포함  |
| range                                                 | 커밋마다 판정. 첫 스냅샷의 위반은 뒤 커밋이 고쳐도 violation. base는 head의 조상이어야 한다 |
| baseline 커밋에 예외 없음                             | violation `grants/anchor`                                                                   |
| baseline이 head의 조상 아님(squash·rebase 시뮬레이션) | error, exit 2                                                                               |
| 없는 OID                                              | error, exit 2                                                                               |
| 병합 커밋으로 합친 이력                               | full pass                                                                                   |
| baseline 뒤 대상 파일 개명                            | violation `grants/anchor`                                                                   |

**Git 이력 판정과 저장소 정책 [코드·실측]**: baseline은 얕은 저장소를 거부하고 `git merge-base --is-ancestor`로 조상을 확인한다. range는 `rev-list --topo-order --reverse --max-count=10001 base..head`이고 커밋마다 committer 시각으로 새 승인의 창을 판정한다. 저장소 정책은 `README.md:749`의 "rebase·squash·amend·force-push는 이 리포에서 금지"이고 `main`에 병합 커밋이 4개 있으며 CI checkout은 `fetch-depth: 0`이다. **충돌하지 않는다[추론].** 다만 다음 네 조건에서 깨진다: PR을 squash·rebase로 병합(exit 2), 얕은 clone, 앵커 뒤 대상 파일 개명, range를 긴 브랜치 전체에 적용. GitHub의 PR 병합 허용 설정은 확인하지 못했다.

**`baseline.commit` 값**: `8a75cbb6bead0ae0e155cb372aadb063179e33ae`(Phase 4 첫 커밋 직전). 이 트리에 예외가 같은 경로·사유로 있고 ID 없는 주석도 앵커 증거로 인정된다[실측]. 승인표와 주석 수정은 뒤 커밋이어도 된다. 앵커가 사라지는 병합 방식으로 바뀌면 같은 항목을 `grant`로 다시 등록하면 앵커 의존이 없다[의견]. range·pre-commit은 Phase 4 시작 이후 커밋으로 한정한다. 새 예외는 `grant { approvedAt, timeoutSeconds ≤ 3600 }`다.

앞선 설계가 "git 이력으로 재판정하지 않는다"고 정한 것과 공용 range 모드는 다르다. 공용 우선이되 쓰는 시점은 소비자가 고른다. Phase 5 배선은 pre-commit과 full(CI)을 쓰고 range는 보호 복구 확인에만 쓰면 앞선 결정과 어긋나지 않는다[의견].

## D. Phase 3에서 넘어온 항목

### D1. 질문 16

**`documentInvariants.grandfathering.test.ts` [사실]**: GF0·GF1은 이미 지워진 줄 `if (statuses.length === 0) continue`의 등가성을 재현하려고 소스를 변이해 임시 파일로 로드한다. 그 줄은 소스에 없고 근거는 `documentInvariants.ts:38-39` 함수 도크로 옮겨졌다. 목적이 끝난 전환 검증이다. 소스 앵커를 읽어 `name-replacements` 수정에도 깨진다.

변경안:

1. GF0(`합성 사본의 로딩 경계`)와 GF1을 지운다.
2. `loadVariants`, `statusesStatements`, `relativeRuntimeImports`, `VariantModule`, `assertVariantModule`, `EARLY_CONTINUE`, `observe`를 지운다. import에서 `mkdtempSync`, `rmSync`, `writeFileSync`, `tmpdir`, `pathToFileURL`, `ts`, `assertObjectRecord`를 뺀다.
3. `STATUS_MATRIX`는 기대값을 넣은 표 테스트로 바꾼다. 다음 판정이 현재 동작이다[실측]: 빈·수정만·추가만·삭제만·rename·vault 밖은 통과, 추가+삭제만 throw다. 등가성 대신 동작을 직접 고정하고 GF2의 양방향 단언은 그대로 둔다.
4. GF3은 소스를 읽으므로 `documentInvariants.grandfathering.source-scan.test.ts`로 분리한다. R-N17의 표지 위치에 맞추기 위해서다. 함수 도크가 `CN1`·`FO7`을 가리킨다는 단언은 유지한다.
5. 제목·주석의 `F-8`, `CX-6O`, `§12-⑥`, `Task 6`, `p6-gf-`를 재작성 묶음에서 지운다.

테스트 건수는 harness에서 2건 줄고 표 테스트 7건이 늘어난다.

**`parseVault.generatedAt`의 GA1 [사실]**: `callableArity`로 `parseVault.ts`의 선언과 호출 인자 수를 소스에서 센다. 호출 인자 수는 이미 tsc가 잡는다(TS2554). 남은 가치는 선언 매개변수가 1개라는 고정이고 `expect(deriveGeneratedAt).toHaveLength(1)`이 런타임으로 본다.

변경안:

```ts
{
  name: 'sas-wiki/generated-at-arity',
  files: ['scripts/lib/parseVault.ts'],
  rules: {
    'no-restricted-syntax': [
      'error',
      {
        selector: "FunctionDeclaration[id.name='deriveGeneratedAt'][params.length!=1]",
        message: 'generatedAt 은 문서만 입력으로 받는다. items 를 다시 받으면 억제된 항목의 시각이 새어 나간다.',
      },
      {
        selector: "CallExpression[callee.name='deriveGeneratedAt'][arguments.length!=1]",
        message: 'generatedAt 은 문서만 입력으로 받는다. items 를 다시 넘기지 않는다.',
      },
    ],
  },
},
```

두 선택자는 `Linter`로 확인했다: 2인자 선언과 0·2인자 호출을 보고하고 1인자 호출은 통과시킨다[실측].

- `scripts/lib/__tests__/parseVault.generatedAt.test.ts`의 GA1에서 `readFileSync`, `callableArity`, `HERE`, `SCRIPTS_DIR`, `PARSE_VAULT_SOURCE`를 지우고 `toHaveLength(1)`만 남긴다. 이 파일은 소스를 읽지 않게 된다.
- `callableArity`의 소비자는 이 테스트뿐이다[실측]. `scripts/test-utils/sourceSyntax.ts`의 함수와 `sourceSyntax.test.ts`의 `함수 arity` describe(SX9~~SX12, SX23~~SX27 등)를 지운다. 건수가 줄어드니 커밋에 사유를 적는다.
- `no-restricted-syntax`는 flat config에서 뒤 블록이 옵션을 덮어쓰므로 같은 파일에 다른 블록이 이 규칙을 쓰면 합쳐야 한다. `restricted-messages`가 메시지 공백을 막는다.

### D2. 질문 17: 테스트 보강 대상

Phase 3 시작(`1382ea4`) 뒤 추가된 줄의 미도달 분기를 coverage로 뽑고 코드를 읽어 나눴다[실측 `vitest run --coverage` 90.39/84.03/94.23/91.46]. 자식 프로세스로 도는 CLI 분기(`feeds.ts:205-215`, `summary.ts:78`)는 `summary.cliExit` 등이 이미 물지만 in-process 계측에 잡히지 않는다.

**보강한다(닿을 수 있다)**:

| 파일·분기                                                     | 도달 방법                                                                                                 | 테스트 위치                            |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `ignore.ts:32,38,39,106` `isIgnoreEntries` 실패와 `TypeError` | `loadIgnoreFeedsAt(path, schemaDir)`에 느슨한 스키마 폴더를 주입한다(`{}` 스키마 + 배열 아님·`reason: 1`) | `ignore.test.ts`                       |
| `parseVault.ts:156,159` `readSourceCommit`                    | 주입한 `runGit`이 `null`을 던지면 `TypeError`, `{status:1}`이면 `null`, 그 외 다시 던짐                   | `parseVault.wire.test.ts` 또는 새 주제 |
| `git.ts:657,810` `isMergeInProgress`·HEAD 판정                | 스텁 러너가 `status:2`, `stderr` 있음, 비객체를 던진다                                                    | `git.staged.test.ts`                   |
| `git.ts:127,958,959` `isGitFailure`·`isEmptyHistory`          | 문자열·함수·메시지 없는 객체 입력                                                                         | 새 주제 `git.failureGuards`            |
| `checkDocIds.ts:190` 작업 트리 비 UTF-8                       | 잘못된 바이트 파일로 CLI 실행. 머리말이 계약으로 적고 있어 먼저 기존 케이스를 확인한다                    | `checkDocIds.test.ts`                  |
| `schemaValidator.ts:37,91` 불리언 스키마, `null` 스키마       | `validateItem(x, true)`, `validateItem(x, null)`                                                          | `schemaValidator.test.ts`              |
| `derive.ts:197,204` 비문자 `id`, 비문자 원소                  | frontmatter `id: 123`, `tags: [1]`                                                                        | `derive.test.ts`                       |
| `parse.ts:137` 캡처 그룹 없는 정규식                          | `extractFrontmatterField(md, /^id:/m)`                                                                    | `parse.test.ts`                        |

**보강하지 않는다(타입 만족용, 닿지 않는다)**: `noUncheckedIndexedAccess`가 요구한 `?? ''`류(`git.ts:264,306,427,492,627,637`, `feed.ts:69`, `parse.ts:54,79`, `derive.ts:137,225,241`), 항상 맞는 정규식(`parse.ts:363`), 라이브러리 기본값(`sanitizeSchema.ts:26`), 항상 `Error`만 던지는 경로의 재던지기(`ignore.ts:91`, `headState.ts:66`, `feeds.ts:198`). 이런 분기를 억지로 덮으려고 스텁을 쓰지 않는다.

`atomic.ts:20,116`은 `fs.renameSync`가 비객체를 던져야 닿는다. 값이 작아 넣지 않는 것을 권한다[의견]. coverage 하한 86/76/92/89는 이미 넘고 있다.

### D3. 질문 18: 오류 가드 통합

현황 [사실]: `isGitFailure`는 `git.ts:126`이 내보내는데 `vaultFacts.ts:264`, `scripts/test-utils/seedExampleVault.ts:730`, `harness/test-utils/seedExampleVault.ts:756`이 같은 본문을 따로 둔다. 세 파일 모두 이미 `GitFailure` 타입을 `git.ts`에서 import한다. `isErrnoError`는 네 가지 판정이다: `atomic.ts`·`artifact.ts`·`atomicStress.ts`는 객체·함수 판정, `ignore.ts`는 `instanceof Error`, `trackedScan.ts`는 `code` 문자열까지 본다.

권장 [의견]:

1. test-utils 세 사본은 `git.ts`의 `isGitFailure`를 import한다. 같은 판정이고 이미 같은 모듈에 의존한다. 커밋 하나.
2. `isErrnoError`는 합치지 않는다. 판정 기준이 다르고 세 줄이며, 같은 판정인 `atomic.ts`·`artifact.ts`를 합치면 새 모듈 하나가 생긴다. `ignore.ts`는 `.message`가 필요하다. `atomicStress.ts`는 자식 프로세스 대상이라 의존을 늘리지 않는다.
3. 테스트 파일 안 사본(`feedCursor.test.ts:82`, `git.historyRunner.test.ts:20`, `atomic.test.ts:27`)은 두 번째 묶음의 재작성 때 `isGitFailure` import로 바꿀 수 있다. 필수는 아니다.

## E. 작업 순서와 규모

### E1. 질문 19: 순서와 커밋 단위

원칙: 설정 → 자동 수정 → 수동 수정 순서다. 대량 자동 수정 커밋은 사람 손이 섞이지 않게 분리한다. `name-replacements`·`no-asterisk-prefix`를 켠 채 `--fix`를 돌리지 않는다. 뮤테이션은 돌리지 않는다.

| 단계 | 내용                                                                                                                   | 커밋 단위                                                                                  | 확인 지점                               | 수행        |
| ---- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------- | ----------- |
| 0    | 사용자 결정 U1~U15 확정, 공용 #44 대응                                                                                 | -                                                                                          | -                                       | 사용자      |
| 1    | 의존성 추가(`regexp`, `eslint-config-prettier`, `eslint-import-resolver-typescript`, U10이면 `sonarjs`), `pnpm add -E` | 1                                                                                          | 설치, 락파일, 전체 린트 재측정          | 메인        |
| 2    | `eslint.config.ts` 묶음 1 적용, `eslint.untyped.config.ts`, `.mjs` 껍데기 2개                                          | 1~2                                                                                        | 기준선 재측정(위반 표 기록), tsc        | 사용자·메인 |
| 3    | 자동 수정: 제품 경로                                                                                                   | 1(`--fix` + `prettier --write`만)                                                          | tsc, 테스트 2종, 산출물 비교            | 메인        |
| 4    | 자동 수정: 테스트·test-utils                                                                                           | 1                                                                                          | tsc, 테스트 2종                         | 메인        |
| 5    | `.git-blame-ignore-revs`에 3·4 추가                                                                                    | 1                                                                                          | -                                       | 메인        |
| 6    | 코어·vitest·ts 수동(B5, 드러난 12건)                                                                                   | 2(제품, 테스트)                                                                            | tsc, 테스트 2종, 산출물                 | Codex       |
| 7    | unicorn 수동: 제품 코드(위험 표 먼저)                                                                                  | 파일군별 3~4                                                                               | 파일군마다 산출물 비교                  | Codex       |
| 8    | unicorn 수동: 테스트(규칙 묶음별)                                                                                      | 3~4                                                                                        | tsc, 테스트 2종                         | Codex       |
| 9    | regexp 43, sonarjs 86(채택 시)                                                                                         | 2~3. `cognitive-complexity`는 함수별                                                       | 파서 정규식은 산출물 비교               | Codex       |
| 10   | D1(GF·GA1), D3 ①                                                                                                       | 2                                                                                          | 테스트 2종, 건수 변화 기록              | Codex       |
| 11   | D2 테스트 보강                                                                                                         | 1~2                                                                                        | 테스트 2종, coverage                    | Codex       |
| 12   | `harness/enforce/` 승인 파일, 집행 테스트, 수집 글롭, `testSelection.contract`                                         | 2                                                                                          | `vitest list` 세 집합 비교, 전체 시간   | 메인        |
| 13   | `eslint.config.ts` 묶음 2 적용(공용 조각)                                                                              | 1                                                                                          | 공용 위반 재측정                        | 사용자      |
| 14   | 별칭 도입과 치환(U2)                                                                                                   | 2(`package.json#imports`, 기계 치환)                                                       | tsc, Node 로드, 테스트 2종, blame 무시  | 메인        |
| 15   | Vitest 수명 주기 49 + `vitest.config.ts` 정리 설정                                                                     | 2                                                                                          | 테스트 2종                              | Codex       |
| 16   | 주석·제목 재작성 952 + 157(U3)                                                                                         | 폴더별 5~6: `scripts/__tests__` 2, `scripts/lib/__tests__` 2, test-utils 1, harness·제품 1 | 테스트 2종(제목 변경은 건수 동일 확인)  | Codex       |
| 17   | 사례 ID 정리(U4), `prettier-ignore`(U12), `test-targets.json`, `.source-scan` 표지                                     | 항목별 1                                                                                   | 집행 테스트 전체                        | 메인·Codex  |
| 18   | 정리 문서 갱신, 최종 전체 측정                                                                                         | 1                                                                                          | 린트 0, tsc 0, 테스트, coverage, 산출물 | 메인        |

- **테스트 건수**: `vitest list --json=<파일>`로 제목 재작성 전후 이름을 비교해 건수와 대응을 본다.
- **산출물 비교**: `node scripts/summary.ts --env {prod,dev} --out <tmp>`, `node scripts/feeds.ts --env {prod,dev} --count 200 --ignore ignore-feeds.json --out <tmp>`의 결과에서 `sourceCommit`·`generatedAt`을 빼고 비교한다. `/workspace/cache/*.json`은 HEAD와 달라 기준으로 쓰지 않고, 같은 시점 기준 커밋에서 새로 만든다[실측].
- **Codex 위임 단위**: 샌드박스에서 git과 node 자식 프로세스를 실행할 수 없으니 Codex는 파일 편집만 맡고 검증은 메인이 돌린다. 한 번에 하나만 호출한다. 단위는 "폴더 하나 × 규칙 묶음 하나"로 파일 20개 안팎이다. 위임 프롬프트에 해당 규칙의 위반 목록(`eslint -f json` 추출)을 넣는다. 규칙을 고칠 때 동작 위험 표(B6)를 함께 준다. `harness/test-utils`·소스 문자열을 읽는 테스트가 있으니 이름을 바꾸는 작업은 테스트 영향을 먼저 본다.
- **순서 근거**: 공용 조각(13)을 뒤로 둔 이유는 앞 단계에서 파일 내용이 많이 바뀌어 주석 재작성을 한 번만 하기 위해서다. 별칭(14)은 import 줄을 건드리므로 제품 수정 뒤에 둔다. 재작성(16)은 제목이 바뀌므로 사례 ID 처리(17) 직전에 둔다.
- **규모 [추론]**: 커밋 약 25~30개. 13단계 이전에는 공용 규칙이 없어 린트 0을 말할 수 없다. 단계 완료 판정은 "그 단계 대상 규칙 0"으로 한다.

### E2. 질문 20: `eslint.config.ts` 변경 횟수

처리 방식은 사용자가 정한다. 계획상 **두 묶음**이면 된다. 필요한 경우 세 번째가 생긴다. 이 파일은 `rule-decisions`와 글자 단위로 대조되므로 묶음마다 판정표를 같은 커밋에 맞춘다.

| 묶음      | 시점    | 내용                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1         | 단계 2  | `export default defineConfig(...)`와 블록 `name`, `globalIgnores`에 `harness/common-*`, `import { importX }`, `eslintComments.recommended` 제거(묶음 2와 함께여도 된다), resolver·`typescript` 프리셋, 새 플러그인, `linterOptions`(`reportUnusedDisableDirectives`·`reportUnusedInlineConfigs` error), `.mjs` 블록, 판정표의 규칙 전부, vitest 옵션, 범위 끔 블록, `generated-at-arity`, prettier 꼬리 블록 |
| 2         | 단계 13 | 공용 조각 호출과 `commonPolicyConfig`, `no-restricted-paths` zones, 네이티브 억제 블록, `.skip` 금지 규칙. 승인 파일이 먼저 있어야 한다(단계 12)                                                                                                                                                                                                                                                             |
| 3(조건부) | 뒤 단계 | 위반 정리 중 드러난 판정 변경. 가능하면 2에 합친다                                                                                                                                                                                                                                                                                                                                                           |

한 번에 합칠 수도 있다. 구현 중에는 스크래치패드의 파생 설정을 `eslint -c`로 쓰고 끝에 한 번 적용하면 1회다. 대신 저장소의 `pnpm exec eslint`가 그동안 옛 판정을 보여 단계 확인이 파생 설정에 의존한다. 이 파일을 건드리지 않으려고 규칙을 다른 파일로 옮기는 구조는 권장하지 않는다. `eslint.untyped.config.ts`·`vitest.config.ts`는 훅 대상이 아니다[사실].

구조 초안이다. 플러그인 구성은 U10에 따라 달라진다.

```ts
export const commonPolicyConfig = [
  ...basePolicyConfig,
  ...suppressionPolicy.value,
  ...nativeSuppressionPolicy,
]

export default defineConfig(
  includeIgnoreFile(`${import.meta.dirname}/.gitignore`),
  globalIgnores([
    /* 기존 목록 */ 'harness/common-ts/',
    'harness/common-hooks/',
    'harness/common-scripts/',
  ]),
  {
    name: 'sas-wiki/base',
    files: ['**/*.{js,mjs,ts}'],
    extends: [
      js.configs.recommended,
      unicorn.configs.recommended,
      regexp.configs['flat/recommended'],
      importX.flatConfigs.recommended,
    ],
    linterOptions: { reportUnusedDisableDirectives: 'error', reportUnusedInlineConfigs: 'error' },
    rules: {/* 부록 A sas-wiki/base */},
  },
  {
    name: 'sas-wiki/typescript',
    files: ['**/*.ts'],
    extends: [
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      importX.flatConfigs.typescript,
    ],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    settings: { 'import-x/resolver-next': [/* B1 */] },
    rules: {/* 부록 A sas-wiki/typescript */},
  },
  {
    name: 'sas-wiki/legacy-shells',
    files: ['scripts/*.mjs'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { parserOptions: { projectService: false } },
  },
  {
    name: 'sas-wiki/tests',
    files: ['**/__tests__/**/*.ts'],
    extends: [vitest.configs.recommended],
    rules: {/* 부록 A sas-wiki/tests */},
  },
  {
    name: 'sas-wiki/test-support',
    files: ['{scripts,harness}/**/__tests__/**/*.ts', '{scripts,harness}/test-utils/**/*.ts'],
    rules: { 'unicorn/no-top-level-assignment-in-function': 'off' },
  },
  {
    name: 'sas-wiki/schema-keywords',
    files: ['scripts/lib/__tests__/schemaValidator.test.ts'],
    rules: { 'unicorn/no-thenable': 'off' },
  },
  { name: 'sas-wiki/generated-at-arity' /* D1 */ },
  { ...prettier, files: ['**/*.{js,mjs,ts}'] },
  {
    name: 'sas-wiki/prettier-tail',
    files: ['**/*.{js,mjs,ts}'],
    rules: { 'no-unexpected-multiline': 'error' },
  },
  ...commonPolicyConfig,
)
```

`rule-decisions`가 읽을 수 있으려면 판정 규칙을 default export의 최상위 인자 블록 `rules`에 직접 쓴다. `extends` 안 블록과 `satisfies` 래퍼는 읽지 못한다[실측]. 이 구조의 `.mjs` 블록과 `typescript` 블록 분리는 그대로 돌려 보지 않았다. 측정은 파생 설정의 동등 구성으로 했다.

## 부록 A. 판정표 초안

형식은 공용 `{ scope, rule, setting, content }`다. 끈 규칙과 옵션을 바꾼 규칙만 담는다. `content`에는 정본, 범위 차이, 재검토 조건을 한 문장으로 쓴다. 위반이 없어 메타·문서로 판독한 항목은 판독이라고 적는다.

| scope                    | 규칙                                                                                                                                                                                                                                                                                             | 설정                                                             | 담당·사유                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- | -------------------------------------------- |
| `sas-wiki/base`          | `import-x/namespace`, `default`, `export`                                                                                                                                                                                                                                                        | off                                                              | tsc 정본                                     |
| `sas-wiki/base`          | `import-x/no-named-as-default-member`                                                                                                                                                                                                                                                            | off                                                              | CJS named export 미보장                      |
| `sas-wiki/base`          | `unicorn/no-abusive-eslint-disable`                                                                                                                                                                                                                                                              | off                                                              | `eslint-comments/no-unlimited-disable`       |
| `sas-wiki/base`          | `unicorn/expiring-todo-comments`                                                                                                                                                                                                                                                                 | off                                                              | 사용자 지정 후보. 현재 무반응                |
| `sas-wiki/base`          | `unicorn/no-asterisk-prefix-in-documentation-comments`                                                                                                                                                                                                                                           | off                                                              | 표준 JSDoc 유지                              |
| `sas-wiki/base`          | `unicorn/single-line-block-comment-style`                                                                                                                                                                                                                                                        | `['error','single-line']`                                        | 관행 고정                                    |
| `sas-wiki/base`          | `unicorn/filename-case`                                                                                                                                                                                                                                                                          | A1의 옵션                                                        | R-B1                                         |
| `sas-wiki/base`          | `unicorn/name-replacements`, `no-null`, `consistent-boolean-name`, `no-exports-in-scripts`                                                                                                                                                                                                       | U8·U7·U11                                                        | 결정에 따라 기록                             |
| `sas-wiki/base`          | sonarjs 코어 복제: `no-delete-var`, `no-useless-catch`, `generator-without-yield`, `no-regex-spaces`, `no-control-regex`, `no-misleading-character-class`                                                                                                                                        | off                                                              | 코어 정본(U10 채택 시)                       |
| `sas-wiki/base`          | sonarjs 정규식: `no-empty-character-class`, `no-invalid-regexp`, `slow-regex`, `super-linear-regex`, `duplicates-in-character-class`, `single-char-in-character-classes`, `concise-regex`, `no-empty-alternatives`, `no-empty-group`, `single-character-alternation`                             | off                                                              | regexp 정본(U10 채택 시)                     |
| `sas-wiki/base`          | sonarjs 기타: `no-unused-vars`, `unused-import`, `no-extra-arguments`, `prefer-single-boolean-return`, `no-collection-size-mischeck`, `no-inverted-boolean-check`, `prefer-regexp-exec`, `no-alphabetical-sort`                                                                                  | off                                                              | ts·unicorn 정본(U10 채택 시)                 |
| `sas-wiki/typescript`    | `no-fallthrough`                                                                                                                                                                                                                                                                                 | off                                                              | tsc 정본                                     |
| `sas-wiki/typescript`    | sonarjs: `no-array-delete`, `deprecation`, `no-duplicate-in-composite`, `no-useless-intersection`, `no-gratuitous-expressions`                                                                                                                                                                   | off                                                              | ts 타입 규칙 정본(U10 채택 시)               |
| `sas-wiki/typescript`    | unicorn: `no-unnecessary-boolean-comparison`, `no-useless-template-literals`, `no-unnecessary-await`, `no-useless-coercion`, `no-this-assignment`, `no-static-only-class`, `prefer-string-starts-ends-with`, `prefer-logical-operator-over-ternary`, `no-for-loop`, `require-array-sort-compare` | off                                                              | typescript-eslint 정본                       |
| `sas-wiki/typescript`    | `@typescript-eslint/require-array-sort-compare`                                                                                                                                                                                                                                                  | error                                                            | 프리셋 밖 정본                               |
| `sas-wiki/typescript`    | `@typescript-eslint/consistent-type-imports`                                                                                                                                                                                                                                                     | `['error',{fixStyle:'separate-type-imports'}]`                   | autofix. `verbatimModuleSyntax`가 정본       |
| `sas-wiki/tests`         | sonarjs: `no-exclusive-tests`, `no-skipped-tests`, `assertions-in-tests`, `no-duplicate-test-title`, `no-empty-test-title`, `synchronous-suite-callback`, `no-interpolation-in-inline-snapshots`, `no-os-command-from-path`                                                                      | off                                                              | vitest 정본, 테스트의 git 실행(U10 채택 시)  |
| `sas-wiki/tests`         | `vitest/valid-expect`                                                                                                                                                                                                                                                                            | `['error',{maxArgs:2}]`                                          | Vitest가 메시지 인자 지원                    |
| `sas-wiki/tests`         | `vitest/expect-expect`                                                                                                                                                                                                                                                                           | `['error',{assertFunctionNames:['expect','expectSeamPresent']}]` | 도우미 단언                                  |
| `sas-wiki/tests`         | `vitest/no-disabled-tests`                                                                                                                                                                                                                                                                       | error                                                            | `.skip` 금지(프리셋은 warn)                  |
| `sas-wiki/prettier-tail` | `no-unexpected-multiline`                                                                                                                                                                                                                                                                        | error                                                            | prettier 설정이 끈 코어 정확성 규칙을 되살림 |

프리셋이 스스로 끄는 것(regexp의 코어 3종, `typescript` 프리셋의 `named`, prettier 서식 4종)과 경로 가드는 일지에 쓰지 않는다.

## 부록 B. 문서 정정 목록

- `naming-rules.md`: 3절 정규식은 폐기 표시, 4절 세 번째 영역 수정, 6절 `prefer-json-import` 조건문 삭제와 `single-line` 옵션, 2절 사례 ID 수와 76개 위반 수치(이미 개명 완료), R-B2b 가드 ②③ 폐기.
- `toolchain.md`: 4절 G1~G7과 판정표 형식, `expiring-todo-comments` 사유(시간 의존 아님), `eslint-plugin-unicorn` 서식 4종 처리.
- `exception-ledger.md`: 항목 형식, 주석 형식 `[approval:<id>]`, 시간 규칙의 range 모드 위치.

## 부록 C. 측정과 재현

기준선은 저장소에서 `pnpm exec eslint . -f json -o <파일>`로 쟀다(70초). 206파일 3,258건이 범위 안이고 범위 밖 292파일은 파싱 오류다. 앞선 기록의 unicorn 3,114건은 이번 측정에서 3,115건이다. 차이 1건의 원인은 보지 않았다.

| 측정             | 명령                                                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 조각별 공용 위반 | 시범 설정의 `TRIAL_FRAGMENTS=<조각> ./node_modules/.bin/eslint -c eslint.trial.config.ts -f json -o out.json scripts harness`                                  |
| 제목 패턴별      | `TRIAL_TITLE_ONLY=<id> TRIAL_NOCODE=1` 같은 명령                                                                                                               |
| CLI 검사         | `./node_modules/.bin/common-ts <명령> check … --format json`                                                                                                   |
| 수집 집합        | `./node_modules/.bin/vitest list --filesOnly --json=<파일> [--config vitest.harness.config.ts] [--coverage.enabled]`                                           |
| 규칙별 `--fix`   | 규칙 하나만 켠 파생 설정으로 `./node_modules/.bin/eslint -c <설정> --fix <대상>` → `git diff --numstat` → `tsc --noEmit` → `vitest run` → 하네스 → 산출물 비교 |
| 활성 규칙 덤프   | `calculateConfigForFile` 호출 스크립트, 대표 파일 9개                                                                                                          |
| co-fire          | 후보 전체 설정 린트 결과에서 `file:line:column`·`file:line` 기준 쌍 집계, 코퍼스 74파일 주입                                                                   |
| filename-case    | 공용 옵션 설정으로 `eslint -c <설정> scripts harness eslint.config.ts vitest.config.ts`, 204파일 0건                                                           |
| coverage 분기    | `./node_modules/.bin/vitest run --coverage --coverage.reporter=json`, `coverage-final.json`의 미도달 분기와 `git diff -U0 1382ea4 HEAD` 추가 줄 교집합         |
| 억제 인벤토리    | `rg -n -e '<패턴>' scripts harness/wiki-documents harness/test-utils eslint.config.ts vitest.config.ts`                                                        |

측정 스크립트와 원본 JSON은 세션 스크래치패드에 있어 사라질 수 있다. 필요하면 위 명령으로 다시 만든다.

**측정하지 못한 것**:

- 치환 전체를 적용한 별칭 상태의 전체 테스트(U2).
- 모든 공용 조각과 플러그인을 한 번에 켠 최종 설정의 전체 위반 수와 전체 린트 시간. 여러 담당 측정의 합산이다.
- 집행 테스트 13개 전체의 실행 시간, `test` 전체에 들어갔을 때의 안정성.
- 비타입 파생 설정에서 sonarjs 타입 인식 규칙 동작.
- `.mjs` 사이 import의 import-x 동작.
- GitHub 쪽 PR 병합 허용 설정.
- Windows 호스트 전부. `.mjs` 껍데기 수정의 부모 저장소 구동.
- 뮤테이션(지시로 돌리지 않음).
- 벽시계 시간. 측정 중 부하(load 60~80)로 신뢰할 수 없어 TIMING 상대 비중만 썼다.
- 개별 unicorn 규칙 문서는 `name-replacements`·`no-process-exit`·`prefer-json-import`·`no-null`·`single-line-block-comment-style`만 원문을 봤고 나머지는 설치본 v79.0.0 소스로 대신했다.

## 부록 D. 근거 출처

공식 문서·유지보수 저장소:

- Vitest `expect` 메시지 인자: Context7 `/vitest-dev/vitest` `docs/api/expect.md`
- typescript-eslint 구성: Context7 `/typescript-eslint/typescript-eslint` v8.72.1
- ESLint `no-fallthrough`: Context7 `/eslint/eslint`
- TypeScript `noFallthroughCasesInSwitch`: <https://www.typescriptlang.org/tsconfig/#noFallthroughCasesInSwitch>
- unicorn v79.0.0: <https://github.com/sindresorhus/eslint-plugin-unicorn/blob/v79.0.0/docs/rules/name-replacements.md>, 같은 경로의 `no-process-exit.md`, `prefer-json-import.md`, `no-null.md`, `single-line-block-comment-style.md`
- ESLint 캐시: <https://eslint.org/docs/latest/use/command-line-interface#--cache>
- 플러그인: B1 목록

저장소 안 근거: `harness/common-ts/docs/`(composition, configuration, repository-checks, explicit-rules, checks/\*, rules/\*), `sas-devc/eslint.config.mjs`, `sas-devc/src/harness/`, `sas-devc/docs/lint/plan.md`, sas-devc 공개 이슈 #1~#49.

위임 담당 사이의 충돌과 처리: `name-replacements`(U8), `no-null`(U7), `.mjs` 껍데기(B5), `documentRules.guard`(U6), `source-scan` 완충(U5), 이슈 후보 중 `rule-decisions` 변수 제약(이슈로 볼지). 도메인 판정은 메인이 뒤집지 않고 병기했다.
