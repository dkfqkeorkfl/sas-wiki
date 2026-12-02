# P1.foundation 리서치 — Node 상향·도구 설치·기준선 측정

- 조사 기준일: 2026-10-26 (버전·상태·발행 시각은 모두 이 날짜 기준)
- 대상: sas-wiki 저장소의 첫 phase. Node 하한 상향(`engines >=24.12.0`, CI `node-version: 24`), tsconfig 도입(전환 전 측정용 `allowJs`·`checkJs`), 타입 검사·린트·품질 도구 설치(게이트는 끔, 정확 버전 고정), pnpm 11 빌드 스크립트 허용 여부 확인, 기준선 측정.
- 환경: 컨테이너 Node 24.22.1, pnpm 11.2.2(`packageManager` 고정), `nodeLinker: hoisted`, vitest 4.1.10(lockfile)·vite 8.1.4, 호스트 Windows(별도 `node_modules` named volume).
- 표기: **[사실]** 공식 문서·유지보수 저장소·레지스트리·배포물 소스로 확인, **[실측]** 스크래치패드에서 직접 실행해 확인(저장소 무변경), **[추론]** 근거를 붙인 판단, **[권장]** 근거 있는 의견, **[사용자 확인 필요]** 표준·관행과 기존 결정이 어긋나거나 선택지가 갈리는 것.
- 결론 등급: **확정**(출처 2개 이상 일치 또는 실측), **권장**(근거 있는 의견), **미결**(근거 부족·상충).
- 이 문서는 저장소의 코드·설정·lockfile 을 바꾸지 않고 조사한 결과다. 측정은 실행하지 않고 방법만 적는다. 짧은 사실 확인(레지스트리 조회, tarball 판독, 빈 스크래치 프로젝트에서 `tsc`·`pnpm install`)만 스크래치패드에서 했다.

---

## 1. 요약

1. **버전은 모두 그대로 고정할 수 있다(확정).** 13개 대상과 조건부 2개(`@eslint/js`, `jiti`)가 deprecated·archived 가 아니고 peer 범위가 서로 맞으며, `minimumReleaseAge`(1440분)를 이미 지났다. 예외는 secretlint 쌍이다. 최신 13.1.0 은 2026-10-26T00:52Z 발행이라 2026-10-27T00:52Z 이전에는 13.0.7 을 쓴다(2절).
2. **`allowBuilds` 는 필요하다(확정). 값은 `unrs-resolver: false` 를 권장한다.** pnpm 11.2.2 는 `strictDepBuilds: true` 가 기본이다. 목록에 없는 빌드 스크립트가 있으면 `pnpm-workspace.yaml` 에 placeholder(`set this to true or false`)를 써 넣은 뒤 `ERR_PNPM_IGNORED_BUILDS` 로 실패한다. unrs-resolver 의 postinstall 은 플랫폼 바인딩이 이미 설치돼 있으면 확인만 하고 끝나는 보조 장치다(3.1절).
3. **`engines` 상향만으로는 Node 22 에서의 설치가 막히지 않는다(확정, 실측).** pnpm 공식 문서는 "프로젝트 자신의 engines 불일치는 설정과 무관하게 항상 실패"라고 쓰지만, 11.2.2 실제 동작은 `[WARN] Unsupported engine` 후 exit 0 이다. 설치 단계에서 막으려면 `engineStrict: true` 를 따로 정해야 한다 **[사용자 확인 필요]**(3.4절).
4. **tsconfig 의 `lib` 기본안에 사실 오류가 있다(확정, 실측).** TS 6.0.3 의 `ESNext.Collection` 은 Node 24 에 없는 `Map.prototype.getOrInsert` 를 선언한다. 이 lib 을 넣으면 `getOrInsert` 호출이 타입 검사를 통과한다. es2024 를 고른 이유("Node 24 에 없는 API 를 타입이 허용하지 않게")와 정면으로 어긋나므로, `ES2025.Collection` 으로 바꾸거나 `es2025` 로 단순화하길 권한다 **[사용자 확인 필요]**(5.2절).
5. **tsconfig 는 루트 `tsconfig.json` 하나에 측정용 `allowJs`·`checkJs` 를 임시로 두는 것을 권장한다.** typescript-eslint `projectService` 와 VS Code 는 `tsconfig.json`·`jsconfig.json` 만 찾는다. 측정용 설정을 따로 두면 `.mjs` 타입 인식 린트 측정이 최종 경로와 다른 `parserOptions.project` 경로로 가야 한다. `include` 는 디렉터리 양성 목록(`scripts`, `harness`, 루트 설정 파일)으로 둔다. 이 형태는 `.mjs` 를 잡고 Phase 2 개명 뒤에도 고칠 필요가 없다 [실측](5.3·5.4절).
6. **ESLint 10.13.0 의 `.ts` 설정은 jiti 2.2.0 이상이 있어야 읽힌다(확정).** jiti 없이 Node 네이티브로 읽으려면 `--flag unstable_native_nodejs_ts_config` 가 필요하고 이 플래그는 unstable 이다. 설정 파일 형식은 조사 페르소나 사이에 권장이 갈렸다(`eslint.config.ts`+`jiti@2.7.0` 대 `eslint.config.mjs`) **[사용자 확인 필요]**(6.2절).
7. **비타입 파생 설정은 공통 모듈과 진입점 두 개 + `eslint -c` 로 구성하길 권장한다.** 8.72.0 의 `disableTypeChecked` 는 자체 규칙 63개를 끄고 `parserOptions` 를 `{ program: null, project: false, projectService: false }` 로 바꾼다 [사실, 배포물]. 다른 플러그인의 타입 인식 규칙은 끄지 않는다(6.3절).
8. **tsconfig 를 추가해도 현재 `.mjs` 테스트와 vitest 설정 로딩에는 영향이 없다(확정).** Vite 8.1.4 의 Oxc 변환 대상은 `\.(m?ts|[jt]sx)$` 이고, 설정 번들 로더는 `tsconfig: false` 다(5.5절).
9. **측정은 도구별 공식 옵션으로 재현 가능하게 정의할 수 있다(확정).** `tsc -p … --extendedDiagnostics`, ESLint `TIMING=all`·`--stats --format json`·`--concurrency off`, knip `--reporter json --no-exit-code`, jscpd `--reporters json --output <dir>`(v5 에는 `--gitignore` 가 없고 기본이 존중)를 쓴다. unicorn 79.0.0 의 recommended 는 JS 규칙 336개, unopinionated 는 235개다 [정적 집계](7절).
10. **Phase 1 에는 `package.json` scripts 를 추가하지 않고 측정 산출물도 커밋하지 않길 권장한다.** `scripts/` 아래 측정 스크립트는 coverage 분모(`vitest.config.js` 의 `coverage.include: ['scripts/**/*.mjs']`)와 knip `files` 에 걸린다. 원자료는 `logs/`(gitignore)나 스크래치에 두고 수치는 plan 에 남긴다(7.1·7.9절).
11. **CI 쪽 변경은 `node-version` 과 그 위 주석 한 줄이다(확정).** `ci-pipeline.contract.test.mjs` 의 `- run:` 4줄 단언은 영향받지 않는다. 고정 SHA `820762786026740c76f36085b0efc47a31fe5020` 은 v7.0.0 이 맞고, `check-latest` 기본값은 false 다(4절).

---

## 2. 확정 버전 표

레지스트리 조회(`npm view`, 레지스트리 JSON)와 GitHub 저장소 메타데이터로 확인했다 [S1][S2]. "1일 경과"는 pnpm 11 기본 `minimumReleaseAge` 1440분 기준이다. 전부 `deprecated` 필드가 비어 있고 저장소는 archived 가 아니다.

| 패키지                                                | 정확 버전 | 발행(UTC)        | 1일 경과 | peer·engines                                                                                                                       | 상태·메모                                                                         |
| ----------------------------------------------------- | --------- | ---------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| typescript                                            | 6.0.3     | 2026-04-16 23:38 | 예       | engines node `>=14.17`                                                                                                             | stable. dist-tag `latest` 는 7.0.2 이므로 `@6.0.3` 을 명시해야 한다               |
| @types/node                                           | 24.19.2   | 2026-10-09 18:44 | 예       | —                                                                                                                                  | 24.x 최신 패치. `latest` 는 26.6.5 이므로 `@24.19.2` 를 명시                      |
| eslint                                                | 10.13.0   | 2026-10-16 14:24 | 예       | engines `^20.19.0 \|\| ^22.13.0 \|\| >=24`. peer `jiti: *`(optional)이지만 로더가 2.2.0 미만을 거부                                | latest, v10 Current. `@eslint/js` 를 의존성으로 포함하지 않는다                   |
| typescript-eslint                                     | 8.72.0    | 2026-10-19 17:08 | 예       | peer eslint `^8.57.0 \|\| ^9.0.0 \|\| ^10.0.0`, typescript `>=4.8.4 <6.1.0`                                                        | latest. strict 계열 프리셋은 semver 비안정                                        |
| eslint-plugin-unicorn                                 | 79.0.0    | 2026-10-23 16:39 | 예(3일)  | peer eslint `>=10.4`, typescript `*`(optional). engines node `>=22`                                                                | latest. 메이저가 잦다(76.0.0 09-19 → 79.0.0 10-23)                                |
| eslint-plugin-import-x                                | 4.17.1    | 2026-06-28 07:00 | 예       | peer eslint `^8.57.0 \|\| ^9.0.0 \|\| ^10.0.0`, `@typescript-eslint/utils ^8.56.0`(optional)                                       | latest. 의존성 `unrs-resolver ^1.9.2` 에 postinstall 이 있다(3.1절)               |
| @vitest/eslint-plugin                                 | 1.6.28    | 2026-10-22 20:30 | 예       | peer eslint `>=8.57.0`, vitest `*`·typescript `>=6.0.0`·`@typescript-eslint/eslint-plugin` `*`(모두 optional). engines node `>=22` | latest. TS 6.0.3 과 맞는다                                                        |
| @eslint-community/eslint-plugin-eslint-comments       | 4.8.1     | 2026-09-12 22:48 | 예       | peer eslint `^6 … \|\| ^10.0.0`                                                                                                    | latest, 2026-09 릴리스로 유지 중                                                  |
| lint-staged                                           | 17.6.0    | 2026-09-26 06:01 | 예       | engines node `>=22.22.1`                                                                                                           | latest. 설치만 하고 설정·훅 배선이 없으면 아무 동작도 하지 않는다                 |
| secretlint                                            | 13.0.7    | 2026-10-03 01:06 | 예       | engines node `>=22.0.0`                                                                                                            | `latest` 는 13.1.0(2026-10-26 00:52) — 1일 미경과                                 |
| @secretlint/secretlint-rule-preset-recommend          | 13.0.7    | 2026-10-03 01:07 | 예       | engines node `>=22.0.0`                                                                                                            | 본체와 같은 버전으로 맞춘다                                                       |
| knip                                                  | 6.43.0    | 2026-10-24 08:32 | 예(2일)  | engines node `^20.19.0 \|\| >=22.12.0`                                                                                             | latest. 의존성 `jiti ^2.7.0`, `oxc-parser`·`oxc-resolver`(설치 스크립트 없음)     |
| jscpd                                                 | 5.4.2     | 2026-10-20 16:14 | 예       | engines node `>=18`                                                                                                                | latest, Rust 재작성(v4 는 `latest-4`). 플랫폼 바이너리는 optionalDependencies     |
| @eslint/js (조건부: `js.configs.recommended` 사용 시) | 10.0.1    | 2026-02-06 22:34 | 예       | peer eslint `^10.0.0`(optional)                                                                                                    | latest                                                                            |
| jiti (조건부: `eslint.config.ts` 채택 시)             | 2.7.0     | 2026-05-05 21:02 | 예       | —                                                                                                                                  | latest. knip 6.43.0 도 `^2.7.0` 을 쓰므로 hoisted 에서 한 사본으로 모일 것 [추론] |

