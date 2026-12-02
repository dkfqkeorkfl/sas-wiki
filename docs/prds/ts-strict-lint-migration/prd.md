# 엄격한 TypeScript 전환과 린트·품질 게이트 도입

## Problem Statement

sas-wiki는 `.mjs` 207여 개로 쓰여 있고 타입 검사와 린트가 없다. 코드의 86%가 테스트(테스트·헬퍼 126파일 25,649줄, 제품 28파일 4,143줄)인데도 규칙을 도구로 강제하지 못해, 이름 규칙 위반과 계획 단계 식별자 같은 관행 위반이 사람과 LLM의 주의력에 의존해 쌓인다. LLM이 린트 억제 주석으로 문제를 우회해도 그 근거가 한곳에 모이지 않는다.

## Evidence

- 저장소에는 TypeScript·ESLint·knip·jscpd·시크릿 검사가 없고, 커밋 훅은 `check-doc-ids` 하나, 푸시 훅은 `pnpm run test` 하나다(`package.json`, `.husky/`).
- 이름 규칙(R-B2a)을 정규식으로 옮겨 `scripts` 테스트 103개에 대입하면 27개만 통과하고 76개가 위반이다(대부분 kebab 주제). `.plumbing`·`.smoke`·`.verify` 접미사 17개와 계획 식별자 5개(`build.p3~p6-plumbing`, `build.v3p1-plumbing`)가 포함된다. `scripts/__tests__/helpers`에 도우미 21개(+`scripts/lib/__tests__/helpers` 1개)가 있다.
- 기존 PRD(wiki-document-harness)와 그 계약은 "린트·커스텀 룰 도입, TypeScript 전환, 작업과 무관한 전수 개명"을 하지 않기로 했고, 별도 린트 도입은 이후 분야로 남겨 두었다. 이 PRD가 그 제외를 해제한다.
- 부모 규칙 문서(`convention-harness-unification/rules.md`)가 저장소에 없어 이름 규칙의 정본이 없다.
- 전환 가능성 근거(조사일 2026-10-26, 자세한 내용은 [research.md](research.md)): Node 24.12부터 타입 제거가 stable이고, 컨테이너 Node는 24.22.1이다. `checkJs`로 측정한 기준선은 strict 해제 394건, strict 켠 최종 2,368건(주석을 달 위치 수)이다.
- 기준선: `pnpm test`가 수집하는 104파일 1,093건(scripts 테스트 103개 + `vitest.config.js`의 `documentGuardTests`로 자동 수집되는 harness 가드 테스트 1개)과 수동 `test:harness` 35파일 279건이 통과하며 coverage 하한은 86/76/92/89다.

## Proposed Solution

기능은 그대로 두고 코드베이스 전체를 `.ts`로 전환한다. 실행은 Node 내장 타입 제거(`node x.ts`), 타입 검사는 `tsc --noEmit`이다. 린트는 ESLint flat config와 typescript-eslint `strictTypeChecked`·`stylisticTypeChecked`를 정본으로 하고 unicorn(`recommended`에서 불필요한 규칙만 끔), import-x, `@vitest/eslint-plugin`, eslint-comments를 보조로 쓴다. 같은 코드를 같은 이유로 잡는 규칙은 정본만 켜고, 범위가 다르면 둘 다 켠다. 그 판정은 표로 고정하고 가드 테스트로 지킨다. 계약의 이름 규칙은 일괄 개명 뒤 린트와 가드 테스트로 자동 검사한다. 린트 억제 주석은 사용자 컨펌으로 등록하는 예외 원장과 대조한다. 커밋은 가벼운 검사(포맷·비타입 린트·시크릿·문서 ID·원장), 푸시는 무거운 검사(테스트·tsc·타입 인식 린트·knip·jscpd), CI는 전부 더해 실행한다.

세부 합의는 보조 문서가 소유한다: [naming-rules.md](naming-rules.md)(이름 규칙 정본), [exception-ledger.md](exception-ledger.md)(R11 원장), [toolchain.md](toolchain.md)(도구·설정·게이트).

## Key Hypothesis

We believe 엄격한 TypeScript와 정본·보조 원칙의 린트, 이름 규칙 자동 검사, 억제 예외 원장을 도입하면 규칙 위반과 우회를 사람의 주의력이 아니라 도구가 먼저 잡아 줄 것이다. 대상은 sas-wiki 유지보수자와 그와 함께 일하는 LLM 에이전트다.
We'll know we're right when 기존 테스트와 산출물이 전환 전후 동일하고(건수 감소 0, `cache/*.json` 동일), `tsc --noEmit`과 린트가 0 에러이며, 이름 규칙 위반 0, 원장에 없는 억제 0 상태가 훅과 CI에서 강제될 때다.

## What We're NOT Building

- 기능 변경, `cache/*.json` 산출물 형식 변경 - 이번 PRD는 동일성 유지가 목표다. 예외는 사용자가 승인한 Phase 3의 결함 수정이다. 처음 승인한 2건(`parse.ts`의 `__proto__` 키, `schemaValidator.ts`의 상속 프로퍼티 판정)과 타입 작업 중 찾아 추가 승인한 7건(`schemaValidator.ts` 2건, `git.ts` 5건)이다. 유효한 입력의 결과와 산출물은 그대로다.
- `.claude/`, `.devcontainer/`, `wiki/` 문서 내용 변경과 `sas-devc` 서브모듈 내용 수정 - 범위 밖이다. 서브모듈 고정 커밋 갱신과 공용 하네스 설치는 Phase 2 앞에서, 규칙 적용은 Phase 4에서 한다.
- Windows CI 잡(`windows-latest`) - 사용자가 하지 않기로 확정했다. 호스트 검증은 사용자의 1회 기준선 실행으로 대신한다.
- Biome·oxlint·rslint 병행 또는 대체 - 타입 인식 범위, 플러그인 호환, 억제 방언 이원화 때문이다. 린트 시간이 병목이 되면 재평가한다.
- TypeScript 7 이행 - typescript-eslint가 `<6.1.0`만 지원하고 TS 7에는 프로그래밍 API가 없다. TS 7.1과 typescript-eslint 지원 확인 후 재평가한다.
- vitest 5.x 상향, `dependabot.yml`·`actionlint`·`commitlint` 도입, 경로 상수 집중화 리팩터링 - 이번 전환과 섞지 않는다.
- sas-devc 공용 하네스 도입(공용 ESLint 조각, 저장소 검사, 집행 테스트, R11 억제 원장, 이름 규칙 자동 검사)과 knip·jscpd·시크릿 검사 - 다음 PRD 에서 한다(사용자 결정 2026-11-13). 출발 자료는 P4 research·plan Task 11~19, 커밋 `7857fd8` 의 `eslint.config.ts`, `harness/enforce/` 승인 파일이다.
- `--no-verify`·`HUSKY=0` 같은 훅 우회 차단 - `.claude/settings.json`이 이미 막고 있어 범위 밖이다.
- 원장의 시각 위조나 보호 경로 우회를 완벽히 막는 것 - 목표는 우회 확률을 낮추고 억제 근거를 한곳에 모으는 것이다.
- 계약 R-B2a 문장(일반 테스트의 주제는 camelCase)을 현실에 맞게 개정하는 것 - 개정하지 않고 코드를 규칙에 맞춘다.

## Success Metrics

| Metric        | Target                                                                                                              | How Measured                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 기능 동일성   | 기존 테스트 건수 감소 0(scripts 1,093 / harness 279 이상), 전량 통과                                                | 전환 단계마다 `pnpm test`, `pnpm run test:harness` |
| 산출물 동일성 | `cache/*.json` 전후 동일(`sourceCommit` 등 가변 필드 제외)                                                          | 전환 직전 기준 산출물과 비교                       |
| 커버리지      | statements/branches/functions/lines 하한 86/76/92/89 유지, 개명 커밋 직후 파일별 4개 수치 완전 일치                 | `pnpm run test:coverage`, `json-summary` 대조      |
| 타입          | `tsc --noEmit` 에러 0, 전체 파일 `.ts`                                                                              | 푸시 훅, CI                                        |
| 린트          | ESLint 에러 0, `--max-warnings 0`                                                                                   | 푸시 훅(타입 인식), 커밋 훅(비타입), CI            |
| 이름 규칙     | 위반 0(린트+가드)                                                                                                   | 공용 `test-filename`, `filename-case`, 가드 테스트 |
| 규칙 표       | `rule-decisions`·`explicit-rules` 검사 통과, 끈 규칙마다 사유 기록(G1·G5·G6 전수 잠금은 공용 설계와 맞지 않아 포기) | 공용 CLI, 집행 테스트                              |
| 억제          | 원장에 없는 억제 0, 근거 문구 불일치 0, 원장만 있고 주석 없는 항목 0                                                | 원장 검사기                                        |
| 남은 `.mjs`   | 허용 목록 밖 `.mjs` 참조 0                                                                                          | `git ls-files` 기반 가드                           |
| 데드코드·중복 | knip `files`·`dependencies`·`unlisted` 0, jscpd 신규 중복 0                                                         | knip, jscpd baseline                               |
| 커밋 훅 시간  | 중앙값 3초 이하. Phase 1 실측(비타입): 1·3파일 2.6·2.9초 충족, 10파일 5.4초 미충족. 처리는 Phase 5                  | `eslint` 비타입 설정 3회 중앙값                    |

## Open Questions

