# 도구·설정·게이트 구성

> **sas-devc 우선(2026-11-04)**: 규칙 판정표·이름 규칙·원장의 구현은 sas-devc 공용 하네스가 우선한다. 공용 패키지는 Node `>=24.15.0`을 요구한다. 집행 테스트와 승인 파일의 위치는 `harness/enforce/`다. 세부는 Phase 4 plan에서 정한다.

이 문서는 ts-strict-lint-migration PRD의 도구 선택, 설정 원칙, 게이트 배치를 모은다. 버전·상태는 조사일 2026-10-26 기준이며 조사 에이전트가 레지스트리·공식 문서·소스로 확인한 값이다(근거는 [research.md](research.md)). 구현 시점에 각 버전을 다시 확인하고 정확 버전으로 고정한다.

표기: **확정**은 사용자가 정한 것, **기본안**은 조사 권장이며 이의가 없으면 채택, **미결**은 phase plan 또는 사용자 판단이 남은 항목이다.

## 1. 원칙

- **표준·관행 우선(확정)**: 기본값은 공식 문서와 유지보수 저장소가 권하는 설정이다. 벗어나는 곳은 아래 8절에 사유와 함께 열거하고, 표준과 이 프로젝트 컨벤션이 충돌하면 임의로 정하지 않고 사용자에게 확인한다.
- **정본·보조(확정)**: 해당 기술 전용 도구가 정본, 범용 도구가 보조다. 같은 코드를 같은 이유로 잡으면 정본만 켜고 보조는 끈다. 잡는 범위가 다르면 둘 다 켜고 범위 차이를 사유에 적는다.
- **정본 판정 순서**: ① 전용성(TS 전용 > 대상 영역 전용(테스트=vitest, 지시문=eslint-comments) > 범용) ② 타입 인식 > 구문 ③ 유지 상태(deprecated는 정본 불가) ④ 수정 가능성(fix·suggestion) ⑤ 메시지 품질 ⑥ 비용(비싼 규칙은 push·CI). 좁은 영역의 확장 규칙이 같은 이유를 더 정확히 잡으면 그 영역에서는 그쪽이 정본이다(예: 테스트에서 `vitest/unbound-method`).
- **컴파일러 대 린터**: 확정된 tsconfig로 tsc가 오류를 내는 결함은 tsc가 정본이고 같은 린트 규칙은 끈다. 단 공식 문서가 린트 쪽을 권하면 컴파일러 옵션을 끈다(`no-unused-vars`).
- **서식**: Prettier가 유일한 정본이고 ESLint에서 서식 규칙을 켜지 않는다. `eslint-plugin-prettier`는 쓰지 않는다. 서식 판정은 `prettier --check`뿐이다.

## 2. 도구와 버전