- **secretlint 버전 규칙 [권장]**: 구현 시점에 발행 후 1일이 지난 최신을 고르고, 본체와 preset 을 같은 버전으로 맞춘다. 2026-10-27T00:52Z 이전이면 13.0.7, 이후면 13.1.0 이다. 1일이 안 된 정확 버전을 지정해도 기본(비엄격) 모드에서는 설치되지만, pnpm 이 `minimumReleaseAgeExclude` 항목을 `pnpm-workspace.yaml` 에 **자동으로 써 넣는다**(3.2절). 의도하지 않은 설정 diff 가 생기므로 피한다.
- 기존 devDependencies(vitest 4.1.x, @vitest/coverage-v8, husky 9.1.7, prettier, uuid)는 이번 phase 에서 버전을 바꾸지 않는다. vitest 는 5.0.5 가 `latest` 이므로 갱신 명령을 돌리면 메이저가 오를 수 있다.
- 설치 스크립트 [사실]: typescript·eslint·typescript-eslint·unicorn·lint-staged·secretlint·knip·jscpd·oxc-resolver 11.24.2·oxc-parser 0.155.0 에는 install/postinstall 이 없다. unrs-resolver 1.12.2 에만 `postinstall: node postinstall.js` 가 있다 [S1][S11]. 새 묶음의 전이 의존성 전체를 전수 확인하지는 못했다. 최종 정본은 첫 설치 때 pnpm 이 출력하는 ignored builds 목록이다.

---

## 3. 설치: pnpm 11 설정

### 3.1 `allowBuilds` 와 `strictDepBuilds` — 확정

| 항목                      | pnpm 11.2.2 동작                                                                                                                 | 근거             |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 설정 이름·위치            | `pnpm-workspace.yaml` 최상위 `allowBuilds`                                                                                       | [S3][S4]         |
| 형식                      | `패키지 선택자: true \| false` 맵. 정확 버전(`'pkg@1.2.3'`)과 정확 버전의 `\|\|` 합집합은 되고, semver 범위(`^`, `>=`)는 안 된다 | [S3][S5]         |
| `true` / `false` / 미기재 | 실행 허용 / 검토 후 명시 거부 / 미검토                                                                                           | [S3][S5]         |
| `strictDepBuilds` 기본값  | `true`. 미검토 빌드가 있으면 `ERR_PNPM_IGNORED_BUILDS` 로 실패. `--frozen-lockfile`(CI)에서도 같다                               | [S3][S4][S5]     |
| 미검토 항목 자동 기록     | 실패 직전에 `pnpm-workspace.yaml` 에 `<pkg>: set this to true or false` 를 써 넣는다(`writeIgnoredBuildsToAllowBuilds`)          | [S5] 배포물 소스 |
| 이전 설정                 | `onlyBuiltDependencies`·`ignoredBuiltDependencies`·`neverBuiltDependencies` 는 11.0 에서 제거됐다(별칭 아님)                     | [S4]             |
| `pnpm approve-builds`     | 승인은 `true`, 거부는 `false` 로 YAML 에 기록하고 승인한 것은 rebuild 한다. 11.2.2 에서는 YAML 을 직접 쓰는 편이 확실하다        | [S3][S5]         |

**unrs-resolver 의 postinstall 이 실제로 필요한가 — 플랫폼 바인딩이 정상 설치되면 불필요(확정).**

- `postinstall.js` 는 `require("napi-postinstall").checkAndPreparePackage(packageJson, true)` 한 줄이다 [S11, tarball 판독].
- `checkAndPreparePackage` 는 플랫폼 바인딩(`@unrs/resolver-binding-*`, optionalDependencies 22종)을 `require.resolve` 로 찾으면 바로 끝난다. 못 찾을 때만 중첩 설치나 직접 다운로드로 복구한다 [S9].
- napi-postinstall 저장소 설명은 "legacy `npm` 의 optional dependency 버그(npm/cli#4828)용 보조"라고 하고, unrs 유지보수자는 "pnpm 을 쓰면 안전하게 무시해도 된다"고 답했다 [S9][S10].
- 반대 방향 문장도 있다. napi-postinstall README 는 일반 사용자에게 "Leaving install scripts enabled is the safe default" 라고 안내한다 [S9].

**권장 [권장]**: `allowBuilds: { unrs-resolver: false }` 를 이유 주석과 함께 설치와 같은 커밋에 둔다. 최소 권한이고, 호스트와 컨테이너가 각자 OS 별 바인딩을 받으므로 복구 경로가 필요 없다 [추론]. 조건은 설치 뒤 컨테이너와 호스트 양쪽에서 import-x 규칙이 포함된 ESLint 를 한 번 돌려 바인딩이 로드되는지 확인하는 것이다. 실패하면 `true` 로 바꾸고 다시 설치한다.

- 이름 단위(`unrs-resolver: false`)는 지속 정책이다. 버전 단위(`'unrs-resolver@1.12.2': false`)는 그 버전만 검토했다는 뜻이라, unrs 가 갱신되면 다시 미검토가 되어 설치가 실패한다. 이 저장소는 정확 고정과 갱신 묶음 검토를 전제로 하므로 어느 쪽도 성립한다. 기본은 이름 단위를 권한다.
- 기존 `pnpm-workspace.yaml` 은 영어 주석으로 이유를 적는다. 같은 파일 안에서는 영어 주석을 유지하길 권한다.

```yaml
# Keep sas-wiki as its own pnpm workspace root. …(기존 주석 유지)
packages:
  - '.'
nodeLinker: hoisted

allowBuilds:
  # unrs-resolver's postinstall (napi-postinstall) only re-installs a missing native binding for
  # legacy npm. pnpm installs the platform binding from optionalDependencies, so it stays off.
  unrs-resolver: false
```

### 3.2 `minimumReleaseAge` — 확정

| 조건                                          | 11.2.2 처리                                                                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 설정 생략(현재)                               | `minimumReleaseAge = 1440`분, `minimumReleaseAgeStrict` 꺼짐                                                      |
| 범위를 만족하는 성숙 버전이 있음              | 성숙 버전을 우선 고른다                                                                                           |
| 1일 미만인 정확 버전을 명시, 비엄격           | 그 버전을 설치하고 `minimumReleaseAgeExclude` 에 `name@version` 을 **자동 추가**한다("loose mode allowed …" 로그) |
| dist-tag(`latest`)가 미성숙                   | 성숙한 대체 후보로 다시 고른다                                                                                    |
| `minimumReleaseAge` 를 명시(같은 1440 이라도) | strict 가 자동으로 켜진다. CI·non-TTY 에서는 `ERR_PNPM_NO_MATURE_MATCHING_VERSION`, TTY 에서는 예외 등록을 묻는다 |

근거: pnpm 설정 문서("Default: true if `minimumReleaseAge` is explicitly configured, false otherwise"), 11.2.2 `createMinimumReleaseAgeHandler`·`pickImmatureEntries` 소스 [S6][S5].

**권장**: `minimumReleaseAge`·`strictDepBuilds` 는 명시하지 않는다(기본값 유지). 설치 뒤 `pnpm-workspace.yaml` diff 에 `minimumReleaseAgeExclude` 나 placeholder 가 생기지 않았는지 확인한다.

### 3.3 정확 버전 고정 방식 — 사실은 확정, 범위는 사용자 확인 필요

- `pnpm add -D -E <pkg>@<ver>`(`--save-exact`)는 그 명령으로 추가하는 의존성을 정확 버전으로 저장한다. `savePrefix: ''` 는 이후 모든 `pnpm add` 의 기본 저장 형식을 바꾼다. 11.2.2 소스에서 둘은 같은 경로(`saveExact === true || savePrefix === ''`)로 처리된다 [S7][S5].
- pnpm 11 은 `.npmrc` 에서 인증·레지스트리 설정만 읽는다. `savePrefix` 는 `pnpm-workspace.yaml` 에 둔다 [S4][S7]. `savePrefix: '='` 는 11.19.0 부터라 고정된 11.2.2 에서는 `''` 를 쓴다.
- **`-w` 는 필요 없다(확정).** `ADDING_TO_ROOT` 오류는 `workspacePackagePatterns.length > 1` 일 때만 나고, 이 저장소는 `packages: ['.']` 다 [S5]. 붙여도 해는 없다.
- 현재 `package.json` 의 의존성 13개는 전부 `^` 범위다(`package.json` devDependencies 5, dependencies 8). lockfile 의 해석 버전과 명세가 다른 것도 있다(예: vitest `^4.1.8` → 4.1.10).

| 안                               | 내용                                                                                              | 장점                                                                   | 단점                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------- |
| A. 전부 정확 고정(거버넌스 권장) | `savePrefix: ''` + 기존 13개를 lockfile 해석 버전으로 고정하는 별도 커밋 + 새 도구는 `-E` 로 설치 | 규칙이 하나다. `-E` 를 빠뜨려도 기본값이 막는다. 앱 저장소 관행과 맞다 | 이 phase 의 범위(린트 도구 묶음 고정)를 넘는다            |
| B. 새 도구만 `-E`(최소)          | 기존 `^` 유지, 정확 고정 대상 목록을 문서로 관리                                                  | 범위 안이다                                                            | 고정·범위 두 규칙이 공존하고 `-E` 누락을 잡을 수단이 없다 |

**[사용자 확인 필요]** A 와 B 중 선택. 어느 쪽이든 plan 의 설치 명령에는 `-E` 를 명시해 설정과 무관하게 재현되게 한다. 앱은 모든 의존성을 고정하라는 관행 근거는 Renovate 문서다(보조) [S37].

### 3.4 `engines` 상향의 실제 효과 — 확정(실측)

| 대상·설정                                                | 11.2.2 동작                                                          |
| -------------------------------------------------------- | -------------------------------------------------------------------- |
| 루트 프로젝트 `engines.node` 불일치, 기본값              | `[WARN] Unsupported engine: wanted: {"node":…}` 후 설치 계속, exit 0 |
| 같은 조건 + `pnpm-workspace.yaml` `engineStrict: true`   | `ERR_PNPM_UNSUPPORTED_ENGINE`, exit 1                                |
| devDependency engines 불일치(lint-staged `>=22.22.1` 등) | 기본은 경고, `engineStrict: true` 면 실패                            |

- 실측: 의존성 없는 스크래치 프로젝트(`engines.node: ">=99.0.0"`, `packageManager: pnpm@11.2.2`)에서 두 경우를 각각 실행했다 [실측]. 소스도 같다. `packageIsInstallable` 은 `(err instanceof UnsupportedEngineError && err.wanted.pnpm) ?? opts.engineStrict` 일 때만 throw 한다 [S5].
- pnpm 공식 문서의 "Regardless of this configuration, installation will always fail if a project (not a dependency) specifies an incompatible version in its engines field" 는 11.2.2 구현과 다르다 [S8]. 이 문서는 구현과 실측을 따른다.
- 의미: `engines >=24.12.0` 은 선언일 뿐이다. 호스트가 Node 22 여도 `pnpm install` 은 경고만 내고 통과한다. 호스트 `node -v` 확인은 사람이 해야 한다. 설치 단계에서 강제하려면 `engineStrict: true` 가 필요하다. 다만 이 설정은 devDependency 의 engines 불일치도 실패로 바꾼다. **[사용자 확인 필요]**
- 대안 `devEngines.runtime`(pnpm 이 런타임을 받아 lockfile 에 체크섬을 남기는 기능)은 존재하지만 이 phase 의 결정(`engines` + CI `24`)과 다른 정책이므로 제안만 한다 [S7].

