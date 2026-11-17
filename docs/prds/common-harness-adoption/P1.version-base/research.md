# Phase 1 버전 기반 — 리서치

조사일 2026-11-17. 기준 커밋 `dbf331e`(브랜치 `feat/common-harness-adoption`), sas-devc 서브모듈 `c0a6e91`, pnpm 12.16.1, Node 24.22.1.

표기 규칙:

- **[사실]**: 공식 문서·유지보수 저장소·npm 레지스트리·실측으로 확인한 내용
- **[추론]**: 사실에서 끌어낸 판단. 근거를 함께 적는다.
- **[실측]**: `/tmp/sas-wiki-p1/` 아래 Linux 클론에서 직접 실행한 결과. `/workspace`의 `node_modules`·락파일·매니페스트는 바꾸지 않았다.
  - 클론마다 store를 따로 두었다(`--store-dir /tmp/sas-wiki-p1/store`). 전역 설정의 store가 `/workspace/node_modules/.pnpm-store`이기 때문이다.

## 1. 요약 — 결정 권고

| #   | 권고                                                                                                                                                                     | 근거 종류 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| R1  | 목표 버전은 **sas-devc 락파일이 실제로 해석한 값**과 같게 한다. vitest·coverage-v8 5.0.5, prettier 3.9.6, secretlint·preset-recommend 13.1.0, typescript-eslint 8.72.1   | 사실+추론 |
| R2  | Vitest는 **5.0.5 정확 고정**을 유지한다(5.1.0으로 올리지 않는다). 실측에서 테스트·coverage·harness가 모두 통과했다. 5.1.0의 캐시 결함 수정은 남은 위험으로 기록한다      | 실측+사실 |
| R3  | 남은 `^` 13건(devDependencies 5, dependencies 8)을 모두 **현재 락 해석값으로 정확 고정**한다. 실측상 락 변화는 `specifier` 13줄뿐이다                                    | 실측+관행 |
| R4  | `strictPeerDependencies: true`를 **채택**한다. 현재 그래프와 목표 그래프 모두 peer 문제가 0건이라 지금 드는 비용이 없다                                                  | 실측      |
| R5  | `pnpm add` 기본 표기는 **`saveExact: true`**를 권장한다. `savePrefix: ''`와 실측 결과가 같다. 위치는 `pnpm-workspace.yaml`이다. 표기 강제 수단이 아니라 기본값일 뿐이다  | 실측+문서 |
| R6  | `minimumReleaseAge`는 기본값(1440분, non-strict)을 유지한다. 목표 버전이 모두 성숙 기간을 넘어 예외가 필요 없다. 예외를 넣을 때는 정확 버전·사유·제거 조건을 함께 적는다 | 실측      |
| R7  | `engineStrict: true`와 `engines.node >=24.15.0`을 유지한다. 목표 락의 모든 패키지가 Node 24.15.0·24.22.1을 허용한다                                                      | 실측      |
| R8  | 커밋 순서는 **게이트 먼저**로 한다. 표기 고정과 pnpm 설정 → 공용 도구 정렬 → Vitest 5. 기준선은 커밋하지 않고 plan에 기록한다                                            | 실측+추론 |
| R9  | prettier 3.9.6에서는 **재포맷이 0건**이다(3.9.10·3.10.1도 0건). 포맷 전용 커밋은 현재 HEAD 기준으로 필요 없다                                                            | 실측      |
| R10 | CI·훅은 **수정할 곳이 없다**. 다만 `/workspace`에서 커밋마다 `pnpm install`을 직접 실행해 `node_modules`를 맞춘다                                                        | 실측+코드 |

## 2. Vitest 5 호환과 5.0.5 고정 근거

### 2.1 패키지 선언

| 패키지                       | engines.node                          | peer                                                                                                                        | 판정                                                                                           |
| ---------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| vitest 5.0.5                 | `^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0` | vite `^6.4.0 \|\| ^7.0.0 \|\| ^8.0.0`(필수), `@vitest/coverage-v8` `5.0.5`(optional), `@types/node` `^22.0.0 \|\| >=24.0.0` | [사실] Node 24 허용. vite 8.1.4는 범위 안이다                                                  |
| @vitest/coverage-v8 5.0.5    | 선언 없음                             | `vitest: 5.0.5`(정확 일치)                                                                                                  | [사실] 두 패키지는 반드시 같은 버전이어야 한다. 한 커밋에서 함께 올린다                        |
| @vitest/eslint-plugin 1.6.28 | `>=22`                                | `vitest: *`(optional), `eslint >=8.57.0`, `typescript >=6.0.0`(optional)                                                    | [사실] 유지보수 저장소가 같은 태그의 개발 의존성으로 `vitest ^5.0.5`를 쓴다. 1.6.28이 최신이다 |

- 근거(레지스트리): `pnpm view vitest@5.0.5 engines peerDependencies`, `pnpm view @vitest/coverage-v8@5.0.5 peerDependencies`
- 근거(저장소): https://github.com/vitest-dev/vitest/blob/v5.0.5/packages/vitest/package.json, https://github.com/vitest-dev/vitest/blob/v5.0.5/packages/coverage-v8/package.json, https://raw.githubusercontent.com/vitest-dev/eslint-plugin-vitest/v1.6.28/package.json, https://github.com/vitest-dev/eslint-plugin-vitest/releases
- [실측] 목표 상태에서 vite는 **8.1.4가 그대로 유지**된다. sas-devc 락은 8.3.5다. 둘 다 peer 범위 안이다.
  - vite를 직접 선언할 필요는 없다(`autoInstallPeers: true`).
  - `pnpm peers check`: 현재(v4) 상태와 목표(v5) 상태 모두 `No peer dependency issues found`.

### 2.2 릴리스 이력과 5.0.5 고정 판정

[사실] npm 레지스트리 게시 시각은 다음과 같다(`pnpm view <pkg> time`).

| 버전                     | 게시 시각(UTC)   |
| ------------------------ | ---------------- |
| vitest·coverage-v8 5.0.5 | 2026-10-15 14:29 |
| 4.1.12(4.x 마지막)       | 2026-10-15 14:51 |
| 5.1.0                    | 2026-11-02 16:12 |

5.0.6 이상의 5.0.x 패치는 없다.