| 도구                                              | 버전(조사일)                          | 용도·메모                                                                                                                                                                                                                                                                      |
| ------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Node                                              | `engines >=24.12.0`, 컨테이너 24.22.1 | 24.12부터 type stripping stable. 호스트 `node -v`가 24.12 이상이어야 한다(R9 기준선)                                                                                                                                                                                           |
| TypeScript                                        | **6.0.3 정확 고정**(2026-04-16)       | typescript-eslint 8.72.0 peer `<6.1.0`. TS 7은 프로그래밍 API가 없어 불가. 갱신 봇에서 `>=6.1`을 무시하고 파서 옵션 `onUnsupportedTypeScriptVersion: 'error'`로 범위 밖이면 린트 실패(실제 옵션 이름은 파서 문서의 `warnOnUnsupportedTypeScriptVersion` 등을 Phase 4에서 확인) |
| `@types/node`                                     | 24.19.2 정확 고정(Phase 1 설치)       | 런타임 메이저와 맞춤. 최신 26.x는 쓰지 않는다                                                                                                                                                                                                                                  |
| ESLint                                            | 10.13.0(2026-10-16)                   | flat config. 9.x는 EOL. 설정에는 `eslint/config`의 `defineConfig`를 쓴다(`tseslint.config()`는 deprecated)                                                                                                                                                                     |
| typescript-eslint                                 | 8.72.0(2026-10-19) 계열 정확 고정     | `strictTypeChecked`·`stylisticTypeChecked`, `projectService`. 두 프리셋은 semver 비안정이라 마이너에서도 규칙이 바뀔 수 있다                                                                                                                                                   |
| eslint-plugin-unicorn                             | 79.0.0 정확 고정                      | `recommended`에서 불필요한 규칙만 끈다(확정). 메이저 릴리스가 잦다(최근 12주 7개). 79.0.0 `recommended`의 활성 규칙은 338개(정적 집계 336)                                                                                                                                     |
| eslint-plugin-import-x                            | 4.17.1                                | `recommended` 프리셋 전체가 아니라 필요한 규칙만 개별 활성. `no-extraneous-dependencies`는 `includeTypes: true`와 테스트·설정 파일의 devDependencies 허용이 필요                                                                                                               |
| `@vitest/eslint-plugin`                           | 1.6.28 정확 고정                      | 테스트 파일 규칙                                                                                                                                                                                                                                                               |
| `@eslint/js`                                      | 10.0.1 정확 고정                      | `js.configs.recommended`를 쓰므로 직접 의존성으로 선언                                                                                                                                                                                                                         |
| jiti                                              | 2.7.0 정확 고정                       | `eslint.config.ts` 로딩용(ESLint는 jiti 2.2.0 이상 요구)                                                                                                                                                                                                                       |
| `@eslint-community/eslint-plugin-eslint-comments` | 4.8.1                                 | 억제 주석 통제                                                                                                                                                                                                                                                                 |
| `eslint-config-prettier`                          | 10.1.8(2025-07-18 마지막)             | 도입 여부는 **미결**(unicorn 서식 4종을 직접 끌 수도 있다)                                                                                                                                                                                                                     |
| lint-staged                                       | 17.6.0                                | Node `>=22.22.1` 요구. engines 상향과 같은 시점에 도입                                                                                                                                                                                                                         |
| secretlint                                        | 13.0.7(preset-recommend 동일)         | pre-commit. pnpm devDependency, 이력 스캔 불가. 설치 시점에 13.1.0은 `minimumReleaseAge`(1일) 미경과라 13.0.7을 설치                                                                                                                                                           |
| gitleaks                                          | v8.30.1 CLI                           | CI 전체 이력. MIT 무료. "기능 완료, 보안 패치만" 상태. 대체안 Betterleaks v1(v2는 RC라 제외)                                                                                                                                                                                   |
| knip                                              | 6.43.0                                | 설치 스크립트 없음                                                                                                                                                                                                                                                             |
| jscpd                                             | 5.4.2                                 | Rust 재작성, Windows 바이너리 있음, 설치 스크립트 없음. 마이너 간 동작 변경이 있어 정확 고정 + 갱신 쿨다운                                                                                                                                                                     |
| Prettier, husky, vitest                           | 현행 유지(vitest 4.x)                 | vitest 5.x 상향은 이번 범위 밖                                                                                                                                                                                                                                                 |
| Biome, oxlint, rslint                             | 채택하지 않음                         | 확정                                                                                                                                                                                                                                                                           |

pnpm 11 보안 기본값: `strictDepBuilds: true`(기본), `minimumReleaseAge` 기본 1440분이다. `minimumReleaseAge`를 명시 설정하면 strict 모드가 같이 켜지는 점도 주의한다. Phase 1 첫 설치 결과(2026-10-26):

- 설치 스크립트가 있는 전이 의존성은 `eslint-plugin-import-x` → `unrs-resolver` 하나였다. postinstall(napi-postinstall)은 바인딩이 없을 때만 다시 받는 레거시 npm용이라 `pnpm-workspace.yaml`에 `allowBuilds: { unrs-resolver: false }`로 거부했다. 플랫폼 바인딩은 optionalDependencies로 설치되고, 컨테이너에서는 import-x 규칙이 정상 동작했다. 호스트 Windows 로드 확인은 개발 완료 후 마지막 Windows 검증에서 한다.
- pnpm 11.2.2는 루트 `engines` 불일치를 경고만 하고 설치한다. 그래서 `engineStrict: true`로 Node 24.12 미만 설치를 막는다.
- 새 도구만 `pnpm add -E`로 정확 고정했다. 기존 의존성 13개의 정확 고정과 `savePrefix: ''`는 후속 후보다.

## 3. tsconfig (기본안)