### 3.5 설치 절차 (권장 순서)

1. 호스트에서 `node -v` 가 24.12.0 이상인지 사용자가 확인한다(`engines` 는 막아 주지 않는다).
2. `pnpm install` 전에 `pnpm-workspace.yaml` 에 `allowBuilds: { unrs-resolver: false }` 를 먼저 쓴다. 그래야 placeholder 기록과 실패를 피한다.
3. 한 번에 설치한다(해석 1회, lockfile diff 1회).

   ```bash
   pnpm add -D -E typescript@6.0.3 @types/node@24.19.2 eslint@10.13.0 typescript-eslint@8.72.0 \
     eslint-plugin-unicorn@79.0.0 eslint-plugin-import-x@4.17.1 @vitest/eslint-plugin@1.6.28 \
     @eslint-community/eslint-plugin-eslint-comments@4.8.1 lint-staged@17.6.0 \
     secretlint@13.0.7 @secretlint/secretlint-rule-preset-recommend@13.0.7 \
     knip@6.43.0 jscpd@5.4.2
   # 조건부: @eslint/js@10.0.1 (js.configs.recommended 사용 시), jiti@2.7.0 (eslint.config.ts 채택 시)
   ```

4. 출력의 ignored builds 목록과 `pnpm-workspace.yaml` diff(placeholder, `minimumReleaseAgeExclude` 자동 항목)를 확인한다. 새 빌드 스크립트가 나오면 개별로 판단한다. `dangerouslyAllowAllBuilds`·`strictDepBuilds: false` 는 쓰지 않는다.
5. `pnpm install --frozen-lockfile` 이 깨끗이 끝나는지 확인한다.
6. 같은 커밋에 `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` 을 함께 넣는다. 빌드 거부와 lockfile 이 따로 커밋되면 CI 의 `--frozen-lockfile` 이 실패한다.
7. 커밋 뒤 호스트에서도 `pnpm install` 을 실행한다(named volume 분리).

---

## 4. Node·CI 상향 — 확정

- `actions/setup-node@820762786026740c76f36085b0efc47a31fe5020` 은 v7.0.0 태그다(2026-07-14 릴리스). `pnpm/action-setup@ea17c68…` 은 v6.1.0 이다 [S12]. v7.1.0(2026-10-08)이 나와 있지만 이번 범위의 변경이 아니다.
- `node-version: 24` 는 semver 선택자다. `check-latest` 기본값은 false 라 러너 toolcache 에 있는 24.x 를 먼저 쓰고, 없을 때만 내려받는다 [S12]. ubuntu-24.04 이미지 명세상 캐시된 Node 는 24.21.0 이라 하한 24.12.0 을 넘는다(단일 출처) [S13]. 실제 버전은 job 로그가 최종 근거다.
- `cache: pnpm` 은 pnpm store 를 캐시하고 키는 OS·아키텍처·패키지 관리자·lockfile 해시다. Node 버전은 키에 없다. 이번에는 의존성 추가로 lockfile 이 바뀌어 키가 새로 생긴다 [S12].
- 두 action 의 실행 런타임은 이미 `node24` 다. `node-version` 은 이후 프로젝트 명령의 Node 만 바꾼다.
- 계약 테스트 영향: `harness/wiki-documents/__tests__/ci-pipeline.contract.test.mjs` 는 `- run:` 4줄, SHA 고정, `fetch-depth: 0`, `permissions`, `HUSKY: 0`, concurrency 만 단언한다. `node-version` 값과 주석은 단언하지 않으므로 통과한다 [사실, 파일 판독].
- 주석 갱신: `.github/workflows/ci.yml` 의 `# package.json engines.node(>=22.13.0) 의 하한 메이저에서 검증한다.` 는 숫자가 낡는다. 예: `# engines.node 하한의 메이저(24) 최신 마이너에서 검증한다. 하한 24.12.0 자체는 검증하지 않는다.`
- 대안(제안만): `node-version: '^24.12.0'` 은 메이저와 하한을 함께 표현한다. `node-version-file: package.json` 은 범위 `>=24.12.0` 을 25·26 으로 해석할 수 있어 맞지 않는다 [S12].
- devcontainer 의 node feature 는 이미 `version: "24"` 다(`.devcontainer/devcontainer.json`, 범위 밖이라 수정하지 않는다).

---

## 5. tsconfig

### 5.1 TypeScript 6.0.3 의 기본값 변화 — 확정

6.0.3 의 옵션 선언·계산 함수와 공식 릴리스 노트로 확인했다 [S14][S15]. 발표문과 구현이 다른 곳은 구현을 따른다.

| 옵션                                                                      | 6.0.3 기본·동작                                                    | 기본안에 대한 영향                                                                      |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `strict`                                                                  | 기본 `true`                                                        | 생략해도 되지만 측정 조건을 고정하려면 명시를 유지한다                                  |
| `types`                                                                   | 기본 `[]`(`["*"]` 로 예전 자동 열거 복구)                          | `types: ["node"]` 필수. 테스트는 `vitest` 를 명시 import 하므로 `vitest/globals` 불필요 |
| `target`                                                                  | 기본 `ES2025`(LatestStandard) [실측: 옵션 선언]                    | 명시 유지                                                                               |
| `module`                                                                  | target 에서 계산(기본 target 에서 ES2022, 발표문의 ESNext 와 다름) | `nodenext` 명시라 무관                                                                  |
| `moduleResolution`                                                        | `module: nodenext` 면 `nodenext`                                   | 명시는 중복이지만 무해                                                                  |
| `rootDir`                                                                 | tsconfig 디렉터리                                                  | `noEmit` 이라 무관                                                                      |
| `noUncheckedSideEffectImports`                                            | 기본 `true`                                                        | 추가할 필요 없다                                                                        |
| `esModuleInterop`·`allowSyntheticDefaultImports`·`alwaysStrict`           | 기본 `true`, `false` 는 deprecated                                 | 추가할 필요 없다                                                                        |
| `allowJs`                                                                 | 미지정이면 `checkJs` 값을 따름                                     | 측정 의도를 드러내려 둘 다 명시하길 권장                                                |
| `node10`·`classic`·`baseUrl`·`target: es5`·`outFile`·`downlevelIteration` | deprecated(7.0 제거 예정)                                          | 쓰지 않는다. `ignoreDeprecations: "6.0"` 불필요                                         |
| `allowImportingTsExtensions`                                              | `rewriteRelativeImportExtensions` 가 켜지면 암시                   | 명시해도 무해. 생략 가능                                                                |

`strict` 는 `noUncheckedIndexedAccess`·`exactOptionalPropertyTypes`·`noImplicitOverride`·`noFallthroughCasesInSwitch`·`noImplicitReturns` 를 켜지 않으므로 이들은 계속 명시한다.

### 5.2 `lib` 의 `ESNext.Collection` 문제 — 확정(실측), 사용자 확인 필요

기본안의 `lib` 은 `es2024` + `ESNext.Array`·`ESNext.Collection`·`ESNext.Error`·`ESNext.Iterator`·`ESNext.Promise` 다. TS 6.0.3 배포물을 판독했다 [S15].

| 이름                | 실제 파일                                                | 선언하는 API                                           | Node 24.22.1 런타임 [실측] |
| ------------------- | -------------------------------------------------------- | ------------------------------------------------------ | -------------------------- |
| `ESNext.Array`      | `lib.esnext.array.d.ts`                                  | `Array.fromAsync`                                      | 있음                       |
| `ESNext.Collection` | `lib.esnext.collection.d.ts`(+ `es2025.collection` 참조) | `Map`/`WeakMap` 의 `getOrInsert`·`getOrInsertComputed` | **없음**                   |
| `ESNext.Error`      | `lib.esnext.error.d.ts`                                  | `Error.isError`                                        | 있음                       |
| `ESNext.Iterator`   | `lib.es2025.iterator.d.ts`(호환 별칭)                    | iterator helpers                                       | 있음                       |
| `ESNext.Promise`    | `lib.es2025.promise.d.ts`(호환 별칭)                     | `Promise.try`                                          | 있음                       |

- 스크래치 실측: `m.getOrInsert('k', 1)` 은 `lib: ["es2024", "ESNext.Collection"]` 에서 통과(exit 0)하고, `["es2024", "ES2025.Collection"]` 과 `["es2025"]` 에서는 TS2550 으로 실패했다 [실측].
- es2024 를 고른 이유가 "`esnext` 는 `Temporal`·`Map.prototype.getOrInsert` 처럼 Node 24 에 없는 API 를 허용한다"는 것이었으므로, 지금 목록은 그 의도를 스스로 깨뜨린다. 이 목록은 `@tsconfig/node24`(24.0.5)의 lib 과 같다. TS 6 에서 `esnext.collection` 의 내용이 바뀌어 생긴 문제로 보인다 [S25][추론].
- Node 24.22.1 에는 TS 6.0.3 `es2025` lib 전체가 있다: Set 메서드, `Float16Array`, `RegExp.escape`, iterator helpers, `Promise.try`, `Intl.DurationFormat` [실측]. `Math.sumPrecise`·`Iterator.concat`·`Uint8Array.fromBase64`·`Temporal` 은 없다(모두 esnext 쪽).

| 안                 | `target` / `lib`                                                                                                  | 특징                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 1. 최소 수정(권장) | `es2024` / `["es2024", "ES2025.Collection", "ESNext.Array", "ESNext.Error", "ES2025.Iterator", "ES2025.Promise"]` | 기존 결정(es2024 계열)을 유지하면서 `getOrInsert` 만 뺀다. 별칭 대신 실제 이름을 쓴다 |
| 2. 단순화          | `es2025` / `["es2025", "ESNext.Array", "ESNext.Error"]`                                                           | Node 24 가 es2025 전체를 지원하므로 목록이 짧다. 기존 결정의 표기(es2024)와 다르다    |

**[사용자 확인 필요]** 안 1과 안 2 중 선택(현 기본안 그대로는 권하지 않는다). 런타임 확인은 24.22.1 에서만 했다. 하한 24.12.0 에서도 같다고 보는 것은 V8 버전에 근거한 추론이다.

### 5.3 `.mjs` 측정 구성 — 확정(실측)