[사실] 5.1.0에 들어간 수정 중 관련 있는 것(Codex 솔 조사, https://github.com/vitest-dev/vitest/releases/tag/v5.1.0):

- **fsModuleCache 키에 optimizer `cacheDir`·`browserHash` 반영**: 오래된 캐시 때문에 mock이 적용되지 않고 의존성이 중복 로딩되던 문제다. 5.0.5에서 재현된다고 명시됐다. https://github.com/vitest-dev/vitest/pull/11775
- **동시 캐시 삭제 경쟁**(`ENOTEMPTY`): 같은 작업 공간에서 Vitest 프로세스 여러 개가 시작될 때 생긴다. https://github.com/vitest-dev/vitest/pull/11697
- 쓰기 불가 캐시 디렉터리에서도 실행된다. https://github.com/vitest-dev/vitest/pull/11781
- typed `import.meta.glob`을 캐시에서 제외한다. https://github.com/vitest-dev/vitest/pull/11666
- V8 coverage:
  - `autoAttachSubprocess` 임시 데이터를 `.tmp`에 저장한다. 이 옵션은 기본 꺼짐이고 이 저장소는 쓰지 않는다. https://github.com/vitest-dev/vitest/pull/11632
  - Vite CJS helper를 계측에서 제외한다.
- forks pool을 직접 대상으로 한 수정은 확인되지 않았다.

**판정: 5.0.5 고정 적합(조건부).**

- [실측] 5.0.5에서 다음이 모두 통과했다: typecheck·lint·format:check, `test:coverage` 111파일 1,449건, `test:harness` 36파일 307건.
- [사실] sas-devc와 설치된 common-ts의 devDependencies가 모두 `vitest`·`@vitest/coverage-v8` `5.0.5` 정확 고정이다(`/workspace/sas-devc/package.json`, `harness/common-ts/package.json`). 공용 하네스가 검증된 조합과 같게 두는 것이 공용 규칙 우선 원칙에 맞다.
- [추론] 남은 위험은 `ENOTEMPTY` 경쟁이다.
  - harness 테스트 일부는 Vitest 안에서 `vitest list`를 자식 프로세스로 띄운다(수집 계약 테스트). 같은 작업 공간에서 Vitest가 동시에 돈다는 뜻이다.
  - 실측 1회는 통과했지만 간헐 실패가 생기면 이것이 1순위 원인 후보다.
  - 그때는 sas-devc와 함께 5.1.0으로 올리는 것을 후속 과제로 다룬다. 이 저장소만 단독으로 올리지 않는다.

[사실] coverage 계측기 `ast-v8-to-istanbul`(coverage-v8 5.0.5의 범위 `^1.0.7`)의 해석 버전은 저장소마다 다르다.

- 이 저장소에 새로 설치하면 **1.0.8**(2026-11-08)이 잡힌다.
  - 1.0.8은 static class method가 항상 covered로 집계되던 문제를 고쳤다.
  - 근거: https://github.com/AriPerkkio/ast-v8-to-istanbul/releases
- sas-devc 락은 **1.0.7**이다.
- 아래 5장의 v5 수치는 1.0.8 기준이다.

### 2.3 Vitest 5 마이그레이션 항목

선행 리서치에서 공식 마이그레이션 문서로 대조한 항목을 실측으로 확인했다. 이번에 추가된 판정은 다음과 같다.

| 변경                                                         | 실측 결과                                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| coverage include/exclude가 루트 상대 glob으로 바뀜(PR #9818) | 대상 파일 31개가 v4·v5에서 **동일**하다(5장)                                                     |
| 계측기 교체(ast-v8-to-istanbul·Istanbul fork)                | 4지표 차이 최대 0.11%p. 하한 86/76/92/89를 크게 넘는다                                           |
| fsModuleCache 기본 활성                                      | 첫 실행 통과. 전체 실행 시간 v4 52.8s → v5 38.8s(v4 측정 중 다른 설치가 함께 돌아 비교는 참고용) |
| vi.mock 블록 호출 오류, 미await `.resolves` 실패             | 테스트 1,449건 전부 통과. 해당 위반 없음                                                         |
| 실행 경고                                                    | v5 로그에 deprecation·warn 출력 없음                                                             |

마이그레이션 근거: https://github.com/vitest-dev/vitest/blob/v5.0.5/docs/guide/migration/index.md

## 3. 공용 도구 대조표

현재 값은 `/workspace/package.json` 선언 → `/workspace/pnpm-lock.yaml` 해석 순이다. sas-devc 값은 `/workspace/sas-devc/package.json` 선언 → `/workspace/sas-devc/pnpm-lock.yaml` 해석 순이다. [사실] sas-devc 락은 모든 공용 패키지를 **선언 하한 그대로** 해석하고 있다.

### 3.1 양쪽에 있는 패키지

| 패키지                                          | 이 저장소(선언 → 락)     | sas-devc(선언 → 락)  | 목표(정확 고정) | 조치                           |
| ----------------------------------------------- | ------------------------ | -------------------- | --------------- | ------------------------------ |
| vitest                                          | `^4.1.8` → 4.1.10        | `5.0.5` → 5.0.5      | **5.0.5**       | C3                             |
| @vitest/coverage-v8                             | `^4.1.8` → 4.1.10        | `5.0.5` → 5.0.5      | **5.0.5**       | C3(vitest와 같은 커밋)         |
| prettier                                        | `^3.8.3` → 3.9.5         | `^3.9.6` → 3.9.6     | **3.9.6**       | C2                             |
| secretlint                                      | `13.0.7`                 | `^13.1.0` → 13.1.0   | **13.1.0**      | C2                             |
| @secretlint/secretlint-rule-preset-recommend    | `13.0.7`                 | `^13.1.0` → 13.1.0   | **13.1.0**      | C2                             |
| typescript-eslint                               | `8.72.0`                 | `^8.72.1` → 8.72.1   | **8.72.1**      | C2                             |
| husky                                           | `^9.1.7` → 9.1.7         | `^9.1.7` → 9.1.7     | 9.1.7           | C1(표기만)                     |
| eslint-plugin-regexp                            | `3.3.3`                  | `^3.3.2` → 3.3.2     | 3.3.3 유지      | 하한 이상                      |
| lint-staged                                     | `17.6.0`                 | `^17.5.1` → 17.5.1   | 17.6.0 유지     | 하한 이상                      |
| @eslint-community/eslint-plugin-eslint-comments | `4.8.1`                  | `^4.8.1` → 4.8.1     | 유지            | 같음                           |
| @eslint/js                                      | `10.0.1`                 | `^10.0.1` → 10.0.1   | 유지            | 같음                           |
| @types/node                                     | `24.19.2`                | `^24.19.2` → 24.19.2 | 유지            | 같음                           |
| @vitest/eslint-plugin                           | `1.6.28`                 | `^1.6.28` → 1.6.28   | 유지            | 같음                           |
| eslint                                          | `10.13.0`                | `^10.13.0` → 10.13.0 | 유지            | 같음                           |
| eslint-config-prettier                          | `10.1.8`                 | `^10.1.8` → 10.1.8   | 유지            | 같음                           |
| eslint-import-resolver-typescript               | `4.4.5`                  | `^4.4.5` → 4.4.5     | 유지            | 같음                           |
| eslint-plugin-import-x                          | `4.17.1`                 | `^4.17.1` → 4.17.1   | 유지            | 같음                           |
| eslint-plugin-sonarjs                           | `4.2.2`                  | `^4.2.2` → 4.2.2     | 유지            | 같음                           |
| eslint-plugin-unicorn                           | `79.0.0`                 | `^79.0.0` → 79.0.0   | 유지            | 같음                           |
| jscpd                                           | `5.4.2`                  | `^5.4.2` → 5.4.2     | 유지            | 같음                           |
| knip                                            | `6.43.0`                 | `^6.43.0` → 6.43.0   | 유지            | 같음                           |
| typescript                                      | `6.0.3`                  | `~6.0.3` → 6.0.3     | 유지            | 같음                           |
| @sas/eslint-plugin-common-ts                    | `file:harness/common-ts` | `workspace:*`        | 유지            | 프로토콜이라 표기 규칙 대상 밖 |

### 3.2 이 저장소에만 있는 패키지(정확 고정 대상)

| 구분            | 패키지                                                                                                                                      | 현재 → 목표                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| devDependencies | @types/hast 3.0.5, @types/mdast 4.0.4, jiti 2.7.0                                                                                           | 이미 정확 고정                                                 |
| devDependencies | uuid                                                                                                                                        | `^14.0.2` → `14.0.2`                                           |
| dependencies    | hast-util-to-string, mdast-util-find-and-replace, rehype-sanitize, rehype-stringify, remark-parse, remark-rehype, unified, unist-util-visit | `^` → 락값 3.0.1/3.0.2/6.0.0/10.0.1/11.0.0/11.1.2/11.0.5/5.1.0 |

### 3.3 sas-devc에만 있는 패키지 — Phase 1 범위 밖(설치하지 않음)

`@stryker-mutator/core`·`vitest-runner` 10.1.1, `eslint-plugin-eslint-plugin`, `eslint-plugin-jsonc`, `eslint-plugin-n`, `eslint-plugin-promise`, `prettier-plugin-packagejson`, `stylelint`, `stylelint-config-recommended`.

### 3.4 변경 이력상 주의점

**secretlint 13.1.0** (2026-10-26, https://github.com/secretlint/secretlint/releases/tag/v13.1.0)

- [사실] preset의 규칙 배열은 13.0.7·13.1.0 모두 같은 28개다. 규칙 추가는 없다.
  - 근거: https://raw.githubusercontent.com/secretlint/secretlint/v13.1.0/packages/@secretlint/secretlint-rule-preset-recommend/src/index.ts
- 대신 검출·`allows`·`secretlint-enable` 처리 수정으로 결과가 바뀔 수 있다. 게이트 연결은 Phase 2이므로 이 phase에는 영향이 없다.
- [실측] 설치할 때 `WARN deprecated @secretlint/secretlint-rule-preset-recommend@13.1.0`이 나온다.
  - 레지스트리 deprecation 문구: "Built into secretlint v14 and later. Remove this package; the rule id still works."
  - 13.0.7에도 같은 문구가 붙어 있다. 버전을 올려서 새로 생긴 경고가 아니다.
- [사실] secretlint 14.0.0(11-15)·14.0.1(11-16)이 나왔고 preset은 13.1.0이 마지막이다.
  - 14는 preset을 내장한 메이저이므로 13.1.0에 머문다.
  - 14 전환과 preset 제거는 sas-devc와 함께 정할 후속 과제다.

**prettier 3.9.6** (2026-07-21, https://github.com/prettier/prettier/releases/tag/3.9.6)

- [사실] 락이 이미 3.9.5라서 3.8 → 3.9 출력 변화(Markdown micromark, YAML v2 등)는 이미 반영돼 있다.
  - 3.9.5 → 3.9.6의 변경은 TS `"new"` 메서드 따옴표 보존과 `import defer` 보존 두 가지다.
  - 근거: https://prettier.io/blog/2026/06/27/3.9.0, https://raw.githubusercontent.com/prettier/prettier/3.9.6/CHANGELOG.md
- [실측] 3.9.6, 3.9.10, 3.10.1 모두 현재 트리에서 `prettier --check .`가 통과한다. 재포맷은 0건이다.
- [사실] Prettier는 패치 릴리스에도 출력 변경이 있을 수 있어 정확 고정을 권장한다. https://prettier.io/docs/install
- [추론] 3.9.7~3.9.9가 Markdown 회귀를 고치므로 3.9.10이 품질상 낫다는 견해가 있다.
  - 실측상 이 저장소의 출력은 차이가 없다.
  - sas-devc가 공급하는 문서와 같은 포매터로 맞추는 이점이 더 크다(R1).

**typescript-eslint 8.72.1** (2026-10-26, https://github.com/typescript-eslint/typescript-eslint/releases/tag/v8.72.1)

- [사실] peer는 `eslint ^8.57.0 || ^9.0.0 || ^10.0.0`, `typescript >=4.8.4 <6.1.0`이다. 현재 ESLint 10.13.0·TS 6.0.3이 모두 범위 안이다. https://typescript-eslint.io/users/dependency-versions/
- [사실] common-ts가 `@typescript-eslint/types ^8.72.1`에 의존해서 현재 락에는 `@typescript-eslint/types`가 8.72.0과 8.72.1 두 벌 있다.
- [실측] typescript-eslint만 8.72.1로 올려도 8.72.0 계열이 남는다.
  - `@vitest/eslint-plugin`·`eslint-plugin-import-x`가 `@typescript-eslint/utils@8.72.0`을 잡고 있기 때문이다.
  - `pnpm dedupe`를 실행하면 하나로 합쳐진다. 다만 dedupe는 `remark-parse`의 `mdast-util-from-markdown`도 2.0.3 → 2.1.0으로 함께 올린다(런타임 의존성).
  - dedupe 뒤 `summary --env dev`와 `feeds --env dev --count 200` 출력은 바이트 단위로 같았고 전체 테스트도 통과했다.
  - 이 dedupe를 할지는 8장 D3에서 결정한다.
- [실측] lint는 8.72.1에서 위반 0건이다.

**기타**

- [사실] 최신 안정 버전(정보용): lint-staged 17.6.1, knip 6.45.1, jscpd 5.4.3, husky 9.1.7, eslint-plugin-regexp 3.3.3.
- 하한 정렬만 하는 phase이므로 올리지 않는다.

### 3.5 정확 고정 범위 권고(R3)

- **권고**: devDependencies의 `^` 5건과 dependencies 8건을 모두 정확 고정한다.
- **근거**:
  - [사실] Renovate는 다른 패키지가 import하지 않는 앱이면 모든 의존성 종류를 고정하라고 권한다. 라이브러리만 dependencies를 범위로 둔다. https://docs.renovatebot.com/dependency-pinning/
  - [사실] Dependabot 기본 전략도 앱이면 `increase`다. https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference
  - [사실] 이 저장소는 `private: true`다. 바깥 계약은 CLI 프로세스 경계뿐이고 모듈 import가 없다(README).
  - [추론] 따라서 이 저장소는 앱으로 분류된다.
- **sas-devc와 표기가 다른 이유** [추론]:
  - sas-devc는 `harness/*` 패키지를 다른 저장소에 공급하는 쪽이라 범위 표기에 근거가 있다. 게다가 sas-devc 자체도 vitest·stryker는 정확 고정, typescript는 `~`를 쓴다.
  - 그래서 "표기 방식"은 저장소별 로컬 규칙으로 두고, "버전 값 하한 정렬"은 두 매니페스트 사이의 관계 규칙으로 따로 강제한다(6.3).
- [실측] 13건을 현재 락값으로 고정하고 `pnpm install`을 실행했다.
  - 락 변화는 importer의 `specifier` 13줄뿐이다. 해석 결과는 바뀌지 않는다.
  - `peers check`도 문제 없음.

## 4. pnpm 12 설정 권고

설정 위치: [사실] pnpm 11부터 `.npmrc`는 인증·레지스트리·TLS·프록시만 읽고, 나머지 pnpm 설정은 `pnpm-workspace.yaml`(또는 전역 `config.yaml`)에 camelCase로 둔다. 아래 설정은 모두 `/workspace/pnpm-workspace.yaml`에 둔다.

- 근거: https://pnpm.io/settings, https://pnpm.io/11.x/migration, https://github.com/pnpm/pnpm/blob/v12.16.1/pnpm/docs/settings.md
- [사실] pnpm 12는 알 수 없는 workspace 키를 `ERR_PNPM_UNRECOGNIZED_WORKSPACE_SETTINGS`로 거부할 수 있다. https://pnpm.io/blog/releases/12.0
- [실측] `strictPeerDependencies`·`saveExact`·`savePrefix`는 오류 없이 인식됐다.

### 4.1 minimumReleaseAge

[사실] 기본값과 문법(Codex 루나 조사):

- 기본 1440분이고 pnpm 11과 12가 같다.
- `minimumReleaseAge`를 명시하지 않으면 `minimumReleaseAgeStrict` 기본값은 false다. 명시하면 true가 된다.
- `minimumReleaseAgeExclude`는 다음 형식을 받는다. 범위는 받지 않는다.
  - `이름`
  - `@scope/*` 패턴
  - `이름@정확버전`(`||`로 나열 가능)
- pnpm 11부터 frozen 설치에서도 락파일 항목을 공급망 정책으로 검증한다(`trustLockfile`로 생략 가능).
- 근거: https://pnpm.io/settings/dependency-resolution, https://github.com/pnpm/pnpm/blob/v12.16.1/pnpm/docs/settings/dependency-resolution.md, https://github.com/pnpm/pnpm/issues/11722

[실측] 빈 프로젝트에서 시험했다. 대상은 typescript-eslint 8.73.0(게시 2026-11-16 17:07, 실험 시점 기준 약 16시간)이다.

| 설정                                          | `add` 대상       | 결과                                                                                                                                                    |
| --------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 기본(미지정, non-strict)                      | `@8.73.0`(정확)  | **설치 성공.** 대신 pnpm이 `pnpm-workspace.yaml`에 `minimumReleaseAgeExclude` 11건(typescript-eslint와 `@typescript-eslint/*` 10건)을 **자동 기록**한다 |
| `minimumReleaseAge: 1440`(strict)             | `@8.73.0`(정확)  | `ERR_PNPM_NO_MATURE_MATCHING_VERSION`으로 실패                                                                                                          |
| `minimumReleaseAge: 1440`(strict)             | `@^8.72.0`(범위) | 성숙한 8.72.2를 고른다                                                                                                                                  |
| 기본(미지정)                                  | `@^8.72.0`(범위) | 8.72.2를 고른다                                                                                                                                         |
| strict + Exclude `typescript-eslint@8.73.0`만 | `@8.73.0`        | 실패. 전이 의존성 10건도 함께 젊기 때문이다                                                                                                             |

- 자동 기록 때 pnpm이 출력하는 메시지: "Added 11 entries to minimumReleaseAgeExclude in pnpm-workspace.yaml (set minimumReleaseAgeStrict to true to gate these updates with a prompt)".
- [추론] sas-devc의 사유 없는 예외 3건(`@isaacs/nonrecursive-glob-match@1.0.3`, `eslint-plugin-regexp@3.3.2`, `minimatch@11.0.3`)은 이 자동 기록의 흔적으로 보인다.
  - 세 버전 모두 도입 커밋 `ac6d8ad`(2026-10-29) 하루 안에 게시됐다(sas-devc 거버넌스 조사).

**Phase 1 적용**

- [사실] 목표 버전은 모두 하루 이상 지났다. 그래서 예외가 필요 없다.

  | 버전                     | 게시일     |
  | ------------------------ | ---------- |
  | vitest·coverage-v8 5.0.5 | 2026-10-15 |
  | prettier 3.9.6           | 2026-07-21 |
  | secretlint·preset 13.1.0 | 2026-10-26 |
  | typescript-eslint 8.72.1 | 2026-10-26 |

- [실측] 목표 버전 `add` 뒤 `pnpm-workspace.yaml`에는 변화가 없었다.

**권고(R6)**

- 기본값을 유지한다. sas-devc와 같다.
- 단계마다 `pnpm-workspace.yaml` diff에 `minimumReleaseAgeExclude`가 자동 추가되지 않았는지 확인하는 것을 검증 항목에 넣는다.
- 예외가 꼭 필요하면 다음 규칙을 따른다(거버넌스 가이드 권고). sas-devc의 사유 없는 방식은 따르지 않는다.
  1. `이름@정확버전` 형식만 쓴다.
  2. 항목 위 YAML 주석에 사유·추가일·제거 조건을 적는다.
  3. 해당 버전이 바뀌거나 의존성이 빠지는 커밋에서 예외도 함께 지운다.
- 자동 기록 자체를 막고 실패로 받으려면 `minimumReleaseAgeStrict: true`(또는 `minimumReleaseAge` 명시)를 쓴다. 채택 여부는 8장 D5에서 정한다.

### 4.2 engineStrict

- [사실] 기본값은 false다. true면 설치되는 트리 안에서 `engines.node`가 맞지 않는 패키지가 있을 때 설치가 실패한다.
- [사실] pnpm 12는 optional 경로 아래에 있어도 일반 dependencies 경로로 도달하는 패키지를 실패 대상으로 삼는다. pnpm 11은 경고만 냈다.
- 근거: https://pnpm.io/settings/cli, https://pnpm.io/blog/releases/12.0
- [실측] 목표 상태 락의 모든 `engines.node`를 Node 버전별로 대조했다.

  | Node 버전                | 위반                                                      |
  | ------------------------ | --------------------------------------------------------- |
  | 24.15.0, 24.22.1, 26.0.0 | 0건                                                       |
  | 25.9.0                   | `vitest@5.0.5` 1건(`^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0`) |

- [추론] `engines.node >=24.15.0`은 홀수 메이저인 Node 25를 허용하지만, Vitest 5는 25를 허용하지 않는다. 그래서 Node 25에서는 `engineStrict` 때문에 설치가 실패한다.
  - CI는 Node 24, 개발 컨테이너는 24.22.1이라 현재는 영향이 없다.
  - `engines`는 sas-devc와 같은 값을 유지한다(R7).
- 부수 오류: `/workspace/pnpm-workspace.yaml`의 engineStrict 주석이 "Without this pnpm 11 only warns"라고 적고 있다.
  - pnpm 12에서도 기본값(false)에서는 경고만 내므로 내용은 맞다. 버전 언급만 낡았다.
  - 가벼운 부수 수정 후보다(별도 커밋).

### 4.3 strictPeerDependencies(R4: 채택)

- [사실] 기본값은 false다. true면 누락된 peer나 범위를 벗어난 peer가 있을 때 명령이 실패한다.
  - 예외는 `peerDependencyRules.allowedVersions`·`ignoreMissing`으로 준다. 이 키는 12.16.1에서 유효하다. 최신 문서는 12.19부터 deprecated로 표시하고 `overrides`의 `:peer` 문법을 안내한다.
  - 근거: https://github.com/pnpm/pnpm/blob/v12.16.1/pnpm/docs/settings/peer-dependencies.md, https://pnpm.io/settings/peer-dependencies
- [사실] 점검 명령 `pnpm peers check`는 12.16.1에 있다. 문제가 있으면 exit 1을 낸다. https://pnpm.io/cli/peers
- [실측] 다음 경우 모두 오류가 없었다.
  - 현재 그래프: `peers check` 0건, strict frozen 설치 성공
  - 목표 그래프(strict를 켠 상태에서 6개 패키지를 `add`): 성공, `peers check` 0건
- **이득**:
  - vitest와 coverage-v8 버전이 어긋나면 설치 시점에 실패한다(peer가 정확 버전).
  - common-ts의 peer 범위(`typescript >=5.9.3 <6.1.0`, `eslint >=10 <11`)를 벗어나도 잡힌다.
- **비용**: 지금은 0이다. 앞으로 상류 플러그인이 peer 범위를 늦게 넓히면 설치가 막힌다. 그때는 좁은 `allowedVersions` 예외를 쓰고, 4.1의 예외 규칙(사유·제거 조건)을 똑같이 적용한다.
- **채택하지 않을 때의 대체 수단**: CI에 `pnpm peers check` 단계를 추가한다. 다만 이는 CI 게이트 변경이다.

### 4.4 savePrefix / saveExact(R5)

- [사실] `savePrefix` 허용값은 `^`(기본)·`~`·`''`·`=`다. `''`는 연산자 없는 정확 버전을 저장한다. 입력에 범위가 있으면 무시된다. https://github.com/pnpm/pnpm/blob/v12.16.1/pnpm/docs/settings/other.md
- [사실] `saveExact`는 `--save-exact`에 대응하는 설정이다. https://pnpm.io/settings
- [실측] 빈 프로젝트에서 비교했다.

  | 설정              | `pnpm add -D is-number` 결과 |
  | ----------------- | ---------------------------- |
  | `saveExact: true` | `"7.0.0"`                    |
  | `savePrefix: ''`  | `"7.0.0"`                    |
  | 기본              | `"^7.0.0"`                   |
  - 세 설정 모두 정확 고정 `is-odd@2.0.0`에 `pnpm update --latest`를 실행하면 `"3.0.1"`이 된다. 연산자 없는 고정이 유지된다.
  - 반대로 이미 `^`로 적힌 의존성(`uuid`)에 `add`·`update --latest`를 실행하면 `^`가 그대로 남았다. 설정이 기존 표기를 고쳐 주지 않는다.

- **권고**:
  - `saveExact: true`를 쓴다. 의도가 키 이름에 드러나고 npm·Prettier 문서의 `--save-exact`와 어휘가 같다.
  - `savePrefix: ''`를 써도 효과는 같다.
  - `savePrefix: '='`는 `=1.2.3`처럼 저장돼 현재 표기와 달라지므로 쓰지 않는다.
  - 이 설정은 `pnpm add`의 기본값일 뿐이다. 직접 손으로 고친 매니페스트나 범위를 붙여 입력한 경우는 막지 못한다. 실제 강제는 6.3의 하네스가 맡는다.

## 5. coverage 측정 절차

### 5.1 실측 결과(Vitest 4.1.10 vs 5.0.5, 같은 커밋 `dbf331e`)

| 지표       | v4 covered/total | v4 %  | v5 covered/total | v5 %  | 하한 |
| ---------- | ---------------- | ----- | ---------------- | ----- | ---- |
| statements | 1657/1817        | 91.19 | 1656/1818        | 91.08 | 86   |
| branches   | 1146/1341        | 85.45 | 1150/1347        | 85.37 | 76   |
| functions  | 309/323          | 95.66 | 310/324          | 95.67 | 92   |
| lines      | 1493/1623        | 91.99 | 1493/1623        | 91.99 | 89   |

- **파일 목록**: 두 버전 모두 31개이고 같다(v4에만 있는 파일 0, v5에만 있는 파일 0).
- **파일별 카운터가 달라진 곳**(계측기 차이로 분류, 실제 누락 아님):

  | 파일                             | 변화                       |
  | -------------------------------- | -------------------------- |
  | `scripts/lib/derive.ts`          | stmts 128 → 127            |
  | `scripts/lib/git.ts`             | stmts·funcs 분모 +1        |
  | `scripts/lib/parse.ts`           | branches 102/112 → 104/116 |
  | `scripts/lib/parseVault.ts`      | branches 25 → 26           |
  | `scripts/lib/schemaValidator.ts` | stmts 149 → 148            |
  | `scripts/lib/wikilinkPlugin.ts`  | branches 17/18 → 18/20     |

- [추론] 4지표 모두 하한보다 5%p 이상 높다. 하한 86/76/92/89는 그대로 둔다.
  - `vitest.config.ts` 주석의 옛 실측값(88.67 등)은 갱신 대상이 아니다. 임계값 결정은 범위 밖이다.

### 5.2 실행 절차(구현 단계에서 재현)

`/workspace`는 9p라 느리다. v4·v5가 섞이지 않도록 `node_modules`를 링크하지 말고 클론마다 따로 설치한다.

```bash
B=/tmp/sas-wiki-p1; S=$B/store          # store 도 /workspace 밖에 둔다(전역 storeDir 가 /workspace 안을 가리킴)
mkdir -p "$B"
git -c safe.directory='*' clone -q /workspace "$B/v4"   # 기준 커밋(C3 직전)
git -c safe.directory='*' clone -q /workspace "$B/v5"   # C3 커밋을 체크아웃
(cd "$B/v5" && git checkout <C3-sha>)
for d in v4 v5; do
  (cd "$B/$d" && CI=1 HUSKY=0 pnpm install --frozen-lockfile --store-dir "$S" \
     && pnpm run test:coverage > "$B/$d-coverage.log" 2>&1; echo "exit=$?" >> "$B/$d-coverage.log")
done
```

- 각 클론은 Linux tmpfs 위에 있어 `test`가 `testSandbox`를 거치지 않는다. 클론에는 전체 이력이 있어 git 기반 테스트가 성립한다.
- `harness/common-ts/dist`는 git이 추적하므로 클론에도 있다. 추가 빌드는 필요 없다.
- 설치 시간은 실측 5초, `test:coverage`는 39~53초.
- `--frozen-lockfile`이 v4·v5 각 커밋의 락을 그대로 재현한다. 두 결과를 섞지 않는다.

비교 스크립트(실측에 쓴 것, `/tmp` 아래에 둔다):

```js
// covdiff.mjs <v4-summary> <v5-summary> <v4-root/> <v5-root/>
import { readFileSync } from 'node:fs'
const [a, b, rootA, rootB] = process.argv.slice(2)
const load = (p, root) =>
  Object.fromEntries(
    Object.entries(JSON.parse(readFileSync(p, 'utf8'))).map(([k, v]) => [
      k === 'total' ? k : k.replace(root, ''),
      v,
    ]),
  )
const A = load(a, rootA),
  B = load(b, rootB)
const ka = Object.keys(A),
  kb = Object.keys(B)
console.log('files', ka.length - 1, kb.length - 1)
console.log(
  'only v4',
  ka.filter((k) => !(k in B)),
  'only v5',
  kb.filter((k) => !(k in A)),
)
const m = ['statements', 'branches', 'functions', 'lines']
for (const k of ['total', ...ka.filter((k) => k in B && k !== 'total')]) {
  const d = m.map((x) => [
    x,
    `${A[k][x].covered}/${A[k][x].total}`,
    `${B[k][x].covered}/${B[k][x].total}`,
  ])
  if (k === 'total' || d.some((r) => r[1] !== r[2])) console.log(k, JSON.stringify(d))
}
```

실행 예: `node covdiff.mjs $B/v4/logs/coverage/coverage-summary.json $B/v5/logs/coverage/coverage-summary.json $B/v4/ $B/v5/`

- [사실] `coverage-summary.json`의 키는 절대 경로다. 그래서 클론 루트 접두사를 떼고 비교한다.
- 하한이 떨어지면 파일 목록 변화 → 계측 카운터 변화 → 실제 누락 순서로 분류한다. 하한을 낮출지는 사용자가 정한다.

## 6. 커밋 단위·순서와 단계별 검증

### 6.1 권장 순서(게이트 먼저)

| 순서 | 커밋                                                                  | 내용                                                                                                                                                                          | 검증                                                                                                                                                                                |
| ---- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | (커밋 없음)                                                           | Vitest 4.1.10 기준선을 측정해 plan에 기록한다. 테스트 수(test 111파일 1,449건, test:harness 36파일 307건), coverage 파일 31개, 4지표                                          | 5.2 절차의 v4 클론                                                                                                                                                                  |
| C1   | `chore(deps): 남은 범위 표기를 정확 고정하고 peer 를 엄격히 검사한다` | `^` 13건을 **현재 락 해석값**으로 고정한다(vitest·coverage 4.1.10, prettier 3.9.5 포함). `pnpm-workspace.yaml`에 `strictPeerDependencies: true`, `saveExact: true`를 추가한다 | 락 diff가 importer `specifier` 줄뿐인지(실측 13줄). `pnpm install --frozen-lockfile`, `pnpm peers check` 0건. typecheck·lint·format:check·test                                      |
| C2   | `chore(deps): 공용 도구를 sas-devc 하한에 맞춘다`                     | prettier 3.9.6, secretlint·preset 13.1.0, typescript-eslint 8.72.1                                                                                                            | install·`peers check`, `pnpm-workspace.yaml`에 Exclude 자동 추가 없음, typecheck·lint·**format:check(재포맷 0건 확인)**·test. preset deprecation WARN은 예상된 출력                 |
| C2b  | (선택, D3) `chore(deps): 중복 의존성을 합친다`                        | `pnpm dedupe`(typescript-eslint 8.72.0 계열 제거, mdast-util-from-markdown 2.1.0)                                                                                             | `pnpm dedupe --check` exit 0, summary·feeds dev 출력 동일(실측 동일), test                                                                                                          |
| C3   | `chore(deps): Vitest 를 5.0.5 로 올린다`                              | vitest와 coverage-v8 5.0.5를 **한 커밋**에(peer 정확 일치라 나누면 strict 설치 실패). 설정 수정은 실측상 필요 없음                                                            | install·`peers check`, typecheck·lint·format:check, `test`, `test:harness`(수동, 수집 계약이 `vitest list`를 씀), `test:coverage`(하한 유지), 5.2 절차로 v4/v5 파일 목록·4지표 대조 |
| 부수 | `docs: pnpm 12 기준으로 주석을 고친다`(별도 커밋)                     | `pnpm-workspace.yaml` engineStrict 주석과 `scripts/lib/sandbox.ts:50` 주석의 "pnpm 11" 언급                                                                                   | format:check                                                                                                                                                                        |

**C1을 먼저 두는 이유**

- [추론] 강제 수단을 먼저 켜면 C2·C3의 버전 변경이 strict peer 검사를 거친다.
- [실측] C1 자체는 해석 결과를 바꾸지 않는다. 그래서 C1의 위험은 표기 변경에 한정된다.

**재포맷이 생기는 경우**: 구현 시점에 C2에서 재포맷이 생기면 포맷 결과만 담은 `style` 커밋으로 나누고 `.git-blame-ignore-revs`에 등록한다. 현재 HEAD 실측은 0건이라 예상되지 않는다.

**Vitest 4.1.12 경유는 불필요하다** [실측]. 5.0.5 직행이 통과했다.

### 6.2 대안 순서(a→b→c→d, 표기와 pnpm 설정을 마지막에)

- 얻는 것: 버전 변화가 먼저 끝난다.
- 잃는 것: 버전 변경 단계가 strict peer 검사를 거치지 않는다.
- 실측상 어느 순서든 통과하므로 위험 차이는 작다.

### 6.3 강제 하네스 제안(거버넌스 가이드, 배치는 D4)

잠금·기능 구분은 `.claude/skills/sas-tdd-implement/references/lock-tests.md`의 정의를 따른다.

| #   | 규칙                     | 단언                                                                                            | 종류       | 권장 수단                                                                                                                                                                                                                                                   |
| --- | ------------------------ | ----------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | 정확 고정                | dependencies·devDependencies의 레지스트리 명세가 모두 `x.y.z`다. `file:`·`workspace:`는 대상 밖 | 기능       | 정본은 린트 `package-json/restrict-dependency-ranges`(`rangeType: 'pin'`). 새 플러그인 도입이라 Phase 3 ESLint 재작성 때 판별한다(https://eslint-plugin-package-json.dev/rules/restrict-dependency-ranges). 린트를 받지 않으면 자동 guard 테스트로 대신한다 |
| H2  | vitest = coverage-v8     | 두 버전이 같다                                                                                  | 기능       | `strictPeerDependencies`가 정본이다. 별도 테스트 없음                                                                                                                                                                                                       |
| H3  | sas-devc 하한            | 공통 패키지마다 이 저장소의 정확 버전이 sas-devc 선언 범위를 만족한다(semver satisfies)         | 기능(관계) | 수동 `.contract`. CI checkout에는 서브모듈이 없다(`submodules` 기본 false, https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/action.yml). sas-devc 포인터를 올릴 때 실행                                                    |
| H4  | Node·pnpm 정렬           | `packageManager`·`engines.node`가 sas-devc와 같다                                               | 기능(관계) | H3과 같은 파일                                                                                                                                                                                                                                              |
| H5  | 성숙 기간 예외 형식      | `minimumReleaseAgeExclude` 항목이 모두 `이름@정확버전`이고 락에 실제로 있다                     | 기능       | 자동 guard                                                                                                                                                                                                                                                  |
| —   | 설정값 존재·버전 값 단언 | `saveExact: true`가 있는지, `vitest === '5.0.5'`인지                                            | **잠금**   | 두지 않는다                                                                                                                                                                                                                                                 |

## 7. CI·훅 영향

| 대상                                       | 판정                                                                                                                                                     | 근거                                                                                                       |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `ci.yml` `pnpm/action-setup` v6.1.0        | 수정 없음. `packageManager`(12.16.1)를 따른다                                                                                                            | [사실] 파일 주석과 action 동작                                                                             |
| `ci.yml` `setup-node` `node-version: 24`   | 수정 없음. 24.x는 Vitest 5 엔진 범위 안이다                                                                                                              | [실측] 4.2 engines 대조                                                                                    |
| `ci.yml` `pnpm install --frozen-lockfile`  | 수정 없음. CI 로그에 preset deprecation WARN이 나올 수 있다(실패 아님)                                                                                   | [실측] 3.4                                                                                                 |
| `ci.yml` `test:coverage`·`build`           | 수정 없음. 경로·리포터·임계 그대로                                                                                                                       | [실측] 5.1                                                                                                 |
| `.husky/pre-commit`                        | 수정 없음. lint-staged 17.6.0은 그대로다                                                                                                                 | 코드 확인                                                                                                  |
| `.husky/pre-push`(v9fs → `prePushSandbox`) | 수정 없음. 단 사본이 **원본 `node_modules`를 링크해 검사**한다. 그래서 push 전에 `/workspace`에서 `pnpm install`로 마지막 커밋의 락과 설치 상태를 맞춘다 | README 개발 절, `scripts/lib/sandbox.ts`                                                                   |
| `pnpm_config_verify_deps_before_run=false` | pnpm 12.16.1에서도 유효하다                                                                                                                              | [실측] 기본값에서는 매니페스트를 바꾼 뒤 `pnpm run`을 하면 자동 설치가 돌고 락이 바뀐다. env를 주면 막힌다 |

[실측] 실행 관련 주의: `/workspace`에서 `package.json`을 고친 뒤 `pnpm run …`을 실행하면, pnpm 12 기본 `verifyDepsBeforeRun` 동작이 `pnpm install`을 자동으로 돌려 락파일을 바꾼다. 커밋 단위를 지키려면 매니페스트를 고친 직후 `pnpm install`을 명시적으로 실행하고, 그 결과를 같은 커밋에 담는다.

## 8. 사용자 결정이 필요한 항목

| #   | 결정                                  | 선택지와 결과                                                                                                                                                                                                                                                           | 권고                 |
| --- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| D1  | 목표 버전의 기준                      | **A**: sas-devc 락 값(prettier 3.9.6, typescript-eslint 8.72.1 등). 공용 하네스와 같은 조합이고 예외가 필요 없다. **B**: 성숙한 최신 패치(prettier 3.9.10 또는 3.10.1, typescript-eslint 8.72.2). 최신 수정을 받지만 sas-devc와 달라진다. 8.73.0은 아직 예외가 필요하다 | A                    |
| D2  | 표기 고정 범위                        | 13건 전부(dependencies 포함)인가, devDependencies 5건만인가. 전부 고정하면 런타임 의존성 갱신도 수동이 된다(업데이트 봇 없음)                                                                                                                                           | 13건 전부            |
| D3  | `pnpm dedupe` 포함                    | 포함하면 `@typescript-eslint/*` 중복이 없어지고 sas-devc와 같아진다. 대신 런타임 `mdast-util-from-markdown`이 2.0.3 → 2.1.0으로 바뀐다(실측 출력 동일). 제외하면 중복 두 벌이 남는다(동작상 문제 없음)                                                                  | 별도 커밋으로 포함   |
| D4  | 강제 하네스 배치                      | **P-a**: H1은 Phase 3 린트, H3·H4·H5는 Phase 5 집행 폴더. 분야가 맞지만 그때까지 공백이 있다. **P-b**: 지금 `harness/wiki-documents/__tests__/`에 guard를 둔다. 즉시 강제되지만 문서 분야 폴더에 섞여 나중에 옮겨야 한다                                                | P-a                  |
| D5  | 성숙 기간 strict                      | 기본(non-strict)을 유지하면 젊은 버전을 `add`할 때 예외가 자동 기록된다(diff로 보임). `minimumReleaseAgeStrict: true`면 그 대신 실패한다. sas-devc는 기본값을 쓴다                                                                                                      | 기본 유지(diff 확인) |
| D6  | `saveExact: true` 대 `savePrefix: ''` | 효과는 같다(실측)                                                                                                                                                                                                                                                       | `saveExact: true`    |
| D7  | 하한 관계 정의(H3)                    | sas-devc 범위 satisfies(major가 갈라지는 것도 막음)인가, 하한 이상만 볼 것인가                                                                                                                                                                                          | satisfies            |

## 9. 후속 과제(이 phase 범위 밖)

- secretlint 14 전환과 preset-recommend 제거. preset이 deprecated다. sas-devc와 함께 정한다.
- Vitest 5.1.0. fsModuleCache 동시성·mock 캐시 수정이 들어 있다. 간헐 실패가 관측되면 sas-devc와 함께 올린다.
- sas-devc의 사유 없는 `minimumReleaseAgeExclude` 3건. sas-devc 이슈 등록 후보다.
- `engines.node >=24.15.0`이 Node 25를 허용하지만 Vitest 5는 25를 거부한다. sas-devc와 함께 `^24.15.0 || >=26` 같은 표기를 검토할지 정한다.

## 10. 출처

공식 문서·유지보수 저장소

- Vitest: https://github.com/vitest-dev/vitest/releases/tag/v5.0.5, https://github.com/vitest-dev/vitest/releases/tag/v5.1.0, https://github.com/vitest-dev/vitest/blob/v5.0.5/docs/guide/migration/index.md, https://github.com/vitest-dev/vitest/blob/v5.0.5/packages/vitest/package.json, https://github.com/vitest-dev/vitest/blob/v5.0.5/packages/coverage-v8/package.json, PR #11632·#11666·#11697·#11747·#11775·#11781
- ast-v8-to-istanbul: https://github.com/AriPerkkio/ast-v8-to-istanbul/releases
- @vitest/eslint-plugin: https://github.com/vitest-dev/eslint-plugin-vitest/releases/tag/v1.6.28
- secretlint: https://github.com/secretlint/secretlint/releases/tag/v13.1.0, https://github.com/secretlint/secretlint/blob/HEAD/docs/rules/preset-recommend.md
- prettier: https://prettier.io/docs/install, https://prettier.io/blog/2026/06/27/3.9.0, https://prettier.io/blog/2026/11/11/3.10.0, https://github.com/prettier/prettier/releases/tag/3.9.6
- typescript-eslint: https://github.com/typescript-eslint/typescript-eslint/releases/tag/v8.72.1, https://typescript-eslint.io/users/dependency-versions/
- pnpm:
  - 설정: https://pnpm.io/settings, https://pnpm.io/settings/dependency-resolution, https://pnpm.io/settings/peer-dependencies, https://pnpm.io/settings/cli
  - 명령: https://pnpm.io/cli/peers, https://pnpm.io/cli/update
  - 릴리스·마이그레이션: https://pnpm.io/blog/releases/11.0, https://pnpm.io/blog/releases/12.0, https://pnpm.io/11.x/migration, https://pnpm.io/migration-v11
  - 12.16.1 태그 문서: https://github.com/pnpm/pnpm/blob/v12.16.1/pnpm/docs/settings/dependency-resolution.md, https://github.com/pnpm/pnpm/blob/v12.16.1/pnpm/docs/settings/peer-dependencies.md, https://github.com/pnpm/pnpm/blob/v12.16.1/pnpm/docs/settings/other.md
  - 이슈: https://github.com/pnpm/pnpm/issues/11722
- actions/checkout: https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/action.yml

관행(보조)

- https://docs.renovatebot.com/dependency-pinning/
- https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference
- https://eslint-plugin-package-json.dev/rules/restrict-dependency-ranges

레지스트리·실측

- npm 레지스트리 `pnpm view <pkg> time|engines|peerDependencies|deprecated`(2026-11-17 09:15 UTC 조회)
- `/tmp/sas-wiki-p1/{v4,v5,probe,mra-*,save-*}` 실측 로그: `v4-coverage.log`, `v5-coverage.log`, `probe-verify.log`, `v4-coverage-summary.json`, `v5-coverage-summary.json`

조사 담당(페르소나)

- Codex 솔(high): Vitest·도구 변경 이력
- Codex 루나(high): pnpm 12 설정
- sas-governance-guide: 표기·커밋·하네스 가이드
- 직접 실측: 설치·coverage·peer·성숙 기간·저장 접두사·dedupe·포맷 실행