| 옵션                                                                    | 값                                       | 비고                                                                                                                                                |
| ----------------------------------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `strict`                                                                | true                                     | 필수                                                                                                                                                |
| `noEmit`                                                                | true                                     | 실행은 Node 타입 제거, tsc는 검사만                                                                                                                 |
| `module` / `moduleResolution`                                           | `nodenext`                               | `node10`·`classic`은 TS 6.0에서 deprecated                                                                                                          |
| `target` / `lib`                                                        | `es2025` + `ESNext.Array`·`ESNext.Error` | Node 공식 권장 `esnext`에서의 의도적 이탈(8절). `ESNext.Collection`은 Node 24에 없는 `Map.prototype.getOrInsert`를 선언해 뺀다(Phase 1 사용자 결정) |
| `types`                                                                 | `["node"]`                               | TS 6 기본값이 `[]`. 테스트는 `vitest`를 명시 import하므로 `vitest/globals` 불필요                                                                   |
| `erasableSyntaxOnly`                                                    | true                                     | enum·runtime namespace·parameter property를 오류화(Node가 변환하지 못함)                                                                            |
| `verbatimModuleSyntax`                                                  | true                                     | Node 실행에 필수                                                                                                                                    |
| `rewriteRelativeImportExtensions` / `allowImportingTsExtensions`        | 둘 다 설정                               | `.ts` 지정자 import. 앞의 옵션을 켜면 뒤의 옵션 기본값이 true                                                                                       |
| `isolatedModules`                                                       | true                                     | Node의 변환 모델과 일치                                                                                                                             |
| `skipLibCheck`                                                          | true                                     | 의존성 갱신 시 불안정 방지                                                                                                                          |
| `noUncheckedIndexedAccess`                                              | true                                     | 측정 증분 +39(제품 9 / 테스트 30). 정규식 그룹 접근은 헬퍼 한 곳으로 모으면 좋다                                                                    |
| `exactOptionalPropertyTypes`                                            | true(단계적)                             | +2                                                                                                                                                  |
| `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noImplicitReturns` | true                                     | 증분 0. `no-fallthrough`와의 정본은 **미결**                                                                                                        |
| `noPropertyAccessFromIndexSignature`                                    | 보류                                     | Phase 1 실측 +70(scripts 61 · harness 9, 전부 TS4111, `process.env.X` 점 표기 등). `strict`에 포함되지 않음. 채택 여부 **미결**                     |
| `noUnusedLocals` / `noUnusedParameters`                                 | false                                    | `@typescript-eslint/no-unused-vars`가 정본                                                                                                          |
| `forceConsistentCasingInFileNames`                                      | true                                     | R-B2b의 import 경로 대소문자 정본(Windows 호스트 대응)                                                                                              |
| `allowJs` / `checkJs`                                                   | 전환 후 끔                               | 전환 전 측정용으로만 쓴다                                                                                                                           |
| `resolveJsonModule`                                                     | 불필요                                   | JSON은 `readFileSync + JSON.parse`로 읽는다                                                                                                         |

`@tsconfig/node24`는 `erasableSyntaxOnly`·`verbatimModuleSyntax`가 없어 `extends`하지 않고 값만 참고한다.

서드파티 타입: unified, remark-parse, remark-rehype, rehype-stringify, rehype-sanitize, hast-util-to-string, mdast-util-find-and-replace, unist-util-visit, uuid는 타입을 자체 번들한다. 코드에서 `@types/hast`·`@types/mdast`·`@types/unist`를 직접 import하면 직접 devDependency로 선언해야 한다(지금은 hoisted 덕에 우연히 풀린다).

## 4. 린트 구성 (기본안)