- [x] `eslint.config`를 `.ts`(+jiti 2.2.0 이상)로 둘지 `.mjs`로 유지할지 (Phase 1 plan) → `eslint.config.ts` + jiti 2.7.0, 비타입 파생 `eslint.untyped.config.ts`(사용자 결정)
- [x] 전역 ECC `config-protection` 훅이 에이전트의 `eslint.config.ts` 수정을 막는다(처음 생성만 허용, Phase 1에서 확인). Phase 4 규칙 판정을 이 파일에 쓸 때 이 PRD 기간 동안 훅을 해제할지, 변경안을 사용자가 적용할지 (Phase 4 전, 사용자 판단) → 훅을 유지하고 묶음마다 사용자가 적용한다. 계획상 2회다(사용자 결정 2026-11-06)
- [x] unicorn `recommended`에서 끌 규칙의 최종 목록. 후보는 `expiring-todo-comments`·`no-abusive-eslint-disable`(명시 off), 서식 4종, `single-line-block-comment-style`, `name-replacements`, `no-null`이며 기준선 위반 수를 보고 확정 (Phase 1·4) → [P4.rules/plan.md](P4.rules/plan.md) 판정 일지 내용과 P4 research B4로 확정했다. `no-null`은 끄고 `name-replacements`는 허용 목록 24낱말로 켠다(사용자 결정)
- [x] 서식 4종을 `eslint-config-prettier`로 끌지 판정표에 직접 기록해 끌지 (Phase 4) → `eslint-config-prettier`로 끈다
- [ ] `noPropertyAccessFromIndexSignature` 채택 여부. Phase 1 실측 증분 +70건(scripts 61 · harness 9, 전부 TS4111)이며 `strict`에 포함되지 않아 기본은 보류 (사용자 판단)
- [x] `no-fallthrough`(코어)와 `noFallthroughCasesInSwitch`(tsc) 중 정본 (Phase 4) → tsc가 정본이고 `.ts`에서 코어를 끈다
- [x] 테스트에서 완화할 `no-unsafe-*` 규칙 목록과 `test-utils` 제외 여부, `no-unsafe-type-assertion` 사용 여부, `no-floating-promises`의 `ignoreVoid` 허용 여부 (Phase 3 실측 후) → 완화 없이 시작하고 H2 뒤 남으면 `no-unsafe-assignment` 하나만 제안, `test-utils`는 완화 안 함, `no-unsafe-type-assertion`은 테스트까지 전부 켬, `ignoreVoid` 기본값 유지(사용자 결정)
- [x] JSDoc이 드러낸 잠재 불일치 제품 51건을 타입에 맞출지 버그로 분리해 보고할지 (Phase 3, 사용자 판단) → 재현한 66건은 실제 결함 0이고 전부 타입으로 푼다. 그 밖에 찾은 결함 2건은 이 phase 안 별도 커밋으로 고친다(사용자 결정)
- [x] 이름 규칙의 세부 해석: 금지 낱말 목록, R-B2b "단일 소스" 판정과 하네스 대상 이름 예외, R-B2c 사례 ID·주석 인용 포함 여부, R-N13 `scripts/lib`의 위치 성격과 소비처 2개 이상 import 그래프 가드의 적용 위치, R-N14 `__fixtures__` 하위 폴더, R-N15 자식 프로세스 드라이버 예외, R-N17 범위 규칙, 폴더 kebab 강제를 가드로 할지 `eslint-plugin-check-file`로 할지 ([naming-rules.md](naming-rules.md)) → P4 research C1 권장안으로 확정했다. 폴더 kebab은 공용 `directory-name-case`, R-B2b는 공용 `test-targets`와 예외 목록이다
- [x] 원장: 억제 분류 범위(prettier-ignore·knip 태그·`.skip`/`.todo` 포함 여부), 끌 수 없는 규칙 목록, 근거 문구 정규화 범위, 변경 커밋 서명 요구, 원장·규칙 판정표의 파일 형식과 위치, 분야 폴더 이름, 보호 해제 중 만든 초기 원장·판정표를 믿을 절차 ([exception-ledger.md](exception-ledger.md)) → P4 research C1 권장안으로 확정했다. 공용 suppression-grants, `harness/enforce/`, 서명 도입 안 함, `.skip`·`.todo` 금지, `prettier-ignore`는 지운다
- [ ] 범위 밖에서 발견된 사소한 결함의 기록 위치: 일부 테스트 주석이 이 저장소에 없는 eslint·lint-staged 설정을 근거로 들고 있음, 정적 소비처가 0개인 테스트 도우미 1개(`scripts/__tests__/helpers/draft-id-collision-vault.mjs`, Phase 1 knip이 검출), `__tests__` 사이를 건너뛰는 도우미 import 1건(knip 대상 아님, `import-x/no-restricted-paths`가 맡음). 같은 성격의 후속 후보로 `build-dev`→`build:dev` 이름 통일, 기존 의존성 13개 정확 고정이 있다. PRD·plan은 완료 후 아카이빙되므로 기록 위치를 사용자 피드백으로 정한다
- [x] 호스트(Windows) 기준선: 사용자 보고(2026-10-26) Node 24.12 이상, `pnpm install && pnpm run format:check && pnpm test` 전부 통과. 호스트 세부 측정(네이티브 바이너리 로드·Defender·tsc·jscpd 시간)은 사용자 결정으로 개발 완료 후 마지막 Windows 검증에서 한다. 2026-11-17 사용자 결정으로 마지막 검증도 이 PRD 에서 하지 않아 세부 측정은 미검증이다
- [x] harness 쪽 이름 위반 수·참조 수·`checkJs` 위반 규모 → Phase 1에서 측정(사용자가 PRD 기간 보호 해제): 이름 위반 0, `.mjs` 문자열을 담은 파일 44, `checkJs` 오류 684(44파일)
- [x] common-ts 도입 세부(Phase 4): 공용 도구가 대체하지 못하는 프리셋 변동 잠금(G1~G7 일부)과 소비처 수·`.mjs` 잔여 가드의 처리, `.self` 표지와 `document-rules.guard`의 `harness/enforce/` 이동 여부 → 프리셋 변동 잠금은 만들지 않고, 소비처 수와 `.mjs` 잔여 가드는 소비자 집행 테스트로 둔다. `.self`는 쓰지 않고 `documentRules.guard`를 `harness/enforce/`로 옮긴다
- [ ] 이 저장소가 개인 계정인지(`gitleaks-action` 라이선스 판단용). CLI 직접 실행 방식에서는 필요 없다

---

## Users & Context

**Primary User**

- **Who**: sas-wiki 유지보수자 1인과 이 저장소에서 작업하는 LLM 에이전트.
- **Current behavior**: 테스트로만 회귀를 막고, 규칙은 문서와 리뷰에 의존한다. 호스트는 Windows, 개발은 컨테이너(Linux)에서 한다.
- **Trigger**: 새 파일·테스트를 만들 때 이름 규칙을 어기거나, LLM이 린트 오류를 억제 주석으로 넘길 때.
- **Success state**: 위반이 커밋 전에 도구로 잡히고, 불가피한 예외는 근거와 함께 한곳에 모인다.

**Job to Be Done**
When 코드를 고치거나 LLM에게 맡길 때, I want to 타입·린트·이름 규칙이 자동으로 검사되기를, so I can 규칙 위반과 근거 없는 우회를 사람이 일일이 찾지 않고도 막는다.

**Non-Users**
위키 독자와 문서 작성자는 이 전환의 직접 사용자가 아니다. 문서 작성 흐름(`check-doc-ids` 등)은 동작이 바뀌지 않아야 한다.

---

## Solution Detail

### Core Capabilities (MoSCoW)

| Priority | Capability                                                                               | Rationale                                 |
| -------- | ---------------------------------------------------------------------------------------- | ----------------------------------------- |
| Must     | `.mjs`→`.ts` 전환(Node 내장 타입 제거 실행, `tsc --noEmit`, 엄격 옵션)                   | 타입 안전과 린트의 전제                   |
| Must     | ESLint + typescript-eslint strict 계열 정본, 보조 플러그인, 규칙 판정 일지와 집행 테스트 | 정본·보조 원칙을 도구로 고정              |
| Must     | 이름 규칙 일괄 개명(테스트 76개, 도우미, `scripts/lib` kebab 13개·CLI)과 자동 검사       | 계약 규칙을 코드에 맞추고 재발 방지       |
| Must     | 커밋·푸시·CI 게이트 분리(lint-staged, secretlint, knip, jscpd, gitleaks)                 | 가벼운 검사는 커밋, 무거운 검사는 푸시·CI |
| Must     | R11 예외 원장과 검사기, 에러 메시지·AGENTS.md 안내                                       | LLM 우회 확률을 낮추고 근거를 한곳에 모음 |
| Must     | 동일성 안전망(테스트 건수·산출물·coverage 하한)                                          | 기능 변경 없음 보증                       |
| Should   | 호스트(Windows)·컨테이너 양쪽 동작 확인(사용자 1회 기준선)                               | node_modules 분리 환경에서 훅·pnpm 동작   |
| Should   | `.git-blame-ignore-revs`로 기계적 커밋 무시                                              | 개명·치환 커밋이 blame을 흐리지 않게      |
| Could    | CI에 Node 24.12.0 하한 잡 추가                                                           | 하한 보증(단일 잡 원칙과 상충하면 생략)   |
| Won't    | Windows CI, Biome·oxlint 병행, TS 7, vitest 5                                            | NOT Building 참조                         |

### MVP Scope