- `include` 에 확장자 없는 디렉터리(`"scripts"`)를 쓰면, `allowJs` 가 켜졌을 때 `.mjs` 가 포함된다. 스크래치에서 `include: ["scripts", "root.config.js"]` 로 `--listFilesOnly` 를 돌려 `scripts/lib/a.mjs`·`scripts/b.mjs`·`root.config.js` 가 잡히는 것을 확인했다 [실측][S16]. 지원 확장자에 `.mjs`·`.cjs` 가 들어간다 [S15].
- `module: nodenext` 에서 `.mjs` 는 항상 ESM 이다 [S16].
- **권장 include**: `["scripts", "harness", "vitest.config.js", "vitest.harness.config.js", <eslint 설정 파일들>]`. 양성 목록이라 `.claude/`·`.devcontainer/`·`sas-devc`·`wiki` 가 섞이지 않는다. Phase 2 에서 `.ts` 로 바뀌어도 디렉터리 항목은 그대로 쓸 수 있다. 루트 설정 파일명은 개명 때 같이 바꿔야 한다.
- `.ts` 만 가리키는 include(`**/*.ts`)로 `.ts` 가 0개인 상태에서 돌리면 TS18003(No inputs were found)으로 실패한다 [실측].
- `rewriteRelativeImportExtensions`/`allowImportingTsExtensions` + `noEmit` 조합은 허용된다. TS5096 은 `allowImportingTsExtensions` 가 켜졌는데 `noEmit`·`emitDeclarationOnly`·`rewriteRelativeImportExtensions` 가 모두 꺼졌을 때만 난다 [S15][S16].
- checked JS 에서 `noUncheckedIndexedAccess` 는 적용된다. `verbatimModuleSyntax`·`erasableSyntaxOnly`·`isolatedModules` 는 정상 ESM JS 에는 추가 진단이 거의 없다. Phase 1 수치는 "checked JavaScript 기준선"이며, `.ts` 전환 후에는 `any` 가 구체화돼 늘어난다 [S16][추론].
- TS 6 에서는 tsconfig 가 있는 디렉터리에서 `tsc <파일>` 을 쓰면 TS5112 로 실패한다 [실측]. 측정은 반드시 `tsc -p <tsconfig>` 로 한다.

### 5.4 배치: 단일 `tsconfig.json` — 권장(위임 두 건 일치)

- 루트 `tsconfig.json` 하나에 기본안 옵션 + 임시 `allowJs: true`·`checkJs: true` 를 두고, 제거 조건을 주석으로 적는다(include 범위의 JS 가 0이 되는 커밋에서 둘 다 제거).
- 이유: typescript-eslint 문서는 "The project service only looks at `tsconfig.json` and `jsconfig.json` files" 라고 명시한다 [S17]. TS 서버(VS Code)도 같은 이름을 위로 탐색한다 [S15]. `tsconfig.checkjs.json` 같은 분리 파일을 쓰면 다음 문제가 생긴다.
  - `.mjs` 타입 인식 린트 측정이 "not found by the project service" 로 실패한다.
  - 레거시 `parserOptions.project: './tsconfig.checkjs.json'` 로 재야 해서 최종 경로(`projectService`)와 다른 경로로 측정하게 된다.
  - `project` 와 `projectService` 는 함께 켤 수 없다 [S17].
- 편집기 영향 [추론]: Phase 1 동안 `.mjs` 에 checkJs 진단이 보인다. `.ts` 로 바뀌면 같은 진단이 어차피 나오므로 추가 부담은 작다. 편집기 노이즈를 피하려면 루트에는 `allowJs` 만 두고 `checkJs` 는 `tsc -p . --checkJs` CLI 로만 켜는 변형도 가능하다. 타입 인식 린트는 `checkJs` 를 요구하지 않는다.
- 채택 여부가 미정인 옵션(`noPropertyAccessFromIndexSignature`)은 커밋하지 않고 CLI 플래그로만 측정한다(7.5절).
- 분리 파일이 필요해지면 `tsconfig.<용도>.json` + `extends: "./tsconfig.json"` 으로 두고, 린트·편집기가 아닌 용도(빌드 등)에만 쓴다(typescript-eslint 저장소의 `tsconfig.repo-config-files.json`, 공식 문서의 `tsconfig.build.json` 사례) [S17].

### 5.5 Vitest·Vite 영향 — 확정

- Vite 는 변환 대상 파일에 tsconfig 의 일부 옵션(`useDefineForClassFields`, `verbatimModuleSyntax`, `jsx*`, `experimentalDecorators`, `extends`)만 반영하고 `target` 은 무시한다. `strict`·`checkJs`·`noEmit` 은 타입 검사를 실행하지 않는다 [S22].
- Vite 8.1.4 의 Oxc 기본 필터는 `\.(m?ts|[jt]sx)$` 라 `.mjs` 는 변환 대상이 아니다. 설정 번들 로더는 `tsconfig: false` 를 명시한다. 따라서 tsconfig 추가는 현재 `.mjs` 테스트와 `vitest.config.js`·`vitest.harness.config.js` 로딩에 영향이 없다 [S22][S23]. 단, 실제 테스트 실행으로 확인한 결론은 아니다. Phase 1 완료 조건(기존 테스트 전량 통과)이 그 확인이 된다.
- `resolve.tsconfigPaths` 기본 false(experimental), Vitest `typecheck.enabled` 기본 false(experimental)다 [S22][S23].
- 참고(후속 phase): Vitest 4.1.10 은 Oxc 변환 target 을 기본 `node18` 로 둔다. `.ts` 전환 뒤에도 tsconfig `target` 이 테스트 변환에 쓰이지 않는다 [S23].

### 5.6 `@tsconfig/node24`·`@tsconfig/node-ts` — 권장: 쓰지 않고 직접 명시

- `@tsconfig/node24` 24.0.5 에는 `erasableSyntaxOnly`·`verbatimModuleSyntax` 가 없고 `moduleResolution: node16` 이다. lib 에는 5.2절의 `ESNext.Collection` 문제가 그대로 있다. `@tsconfig/node-ts` 는 `rewriteRelativeImportExtensions`·`erasableSyntaxOnly`·`verbatimModuleSyntax` 세 개만 담는다 [S25].
- 두 베이스를 `extends` 배열로 겹쳐도 lib 수정·측정용 옵션·추가 strict 옵션·include 는 직접 관리해야 한다. 베이스의 lib 범위가 TS 버전에 따라 넓어지는 위험도 있으므로 직접 명시가 낫다 [추론].
- Node 공식 문서의 권장 tsconfig(`noEmit`, `target: esnext`, `module: nodenext`, rewrite·erasable·verbatim)와 비교하면, 기본안은 같은 실행 호환 옵션에 고정 target/lib 과 더 강한 정적 검사를 더한 형태다 [S24].

---

## 6. ESLint 설정

### 6.1 TS 설정 파일 로딩 — 확정

| 방식                                 | 조건                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `eslint.config.ts`/`.mts`(Node 기본) | jiti 2.2.0 이상이 있어야 한다. 로더가 `jiti/package.json` 버전을 읽어 2.2 미만이면 오류를 낸다         |
| jiti 없는 네이티브 로딩              | `--flag unstable_native_nodejs_ts_config` + Node type stripping 활성. 플래그는 `activeFlags`(unstable) |
| `eslint.config.js`/`.mjs`            | 추가 조건 없음                                                                                         |

근거: ESLint 설정 문서("you must install the optional dev dependency `jiti` in version 2.2.0 or later", "you must also enable the `unstable_native_nodejs_ts_config` flag"), eslint 10.13.0 tarball 의 `lib/config/config-loader.js` 판독 [S20][S21]. 같은 디렉터리에 JS 와 TS 설정이 함께 있으면 JS 를 먼저 읽는다 [S20].

### 6.2 설정 파일 형식 — 사용자 확인 필요(위임 결과 충돌)

| 형식                              | 권장한 쪽                      | 근거                                                                                                                                                                                                                     | 비용                                                                                                                                       |
| --------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `eslint.config.ts` + `jiti@2.7.0` | 거버넌스(컨벤션 관점)          | 전환 후 "설정 파일도 `.ts`" 방향과 맞다. `.mjs` 로 두면 TS 전용 프로젝트에 JS 설정이 영구히 남는다(코어 규칙 그룹 분리, `allowJs` 해제 뒤 `allowDefaultProject` 필요, 남은 `.mjs` 허용 목록). jiti 는 ESLint 공식 경로다 | jiti 를 직접 의존성으로 추가한다. Phase 1 에 저장소의 유일한 `.ts` 가 되어 tsc 측정에 섞인다(7.2절). knip 이 jiti 를 미사용으로 볼 수 있다 |
| `eslint.config.mjs`               | 툴링 조사(Phase 1 단순성 관점) | 추가 로더가 없다. typescript-eslint Getting Started 예시가 `eslint.config.mjs` + `// @ts-check` + `defineConfig` 다                                                                                                      | Phase 2 이후 개명이 한 번 더 생기거나 JS 예외로 남는다                                                                                     |
| `eslint.config.js`                | 없음                           | 현재 루트 설정 관행(`vitest.config.js`)과 같다                                                                                                                                                                           | `.js` 관행 자체가 Phase 2 에 사라져 개명이 생긴다                                                                                          |

- 판단 자료 [추론]: 이 phase 의 목적이 "전환이 가능한 기반"이고 최종 목표가 `.ts` 이므로 `eslint.config.ts` 쪽이 되돌림이 적다. Phase 1 비용은 jiti 한 개와 측정 기록 시 파일 구성 표기다. `.mjs` 는 Phase 1 만 보면 가장 단순하다.
- 어느 쪽이든 `files` 패턴에 `.mjs` 를 포함해야 한다. Getting Started 예시의 `**/*.{js,ts}` 를 그대로 쓰면 `.mjs` 가 빠진다 [S19].
- `.ts` 채택 시: tsconfig `include` 에 설정 파일을 넣는 것이 `allowDefaultProject` 보다 우선 권장된다("If possible, add the file to the closest `tsconfig.json`'s `include`") [S17]. `tsconfigRootDir: import.meta.dirname` 이 jiti 로드에서 동작하는지는 미확인이다. typescript-eslint 는 설정 파일 디렉터리를 추론하기도 하므로 첫 실행에서 `--inspect-config` 로 확인한다.
- 네이티브 로딩으로 넘어갈 신호는 ESLint `lib/shared/flags.js` 에서 이 플래그가 inactive(기본화)로 옮겨지는 것이다. 그때 jiti 를 뺀다.

### 6.3 비타입 파생 설정 — 권장

- `tseslint.configs.disableTypeChecked`(8.72.0 배포물): `name: 'typescript-eslint/disable-type-checked'`, `requiresTypeChecking` 규칙 63개 `off`, `languageOptions.parserOptions: { program: null, project: false, projectService: false }` [S18, tarball 판독]. parser 는 바꾸지 않으므로 비타입 측정은 "Espree ESLint" 와의 비교가 아니라 "같은 설정에서 타입 정보만 뺀 것"과의 비교다.
- 다른 플러그인의 타입 인식 규칙(예: `@vitest/eslint-plugin` 의 타입 의존 규칙)은 끄지 않으므로 파생 설정에서 따로 꺼야 한다 [S18].
- 구조 [권장]: 공통 모듈이 타입 인식 설정을 기본 내보내기로 두고, 파생 진입점이 그 배열 뒤에 같은 `files` 범위로 `disableTypeChecked` 를 붙인다. `disable` 은 마지막에 둔다.

  ```js
  // eslint.config.(ts|mjs) — 구조 예시(규칙 선택 생략)
  import { defineConfig } from 'eslint/config'
  import tseslint from 'typescript-eslint'

  const files = ['**/*.{js,mjs,cjs,ts,mts,cts}']
  export const typed = defineConfig({
    files,
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  })
  export default typed

  // eslint.untyped.config.(ts|mjs)
  // import { defineConfig } from 'eslint/config'
  // import tseslint from 'typescript-eslint'
  // import { typed } from './eslint.config.…'
  // export default defineConfig(typed, { files, extends: [tseslint.configs.disableTypeChecked] })
  ```