- 단일 기본 설정 모듈에서 파생: ① 타입 인식 전체(푸시·CI) ② `tseslint.configs.disableTypeChecked`를 적용한 비타입 파생(커밋). `eslint -c`로 지정하며 드리프트를 막는다.
- 파일 그룹별(제품 `.ts`, 테스트 `.ts`, 설정 파일) 규칙을 `files`로 나눈다. 설정 파일은 가능한 한 `.ts`로 둔다(`eslint.config.ts`·`eslint.untyped.config.ts`는 Phase 1에서 도입, `vitest*.config.ts`·`knip.config.ts`는 이후). `.mjs`·`.js`가 남으면 코어 규칙이 그대로 적용되는 그룹으로 따로 둔다. 완화는 `__tests__/*.test.ts`에만 두고 `test-utils`는 완화하지 않는다.
- 프리셋이 자동으로 끄는 코어 규칙(`no-unused-vars`, `no-array-constructor`, `no-implied-eval`, `no-unused-expressions`, `no-useless-constructor`, `no-throw-literal`, `prefer-promise-reject-errors`, `require-await`, `no-return-await`, `dot-notation`, `no-empty-function`)은 `files: ['**/*.ts']` 범위에서만 적용된다. `.mjs`·`.js`에는 코어 규칙이 남는다. 프리셋에 없는 확장 규칙(`no-shadow`, `consistent-return`, `default-param-last`, `no-use-before-define`, `no-magic-numbers` 등)을 켜려면 코어를 직접 꺼야 한다.
- `no-undef`는 TS 프로젝트에서 쓰지 않는다(공식 권고).
- unicorn은 `recommended`를 쓰고 불필요한 규칙을 끄며, 끈 규칙은 판정표에 사유와 함께 기록한다. 서식 규칙(`empty-brace-spaces`, `number-literal-case`, `no-nested-ternary`, `template-indent`)은 Prettier가 정본이다. `recommended`가 기존 관행과 부딪힐 수 있는 규칙은 `single-line-block-comment-style`(한 줄 `/** … */`), `name-replacements`(`env`·`tmp`·`utils` 등, 계약 고정 이름 `test-utils`와 충돌), `no-null`(API payload의 `null` 129곳)이며, 최종 끌 목록은 Phase 1 기준선 위반 수를 보고 Phase 4에서 확정한다. Phase 1 기준선(`.mjs` 상태, 타입 인식 전체): `name-replacements` 1,152 · `single-line-block-comment-style` 377 · `no-null` 216 · 서식 4종 합계 28(`number-literal-case` 27 · `no-nested-ternary` 1) · `expiring-todo-comments` 0 · `no-abusive-eslint-disable` 0 · `filename-case` 162.
- 코어 `no-duplicate-imports`는 끄고 import-x `no-duplicates`를 쓴다(타입 import 구분). import-x의 `named`·`namespace`·`default`·`export`는 tsc가 대신하므로 끈다.
- `no-restricted-paths` zones와 이름 규칙 설정은 [naming-rules.md](naming-rules.md).
- 설정 파일 형식: `eslint.config.ts` + jiti 2.7.0(Phase 1 사용자 결정). 비타입 파생은 `eslint.untyped.config.ts`가 기본 설정의 named export `typed`를 import해 `disableTypeChecked`와 다른 플러그인의 타입 인식 활성 규칙(`unicorn/no-non-function-verb-prefix` 하나) off를 덧붙인다. Node 네이티브 TS 설정 로딩은 unstable 플래그라 쓰지 않는다.
- 에이전트 쪽 제약: 전역 ECC `config-protection` 훅이 `eslint.config.ts`(와 `.prettierrc*` 등)의 수정을 막는다(처음 생성만 허용). `eslint.untyped.config.ts`·`tsconfig.json`은 대상이 아니다. Phase 4에서 규칙 판정을 이 파일에 쓸 때의 처리 방식은 **미결**(사용자 판단).

### 규칙 판정표와 가드 (R4 산출물)

- 규칙 단위 행을 JSON으로 둔다: `{ rule, role: canonical|auxiliary|independent, action: on|off|on-with-options, pairedWith[], scopeDelta, reason, evidence, decidedFor: "<plugin>@<version>" }`. 쌍에는 `scopeDelta`가 필수이고 사유가 비면 실패한다. 처리 값은 `보조 끔`, `둘 다 켬(범위 다름)`, `둘 다 켬(이중 보고 인지)`, `정책 선택`이다.
- 판정표는 `harness/<분야>/`의 보호 경로에 둔다(분야 이름 **미결**). 판정표와 lock은 `pnpm lint:matrix:update` 같은 명령으로만 갱신하고 사람 검토 후 커밋한다.
- 가드 테스트(vitest 한 파일, 시간 의존 없음). `.guard` 종류로 두어 `pnpm run test`의 자동 수집 집합에 들어가므로 푸시·CI에서 실행된다(현재 `vitest.config.js`의 `documentGuardTests`가 `harness/wiki-documents/__tests__/`의 가드를 같은 방식으로 수집한다). 새 분야 폴더도 이 수집 glob에 추가한다. 가드 자체의 회귀 시험(가짜 설정 주입)만 수동 `test:harness`에 둔다:

| ID  | 검사                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | 파일 그룹별 활성 규칙 집합이 판정표의 on 합집합과 일치(표에 없는 활성 규칙은 실패)                                                                            |
| G2  | `action: off` 행의 규칙이 어느 그룹에서든 severity > 0이면 실패                                                                                               |
| G3  | 쌍의 정본은 켜져 있어야 하고 보조가 off인 경우에만 통과. "둘 다 켬"은 `scopeDelta`가 비어 있으면 실패                                                         |
| G4  | 활성 규칙 중 `meta.deprecated`/`replacedBy`가 있으면 실패. `extendsBaseRule` 규칙이 활성이면 대응 코어 규칙은 off                                             |
| G5  | 규칙 우주 잠금: 사용 플러그인의 `{플러그인, 규칙, 버전, meta 해시}` 목록을 lock 파일로 커밋하고 업그레이드 후 달라지면 실패(신규 규칙은 판정을 추가해야 통과) |
| G6  | 프리셋 드리프트: 활성 규칙의 유효 옵션 해시를 잠가 strict 프리셋의 마이너 변경을 잡음                                                                         |
| G7  | `pairedWith` 대상이 실제 규칙 우주에 존재하는지 확인                                                                                                          |

- 판정 후보를 찾는 방법: 대표 파일에 `eslint --print-config`(또는 `calculateConfigForFile`)를 적용해 규칙·severity·옵션을 덤프하고 규칙 메타(`extendsBaseRule`, `deprecated`, `replacedBy`)를 읽는다. 이름·설명 유사도는 후보 생성기일 뿐 판정기가 아니다(조사에서 후보 54개 중 진짜 중복은 약 절반, 사람이 찾은 15쌍 중 기계는 약 7쌍). 권장 동적 신호는 후보 규칙을 전부 켜고 각 플러그인의 invalid 테스트 코퍼스와 이 저장소 코드를 린트해 같은 위치에 둘 이상이 보고한 쌍을 모으는 co-fire 실측이다(조사에서는 실행하지 않았다).
- 대표 쌍 38개의 정적 판독 결과는 [research.md](research.md) 4절에 있다. 주요 정책: typescript-eslint가 정본인 쌍(`prefer-string-starts-ends-with`, `no-this-alias`, `no-extraneous-class` 등)은 unicorn 보조를 끄고, 범위가 다른 쌍(`prefer-includes`, `prefer-find`, `no-require-imports`)은 둘 다 켜며, `prefer-nullish-coalescing`과 unicorn `prefer-logical-operator-over-ternary`는 서로 반대 방향이라 보조를 끈다. `verbatimModuleSyntax`와 `consistent-type-imports`는 둘 다 켠다(확정). 이 판독은 실행 검증 전이므로 확정 전에 co-fire 실측을 권한다.
- 업그레이드 절차: 갱신 PR(린트 도구 묶음 1건, 자동 병합 금지) → CI에서 G5/G6 실패 → 신규·변경 규칙 리포트 → 판정표 행 추가 → lock 갱신 → 신규 위반 점검 → 병합.

## 5. 게이트 배치

| 게이트                 | 내용                                                                                                                                          | 비고                                                                                                                                      |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **pre-commit**(가볍게) | lint-staged: Prettier, 비타입 ESLint(스테이징 파일), secretlint. 이어서 `check-doc-ids`, 원장 검사(glob과 무관하게 항상)                      | 타입 인식 규칙은 제외(확정). 측정 후 커밋이 느리면 해당 규칙을 푸시로 이동. 훅은 `pnpm run`·`pnpm exec` 로 부른다(Phase 5, sas-devc 형식) |
| **pre-push**(무겁게)   | `pnpm run test`, `tsc --noEmit`, 타입 인식 ESLint(`--max-warnings 0`, 캐시 없음), knip, jscpd                                                 | `test:harness`는 푸시·CI에서 제외(H3 유지). tsc 증분은 쓰지 않는다(Phase 5)                                                               |
| **CI**                 | pre-push 전부 + 원장 항목 존재·근거 일치 검사(시간 검사 없음) + coverage(하한 86/76/92/89) + build + prod 산출물 쌍 검증 + 전체 이력 gitleaks | Windows 잡 없음(확정). `node-version: 24`. tsc 증분·ESLint 캐시 보관 안 함                                                                |