Phase 1~6 전부가 하나의 연속 전환이다. 일부만 하면 `.ts`와 `.mjs`가 섞이거나 게이트가 없는 상태가 남는다. 최소 단위는 "전체 `.ts` 전환 + 타입·린트 통과 + 게이트 활성"이다.

### User Flow

개발자나 LLM이 코드를 고친다 → 커밋 시 포맷·비타입 린트·시크릿·문서 ID·원장 검사 → 푸시 시 테스트·`tsc`·타입 인식 린트·knip·jscpd → CI가 전부 다시 돌리고 coverage·빌드·산출물 쌍 검증·전체 이력 시크릿 스캔 → 억제가 필요하면 LLM이 근거를 단 주석을 쓰고 사용자에게 원장 등록을 요청 → 사용자가 제한 시각과 함께 등록 → 그 시각 안에 커밋.

---

## Technical Approach

**Feasibility**: HIGH(전환·린트·게이트 자체는 표준 도구의 조합이며 조사로 확인됨). 규모 위험은 MEDIUM(위반 수는 기준선 측정 전, 타입 인식 린트 속도는 추정).

**Architecture Notes**

- 실행은 Node 24.12+ 내장 타입 제거다. tsconfig는 `strict` + `erasableSyntaxOnly` + `verbatimModuleSyntax` + `module/moduleResolution: nodenext` + `rewriteRelativeImportExtensions` + `noEmit`이며, `target/lib`는 Node 공식 권장(`esnext`)에서 의도적으로 벗어나 `es2025` + `ESNext.Array`·`ESNext.Error`로 명시한다(Node 24에 없는 API를 타입이 허용하지 않게. `ESNext.Collection`은 Node 24에 없는 `Map.prototype.getOrInsert`를 선언해 뺀다). `types: ["node"]`는 필수다. 추가 엄격 옵션은 [toolchain.md](toolchain.md)에 둔다.
- TypeScript는 6.0.3에 정확 고정한다(typescript-eslint peer가 `<6.1.0`). typescript-eslint는 8.72.0 계열, strict 계열 프리셋은 마이너에서도 규칙이 바뀔 수 있어 정확 고정한다.
- 린트의 기본값은 업계 표준·관행(공식 문서와 유지보수 저장소)이다. 표준에서 벗어나는 곳은 사유를 판정표나 문서에 한 줄로 남긴다. 현재 이탈은 `target/lib: es2025` 명시, `engineStrict: true` 등 [toolchain.md](toolchain.md)에 열거한다.
- ESLint 설정은 `eslint.config.ts`(jiti로 로딩)와 이를 import하는 비타입 파생 `eslint.untyped.config.ts` 두 진입점이다. pnpm 11.2.2는 루트 `engines` 불일치를 경고만 하므로 `pnpm-workspace.yaml`의 `engineStrict: true`로 Node 24.12 미만 설치를 막는다.
- 개발과 검증은 컨테이너에서 먼저 확실히 하고, Windows 호스트 검증(네이티브 바이너리·Defender·훅 시간 등)은 개발을 마친 뒤 마지막에 모아서 한다(Phase 1 중 사용자 결정).
- 정본 판정 순서는 전용성 → 타입 인식 → 유지 상태 → 수정 가능성 → 메시지 품질 → 비용이다. 컴파일러와 린터가 겹치면 tsc가 정본이고 린트 규칙을 끈다. 단 공식 문서가 린트 쪽을 권하면 컴파일러 옵션을 끈다(`no-unused-vars`). `verbatimModuleSyntax`와 `consistent-type-imports`는 autofix 가치 때문에 둘 다 켜는 예외로 둔다.
- 원장 시간 검사는 pre-commit에서 스테이징 diff와 현재 시각으로만 한다. CI는 원장 항목 존재와 근거 문구 일치만 본다. git 이력 재판정은 하지 않는다(rebase·squash·shallow clone에 약함). 검사기는 ESLint 밖의 별도 스크립트이고, ESLint `--cache`는 게이트에서 쓰지 않는다.
- 커밋 단계 ESLint는 `tseslint.configs.disableTypeChecked`를 적용한 파생 설정(비타입 인식)만 돌리고, 타입 인식 규칙은 푸시와 CI에서 돌린다.
- 시크릿은 pre-commit에 secretlint(pnpm devDependency), CI 전체 이력에 gitleaks CLI(직접 내려받아 sha256 검증)를 쓴다. 대체안은 Betterleaks v1이다.
- 호스트(Windows)와 컨테이너는 named volume으로 `node_modules`를 분리한 채 유지한다. 각 환경에서 `pnpm install`이 선행돼야 훅이 동작한다(안 하면 127).
- harness 변환은 사용자가 보호를 잠시 풀어 주는 phase(2~5)에서만 하고, Phase 6에서 복구한 뒤 차단 동작을 확인한다. 보호 훅 파일 자체는 계속 보호한다.
- 원장 검사기와 판정표 가드의 도입 순서: Phase 4에서 만들고 Phase 5에서 훅·CI에 배선한다. 보호 해제 중에 만든 초기 원장·판정표는 신뢰할 수 없으므로 사용자가 내용을 확인한 뒤 적용하고, Phase 6에서 보호를 복구한 상태로 같은 검사가 통과하는지 다시 확인한다(상세 절차는 미결 참조). 원장은 개명·타입 커밋 이후에 도입한다.
- 가드 테스트의 실행 경로: `harness/enforce/`의 집행 테스트는 `pnpm run test`의 자동 수집 집합에 넣는다. 공용 규칙의 회귀는 공용 `.self`가 맡고, 소비자 가드는 고의 위반으로 확인한다. 푸시·CI에서 `test:harness`를 제외한 기존 결정(H3)은 유지한다.

**Technical Risks**