- 진입점 이름 [권장, 사용자 확인 필요]: `eslint.<변형>.config.<ext>` 로, 기존 `vitest.harness.config.js` 와 같은 `<도구>.<변형>.config` 구조를 쓴다. 변형 이름은 성질을 나타내는 `untyped` 를 권한다. `commit` 같은 게이트 이름은 규칙이 푸시로 옮겨지면 거짓이 된다.
- `eslint -c <file>` 을 주면 ESLint 10 의 파일 기준 설정 탐색을 건너뛰고 그 파일만 쓴다. 이때 `files`·`ignores` 기준은 설정 파일 위치가 아니라 CWD 다. 두 측정은 같은 CWD(저장소 루트)와 같은 대상으로 돌린다 [S20].
- 환경 변수 분기(한 파일에서 `process.env` 로 분기)도 가능하지만 셸별 문법·에디터 캐시 차이가 생겨 반복 측정에는 파일 두 개가 더 명시적이다 [추론].
- 공통 모듈에서 `createProgram()` 같은 무거운 초기화를 미리 하면 비타입 모드에도 비용이 남는다.

### 6.4 `projectService` 와 `allowDefaultProject` — 확정

- `allowDefaultProject` 는 프로젝트 밖의 소수 파일을 위한 기능이다. `**` 금지, 정확히 `*` 금지, 기본 상한 8개(`maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING`), 이미 tsconfig 에 포함된 파일을 넣으면 오류다 [S17].
- 권장: 루트 설정 파일을 모두 tsconfig `include` 에 넣고 `allowDefaultProject` 는 쓰지 않는다. 약 200개 `.mjs` 를 기본 프로젝트 경로로 돌리면 측정에 프로젝트 밖 처리 비용이 섞인다.
- `allowDefaultProject` 경로로 가는 JS 는 `allowJs` 없이도 타입 정보를 얻지만, 정상 configured project 로 JS 를 린트하려면 tsconfig 에 JS 가 포함되고 `allowJs` 가 유효해야 한다 [S17].

### 6.5 무시 경로 — 확정

- ESLint 기본 무시는 `**/node_modules/`·`.git/` 뿐이고 `.gitignore` 를 자동 반영하지 않는다 [S35]. `eslint .` 를 그대로 돌리면 추적되는 범위 밖 `.mjs`(`.claude/` 4개, `.devcontainer/post-create/` 3개)와 생성물(`logs/coverage/lcov-report/*.js`)까지 린트한다. `--fix` 는 그 파일들을 고칠 수 있다.
- 권장: `eslint/config` 의 `includeIgnoreFile`(`.gitignore` 반영)과 `globalIgnores`(`wiki`, `sas-devc`, `.claude`, `.codex`, `.agents`, `.devcontainer`, `docs`)를 쓴다. 측정 명령에는 대상 경로를 명시한다.
- 파일 그룹 glob 에 `.mjs` 문자열을 박지 않고 디렉터리 기준 패턴을 우선한다. 불가피하면 Phase 2 개명 커밋의 "같이 갱신할 파일" 목록에 tsconfig·eslint 설정을 추가한다.

### 6.6 직접 의존성 — 권장

- 설정이 import 하거나 도구 문서가 "설치하라"고 요구하는 패키지는 직접 devDependency 로 선언한다. hoisted 에서 우연히 풀리는 해석에 기대지 않는다.
  - `@eslint/js@10.0.1`: `js.configs.recommended` 를 쓰면 필요하다(ESLint 10 은 의존성으로 포함하지 않는다) [S1][S19].
  - `jiti@2.7.0`: `.ts` 설정을 쓰면 필요하다.
- `globals` 는 넣지 않는다. TS 프로젝트에서는 `no-undef` 를 쓰지 말라는 것이 공식 권고다. Phase 1 `.mjs` 측정에서도 끄면 필요 없다. unicorn 은 자체 의존성으로 `globals.builtin` 을 설정한다 [S28].
- `@typescript-eslint/parser`·`utils` 는 메타 패키지(`typescript-eslint`)로 충분하다. `eslint-config-prettier`·`eslint-import-resolver-typescript`·`@types/hast` 등은 이후 phase 의 판단이다.

---

## 7. 기준선 측정 방법

### 7.1 공통 원칙 — 권장

- **환경을 함께 기록한다**: 컨테이너/호스트 구분, OS, Node·pnpm·도구 버전, 커밋 SHA, 대상 파일 수.
- **조건을 고정한다**: 캐시 없음(ESLint `--cache` 는 기본 꺼짐), `--concurrency off`(기본값), cold/warm 구분, 3회 중앙값.
- **산출물 위치**: 원자료(JSON)는 `logs/baseline/`(gitignore·prettierignore 대상)이나 세션 스크래치에 둔다. 저장소 루트에 리포트가 생기면 `git status` 가 오염되고 `prettier --check .` 대상이 될 수 있다.
- **집계 보조 스크립트**는 스크래치에만 둔다. `scripts/` 에 두면 `vitest.config.js` 의 `coverage.include: ['scripts/**/*.mjs']` 에 들어가 미커버 제품 코드가 되고(vitest 4 는 include 에 맞는 미실행 파일도 분모에 넣는다), knip `files`·이름 규칙의 대상이 된다 [S23][사실, 파일 판독].
- **plan 에는 수치만 기록한다**: 명령 그대로, 반복 횟수, 중앙값, 환경. 원자료는 커밋하지 않는다.

### 7.2 `tsc`

```bash
pnpm exec tsc -p tsconfig.json --noEmit --extendedDiagnostics --pretty false
```

- 기록 항목: Files, Lines, Identifiers, Symbols, Types, Instantiations, Memory used, I/O read, Parse/Bind/Check/Total time, 오류 수(`error TS` 줄 수, 코드별 집계). `--diagnostics` 는 그 일부다. 원인 분석이 필요할 때만 `--generateTrace <dir>`(형식은 버전 간 비안정) [S27].
- `--incremental`·`.tsbuildinfo` 를 쓰지 않는다(cold 측정). `skipLibCheck` 값을 함께 적는다.
- `eslint.config.ts` 를 include 에 넣으면 ESLint·플러그인 타입 선언이 프로그램에 들어와 Files·시간이 늘어난다. Files 수와 `--listFilesOnly` 로 구성을 남기거나, 코드 대상만의 수치를 따로 잰다 [추론].
- harness 포함 여부는 7.8절.

### 7.3 ESLint 시간(타입 인식 / 비타입)

```bash
TIMING=all pnpm exec eslint -c <타입 인식 설정> --no-cache --concurrency off --stats --format json -o logs/baseline/eslint-typed.json <대상>
pnpm exec eslint -c <비타입 설정> --no-cache --concurrency off --stats --format json -o logs/baseline/eslint-untyped.json <대상>
```

- `TIMING=1` 은 상위 10개 규칙, `TIMING=all` 은 전체를 `Rule | Time (ms) | Relative` 표로 출력한다. 시간에는 규칙 생성과 실행이 포함된다 [S26].
- `--stats` 는 결과의 각 파일에 `stats.times.passes[]`(`parse.total`, `rules[ruleId].total`, `fix.total`, `total`)와 `fixPasses` 를 붙인다 [S26].
- 대상 크기: 1·3·10개 파일과 전체를 각 3회. 타입 인식 규칙은 프로그램 생성 고정비가 있어 파일 수에 비례하지 않는다. 첫 타입 인식 규칙이 항상 느리게 보이므로 규칙별 비교는 하나씩 따로 돌린다.
- 해석 주의 [추론]: `.mjs` 대상은 타입 정보가 부족해 `no-unsafe-*` 계열이 과대 측정되고, 시간도 `.ts` 전환 뒤와 다르다. Phase 3 이후 다시 재야 게이트 배치(커밋/푸시)를 확정할 수 있다.

### 7.4 규칙별 위반 수와 unicorn recommended

- 집계: JSON 결과의 `results[].messages[]` 를 `ruleId` 별로 센다. `ruleId === null` 이거나 `fatal: true` 인 파싱·설정 오류, `suppressedMessages[]` 는 별도 카운터로 둔다. 필요하면 `severity` 도 나눈다 [S26].
- unicorn 79.0.0 사실 [S28, tarball 판독]:
  - 프리셋은 `configs.recommended`·`configs.unopinionated`·`configs.all`(flat). JS 대상 규칙 중 recommended 336개, unopinionated 235개다. 375개 export 규칙(비JS 6개 제외)을 정적으로 집계했으며, 실행 시 `--print-config` 로 재확인을 권한다.
  - recommended 는 unicorn 대응 규칙이 켜지면 코어 규칙 5개(`id-match`, `logical-assignment-operators`, `no-negated-condition`, `no-nested-ternary`, `no-process-exit`)를 끈다. 또한 `languageOptions.globals` 에 `globals.builtin` 을 넣는다. 이후 판정표가 코어 규칙 상태를 볼 때 이 점을 반영해야 한다.
  - 후보 규칙은 모두 존재하고 recommended 에 들어 있다: `expiring-todo-comments`·`no-abusive-eslint-disable`(unopinionated 에도 있음), `no-null`, `single-line-block-comment-style`, `filename-case`, `empty-brace-spaces`, `number-literal-case`, `no-nested-ternary`, `template-indent`. `prevent-abbreviations` 는 deprecated 이며 `name-replacements` 로 이름이 바뀌었다.
- 서식 규칙 처리: eslint-config-prettier 10.1.8 은 unicorn 에서 `empty-brace-spaces`·`no-nested-ternary`·`number-literal-case` 를 `"off"`, `template-indent` 를 특수값 `0` 으로 둔다. `name-replacements` 와 `single-line-block-comment-style` 은 목록에 없다 [S29].
  - 권장: 측정은 recommended 전체를 켠 상태로 집계하고, 이 4개는 "Prettier 충돌 후보"로 따로 표시한다. Prettier 로 포맷된 코드에서 서식 규칙 위반이 0이 아니면 그 자체가 충돌 신호다.
  - `filename-case` 기본값(kebabCase)은 이 저장소의 camelCase 파일 이름 규칙과 다르다. 이름 계열 수치는 분리해 기록한다.
- 측정 전용 설정을 커밋하지 않는다. 개별 규칙 on/off 는 이후 phase 판정의 몫이다. Phase 1 설정에는 프리셋 조립·parser·파일 그룹·무시 경로만 둔다. 스크래치에 둔 설정 파일은 플러그인 import 를 저장소 `node_modules` 에서 해석하지 못할 수 있다(해석 기준이 설정 파일 위치) [추론].

### 7.5 `noPropertyAccessFromIndexSignature`

```bash
pnpm exec tsc -p tsconfig.json --noEmit --pretty false                                         # 기준
pnpm exec tsc -p tsconfig.json --noEmit --pretty false --noPropertyAccessFromIndexSignature    # 증분
```

- 명령행 컴파일러 옵션은 tsconfig 값을 덮어쓴다. tsconfig 에 커밋하지 않고 증분(주로 TS4111)만 비교한다. typescript-eslint `dot-notation` 은 이 옵션이 켜지면 대괄호 접근을 허용한다는 점을 판단 자료로 함께 적는다.

### 7.6 knip

```bash
pnpm exec knip --reporter json --no-exit-code > logs/baseline/knip.json
```