- 훅 순서는 개명 → 타입 → 훅·게이트 도입이다. 개명 커밋에서 내용이 JS인 `.ts`가 스테이징되면 타입 인식 린트·tsc가 대량 실패한다.
- lint-staged 병렬 규칙: 기본은 glob 간 병렬, 한 glob의 배열은 순차다. 겹치는 glob에서 파일을 수정하는 task(`prettier --write`)를 두면 경합하므로 부정 패턴(`!(*.ts)`)을 쓴다. 부분 스테이징은 `git stash` 백업을 쓰며 중단 시 "lint-staged automatic backup" 스태시에서 복구한다. `tsc`는 파일 인자가 붙으면 tsconfig를 무시하므로 함수형 task로 써야 하며 이 설계에서는 pre-push에 둔다.
- 호스트(Windows)·WSL·컨테이너는 `node_modules`가 별도 볼륨이므로 각 환경에서 `pnpm install`이 선행돼야 한다(안 하면 127). `.gitattributes`가 `* text=auto eol=lf`이므로 훅 CRLF 위험은 없다(유지해야 한다). `.husky`는 sh 스크립트다. husky 9.1.7은 2024-11-18 이후 릴리스가 없지만(정체) 위험은 낮다.
- CI 순서(제안): `secrets`(병렬 별도 잡) / `verify`: install → format:check → eslint(타입 인식) → 원장 검사(존재·일치) → tsc → knip → jscpd(`--baseline-from-ref`) → test:coverage → build → prod 산출물 쌍 검증 → 업로드. 현재 CI의 `node --input-type=module` 인라인 검증 스크립트는 `scripts/`의 파일로 옮기는 것을 권장한다(knip이 인라인 import를 추적하지 못한다고 가정, 옮기면 단위 테스트도 가능해진다).
- 외부 action은 현행처럼 `uses: owner/repo@<40자 SHA> # vX.Y.Z`로 고정한다. 새 action을 도입하지 않는 설계(gitleaks 직접 설치 + sha256)가 가장 단순하다. `dependabot.yml`은 아직 없다(후속).
- 의존성 취약점은 Dependabot 보안 알림 활성화 + CI 주 1회 `pnpm audit --prod` 정도로 충분하다고 본다(런타임 의존성 8개). 기본안이며 필수는 아니다.
- Node 하한 보증이 필요하면 24.12.0 잡을 하나 더 두는 것도 가능하다(단일 잡 원칙을 지키려면 생략). `node-version-file: package.json`은 `engines`가 범위면 그 범위의 최신(25·26)으로 해석될 수 있어 쓰지 않는다.

### knip·jscpd

- knip: `entry: ["scripts/{summary,feeds,wiki,check-doc-ids}.ts"]`(전환 후 파일명 기준), `project: ["scripts/**/*.ts","harness/**/*.ts","*.config.ts"]`. harness 검사기의 entry 글롭은 harness 구조를 보고 정한다(**미결**). 처음에는 `rules`를 `warn`으로 두어 위반 수를 측정하고, 첫 정리 후 `files`·`dependencies`·`unlisted`를 `error`로 승격하며 `exports`·`types`·`duplicates`는 측정 후 승격한다. `unlisted`는 호이스팅과 무관하게 선언 여부로 판정하므로 이 저장소에서 유효하다. `ignore*`·JSDoc 태그(`@public` 등)는 억제 수단이라 원장 대상이다.
- jscpd 초안: `path: ["scripts","harness"]`, `format: ["typescript"]`, `ignore: ["**/node_modules/**","**/__fixtures__/**"]`, `minLines: 8`, `minTokens: 80`, `gitignore: true`, `failOnEmpty: true`. 비율 `threshold`는 기존 중복도 실패시키므로 쓰지 않고 baseline 방식을 쓴다: 푸시는 `.jscpd-baseline.json` 커밋 + `--baseline … --fail-on-new-clones`(갱신은 `--update-baseline`), CI는 `--baseline-from-ref origin/main --fail-on-new-clones 0`(`fetch-depth: 0` 필요, 현행 CI에 이미 설정). 테스트 제외(`ignore`에 `**/*.test.ts`)도 억제 수단이므로 원장 대상이다. wiki 문서(`wiki/**`)는 스캔에서 뺀다.