| Risk                                                                                                                                                                                                                                                   | Likelihood       | Mitigation                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.mjs` 참조 199개(테스트·CI 인라인 스크립트·`package.json` scripts·`.husky/*`·`vitest*.config` 포함) 중 이름·글롭 자기참조 테스트(약 8~20개)가 개명 뒤 조용히 비어서 통과, `.husky/pre-commit`의 `node scripts/check-doc-ids.mjs`는 개명 커밋에서 깨짐 | M                | 준비 커밋에서 확장자 무관 또는 단일 상수로 바꾸고 `length > 0` 단언 추가, 개명 커밋에서 훅·`package.json`·CI를 같이 갱신, 남은 `.mjs` 가드                                                                     |
| 개명 커밋이 git에서 add/delete로 보여 이력이 끊김                                                                                                                                                                                                      | M                | 개명 + 경로 지정자 기계 치환만 한 커밋(최저 유사도 80%, 50% 미만 0건 시뮬레이션), 주석·문서 문자열 정리는 별도 커밋, 커밋 SHA를 `.git-blame-ignore-revs`에 추가                                                |
| 순수 rename 커밋은 실행도 훅 통과도 못 함                                                                                                                                                                                                              | H(재정의로 해소) | "개명 + 경로 지정자 기계 치환, 타입 작업 없음"으로 재정의, 훅은 마지막에 도입                                                                                                                                  |
| `.js` 지정자는 tsc가 통과시키고 Node만 실패                                                                                                                                                                                                            | M                | `.ts` 확장자 강제 린트·가드, `vitest*.config` import 갱신                                                                                                                                                      |
| 엄격 규칙 첫 적용 위반 규모(implicit any 위치 2,368, `noUncheckedIndexedAccess` +39 등)                                                                                                                                                                | H                | Phase 1 기준선 측정, lib→기능→테스트→하네스 순서로 통과시키며 점진 적용                                                                                                                                        |
| strict 프리셋·unicorn 마이너/메이저 변동으로 규칙이 몰래 늘어남                                                                                                                                                                                        | M                | 정확 고정, 갱신은 린트 도구 묶음 1건, 자동 병합 금지, `explicit-rules`로 핵심 규칙 고정                                                                                                                        |
| 타입 인식 린트가 느려 커밋 훅을 못 쓰게 됨                                                                                                                                                                                                             | M                | 커밋은 비타입 파생 설정, 측정 후 이동(R7), 푸시·CI는 캐시 없이 전체. Phase 1 실측: 타입 인식은 1파일도 약 13초, 비타입은 3파일까지 3초 이하·10파일 5.4초                                                       |
| 호스트 Windows에서 훅·pnpm·테스트 실패(`GIT_CONFIG_GLOBAL=/dev/null` 단언 등)                                                                                                                                                                          | M                | 사용자 기준선 실행은 전부 통과(Phase 1). 새 도구의 호스트 동작은 개발 완료 후 마지막 Windows 검증에서 확인하고, 실패 항목은 그때 고칠지 후속으로 미룰지 결정                                                   |
| 보호 해제 기간 동안 원장·판정표 신뢰                                                                                                                                                                                                                   | M                | 해제는 필요한 phase에만, 가드 활성화는 보호 복구 후, 초기 원장은 사용자 확인 후 적용                                                                                                                           |
| 스택 브랜치 rebase로 원장·개명 커밋 파손                                                                                                                                                                                                               | M                | 베이스(스택 상위) 브랜치 쪽 파일을 건드리는 수정을 최소화하고, 시간 검사를 pre-commit 한정으로 하며, 원장은 개명·타입 커밋 이후에 도입                                                                         |
| 새 devDependency의 설치 스크립트(`unrs-resolver` postinstall)가 pnpm 11 `strictDepBuilds`에 막힘                                                                                                                                                       | M                | Phase 1 첫 설치 결과: 빌드 스크립트는 `unrs-resolver` 하나였고 `allowBuilds: { unrs-resolver: false }`로 거부(바인딩은 optionalDependencies로 설치, 컨테이너 정상). 호스트 로드는 마지막 Windows 검증에서 확인 |

---

## Implementation Phases

<!--
  STATUS: pending | in-progress | complete
  PARALLEL: phases that can run concurrently (e.g., "with 3" or "-")
  DEPENDS: phases that must complete first (e.g., "1, 2" or "-")
  PRP: link to generated plan file once created
-->

| #   | Phase          | Description                                                              | Status   | Parallel | Depends | PRP Plan                                               |
| --- | -------------- | ------------------------------------------------------------------------ | -------- | -------- | ------- | ------------------------------------------------------ |
| 1   | foundation     | Node 상향, tsconfig, ESLint·플러그인 설치(게이트 끔), 기준선 측정        | complete | -        | -       | [P1.foundation/plan.md](P1.foundation/plan.md)         |
| 2   | rename-convert | 이름 규칙 일괄 개명과 `.mjs`→`.ts` 확장자 전환, 참조 갱신                | complete | -        | 1       | [P2.rename-convert/plan.md](P2.rename-convert/plan.md) |
| 3   | strict-types   | lib→기능→테스트→하네스 순으로 엄격 타입 적용, tsc·typescript-eslint 통과 | complete | -        | 2       | [P3.strict-types/plan.md](P3.strict-types/plan.md)     |
| 4   | rules          | 정본·보조 린트 규칙 확정과 위반 0, 판정 일지(공용 하네스는 다음 PRD)     | complete | -        | 3       | [P4.rules/plan.md](P4.rules/plan.md)                   |
| 5   | gates          | 훅 분리와 CI: Prettier·ESLint·tsc·테스트 자동 강제                       | complete | -        | 3, 4    | [P5.gates/plan.md](P5.gates/plan.md)                   |
| 6   | cleanup        | 남은 `.mjs` 참조, 문서, 보호 복구와 차단 동작 검증                       | complete | -        | 5       | [P6.cleanup/plan.md](P6.cleanup/plan.md)               |

### Phase Details

**Phase 1: foundation**

- **Goal**: 전환과 린트가 가능한 기반을 만들고, 이후 결정에 필요한 측정치를 얻는다.
- **Scope**: 사용자의 호스트 기준선 실행(`node -v` 24.12+, `pnpm install && pnpm run format:check && pnpm test`) 결과 확인. `engines`를 `>=24.12.0`으로, CI Node를 `node-version: 24`로 상향. tsconfig(전환 전 측정용 `allowJs`·`checkJs` 포함), `typescript@6.0.3`·`@types/node`·ESLint·typescript-eslint·보조 플러그인·lint-staged·secretlint·knip·jscpd 설치(게이트는 끔, 정확 버전 고정). `allowBuilds` 필요 여부 확인. 기준선 측정: `tsc --extendedDiagnostics`, 타입 인식·비타입 린트 시간, unicorn `recommended` 위반 수(끌 규칙 후보 근거), `noPropertyAccessFromIndexSignature`, knip·jscpd warn 수. harness 쪽도 측정한다(사용자가 이 PRD 기간 동안 보호를 해제해 두었다).
- **Success signal**: 기능 변경 없이 도구가 설치되고, 호스트·컨테이너 기준선 결과와 위 측정치가 phase plan에 기록된다. 게이트는 아직 켜지지 않는다.
- **Result**(complete, 2026-10-26): 커밋 `bdf985c`(Node 하한)·`6858602`(도구 설치)·`c61d2f9`(tsconfig·ESLint 설정)·`c311600`(기준선 기록). 컨테이너 기준선(`.mjs` 상태): tsc 오류 3,097(scripts 2,411 · harness 684 · 루트 2), 타입 인식 린트 위반 10,402, 타입 인식 ESLint 전체 45.8초·비타입 19.5초, knip 5.8초, jscpd 1.3초(중복 5.18%, 98.9%가 테스트·도우미), harness 이름 위반 0. 상세는 [P1.foundation/plan.md](P1.foundation/plan.md)의 「Baseline Measurements」. 호스트 세부 측정은 마지막 Windows 검증으로 넘겼다.

**Phase 2: rename-convert**

- **Goal**: 이름 규칙 위반을 일괄 개명하고 확장자를 `.ts`로 바꾼다. 모든 커밋이 실행 가능하다.
- **Scope**: (준비) sas-devc 공용 하네스를 `install.sh typescript`로 먼저 설치한다. (0) 준비 커밋: 이름·글롭 자기참조 테스트를 확장자 무관 또는 단일 상수로 바꾸고 `length > 0` 단언 추가. (1) 개명 + 경로 지정자(import/export/`new URL`/동적 import의 따옴표 리터럴) 기계 치환 커밋. 개명 대상은 `scripts` 테스트 위반 76개, `__tests__/helpers` 도우미 21개(2개 이상 테스트가 쓰면 `test-utils/`, 하나만 쓰면 해당 테스트 안으로), `scripts/lib`의 kebab 모듈 13개와 CLI `check-doc-ids`, 그리고 sas-devc 표기에 맞춘 harness 파일 46개(camelCase)다. 부모 저장소 소비처를 위해 개명 다음 커밋에서 `scripts/{summary,feeds,wiki}.mjs` 껍데기를 한시적으로 둔다. 개명 전에 직전 커밋의 커버리지 `json-summary`를 기준선으로 저장한다(Phase 1에서 넘긴 측정). 수집 glob, `.prettierignore`, CI 인라인 import, `package.json`의 scripts와 단언 테스트, `.husky/*`(현재 `pre-commit`이 `node scripts/check-doc-ids.mjs`를 호출), `vitest*.config`를 같은 커밋에서 갱신한다. 베이스(스택 상위) 브랜치 쪽 파일을 건드리는 수정은 최소화한다. 이 커밋에서 타입 작업은 하지 않는다. (2) 주석·문서 문자열 정리는 별도 커밋. (3) 개명·정리 커밋 SHA를 `.git-blame-ignore-revs`에 추가. 도우미 이동·인라인은 rename 감지를 해치므로 개명 커밋과 분리하는 방안을 plan에서 확정한다.
- **Success signal**: 전량 테스트 통과, 파일별 coverage 4개 수치가 개명 직전과 정확히 같다. `cache/*.json` 동일. git이 개명을 rename으로 인식한다(유사도 기준). harness 보호 해제 필요.
- **Result**(complete, 2026-11-04): 커밋 `8bce3cf`(공용 하네스 설치)·`45e62af`(C0)·`3a94c7d`(C1)·`27876c9`(C2)·`39c2043`(C3 개명)·`085ad07`(C4 껍데기)·`a096bd0`(C5 문서)·`7e0e66b`(C6 blame)·`43793f1`(REFACTOR), 범위 밖 수정 `caabec2`·`bc4d74c`. rename 199건 최저 유사도 74%, 파일별 테스트 건수와 coverage 28파일 112쌍 차이 0, `cache/*.json` 4종 가변 필드 제외 동일, TS2307 0건, 공용 이름 규칙(`createNamingConfig`) 197파일 위반 0건. 테스트 1,104건(기존 1,093 + 껍데기 11)·279건 통과. phase 감사는 full 9차원 + 추가 3항목, Low 2건 해소. 미검증: 부모 저장소 실제 구동과 부모 Node 버전, Windows 호스트 전부. 상세는 [P2.rename-convert/plan.md](P2.rename-convert/plan.md)의 「구현 결과」.

**Phase 3: strict-types**

- **Goal**: 전체 코드에 엄격 타입을 붙여 `tsc`와 typescript-eslint strict 계열을 통과시킨다.
- **Scope**: 제품 lib → 기능 → 테스트·`test-utils` → harness 순으로, 한 묶음씩 `tsc --noEmit`과 `strictTypeChecked`·`stylisticTypeChecked`를 통과시킨다. `import type`, `erasableSyntaxOnly` 준수(enum·runtime namespace·parameter property 없음), 기존 CLI 진입 가드 유지, JSON·외부 데이터는 `unknown`으로 받아 검증. 테스트의 불가피한 `no-unsafe-*`만 `files` 범위로 완화(규칙 목록은 실측 후). JSDoc이 드러낸 잠재 불일치 51건의 처리는 사용자 판단. JSDoc 타입 표기는 전환 뒤 제거 대상으로 표시. 시작 기준선은 Phase 2 개명 직후 tsc 오류 3,285건이다. `.ts` 원문을 tmp 에 `.mjs` 이름으로 복사해 import 하는 곳(`with-line.mjs`, vitest-probe 임시 설정)은 타입 표기가 들어가면 깨지므로 합성 사본 이름을 `.ts`로 바꾼다. `.mjs` 껍데기 3개는 tsc 범위 밖이다. Phase 2 뒤 C4 테스트가 더해져 plan 시작 기준선은 tsc 3,289건, `@typescript-eslint/*` 7,711건이다. `no-unsafe-type-assertion`을 테스트까지 켜고(`eslint.config.ts`는 사용자가 적용), 정적 import 그래프 검사는 지우고 런타임 로드 검사로 합치며, 결함 2건을 별도 커밋으로 고친다.
- **Success signal**: `tsc --noEmit` 에러 0, 위 린트 에러 0, 기존 테스트 전량 통과, coverage 하한 유지. harness 보호 해제 필요.
- **Result**(complete, 2026-11-06): 커밋 `1382ea4` 뒤 55개. `tsc --noEmit` 0건(시작 3,289건), `@typescript-eslint/*` 0건(시작 7,711건), 테스트 규칙 완화 없음. 제품·`test-utils` 억제 0건, `@ts-expect-error`는 거부 시험 4건. 테스트 scripts 1,329건·harness 280건 통과, coverage 90.39/84.03/94.23/91.46, `cache/*.json` 4종 가변 필드 제외 동일. 타입 인식 전체 린트 30~34초이고 `import-x/namespace`가 약 41%다. 결함 9건을 고쳤다(처음 2건, 추가 승인 7건). phase 감사는 full 9차원과 추가 3항목으로 Critical·High 0건이다. 미검증: Windows 호스트 전부, 뮤테이션(사용자 지시로 PR 직전까지 보류). 상세는 [P3.strict-types/plan.md](P3.strict-types/plan.md)의 「구현 결과」.

**Phase 4: rules**

- **Goal**: 린트 규칙을 정본·보조 원칙에 따라 확정하고 이름 규칙과 억제 원장을 자동 검사로 만든다.
- **Scope**: **규칙 적용 수단은 sas-devc 공용 하네스(`harness/common-ts`)다.** 설치(`install.sh typescript`, 서브모듈 갱신, `engines.node >=24.15.0`)는 Phase 2 앞에서 끝낸다. 집행 테스트와 승인 파일은 `harness/enforce/`에 두며 sas-devc `src/harness/`를 작성 예제로 참조한다(sas-devc는 `harness/`가 제공물이라 위치가 다르다). 아래 자체 설계와 어긋나면 sas-devc가 우선한다. unicorn(`recommended`에서 끌 규칙 확정)·import-x·`@vitest/eslint-plugin`·eslint-comments 활성화와 위반 정리. 규칙별 정본·보조·중복 처리 사유는 공용 `rule-decisions` 일지와 `explicit-rules`로 남긴다(G1·G5·G6 전수 잠금은 포기). 이름 규칙 자동화([naming-rules.md](naming-rules.md)): `unicorn/filename-case`(경로별), 공용 `test-filename`·`vitest/valid-title`, `import-x/no-restricted-paths`, 파일 트리·import 그래프 가드. R11 원장과 검사기, 에러 메시지·AGENTS.md 안내([exception-ledger.md](exception-ledger.md)). 판정 일지와 승인 파일은 `harness/enforce/`에 두고 사용자가 내용을 확인한 뒤 들어간다. 새 분야의 `.guard` 테스트가 `pnpm run test`(푸시·CI) 수집 집합에 들어가도록 수집 glob(현재 `harness/wiki-documents/__tests__/` 한정)을 넓히고, 테스트 명령 표를 유지한다: `test`와 `test:coverage`의 수집 집합 동일, `test:harness`와 겹침 없음, 빈 수집 실패 유지.
- **Phase 3에서 넘어온 것**: 시작 위반은 unicorn 3,114건, vitest 126건, 코어 12건이다. 린트 방침은 정본 우선이다. ESLint 코어와 typescript-eslint를 켜고 겹치는 보조 규칙을 끄되, 이름만 같고 정본 범위가 약하면 보조를 켠다. typescript-eslint만 strict이고 나머지는 `recommended`에서 불필요한 것을 끈다. sas-devc `eslint.config.mjs`와 `src/harness/rule-decisions.json`(49항목), `docs/lint/plan.md`를 참조한다. sas-devc에는 있고 이 저장소에 없는 플러그인(sonarjs, regexp, n, promise, `eslint-config-prettier`)을 판단하고, 이 저장소만 켠 `stylisticTypeChecked`(sas-devc는 `strictTypeChecked`만)의 유지 여부를 정한다. 감사 Low 2건: `documentInvariants.grandfathering`의 전환 검증 정리, `parseVault.generatedAt`의 인자 개수 검사를 `no-restricted-syntax`로 이관. 타입 경계로 더한 방어 분기 중 실제로 닿는 자리의 테스트를 보강한다(`ignore.ts`의 `isIgnoreEntries` 등).
- **범위 변경(2026-11-13, 사용자 결정)**: sas-devc 공용 하네스는 상류 개선 중이라 다음 PRD 에서 도입한다. 옮긴 것은 공용 ESLint 조각(이름·경로·주석·Vitest·저장소 열거·억제), 저장소 검사 9종과 `harness/enforce/` 집행 테스트, R11 원장, 이름 규칙 자동 검사, sas-devc 이슈 등록이다. 이 phase 는 정본·보조 린트 위반 정리, 판정 일지, 별칭 치환, Vitest 수명 주기 정리, 주석 재작성(일부)까지 한다. 승인 파일과 `package.json` 별칭은 남겨 다음 PRD 가 쓴다.
- **Success signal**: 타입 인식·비타입 린트 0, 판정 일지 검사 통과, tsc 0, 테스트 전량 통과, 산출물 동일.
- **Result**(complete, 2026-11-14): 커밋 `c943648` 뒤 21개. 린트 위반 3,258건 → 0건(타입 인식·비타입 모두), 판정 일지 81항목 검사 통과, tsc 0, 테스트 scripts 1,336건(107파일)·harness 285건(36파일) 통과, coverage 91.1/85.55/95.86/92.07(하한 86/76/92/89, 네 수치 모두 상승), 산출물 4종 동일. 플러그인 sonarjs·regexp·eslint-config-prettier·TypeScript resolver 를 더했다. 제품 함수 10개 인지 복잡도 정리, test-utils 사본 4개 통합, 먼 import 166건 별칭 치환, Vitest 자동 복원, 주석·제목 재작성 107개 파일, 방어 분기 테스트 21건. full 감사 지적 5건(Medium 1, Low 4)을 고쳤다. 공용 하네스와 R11·knip·jscpd·시크릿 검사는 다음 PRD 몫이고, 공용 주석 규칙에 걸리는 남은 주석 235건·제목 36건도 그때 고친다.

**Phase 5: gates**

- **Goal**: 가벼운 검사는 커밋, 무거운 검사는 푸시·CI로 나눠 자동 강제한다.
- **Scope**: pre-commit(lint-staged: Prettier, 비타입 ESLint, secretlint; 이어서 `check-doc-ids`, 원장 검사는 glob과 무관하게 항상), pre-push(`pnpm run test`, `tsc --noEmit`, 타입 인식 ESLint, knip, jscpd), CI(pre-push 전부 + 원장 항목 존재·근거 일치 검사(시간 검사 없음) + coverage + build + prod 산출물 쌍 검증 + 전체 이력 gitleaks, 인라인 검증 스크립트는 `scripts/` 파일로 이동 권장). knip은 `rules`를 warn으로 시작해 위반 수를 측정한 뒤 `files`·`dependencies`·`unlisted`부터 error로 승격, jscpd는 baseline 방식(`--fail-on-new-clones`)으로 시작하며 baseline 파일과 전체 이력 시크릿 스캔(오탐·시간)은 이 phase에서 처음 만든다. knip 설정은 범위 밖 폴더(`.claude`·`.devcontainer`·`sas-devc`)를 빼고 `eslint.untyped.config.ts`를 진입점으로 등록한다(Phase 1 측정에서 미사용 파일로 잡힘). 측정 결과 커밋이 느리면 해당 규칙을 푸시로 이동한다(Phase 1: 비타입 린트는 3파일까지 3초 이하, 10파일 5.4초). 훅은 로컬 바이너리를 직접 호출한다.
- **Phase 3에서 넘어온 것**: knip, jscpd, 시크릿 검사, 훅은 sas-devc를 참조하되 이 저장소의 특징을 반영한다. 참조할 차이: pre-push의 git 환경변수 정리, `format:check`, 하네스 문서 린트, secretlint와 gitleaks의 분담, knip hints를 오류로 다루는 방식. pnpm·Node 버전은 sas-devc와 통일할 예정이다(2026-11-06 기준 pnpm 11.2.2 대 12.16.1, `engines.node`는 둘 다 `>=24.15.0`). 시점은 사용자와 정한다. 타입 인식 전체 린트가 30~34초로 측정됐으니 푸시 게이트 시간 판단에 쓴다.
- **범위 변경(2026-11-13, 사용자 결정)**: 이 phase 는 Prettier, ESLint(정본·보조, 커밋은 비타입·푸시와 CI 는 타입 인식), tsc, 테스트만 훅·CI 에 연결한다. knip, jscpd, 시크릿 검사(secretlint·gitleaks), R11 원장 검사, 공용 저장소 검사는 다음 PRD 로 넘긴다. 위 Scope 의 해당 항목도 다음 PRD 몫이다.
- **Phase 4에서 넘어온 것**: `/workspace` 는 Windows 마운트라 I/O 가 약 30배 느리다. 같은 전체 테스트가 `/workspace` 에서 약 6분에 타임아웃 6파일, Linux 복사본에서 약 35초다. 푸시 훅의 테스트 시간과 타임아웃을 이 실측으로 정한다. 커밋 단계 린트는 `eslint.untyped.config.ts` 다(타입 정보 없이 오탐인 규칙 5개를 끔). `eslint.config.ts` 는 전역 config-protection 훅 때문에 사용자가 적용한다.
- **Success signal**: 훅과 CI가 문서화된 대로 동작하고, 고의 위반 사례(타입 오류, 이름 위반, 원장 없는 억제, 시크릿 패턴)가 해당 게이트에서 실패한다. 원장 검사기와 판정표 가드는 이 phase에서 배선하되, 보호 복구 뒤의 재확인은 Phase 6에서 한다. harness 보호 해제 필요.
- **Result**(complete, 2026-11-15): 커밋 `ee699ec` 뒤 6개. 훅은 sas-devc 형식(pre-commit: `checkDocIds` → lint-staged 비타입 ESLint --fix·Prettier·재검사, pre-push: typecheck → lint → format:check → test), CI 는 sas-memo 형식의 이름 붙인 단계(format → lint → typecheck → test:coverage → build)로 연결했다(사용자 결정 2026-11-14). 사용자 결정으로 저장소가 v9fs(WSL 9p 로 연결된 Windows 드라이브) 위면 pre-push 는 push 커밋을 `/tmp/sas-wiki-push-<슬러그>` 클론에서, `pnpm test`·`test:harness` 는 작업 트리를 `/tmp/sas-wiki-test-<슬러그>` 사본에서 돈다(공용 `scripts/lib/sandbox.ts`). `/workspace` `pnpm test` 는 약 410초·시간 초과 3건 → 50초(재사용 29초) 전부 통과, 실제 push 는 임시 클론에서 네 게이트 통과. 고의 위반은 커밋(미사용 변수·이름 위반 차단, 자동 수정)과 푸시(tsc·eslint·prettier·test 각 단계에서 멈춤)에서 확인했다. 실제 push 검증이 GREEN 결함 3건(pnpm 11 `verifyDepsBeforeRun` 의 링크된 node_modules 삭제 시도, `safe.directory` 의 `.git` 경로, 기존 가드가 금지한 `node:crypto`)을 찾아 고쳤다. phase 감사는 full, High 1(재사용 경로 검증)·Medium 2·Low 2 를 고쳤고 추가 3항목 미발견. 회귀 test 1,441건·test:harness 307건 통과. `eslint.config.ts` 의 env-boundary 예외에 두 CLI 를 사용자가 추가했다. 미검증: Windows 호스트, GitHub CI 실제 실행. 상세는 [P5.gates/plan.md](P5.gates/plan.md)의 「구현 결과」.

**Phase 6: cleanup**

- **Goal**: 전환의 잔여물을 없애고 보호를 복구한다.
- **Scope**: 남은 `.mjs` 참조(허용 목록 밖 0), 낡은 주석·문서 갱신, 기존 계약·가이드의 'TS 전환·린트 도입·전수 개명 제외' 표현 정리, `AGENTS.md` 원장 안내 확인. 사용자가 harness 보호를 복구하고, 에이전트의 쓰기 차단이 실제로 동작하는지 확인한다. 보호 해제 중에 만든 초기 원장·판정표는 사용자가 내용을 재확인하고, 복구된 상태에서 원장 검사와 판정표 가드가 훅·CI에서 통과하는지 확인한다. 미뤄 둔 Windows 호스트 검증(`pnpm install`, 네이티브 바이너리 로드·Defender, 훅 시간, tsc·jscpd 시간, 기준선 테스트)을 모아서 한다. 사용자가 전역 ECC 훅 `pre:bash:commit-quality`를 되살리고, Phase 5 게이트가 그 훅의 비밀값 검사를 대신하는지 확인한다. Phase 2에서 남긴 주석을 정리한다: 도우미가 `__tests__` 밖으로 나가 틀려진 서술(`serving.costProfile`의 `helpers/` 설명, `deadValues.guard` 토큰 블록의 번호·옛 경로, 각 도우미의 `helpers/*.mjs` 설명), 전환용 `(?:mjs|ts)` 표현을 `ts`로 좁히기, 부모 저장소가 옮긴 뒤 `.mjs` 껍데기와 `cli.legacyEntrypoints` 테스트 제거.
- **Phase 5에서 넘어온 것**: Windows 호스트에서 훅 실측(Git Bash 의 `stat -f -c %T` 가 v9fs 로 오판하지 않는지, `pnpm install` 뒤 lint-staged·pre-push 시간, `pnpm test` 제자리 실행) 과 GitHub CI 첫 실행(이름 붙인 단계, problem matcher 주석). 보호 복구 뒤 게이트 재확인. sas-devc [#62](https://github.com/dkfqkeorkfl/sas-devc/issues/62)(devcontainer 바인드 마운트의 느린 push 검사)의 상류 결정이 나오면 맞춘다. pnpm `verifyDepsBeforeRun` 명시와 pnpm·Node 버전 통일은 sas-devc 와 함께 정한다(사용자와 시점 결정). 임시 사본·클론(`/tmp/sas-wiki-test-*`, `/tmp/sas-wiki-push-*`)은 재사용을 위해 남는다.
- **Success signal**: 모든 게이트가 보호 복구 상태에서 통과하고 남은 `.mjs` 0, 차단 동작이 확인된다.
- **Result**(complete, 2026-11-17): 커밋 `74f2745` 뒤 4개(`a0b8ba6`·`bef36fe`·`062c87b`·`67751fc`). 옛 확장자 참조 352건(110파일)을 정리하고, 남긴 예외(부모용 껍데기 3개와 그 테스트, README 안내, lint-staged 확장자, 부재 가드)를 새 가드 `legacyExtension.guard` 가 정확 경로·존재 이유·생존 검사로 고정한다. 껍데기에 위임 외 코드가 끼면 가드가 실패한다. 전환용 `(?:mjs|ts)`·낡은 `helpers/*.mjs` 주석 0, `wiki-document-harness` 계약의 제외 문구 6곳에 사후 기록. 사용자가 harness 보호를 복구했고 Edit 차단을 확인했으며, 보호 상태에서 tsc·두 린트·prettier 0, test 1,449건·test:harness 307건 통과, `/workspace` 실제 push(로컬 bare 원격)가 네 게이트를 통과했다. 판정 일지는 사용자가 재확인했다. sas-devc #62 는 상류 결정이 없어 실측·함정을 코멘트로 보탰다. phase 감사는 mini, Medium 2·Low 2 → CLEAN. 사용자 결정(2026-11-17)으로 Windows 호스트 검증과 전역 `pre:bash:commit-quality` 훅 복구는 하지 않았다(아래 Decisions Log). `cli.legacyEntrypoints`·껍데기 제거는 부모 저장소 갱신 뒤, GitHub CI 첫 실행은 PR 단계, 뮤테이션은 PR 직전이다. 상세는 [P6.cleanup/plan.md](P6.cleanup/plan.md)의 「구현 결과」.

### Parallelism Notes

모든 phase가 앞 phase의 결과(파일 이름, 타입, 규칙)를 전제하므로 순차 진행한다. Phase 5는 Phase 3과 4에 모두 의존한다(타입 통과 상태에서 규칙이 확정돼야 게이트가 의미 있다). harness 보호 해제는 Phase 2~5에 걸쳐 필요하며 기간을 최소화한다.

---

## Decisions Log

| Decision                | Choice                                                                                                                                | Alternatives                                                                                                      | Rationale                                                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 이전 합의의 제외 해제   | wiki-document-harness PRD·계약의 "TypeScript 전환·린트 도입·전수 개명 제외"를 이 PRD에서 해제                                         | 제외 유지                                                                                                         | 사용자 요청. 이전 PRD가 린트를 "이후 별도 분야"로 남겼다                                                                                                                     |
| 실행·타입 검사          | Node 내장 타입 제거(24.12+ stable) + `tsc --noEmit`                                                                                   | 빌드 단계 도입, `tsx`                                                                                             | 빌드 산출물 없이 표준 경로 사용. 사용자 확정                                                                                                                                 |
| Node 버전               | `engines >=24.12.0`, CI `node-version: 24`(24.x 최신 추적)                                                                            | CI를 24.12.0에 정확 고정, `node-version-file: package.json`                                                       | 컨테이너가 24.22.1이라 정확 고정은 10개 마이너 뒤처짐. `node-version-file`은 범위를 최신(25·26)으로 해석할 수 있어 배제. 사용자 확정(조사 의견 채택)                         |
| TypeScript 버전         | 6.0.3 정확 고정                                                                                                                       | 7.x(latest), 5.9.3                                                                                                | typescript-eslint 8.72.0 peer `<6.1.0`, TS 7은 프로그래밍 API 없음                                                                                                           |
| tsconfig `target/lib`   | `es2025` + `ESNext.Array`·`ESNext.Error` 명시, `types: ["node"]`                                                                      | Node 공식 권장 `esnext`, es2024 계열                                                                              | `esnext`는 Node 24에 없는 API(`Temporal` 등)를 타입으로 허용(실측). `ESNext.Collection`은 Node 24에 없는 `getOrInsert`를 선언. 표준에서의 의도적 이탈. Phase 1 사용자 확정   |
| ESLint 설정 형식        | `eslint.config.ts` + jiti 2.7.0, 비타입 파생 `eslint.untyped.config.ts`                                                               | `eslint.config.mjs` 유지, Node 네이티브 TS 로딩                                                                   | 설정도 TS로 타입 검사. 네이티브 로딩은 unstable 플래그. Phase 1 사용자 확정                                                                                                  |
| engines 강제            | `pnpm-workspace.yaml` `engineStrict: true`                                                                                            | `engines` 선언만                                                                                                  | pnpm 11.2.2는 루트 engines 불일치를 경고만 함(실측). Phase 1 사용자 확정                                                                                                     |
| Windows 검증 시점       | 컨테이너에서 개발·검증을 끝낸 뒤 마지막에 모아서                                                                                      | phase마다 호스트 실행 요청                                                                                        | 진행을 단순하게. Phase 1 사용자 지시                                                                                                                                         |
| 린트 정본               | ESLint flat config + typescript-eslint strictTypeChecked·stylisticTypeChecked(`projectService`), 정확 고정                            | Biome, oxlint(병행 포함), rslint                                                                                  | 타입 인식 범위·플러그인 호환·억제 통제. 사용자 확정                                                                                                                          |
| unicorn 프리셋          | `recommended`에서 불필요한 규칙만 끔(끈 규칙은 판정표에 사유)                                                                         | `unopinionated`(237규칙)로 시작                                                                                   | 사용자 지시. 조사 의견은 `unopinionated`였으나 사용자가 `recommended`를 택함. 끈 목록은 가드로 고정                                                                          |
| 정본·보조 원칙의 예외   | `verbatimModuleSyntax`와 `consistent-type-imports` 둘 다 켬                                                                           | 보조 끔                                                                                                           | autofix 가치(ESLint는 `--fix`, tsc는 실패시킴). 사용자 확정(권장 채택)                                                                                                       |
| 미사용 변수 정본        | `@typescript-eslint/no-unused-vars`, tsc `noUnusedLocals/Parameters` 끔                                                               | tsc 정본                                                                                                          | typescript-eslint 공식 문서가 린트 쪽을 권고                                                                                                                                 |
| 표준·관행 우선          | 기본값은 공식 문서·유지보수 저장소 기준 업계 표준, 벗어나면 사유 기록                                                                 | 프로젝트 임의 설정                                                                                                | 사용자 지시. 표준과 컨벤션이 충돌하면 임의로 정하지 않고 확인                                                                                                                |
| 개명 커밋의 의미        | "개명 + 경로 지정자 기계 치환, 타입 작업 없음". 커밋 순서는 개명 → 타입 → 훅·게이트                                                   | 문자 그대로 순수 rename(R100) 커밋                                                                                | 순수 rename은 import가 `.mjs`로 남아 실행·훅 통과 불가. 시뮬레이션 최저 유사도 80%. 분리 취지 유지. 사용자 확정                                                              |
| 이름 규칙 개명 범위     | 계약 R-B1·R-B2a 엄격 적용: 테스트 76개, `scripts/lib` kebab 13개·CLI, 도우미                                                          | 처음 합의한 약 19개만 + 예외 목록, R-B2a 개정                                                                     | "일괄 개명 + 자동 검사" 의도와 일치, 예외 부채 없음. 사용자 확정                                                                                                             |
| 이름 규칙 정본          | 이 PRD의 [naming-rules.md](naming-rules.md)를 새 정본으로 확정                                                                        | 부모 규칙 문서 복구                                                                                               | 부모 규칙 문서가 저장소에 없음                                                                                                                                               |
| 커밋 단계 ESLint        | 타입 비인식 파생 설정, 타입 인식은 푸시·CI                                                                                            | 커밋에서 strictTypeChecked 전체                                                                                   | typescript-eslint 공식: 타입 인식 린트는 빌드 시간에 비례. R7의 "느리면 푸시로 이동"을 사전 적용                                                                             |
| R11 시간 검사 위치      | pre-commit에서 스테이징 diff + 현재 시각만. CI는 존재·일치만                                                                          | git 이력(`log -S`/blame)으로 CI 재판정                                                                            | rebase·squash·shallow clone·커밋 날짜 위조에 취약. 이 PRD는 스택 rebase 위험이 있다. 사용자 확정(조사 의견 채택)                                                             |
| R11 구성                | 한 원장 + 두 검사기(ESLint 안 형식 검사, ESLint 밖 원장 대조), 주석에 ID 태그                                                         | `noInlineConfig`+생성 설정만 허용                                                                                 | `noInlineConfig`는 경고만 내고 줄 단위 예외와 코드 옆 근거를 못 둔다. 시간 검사는 ESLint 캐시를 피해 별도 스크립트                                                           |
| 시크릿 도구             | pre-commit secretlint, CI 전체 이력 gitleaks CLI(체크섬 검증)                                                                         | gitleaks 전부, trufflehog, ggshield                                                                               | secretlint는 Windows 호스트 설치 없음, 이력은 gitleaks. gitleaks는 MIT 무료이고 `gitleaks-action` v2는 조직 계정에 라이선스 키 필요해 CLI를 직접 쓴다. 대체안 Betterleaks v1 |
| knip·jscpd              | knip `rules` warn으로 시작해 승격, jscpd baseline 방식                                                                                | 처음부터 error                                                                                                    | 위반 수 측정 후 승격(R8)                                                                                                                                                     |
| 푸시 테스트             | `pnpm run test` 유지, `test:harness`는 푸시·CI에서 제외한 기존 결정 유지                                                              | 푸시에 하네스 추가                                                                                                | 기존 결정(H3) 유지                                                                                                                                                           |
| 호스트·컨테이너         | `node_modules` named volume 분리와 `nodeLinker: hoisted` 유지, Windows CI 없음                                                        | `windows-latest` CI 잡                                                                                            | 사용자 확정. 호스트 검증은 사용자 1회 기준선 실행으로 대신                                                                                                                   |
| harness 보호            | 변환 phase에서 사용자가 일시 해제, 종료 후 복구와 차단 확인, 훅 파일은 계속 보호                                                      | 상시 해제                                                                                                         | 사용자 확정                                                                                                                                                                  |
| 공용 하네스             | Phase 4 규칙은 sas-devc `common-ts`로 적용, 어긋나면 sas-devc 우선                                                                    | 자체 가드·검사기 제작                                                                                             | 사용자 결정(2026-11-04). 같은 규칙을 공용 버전으로 만들어 둠                                                                                                                 |
| 공용 하네스 설치 시점   | Phase 2 앞에서 `install.sh typescript` 실행                                                                                           | Phase 4 시작 때                                                                                                   | 사용자 결정. 개명 전에 실제 공용 규칙으로 이름을 검증한다                                                                                                                    |
| 집행 테스트 위치        | `harness/enforce/`, sas-devc `src/harness/`는 작성 예제                                                                               | `harness/<분야>/` 미정                                                                                            | 사용자 지시. sas-devc는 `harness/`가 제공물이라 위치가 다르다                                                                                                                |
| 하네스 파일 표기        | camelCase, 폴더는 kebab 유지                                                                                                          | kebab 유지                                                                                                        | 사용자 결정. sas-devc 표기와 통일하고 Phase 2 개명에 합침                                                                                                                    |
| 부모 소비처             | `scripts/{summary,feeds,wiki}.mjs` 껍데기 한시 유지                                                                                   | 부모 저장소 동시 갱신                                                                                             | 사용자 결정. 부모 Node ≥ 24.12 필요, 부모 갱신 후 제거                                                                                                                       |
| 전역 커밋 품질 훅       | 이 PRD 기간에 ECC `pre:bash:commit-quality`를 사용자가 끄고 Phase 6에서 되살린다                                                      | 커밋마다 사용자 직접 실행                                                                                         | 사용자 결정(2026-11-04). 스테이징된 `.ts`에 strict ESLint를 돌려 전환 중간 상태의 커밋을 막는다. console.log·비밀값 검사도 함께 꺼진다                                       |
| 정적 import 그래프 검사 | `staticImportGraph`를 지우고 런타임 로드 검사(TR3′ 등)로 합친다                                                                       | TS 구문으로 재작성, `no-restricted-paths`, dependency-cruiser                                                     | 린트 규칙은 건너건너 의존을 못 잡고 의도된 동적 import를 위반으로 잡는다(실측). 정적 import는 실행 때 모두 로드되어 런타임 관측이 포함한다                                   |
| 단언 규칙               | `no-unsafe-type-assertion`을 테스트까지 전부 켠다                                                                                     | 제품·test-utils만, 측정만                                                                                         | 사용자 결정. `as unknown as`도 기계가 잡는다. 테스트 관용구 `JSON.parse(x) as T`를 쓰지 않아 작업량이 는다                                                                   |
| 결함 2건                | Phase 3 안 별도 커밋으로 수정(RED→GREEN)                                                                                              | 기록만 하고 phase 뒤 처리                                                                                         | 사용자 결정. "기능 변경 없음"의 예외다                                                                                                                                       |
| 격리 결함 7건           | Phase 3 안에서 모두 수정(`schemaValidator.ts` 2건, `git.ts` 5건)                                                                      | 이슈·문서 기록만, 검사기 2건만 수정                                                                               | 사용자 결정(2026-11-06). 유효 입력의 결과는 그대로이고 산출물 4종이 같다                                                                                                     |
| 린트 정본 우선          | 정본을 켜고 겹치는 보조를 끈다. typescript-eslint만 strict, 나머지는 `recommended`에서 뺀다                                           | 보조 규칙까지 전부 켬                                                                                             | 사용자 결정. sas-devc 설정과 결정 로그를 참조한다                                                                                                                            |
| 공용 하네스 결함        | 끼워 맞추지 않고 sas-devc 이슈로 등록한다. 플랫폼 전용 제안은 하지 않는다                                                             | 소비자 쪽 우회, 로컬 규칙                                                                                         | 사용자 지시(2026-11-05). #13~#16을 등록했고 #12가 형식의 예다                                                                                                                |
| 도구 버전               | pnpm·Node를 sas-devc와 통일한다                                                                                                       | 저장소별 유지                                                                                                     | 사용자 방침(2026-11-05). 시점은 미정                                                                                                                                         |
| 뮤테이션                | PR 직전까지 돌리지 않고 필요하면 그때 한 번 돌린다                                                                                    | 설정·테스트 변경마다 전체 실행                                                                                    | 사용자 지시(2026-11-06). 리소스 비용                                                                                                                                         |
| 판정표 잠금             | G1·G5·G6 전수 잠금을 포기하고 공용 `rule-decisions`·`explicit-rules`로 대신                                                           | 소비자 스냅샷 유지                                                                                                | 공용 일지는 전수 잠금이 아니다. 자체 검사기를 만들지 않는다는 결정과 맞춘다. 사용자 확인(2026-11-06)                                                                         |
| 별칭                    | `package.json#imports`(`#scripts/*`, `#harness/*`)                                                                                    | `tsconfig` `paths`, 규칙 끄기                                                                                     | Node는 tsconfig를 읽지 않는다. sas-memo는 Vite가 풀어 주어 `paths`가 된다. 사용자 결정(2026-11-06)                                                                           |
| sonarjs                 | 채택. 정본은 공식 배포판이고 sonar·unicorn은 보조다. 보조끼리 겹치면 규칙별로 범위·자동 수정 기준, 동률이면 sonar                     | 비채택, sonar 무조건 우선, sas-devc 로그 그대로                                                                   | 사용자 결정(2026-11-06). 공개 지표는 unicorn이 앞서고 안정성 근거는 sonar 쪽이다                                                                                             |
| `.source-scan` 범위     | `harness/enforce`만 내용 판정, scripts는 표지 위치만                                                                                  | 전체 적용과 99개 개명, `pending` 원장                                                                             | 86개가 보수 판정이라 표지가 의미를 잃는다. 사용자 결정(2026-11-06)                                                                                                           |
| test-utils 사본         | `harness/test-utils` 사본 4개를 `scripts/test-utils`로 합친다                                                                         | 1개만 합치고 후속                                                                                                 | 사용자 결정(2026-11-06)                                                                                                                                                      |
| 공용 오탐 4건           | #44에 사례를 더하고 상류 수정을 기다린다                                                                                              | 주석 문구 변경                                                                                                    | 소비자 쪽 끼워 맞춤을 하지 않는다. 사용자 결정(2026-11-06)                                                                                                                   |
| 공용 하네스 적용 시점   | 공용 하네스, R11 원장, knip·jscpd·시크릿 검사를 다음 PRD 로 넘긴다. 이 PRD 는 TS 전환과 정본·보조 린트, 그 린트·tsc 의 훅·CI 강제까지 | 이 PRD 에 하네스 phase 추가, Phase 4 에서 전부                                                                    | sas-devc 가 공용 하네스를 개선 중이고 #44 오탐 때문에 린트 0 과 게이트가 막혔다. 사용자 결정(2026-11-13)                                                                     |
| 게이트의 모범 저장소    | 훅은 sas-devc, CI 는 sas-memo 형식을 따른다. action 40자 SHA 고정은 유지                                                              | research 의 순서 권장 두 안(typecheck 먼저 / format:check 먼저)                                                   | 사용자 결정(2026-11-14). SHA 고정은 기존 계약 테스트와 GitHub 보안 강화 가이드                                                                                               |
| 느린 마운트의 검사 위치 | 저장소가 v9fs 면 push 검사는 push 커밋의 임시 클론, 개발 test 는 작업 트리 임시 사본에서. 판단은 statfs 종류로(별도 설정 없음)        | Windows 검증 때 결정, README 안내만, 테스트 시간 한도 늘림, `REMOTE_CONTAINERS` 로 판단, 저장소를 Docker 볼륨으로 | `/workspace` 테스트 약 410초·시간 초과 실측. 사용자 결정(2026-11-14). 디스크 종류가 느린 원인을 직접 가리킨다                                                                |
| 전역 커밋 품질 훅 복구  | 이 PRD 에서 되살리지 않고 sas-devc 공용 하네스를 적용하는 다음 PRD 에서 되살린다                                                      | Phase 6 에서 복구                                                                                                 | 사용자 결정(2026-11-17). 공용 하네스가 커밋 단계 검사를 다시 바꾸므로 그때 함께 맞춘다. 그동안 그 훅의 비밀값 검사도 꺼져 있다                                               |
| Windows 호스트 검증     | 이 PRD 에서 하지 않고 미검증으로 남긴다. 실행 목록은 [P6.cleanup/plan.md](P6.cleanup/plan.md) Task 5                                  | Phase 6 끝에서 실행                                                                                               | 사용자 결정(2026-11-17). 알려진 위험(`GIT_CONFIG_GLOBAL=/dev/null` 단언, `sh` 훅 테스트, 의존성 없는 호스트의 `uuid`)도 미결                                                 |
| Biome·oxlint            | 채택하지 않음                                                                                                                         | 병행 또는 대체                                                                                                    | [research.md](research.md) 조사 결과. 린트 시간이 병목이 되면 재평가                                                                                                         |

---

## Research Summary

**Market Context**

사용자 대화로 요구를 컨펌받았고 `/prp-prd`의 시장·경쟁 조사 단계는 별도로 수행하지 않았다. 내부 개발 도구 전환이라 경쟁 제품이 없고, 업계 관행은 Technical Context의 조사(Node·TypeScript·typescript-eslint 공식 문서와 유지보수 저장소)로 갈음한다.

**Technical Context**

조사 전문은 [research.md](research.md)(조사일 2026-10-26)에 있으며, 핵심은 다음과 같다.

- Node 24.12부터 타입 제거가 stable이다. `.ts` 확장자 import, `import type`, `erasableSyntaxOnly`가 필요하고 enum·runtime namespace·parameter property는 쓸 수 없으며 Node는 tsconfig를 읽지 않는다.
- TypeScript 7.0.2가 latest이지만 typescript-eslint 8.72.0이 `<6.1.0`만 지원하고 TS 7에는 프로그래밍 API가 없어 6.0.3으로 고정한다. strict 계열 프리셋은 semver 비안정이라 정확 고정이 필요하다.
- vitest 4.x + coverage-v8은 `.ts`를 그대로 계측한다. 이름만 바꾼 4개 모듈의 coverage 수치가 완전히 같았다. `coverage.include` 글롭을 `.ts`로 바꾸고 `**/*.d.ts`를 제외해야 한다.
- `.js` 지정자는 `a.ts`가 있어도 tsc(nodenext)가 통과시키고 Node만 실패한다. 상대 import 확장자를 `.ts`로 강제하는 린트·가드가 필요하다.
- `.mjs` 문자열을 담은 범위 내 비문서 파일은 199개다(scripts 150, 루트·CI 등 5, harness 약 44). 이름·글롭을 자기참조로 단언하는 테스트는 약 8~20개로 가장 큰 조용한 실패 위험이다.
- 개명 시뮬레이션에서 "개명 + 경로 지정자 치환"의 git rename 유사도는 최저 80%, 50% 미만 0건이었다(주석·문서까지 전체 치환하면 최저 58%).
- 이름 규칙 정규식은 `scripts` 테스트 103개 중 27개 통과, 76개 위반이다. R-B1을 엄격 적용하면 `scripts/lib` kebab 모듈 13개와 CLI도 개명 대상이다.
- `checkJs` 측정(제품·테스트 154개 `.mjs`): strict 해제 394건, strict 658건, implicit any까지 켠 최종 2,368건(주석 위치 수). `noUncheckedIndexedAccess` +39, `exactOptionalPropertyTypes` +2, `noPropertyAccessFromIndexSignature` +61. JSDoc이 드러낸 잠재 불일치 제품 51건.
- ESLint `--cache`는 타입 인식 규칙에서 낡은 결과를 낸다. `noInlineConfig`는 에러가 아닌 경고만 낸다. 타입 인식 린트는 프로젝트 전체 분석이 필요해 린트 시간이 빌드 시간에 비례한다.
- 규칙 중복 매트릭스 38쌍을 정리했다. 모든 판정은 정적 판독이며 실행 검증(co-fire 실측)은 하지 않았다.
- gitleaks는 "기능 완료, 보안 패치만" 상태(MIT)다. secretlint는 이력 스캔이 불가하다. knip 6.43.0, jscpd 5.4.2(Windows 바이너리 있음), lint-staged 17.6.0을 채택한다.
- 미실측·미확인: 타입 인식 린트 실제 시간, harness 쪽 위반 규모, knip의 `.ts` 해석과 CI 인라인 import 오탐, jscpd의 Windows Defender 영향, secretlint·gitleaks 오탐, 호스트 Windows의 Node·pnpm 버전. 측정 계획은 [toolchain.md](toolchain.md)에 있다.

---

## 보조 문서

- [naming-rules.md](naming-rules.md) - 이름 규칙 정본(R-B1·R-B2a·R-B2b·R-B2c·R-B4·R-N13~N18의 .ts 반영, 강제 수단, 개명 범위, 정규식·import zone 초안)
- [exception-ledger.md](exception-ledger.md) - R11 린트 억제 예외 원장 설계(흐름, 항목 형식, 검사기 둘, 시간 규칙, 악용 경로와 완화)
- [toolchain.md](toolchain.md) - 도구·버전, tsconfig, ESLint 구성 원칙, 훅·CI 게이트, 측정 계획
- [research.md](research.md) - 기술 타당성 리서치 전문(근거 출처 포함)

_Generated: 2026-10-26_
_Status: DRAFT - needs validation_