- 설정 없이도 기본 `project` 패턴(`**/*.{js,cjs,mjs,jsx,ts,cts,mts,tsx}!`)이 `.mjs` 를 포함한다. `package.json` scripts 의 `node scripts/x.mjs` 를 entry 로, `vitest run --config vitest.harness.config.js` 의 `--config` 인자를 vitest 플러그인 설정으로 인식한다. 기본 vitest 설정 패턴에는 `vitest.harness.config.js` 가 없다 [S30].
- 자동 활성 플러그인: vitest, husky, github-actions, prettier, lint-staged, eslint, typescript(의존성·설정 존재로 활성).
- `rules` 의 `warn` 은 출력하되 종료 코드에 반영하지 않는다. `--no-exit-code` 는 이슈가 있어도 0 이지만 설정 오류(코드 2)는 그대로다. `--include`/`--exclude` 는 파일이 아니라 이슈 유형 필터다. 설정 파일 후보는 `knip.json`·`knip.jsonc`·`.knip.json(c)`·`knip.ts`·`knip.js`·`knip.config.ts`·`knip.config.js`·`package.json#knip` 다 [S30].
- Phase 1 은 설정 파일을 커밋하지 않고 기본값으로 재거나, 필요하면 스크래치 JSON 을 `--config <절대경로>` 로 준다(패턴 기준 경로는 첫 실행에서 확인).
- 해석 주의 [추론]: 아직 배선되지 않은 도구(lint-staged, secretlint, preset, jscpd, 아마 jiti)가 미사용 devDependencies 로 잡힌다. CI 의 `node --input-type=module` 인라인 heredoc 은 추적되지 않는다고 본다. 항목을 "배선 전", "인라인 미추적", "실제 미사용"으로 나눠 기록한다.

### 7.7 jscpd 5.4.2

```bash
pnpm exec jscpd --format javascript --min-lines 8 --min-tokens 80 \
  --ignore "**/node_modules/**,**/__fixtures__/**" --reporters json --output logs/baseline/jscpd --silent scripts harness
```

- v5 CLI 에 `--format`(스캔할 언어), `--reporters`, `--output`, `--min-lines`, `--min-tokens`, `--ignore`, `--silent`, `--threshold`, `--baseline`, `--update-baseline`, `--fail-on-new-clones`, `--baseline-from-ref` 가 있다. **`--gitignore` 는 없다.** `.gitignore` 존중이 기본이고 끄는 옵션 `--no-gitignore` 만 있다 [S31].
- `javascript` 형식이 `.mjs` 를 포함하고, `typescript` 는 `.ts`·`.mts`·`.cts` 다. Phase 1 은 `.mjs` 라 `javascript` 로 잰다.
- JSON 리포트는 `<output>/jscpd-report.json` 이다. `statistics.total.clones`·`duplicatedLines`·`percentage` 와 `statistics.formats.javascript` 를 기록한다.
- 측정에서는 `--threshold`·`--fail-on-new-clones`·`--update-baseline` 을 쓰지 않는다(실패 판정·기준선 파일 변경과 결합). semantic clone 탐지는 experimental 이라 섞지 않는다 [S31].

### 7.8 harness 포함 여부 — 사용자 확인 필요

- tsc·ESLint·knip·jscpd 는 harness 파일을 읽기만 하므로 기술적 제약은 없다. 다만 harness 는 보호 경로이고 그 측정은 보호 해제 상태를 전제로 한다. 해제 상태를 확인한 뒤 scripts 와 harness 수치를 **나눠** 기록하길 권한다.
- 측정 범위를 plan 에서 확정한다. 커버리지 대조(개명 직전 기준이 필요해 사실상 다음 phase), 시크릿 도구 전체 이력 스캔, harness checkJs 를 이번에 포함할지가 남은 선택이다 **[사용자 확인 필요]**.

### 7.9 `package.json` scripts — 권장: Phase 1 에는 추가하지 않는다

- 게이트가 꺼진 phase 이고, `typecheck`·`lint` 는 엄격 타입 적용이 끝날 때까지 실패하는 명령이다. 측정은 `pnpm exec <bin>` 으로 한다.
- 추가할 때의 이름 규칙 [권장]: 작업 이름(`typecheck`, `lint`, `knip`)을 쓰고 변형은 콜론으로 붙인다(`lint:<변형>`). `typecheck`·`knip` 은 typescript-eslint·vitest 저장소와 knip 공식 문서 관행이다. `jscpd` 이름은 표준이 없다 **[사용자 확인 필요]**. 기존 `build-dev` 하나만 하이픈인데, 계약 테스트와 README 가 이 이름을 단언하므로 지금은 바꾸지 않는다.
- 계약에 걸리지 않는 조건 [사실, 파일 판독]:
  - `pre*`/`post*` 스크립트를 만들지 않는다. pnpm `enablePrePostScripts` 기본 true 이고 `test-selection.contract.test.mjs` 가 pre/post 키까지 따라간다.
  - 훅·CI 에서 닿는 경로에 `test:harness` 를 넣지 않는다.
  - `summary`·`feeds`·`wiki`·`build`·`build-dev`·`prepare` 값을 건드리지 않는다(`cli-contract.test.mjs`, `summary.artifact-set.test.mjs`, `git-hooks.contract.test.mjs`).
- scripts 를 추가하면 knip 이 그 명령의 바이너리·entry 를 사용 근거로 해석하므로 knip 결과가 바뀐다. 측정 전후로 scripts 를 바꾸지 않는다 [S30].
- 도구 설정 파일(lint-staged·secretlint·knip·jscpd)도 Phase 1 에 커밋하지 않길 권한다. entry 확장자와 glob 이 다음 phase 에서 바뀌어 개정이 반복된다. 이름은 그때 정한다. 후보: `knip.config.ts`, `lint-staged.config.ts`(package.json 키는 쓰지 않는다. 탐색 1순위라 설정 파일보다 우선한다), `.jscpd.json`, `.secretlintrc.json` [S30][S31][S32][S33].

---

## 8. 커밋 분할·롤백 — 권장