## 6. 시크릿 검사

| 단계         | 도구                                                                                                                                                                                    | 이유·한계                                                                                                                                                      |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pre-commit   | secretlint 13.0.7(`"*": "secretlint --no-glob"`)                                                                                                                                        | 호스트 Windows에 설치할 것이 없고 재현성이 높다. 엔트로피·서버 검증이 없고 이력 스캔 불가. 발행 당일 버전(13.1.0)은 `minimumReleaseAge` 때문에 선택되지 않는다 |
| CI 전체 이력 | gitleaks CLI v8.30.1을 `curl`로 받아 sha256 검증 후 `gitleaks git --redact --no-banner --exit-code 1 .`(별도 `secrets` 잡)                                                              | `gitleaks-action` v2는 독점 라이선스이고 조직 계정 저장소는 `GITLEAKS_LICENSE` 키가 필요하므로 CLI를 직접 쓴다. CLI는 MIT 무료                                 |
| 대체안       | Betterleaks v1(설정 호환)                                                                                                                                                               | gitleaks가 문제를 일으킬 때. v2는 RC라 쓰지 않는다                                                                                                             |
| 실패 시      | pre-commit에서도 `gitleaks git --staged --redact`를 쓰고 호스트에 `winget install Gitleaks.Gitleaks`와 devcontainer 설치를 문서화. 훅에서 `command -v gitleaks`로 확인해 안내 문구 출력 | PATH에 없으면 127로 fail-closed                                                                                                                                |

한계: pre-commit(secretlint)과 CI(gitleaks)의 룰 집합이 달라 엔트로피 기반 일반 키는 CI에서만 잡힐 수 있고, 그때는 이미 커밋된 뒤라 폐기·회전이 필요하다(미실측). wiki front matter의 UUIDv7 `id:`가 오탐을 낼지는 한 번 실행해 봐야 안다. CI의 linux_x64 sha256은 단일 출처로만 확인했으므로 구현 시 다시 계산해 고정한다.

## 7. 측정 계획과 Phase 1 실측

Phase 1 실측 요약(2026-10-26, 컨테이너, 캐시 없이 3회 중앙값, 상세는 Phase 1 plan의 「Baseline Measurements」):

- tsc(`allowJs`·`checkJs`, `.mjs` 상태): 오류 3,097(scripts 2,411 · harness 684 · 루트 설정 2), Check 2.72초 · Total 5.31초 · 메모리 295MB. 추정 3초에서 10초 범위 안.
- ESLint: 타입 인식 1·3·10·전체(204파일) 12.9/10.7/13.3/45.8초, 비타입 2.6/2.9/5.4/19.5초. 타입 인식 전체는 추정 10초에서 40초를 넘는다. 커밋 훅 3초 가설은 비타입 3파일까지만 충족한다. 규칙 단독 측정에서 고정 비용(파싱·타입 프로그램)이 8.8초, 상위 규칙(import-x/namespace·unicorn/consistent-boolean-name·no-floating-promises)이 하나당 2.9초에서 3.6초를 더한다.
- 위반 10,402(규칙 106개). `no-unsafe-*` 6,515는 `.mjs`라 과대 측정이다. 기존 억제 주석 1건.
- knip 5.8초(추정 3초에서 15초 범위 안): 범위 밖 폴더 파일 19, 미사용 파일 3(설정 진입점 1 · 소비처 0 도우미 1 · 하위 프로세스 경로 오탐 1), 미사용 devDependencies 4(전부 배선 전), 미사용 export 70.
- jscpd 1.3초: 36 clones · 1,869줄(5.18%). 98.9%가 테스트·도우미이고 harness↔scripts 복사가 1,493줄이다.
- harness 이름 위반 0, `.mjs` 문자열을 담은 harness 파일 44, kebab이 아닌 모듈 0.
- 호스트 Windows 측정(1번·5번의 호스트 부분)은 사용자 결정으로 개발 완료 후 마지막에 한다. 4번 커버리지 기준선 저장은 개명 직전 커밋이 기준이라 Phase 2 시작 시점에, 5번의 jscpd baseline 파일과 6번 시크릿 이력 스캔은 게이트와 함께 Phase 5로 넘겼다.

원래 측정 계획:

1. 기준선: `tsc --noEmit --extendedDiagnostics`(Check time·I/O·Memory)를 호스트 Windows와 컨테이너 각각에서.
2. 콜드 typed lint: `eslint <스테이징 1·3·10개 파일>`을 캐시 없이 각 3회, 중앙값. 규칙별로는 `TIMING=1 eslint …` 상위 10개 규칙(TS 내부 캐시 때문에 첫 타입 인식 규칙이 항상 가장 느리게 보이므로 규칙을 하나씩 따로 돌려 비교).
3. 비타입 설정: `disableTypeChecked` 파생 설정으로 같은 파일 3회. 결정 기준 예: 커밋용 설정 중앙값 3초 이하여야 커밋 훅에 포함한다(가설).
4. 커버리지 대조: 전환 직전 커밋의 `json-summary`를 기준으로 저장 → 개명 커밋 직후 파일별 4개 수치가 정확히 동일해야 한다(다르면 개명 중 내용이 바뀐 것) → 타입 커밋 후 파일별 차이(줄어드는 파일은 런타임 코드 추가로 설명할 수 있어야 한다). 하한 86/76/92/89는 낮추지 않는다. `coverage.include`는 `scripts/**/*.ts`로 바꾸고 `exclude`에 `**/*.d.ts`를 추가한다.
5. knip: 도입 시 `warn`으로 위반 수, `.ts` 지정자 해석, CI 인라인 import 오탐을 실측한다. jscpd: baseline 생성, 호스트 Windows 첫 실행(Defender 영향).
6. secretlint/gitleaks: 이 저장소 전체 이력 1회 실행으로 오탐(UUIDv7 front matter 등)과 소요 시간 측정(커밋 약 238개, `.git` 약 209MB).
7. `checkJs` 위반 규모 측정을 harness에도 적용(보호 해제 후). 현재까지 scripts 154개 `.mjs`에서 측정: strict 해제 394건 → strict 658건 → implicit any까지 2,368건.
8. 추정치(실측 전): tsc 3초에서 10초, knip 3초에서 15초, jscpd 수 초 이내, 타입 인식 ESLint 전체 10초에서 40초, gitleaks 수 초에서 수십 초. 푸시의 test 외 추가분은 약 30초에서 90초대 가설이다.

## 8. 표준·관행에서의 이탈 목록

| 항목                             | 표준                    | 이 프로젝트                                                 | 사유                                                                                                |
| -------------------------------- | ----------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `target` / `lib`                 | Node 공식 권장 `esnext` | `es2025` + `ESNext.Array`·`ESNext.Error` 명시               | `esnext`는 Node 24에 없는 API(`Temporal`, `Map.prototype.getOrInsert` 등)를 타입으로 허용한다(실측) |
| engines 강제                     | `engines` 선언만        | `engineStrict: true`                                        | pnpm 11.2.2는 루트 `engines` 불일치를 경고만 하고 설치한다(실측). 24.12 미만 설치를 막는다          |
| 정본·보조 원칙                   | 같은 이유면 보조 끔     | `verbatimModuleSyntax` + `consistent-type-imports` 둘 다 켬 | ESLint는 `--fix`가 되고 tsc는 실패만 시킨다(autofix 가치)                                           |
| 미사용 변수                      | tsc `noUnused*`         | tsc 옵션 끄고 `@typescript-eslint/no-unused-vars` 정본      | typescript-eslint 공식 문서가 린트 쪽을 권고                                                        |
| unicorn                          | 기본 프리셋             | `recommended`에서 일부 끔                                   | 서식(Prettier 정본)과 기존 관행(한 줄 블록 주석, `null`, `test-utils` 이름)과의 충돌                |
| 커밋 훅 린트                     | 전체 규칙               | 비타입 파생만                                               | 타입 인식 린트는 프로젝트 전체 분석이 필요해 시간이 빌드에 비례(typescript-eslint 공식)             |
| `unicorn/expiring-todo-comments` | `recommended`가 켬      | 끔                                                          | 시간 의존이라 ESLint 캐시 문제. 만료는 원장이 ESLint 밖에서 처리                                    |