| 순서 | 커밋(예)                           | 내용                                                                                      | 통과 조건                                                                     |
| ---- | ---------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| C0   | `docs(P1): …`                      | plan 작성                                                                                 | —                                                                             |
| C1   | `chore(node): …`                   | `engines >=24.12.0`, CI `node-version: 24`, CI 주석                                       | 기존 테스트·계약 그대로 통과(런타임 무변경)                                   |
| C2   | `chore(deps): …`(3.3 안 A 채택 시) | `savePrefix: ''`, 기존 13개 정확 고정(해석 불변)                                          | `pnpm install --frozen-lockfile` 통과                                         |
| C3   | `chore(deps): …`                   | 도구 설치: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`(allowBuilds) 원자 커밋 | `--frozen-lockfile`·`strictDepBuilds` 통과, 호스트에서 `pnpm install` 후 확인 |
| C4   | `chore(lint): …`                   | `tsconfig.json`, ESLint 설정(+ 파생 진입점)                                               | 기존 테스트 전량 통과(tsconfig 가 vitest 에 영향 없음, 5.5절)                 |
| C5   | `docs(P1): …`                      | 측정 결과·결정 반영                                                                       | —                                                                             |

- 엔진 상향(C1)은 실제로 설치를 막지 않으므로 순서 의존은 약하다(3.4절). lint-staged(`>=22.22.1`)·unicorn(`>=22`)과의 정합을 위해 C1 을 C3 보다 먼저 둔다.
- 각 커밋은 의존성 매니페스트·설정 변경이라 프로젝트 규칙상 해당 도구를 전체 실행한다: `pnpm install --frozen-lockfile`, `pnpm test`, `pnpm run test:harness`(package.json·CI·훅 계약이 이쪽에 있다), `pnpm run format:check`. 새 설정 파일은 Prettier 대상이므로 포맷한 뒤 커밋한다.
- README 의 "이 리포는 eslint 를 쓰지 않는다" 문장은 C4 시점에 사실과 어긋난다. C4 에서 최소 문장(도입 진행 중, 게이트 없음)으로 바꿀지, 문서 정리 phase 까지 둘지 정한다 **[사용자 확인 필요]**. 그 밖의 문서에는 Node 버전 언급이 없다(README, 가이드 문서, AGENTS.md, scripts, harness, `.husky`).
- 롤백:
  - C1·C4 는 `git revert` 로 끝난다(런타임·의존성 무변경).
  - C3 은 `git revert` 후 컨테이너와 호스트 각각에서 `pnpm install` 을 다시 실행한다(named volume 의 `node_modules` 는 커밋과 따로 남는다).
  - 설치 실패가 변경 취소를 뜻하지는 않는다. 빌드 승인 오류는 manifest·lockfile·`pnpm-workspace.yaml` 처리 뒤에 나므로, 실패 뒤에도 세 파일의 diff 를 확인하고 `git checkout -- package.json pnpm-lock.yaml pnpm-workspace.yaml` 로 되돌린다.

---

## 9. 호스트(Windows) 기준선 메모

- `node -v` 확인은 필수다. `engines` 는 경고만 낸다(3.4절).
- 테스트 설정의 `GIT_CONFIG_GLOBAL=/dev/null`·`GIT_CONFIG_SYSTEM=/dev/null`: Git for Windows 는 `mingw_open`·`mingw_fopen` 에서 경로 `/dev/null` 을 `nul` 로 바꾼다. 따라서 git 이 설정 파일을 열 때 빈 장치로 읽힐 것으로 본다 [S34][추론]. 실제 통과 여부는 사용자 실행 결과가 정본이다. `sh` 로 `.husky/pre-push` 를 띄우는 테스트는 Git Bash 의 `sh` 가 PATH 에 있어야 한다 [추론].
- 네이티브 바이너리: jscpd(`jscpd-windows-x64-msvc`)와 unrs-resolver(`@unrs/resolver-binding-win32-x64-msvc`)는 optionalDependencies 로 호스트 전용 바이너리를 받는다. `node_modules` 를 환경 간에 복사·공유하지 않는다. unrs postinstall 을 거부하므로 호스트에서 import-x 규칙이 로드되는지 한 번 확인한다. 서명 없는 Rust 바이너리에 대한 Defender/SmartScreen 반응은 미확인이다.
- 설치 커밋 뒤 호스트에서도 `pnpm install` 이 필요하다. 안 하면 훅에서 `node_modules/.bin` 바이너리를 찾지 못한다(127).

---

## 10. 실행 시 함정 (GOTCHA)

1. `allowBuilds` 를 쓰기 전에 설치하면 pnpm 이 `pnpm-workspace.yaml` 에 `unrs-resolver: set this to true or false` 를 써 넣고 실패한다. 미리 `false` 를 적는다.
2. 1일이 안 된 버전(오늘 기준 secretlint 13.1.0)을 정확 지정하면 `minimumReleaseAgeExclude` 가 자동 추가된다. `minimumReleaseAge: 1440` 을 "설명용"으로 적으면 strict 가 켜져 CI 설치가 실패할 수 있다.
3. `engines >=24.12.0` 은 Node 22 설치를 막지 않는다(경고 후 exit 0). 공식 문서 문장과 실제 동작이 다르다.
4. `typescript`·`@types/node`·`vitest` 는 dist-tag `latest` 가 각각 7.0.2·26.6.5·5.0.5 다. 버전 없이 `pnpm add typescript` 하거나 `pnpm update --latest` 하면 지원 범위를 벗어난다. typescript-eslint peer 는 `<6.1.0` 이다.
5. `lib` 에 `ESNext.Collection` 을 넣으면 Node 24 에 없는 `Map.prototype.getOrInsert` 가 타입 검사를 통과한다.
6. `.ts` 만 가리키는 `include` 는 `.ts` 0개인 Phase 1 에서 TS18003 으로 실패한다. 디렉터리 양성 목록을 쓴다.
7. `tsc <파일>`(tsconfig 가 있는 위치)은 TS6 에서 TS5112 로 실패한다. 측정은 `tsc -p`. lint-staged 에서 `tsc` 를 파일 인자와 함께 부르는 구성도 같은 이유로 깨진다.
8. 측정용 tsconfig 를 `tsconfig.json` 외 이름으로만 두면 `projectService`·VS Code 가 찾지 못한다.
9. `eslint.config.ts` 는 jiti 없이 로드되지 않는다(knip 이 전이로 가져오는 jiti 에 기대지 않는다). JS·TS 설정이 같이 있으면 JS 가 이긴다.
10. `eslint -c` 를 쓰면 `files`·`ignores` 기준이 CWD 다. 저장소 루트에서 실행한다.
11. `eslint .` 는 `.gitignore` 를 반영하지 않아 `logs/coverage` 생성물과 `.claude`·`.devcontainer` 의 `.mjs` 까지 린트한다. `--fix` 는 그것들을 고친다.
12. `disableTypeChecked` 는 typescript-eslint 규칙만 끈다. 다른 플러그인의 타입 인식 규칙은 파생 설정에서 따로 끈다.
13. typescript-eslint Getting Started 의 `files: ['**/*.{js,ts}']` 를 복사하면 `.mjs` 가 빠진다.
14. jscpd 5 에는 `--gitignore` 가 없다(기본 존중, `--no-gitignore` 만 있음). `--format` 은 출력 형식이 아니라 스캔 언어다. 출력은 `--reporters json`.
15. knip 측정 직전에 `package.json` scripts 를 바꾸면 knip 결과가 바뀐다. 아직 배선되지 않은 도구가 미사용으로 잡힌다.
16. 측정 스크립트를 `scripts/` 에 두면 coverage 분모와 knip·이름 규칙 대상이 된다.
17. `pre*`/`post*` 이름의 scripts 는 pnpm 이 자동 실행하고 계약 테스트가 추적한다.
18. 설치 커밋 뒤 호스트에서 `pnpm install` 을 하지 않으면 바이너리를 못 찾는다(named volume 분리).
19. unicorn recommended 는 코어 규칙 5개를 끄고 `globals.builtin` 을 넣는다. 이후 "활성 규칙 = 판정표" 대조에서 이 효과를 반영해야 한다.

---

## 11. 사용자 확인 필요

1. **`lib` 수정안**: 안 1(`es2024` + `ES2025.Collection`·`ESNext.Array`·`ESNext.Error`·`ES2025.Iterator`·`ES2025.Promise`, 권장) 또는 안 2(`es2025` + `ESNext.Array`·`ESNext.Error`). 현 기본안은 `getOrInsert` 를 허용하므로 그대로 두는 것은 권하지 않는다.
2. **ESLint 설정 파일 형식**: `eslint.config.ts` + `jiti@2.7.0`(거버넌스 권장) 또는 `eslint.config.mjs`(툴링 조사 권장). 파생 진입점 이름(`eslint.untyped.config.<ext>` 권장)도 함께 정한다.
3. **정확 고정 범위**: 안 A(전부 고정 + `savePrefix: ''`, 이 phase 범위 확장) 또는 안 B(새 도구만 `-E`, 혼재를 문서화).
4. **`engineStrict: true` 도입 여부**: 설치 단계에서 Node 하한을 강제할지(devDependency engines 불일치도 실패로 바뀜), 사람이 `node -v` 로 확인하는 것으로 둘지.
5. **`allowBuilds` 값**: `unrs-resolver: false`(권장, 최소 권한) 또는 `true`(napi-postinstall 일반 안내의 "안전한 기본"). 이름 단위와 버전 단위 중 어느 것으로 둘지도 정한다.
6. **측정 범위**: harness 포함(보호 해제 상태 확인), 커버리지 대조·시크릿 이력 스캔·harness checkJs 를 이번 phase 에 넣을지.
7. **README 의 "eslint 를 쓰지 않는다" 문장**: 설정 도입 커밋에서 최소 수정할지, 문서 정리 phase 까지 둘지.
8. **scripts 이름**: `jscpd` 스크립트 이름과 scripts 추가 시점. `build-dev` → `build:dev` 통일을 후속으로 기록할지와 그 위치.
9. **설정 파일 주석 언어**: 저장소에 영어(`pnpm-workspace.yaml`, `.prettierignore`)와 한국어(`ci.yml`, `.husky/pre-push`, `vitest.config.js`)가 섞여 있다. 새 주석은 "같은 파일의 기존 언어"를 따르길 권하며, 저장소 단위 통일은 별도 판단이다.

---

## 12. 미확인 (Phase 1 첫 설치·첫 실행에서 확인)

- 새 설치 묶음의 전이 의존성 중 unrs-resolver 외의 빌드 스크립트 유무(최종 정본은 첫 설치의 ignored builds 출력).
- 호스트(Windows)에서 unrs 바인딩·jscpd 바이너리 로드, Defender/SmartScreen 반응, `GIT_CONFIG_GLOBAL=/dev/null` 단언과 `sh` 기반 훅 테스트의 실제 통과.
- `eslint.config.ts` 를 jiti 로 로드할 때 `tsconfigRootDir: import.meta.dirname`(또는 자동 추론)의 동작, 플러그인 타입이 `defineConfig` 와 맞는지(`tsc` 로 확인).
- knip 이 jiti(런타임 로드되는 선택 peer)를 미사용으로 보고하는지. 보고되면 `ignoreDependencies` 가 필요한데, 이것은 억제 수단이므로 예외 원장 대상이다.
- knip `--config <절대경로>` 사용 시 패턴 기준 경로.
- unicorn recommended·unopinionated 규칙 수(정적 집계 336/235)의 `--print-config` 재확인.
- ubuntu-24.04 러너에서 `node-version: 24` 가 실제로 고르는 버전(명세상 24.21.0, 단일 출처). job 로그로 확인한다.
- 실제 측정값 전부(tsc·ESLint 시간, 위반 수, knip·jscpd 수치).

---

## 13. 출처 (확인일 2026-10-26)

성격: 공식=공식 문서, 저장소=유지보수 저장소(소스·릴리스·README·이슈), 레지스트리=npm 메타데이터, 배포물=레지스트리 tarball 판독, 실측=스크래치 실행, 보조=커뮤니티·타 도구 문서.

| ID  | 출처                                                                                                                                                                                                                                                                                                                                                                                                           | 성격          | 확인한 사실                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------- |
| S1  | npm registry: `npm view <pkg>@<ver> --json`(peerDependencies, engines, deprecated, scripts, time, dist-tags), https://registry.npmjs.org/                                                                                                                                                                                                                                                                      | 레지스트리    | 2절 버전·발행일·peer·engines·설치 스크립트                                                          |
| S2  | GitHub 저장소 메타데이터(archived, pushed_at): microsoft/TypeScript, eslint/eslint, typescript-eslint/typescript-eslint, sindresorhus/eslint-plugin-unicorn, un-ts/eslint-plugin-import-x, vitest-dev/eslint-plugin-vitest, lint-staged/lint-staged, secretlint/secretlint, webpro-nl/knip, kucherenko/jscpd, un-ts/napi-postinstall; eslint-community/eslint-plugin-eslint-comments 릴리스 v4.8.1(2026-09-12) | 저장소        | 모두 archived 아님, 최근 활동                                                                       |
| S3  | https://pnpm.io/settings/build#allowbuilds · https://pnpm.io/cli/approve-builds                                                                                                                                                                                                                                                                                                                                | 공식          | `allowBuilds` 형식, `strictDepBuilds` 기본 true                                                     |
| S4  | https://github.com/pnpm/pnpm/releases/tag/v11.0.0 · https://pnpm.io/blog/releases/11.0                                                                                                                                                                                                                                                                                                                         | 저장소/공식   | 이전 빌드 설정 제거, `.npmrc` 는 인증·레지스트리만                                                  |
| S5  | pnpm 11.2.2 배포물 `dist/pnpm.mjs`(corepack 캐시): `handleIgnoredBuilds`·`writeIgnoredBuildsToAllowBuilds`, `packageIsInstallable`·`checkEngine`·`findWorkspaceProjects`, `createMinimumReleaseAgeHandler`·`pickImmatureEntries`, `ADDING_TO_ROOT` 조건 · https://github.com/pnpm/pnpm/blob/v11.2.2/config/reader/src/index.ts                                                                                 | 배포물/저장소 | placeholder 기록, 루트 engines 경고, 미성숙 버전 자동 예외, `-w` 불필요                             |
| S6  | https://pnpm.io/settings/dependency-resolution#minimumreleaseagestrict                                                                                                                                                                                                                                                                                                                                         | 공식          | 명시 설정 시 strict 자동 활성                                                                       |
| S7  | https://pnpm.io/cli/add#--save-exact--e · https://pnpm.io/settings/other#saveprefix · https://pnpm.io/package_json#devenginesruntime                                                                                                                                                                                                                                                                           | 공식          | `-E`, `savePrefix`, `devEngines.runtime`                                                            |
| S8  | https://pnpm.io/settings/cli#enginestrict                                                                                                                                                                                                                                                                                                                                                                      | 공식          | "프로젝트 engines 불일치는 항상 실패" 문장(11.2.2 구현·실측과 불일치)                               |
| S9  | https://github.com/un-ts/napi-postinstall (README, v0.3.4 `src/index.ts`)                                                                                                                                                                                                                                                                                                                                      | 저장소        | 바인딩이 있으면 no-op, legacy npm 용 보조, "Leaving install scripts enabled is the safe default"    |
| S10 | https://github.com/unrs/unrs-resolver/issues/193                                                                                                                                                                                                                                                                                                                                                               | 저장소(이슈)  | 유지보수자: pnpm 에서는 무시해도 안전                                                               |
| S11 | `unrs-resolver@1.12.2` tarball(`postinstall.js`, `package.json` optionalDependencies)                                                                                                                                                                                                                                                                                                                          | 배포물        | postinstall 내용, 바인딩 22종                                                                       |
| S12 | https://github.com/actions/setup-node (releases v7.0.0·v7.1.0, `action.yml`·`src/cache-utils.ts`·`docs/advanced-usage.md` @ 8207627…) · https://github.com/pnpm/action-setup/releases/tag/v6.1.0                                                                                                                                                                                                               | 저장소        | SHA=v7.0.0, `check-latest` 기본 false, 캐시 키, `node-version-file` 해석                            |
| S13 | https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md                                                                                                                                                                                                                                                                                                                          | 저장소        | 캐시 Node 24.21.0(단일 출처)                                                                        |
| S14 | https://www.typescriptlang.org/docs/handbook/release-notes/typescript-6-0.html · https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/ · https://github.com/microsoft/TypeScript/issues/63330                                                                                                                                                                                                   | 공식/저장소   | 6.0 기본값 변경, 발표문의 `module` 설명 오류                                                        |
| S15 | `typescript@6.0.3` tarball(`lib/` 파일 목록, `typescript.js` 의 `libEntries`·`targetOptionDeclaration`·`strict` 선언) · https://github.com/microsoft/TypeScript/tree/v6.0.3/src                                                                                                                                                                                                                                | 배포물/저장소 | lib 별칭, `esnext.collection` 의 `getOrInsert`, target 기본 ES2025, strict 기본 true, 지원 확장자   |
| S16 | https://www.typescriptlang.org/tsconfig/ (include, allowJs, checkJs, allowImportingTsExtensions, rewriteRelativeImportExtensions) · https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-7.html                                                                                                                                                                                             | 공식          | include 디렉터리 규칙, `.mjs` ESM 판정, TS5096 조건                                                 |
| S17 | https://typescript-eslint.io/troubleshooting/typed-linting/ · https://typescript-eslint.io/packages/parser/#projectservice · https://github.com/typescript-eslint/typescript-eslint/blob/main/tsconfig.repo-config-files.json                                                                                                                                                                                  | 공식/저장소   | projectService 는 `tsconfig.json`/`jsconfig.json` 만, `allowDefaultProject` 제약, include 우선 권고 |
| S18 | https://typescript-eslint.io/users/configs/#disable-type-checked · `@typescript-eslint/eslint-plugin@8.72.0` tarball `dist/configs/flat/disable-type-checked.js`                                                                                                                                                                                                                                               | 공식/배포물   | 63개 off, parserOptions 3개                                                                         |
| S19 | https://typescript-eslint.io/getting-started/                                                                                                                                                                                                                                                                                                                                                                  | 공식          | `eslint.config.mjs` 예시, `@eslint/js` 설치                                                         |
| S20 | https://eslint.org/docs/latest/use/configure/configuration-files#typescript-configuration-files · https://eslint.org/docs/latest/use/migrate-to-10.0.0                                                                                                                                                                                                                                                         | 공식          | jiti ≥2.2.0, unstable 플래그, JS 우선, v10 설정 탐색                                                |
| S21 | `eslint@10.13.0` tarball `lib/config/config-loader.js` · https://github.com/eslint/eslint/blob/v10.13.0/lib/shared/flags.js                                                                                                                                                                                                                                                                                    | 배포물/저장소 | 플래그 없으면 jiti 경로, 버전 검사                                                                  |
| S22 | https://vite.dev/guide/features#typescript · https://vite.dev/config/#config-loading · https://github.com/vitejs/vite/blob/v8.1.4/packages/vite/src/node/plugins/oxc.ts · …/config.ts                                                                                                                                                                                                                          | 공식/저장소   | tsconfig 반영 범위, Oxc 필터, 설정 로더 `tsconfig: false`                                           |
| S23 | https://github.com/vitest-dev/vitest/blob/v4.1.10/packages/vitest/src/node/plugins/index.ts · https://vitest.dev/config/typecheck · https://vitest.dev/config/coverage                                                                                                                                                                                                                                         | 저장소/공식   | Oxc target node18, typecheck 기본 꺼짐, coverage include 동작                                       |
| S24 | https://nodejs.org/docs/latest-v24.x/api/typescript.html                                                                                                                                                                                                                                                                                                                                                       | 공식          | Node 권장 tsconfig                                                                                  |
| S25 | https://github.com/tsconfig/bases (`bases/node24.json`, `bases/node-ts.json`)                                                                                                                                                                                                                                                                                                                                  | 저장소        | node24 24.0.5 내용, node-ts 3개 옵션                                                                |
| S26 | https://eslint.org/docs/latest/extend/custom-rules#profile-rule-performance · https://eslint.org/docs/latest/extend/stats · https://eslint.org/docs/latest/use/command-line-interface · https://eslint.org/docs/latest/use/formatters/#json                                                                                                                                                                    | 공식          | `TIMING`, `--stats`, `--concurrency` 기본 off, JSON 구조                                            |
| S27 | https://github.com/microsoft/TypeScript/wiki/Performance · https://www.typescriptlang.org/tsconfig/diagnostics.html                                                                                                                                                                                                                                                                                            | 저장소/공식   | `--extendedDiagnostics`·`--generateTrace`                                                           |
| S28 | `eslint-plugin-unicorn@79.0.0` tarball(`index.js`, `configs/`, `rules/*.js`) · https://github.com/sindresorhus/eslint-plugin-unicorn                                                                                                                                                                                                                                                                           | 배포물/저장소 | 프리셋 구성, 규칙 수, deprecated 이름 변경, 코어 규칙 off                                           |
| S29 | https://github.com/prettier/eslint-config-prettier/blob/v10.1.8/index.js                                                                                                                                                                                                                                                                                                                                       | 저장소        | unicorn 서식 규칙 4개                                                                               |
| S30 | https://knip.dev/overview/configuration · https://knip.dev/explanations/entry-files · https://knip.dev/features/script-parser · https://knip.dev/reference/plugins/vitest · https://knip.dev/features/reporters · https://knip.dev/features/rules-and-filters · https://knip.dev/reference/cli                                                                                                                 | 공식          | 기본 패턴, scripts 파싱, `--config` 인자, JSON reporter, `warn`, 종료 코드                          |
| S31 | https://jscpd.dev/reference/cli · https://jscpd.dev/reference/supported-formats · https://jscpd.dev/reference/reporters/json · https://jscpd.dev/reference/config-file · https://github.com/kucherenko/jscpd/blob/v5.4.2/README.md                                                                                                                                                                             | 공식/저장소   | v5 옵션, `--no-gitignore`, 형식·확장자, JSON 스키마                                                 |
| S32 | https://github.com/lint-staged/lint-staged (README, `lib/configFiles.js` @ v17.6.0)                                                                                                                                                                                                                                                                                                                            | 저장소        | 설정 탐색 순서, `.ts` 설정                                                                          |
| S33 | https://github.com/secretlint/secretlint (README)                                                                                                                                                                                                                                                                                                                                                              | 저장소        | `.secretlintrc.{json,yml,js}`, `--init`(단일 출처)                                                  |
| S34 | https://github.com/git/git/blob/master/compat/mingw.c · https://github.com/git-for-windows/git/blob/master/compat/mingw.c · https://github.com/git/git/commit/98d9b23e90510c5acafa2ebc9463cc2293f40df0                                                                                                                                                                                                         | 저장소        | `/dev/null` → `nul` 변환                                                                            |
| S35 | https://eslint.org/docs/latest/use/configure/ignore                                                                                                                                                                                                                                                                                                                                                            | 공식          | 기본 무시 경로, `includeIgnoreFile`·`globalIgnores`                                                 |
| S36 | 스크래치 실측(2026-10-26, Node 24.22.1): 런타임 API 존재, TS 6.0.3 `--listFilesOnly`·TS18003·TS2550·TS5112, pnpm 11.2.2 engines 경고/strict 실패                                                                                                                                                                                                                                                               | 실측          | 5.2·5.3·3.4절                                                                                       |
| S37 | https://docs.renovatebot.com/dependency-pinning/                                                                                                                                                                                                                                                                                                                                                               | 보조          | 앱은 모든 의존성 고정 권장                                                                          |

---

## 14. 조사 기록

**DoD**

- 확인할 것: (1) 고정 대상 버전·발행일·peer·상태·`minimumReleaseAge` 적합성, (2) pnpm 11 빌드 스크립트 설정·`strictDepBuilds`·unrs postinstall 필요성·정확 고정 방식, (3) TS 6.0 기본값·`.mjs` 측정 구성·tsconfig 배치·Vitest 영향, (4) ESLint 설정 형식·비타입 파생·`projectService`, (5) 측정 방법(tsc·ESLint·unicorn·`noPropertyAccessFromIndexSignature`·knip·jscpd)과 scripts·산출물 위치, (6) CI Node·setup-node·engines 효과, (7) 대안, 자율 항목(설치 순서·커밋 분할·롤백·호스트 함정).
- 확인하지 않을 것: 실제 측정 실행, 저장소 파일 변경·설치, 규칙 개별 on/off 판정과 판정표, 개명 전략, 예외 원장, 훅·CI 게이트 배선, gitleaks, Windows CI, 이미 확인된 사실(Node 24.12 type stripping stable, TS 7 비호환 등)의 재조사.

**DoD 채점**

| 항목 | 판정 | 근거                                                                                      |
| ---- | ---- | ----------------------------------------------------------------------------------------- |
| (1)  | 충족 | 레지스트리·저장소 메타데이터 직접 조회(2절)                                               |
| (2)  | 충족 | 위임 결과와 pnpm 11.2.2 배포물 소스·실측이 일치(3절). 전이 의존성 전수는 첫 설치로 이관   |
| (3)  | 충족 | 위임 결과 + TS 6.0.3 tarball·스크래치 실측(5절)                                           |
| (4)  | 부분 | 사실은 충족(6.1·6.3절). 형식 선택은 위임 간 권장이 갈려 사용자 확인으로 남김              |
| (5)  | 충족 | 위임 결과 + unicorn tarball 정적 집계(7절). 규칙 수는 실행 재확인 권장                    |
| (6)  | 충족 | 위임 결과 + 빈 프로젝트 실측(3.4·4절)                                                     |
| (7)  | 충족 | `@tsconfig/*`, `allowDefaultProject`, knip 플러그인, `es2025` 단순화안(5.6·6.4·7.6·5.2절) |
| 자율 | 충족 | 설치 순서(3.5), 커밋·롤백(8), 호스트 메모(9)                                              |

**위임과 교차 검증**

- 위임 4건(병렬): 거버넌스 가이드(실무 규칙), pnpm·CI 조사(Codex sol, high), TS·ESLint 설정 조사(Codex sol, high), 측정 도구 조사(Codex luna, high). 레지스트리 조회, GitHub 상태, tarball 판독, 스크래치 실측은 직접 했다.
- 충돌과 해소:
  - **루트 engines 불일치**: 거버넌스는 공식 문서대로 "항상 실패"로 봤다. pnpm·CI 조사는 소스대로 "기본은 경고"로 봤다. 빈 프로젝트 실측으로 경고(exit 0)를 확인했다. 사실 판정이라 실측을 따르고, 공식 문서와의 불일치를 기록했다.
  - **ESLint 설정 형식**: 거버넌스는 `.ts`+jiti, TS·ESLint 조사는 Phase 1 `.mjs` 를 권했다. 도메인 판단이 갈렸으므로 뒤집지 않고 양쪽을 병기해 사용자 확인으로 넘겼다.
  - **secretlint 버전**: 13.0.7(거버넌스)과 13.1.0 예시(pnpm 조사)가 갈렸다. `minimumReleaseAge` 사실에 근거한 시점 규칙으로 정리했다.
  - **측정 도구 조사의 ".husky/pre-commit 없음" 진술**은 저장소 파일을 직접 읽어 반증했다(파일은 있고 `node scripts/check-doc-ids.mjs` 한 줄이다). 위임 샌드박스의 접근 문제로 본다.
  - **`ESNext.Collection` 문제**는 TS·ESLint 조사와 직접 실측이 독립적으로 같은 결론에 이르렀다.
- 도구 사정: 거버넌스 위임에서는 Context7 할당량 초과와 Exa 한도로 GitHub MCP·WebFetch 를 썼다. Codex 위임에는 MCP 가 연결돼 있지 않아 웹 열람·공식 문서·배포 파일로 조사했다.

**루프 횟수와 종결 사유**: 루프 0회(1회차 위임 → 교차 검증 → 종료). DoD 가 (4)의 결정만 남기고 충족됐다. 남은 것은 사용자 결정(11절)과 첫 설치·실행에서만 확인할 수 있는 항목(12절)이라 추가 조사로 해소되지 않는다.
