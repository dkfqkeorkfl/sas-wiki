# P6 게이트 승격 — 구현 리서치

기준: 브랜치 `feat/common-harness-adoption`, HEAD `213a7d4`, 공용 하네스 `@sas/eslint-plugin-common-ts` `c0a6e91`(설치본 `harness/common-ts`, GitHub `dkfqkeorkfl/sas-devc` main HEAD 와 같은 SHA). 측정은 스크래치패드의 Linux 클론(Node 24.22.1, pnpm 12.16.1, git 2.51.1, 16코어)에서만 했다. `--update-baseline` 과 뮤테이션은 실행하지 않았다.

표기: **[사실]** 실측·원문 확인, **[추론]** 사실에서 이끈 판단, **[의견]** 권고, **[거버넌스]** 거버넌스 가이드의 판정(컨벤션/표준/관행 근거를 함께 적음).

방법: 측정·로컬 대조는 직접 했다. 외부 근거(jscpd·knip·git·import-x)는 리서치 에이전트, 기준 구현(sas-devc·sas-memo) 실물 대조는 별도 에이전트, 공용 하네스 `suppression-settings`·`suppression-invocations`·승인 파일 계약의 표현 범위는 Codex(Sol, high), 실무 규칙 채택 여부는 거버넌스 가이드에 맡겨 교차 확인했다. Context7 은 월 한도 초과로 쓰지 못해 GitHub MCP·공식 문서 원문·설치본으로 대체했다.

## 1. 요약

### 1.1 핵심 사실

- **knip 현황은 37+25건이다.** 호출 측이 적은 "unused exports 7·types 14" 는 **파일 수**다. 항목 수는 unused exports 37개(7파일), unused exported types 25개(14파일)다. 이 중 exports 30개·types 25개는 같은 파일 안에서만 쓰이고, 완전 미사용은 test-utils 의 7개뿐이다(2장).
- **jscpd 13건 중 5건은 벤더 사본끼리의 중복이다.** `.jscpd.json` 의 `pattern` 이 루트에 고정되지 않아 `.claude/skills/**/scripts/*.mjs` 와 `sas-devc/.claude/skills/**` 가 스캔된다. 소유 범위로 좁히면 8건(0.77%)이다(3장).
- **jscpd 5.x 에 공식 baseline 이 있다.** 설정 키 `baseline`·`failOnNewClones`, 갱신은 CLI 전용 `--update-baseline`. 지문은 조각 내용 해시라 줄 이동·파일 이름 변경에 강하다. 클론의 SARIF 지문으로 만든 모의 baseline 으로 실측: 8건 모두 담으면 exit 0, 1건 빼면 `ERROR: jscpd found 1 new clones not in the baseline (allowed: 0)` exit 1. baseline 파일이 없으면 exit 1(3.2).
- **`import-x/no-cycle` 위반은 0건이고 비용은 약 +15%다**(lint 36.7초 → 42.3초, 같은 부하 조건 교대 측정). 실제 순환 probe 는 검출됐다(6장).
- **sas-devc 의 jscpd 는 게이트가 아니다.** `dup:report` 는 `exitCode`·`threshold`·`baseline` 이 없어 중복이 있어도 0 으로 끝난다(추론, 설정 근거). baseline 게이트는 이 저장소가 처음이다(3.5).
- **공용 `suppression-settings` 는 설정 약화의 일부만 판정한다.** knip `/ignore*` 4종·jscpd `/ignore`·`/minTokens` 류·secretlint `/ignore`·allows·disabled 를 다루고, knip `rules` 하향·`ignore` 키 존재·jscpd `baseline`/`failOnNewClones`·5개 도구 벤더 목록 일치·preset 유지는 다루지 않는다. knip TS·jscpd·secretlint·prettier 설정 수집기도 없어 소비자가 값을 공급한다(7장).
- **공용 `suppression-invocations` 는 확장자 없는 Husky 훅과 CI YAML 을 0건으로 통과시킨다.** `tsc --noEmit false` 통과, secretlint 13 의 `--secretlintrc` 류 미인식, `common-ts` 서브커맨드 미인식 결함이 있다(8장).
- **지금 게이트 순서·인자 단언은 자동으로 돌지 않는다.** `gitHooks.contract`·`ciPipeline.contract` 는 `harness/wiki-documents/__tests__` 의 `.contract` 라 수동 `test:harness` 에서만 실행된다(8.3).
- **사용자 전역 ignore 는 `GIT_CONFIG_GLOBAL=/dev/null` 로 막히지 않는다**(실측). `--exclude-per-directory=.gitignore` 가 문서화된 옵션만으로 막는다(9장).
- **v9fs pre-commit 48초를 줄일 공용 수단은 지금 없다.** `copy run` 은 서브모듈이 있으면 오류(sas-devc #65)이고 경로 지정 커밋의 임시 인덱스를 보지 못한다(10장).

### 1.2 핵심 권고

- knip: 같은 파일 안에서만 쓰는 export 55개는 `export` 를 떼고 완전 미사용 7개는 지운다. 정리 뒤 모든 유형 error 로 바로 게이트한다. `treatTagHintsAsErrors: true` 추가(sas-devc 일치). `ignoreExportsUsedInFile`·태그·`cycles` 는 쓰지 않는다 [거버넌스].
- jscpd: `.jscpd.json` 에 `baseline: "harness/enforce/jscpd.baseline.json"`, `failOnNewClones: 0`, `failOnEmpty: true` 를 넣고 `threshold`·`exitCode` 는 쓰지 않는다. 범위를 소유 경로로 좁혀 벤더 5건은 baseline 이 아니라 범위로 해결한다. 제품↔test-utils 2건은 baseline 전에 정리한다 [거버넌스].
- pre-push: typecheck → lint:strict → format:check → knip → jscpd → secretlint → test(sas-devc 순서). CI: secretlint → format → lint:strict → knip → jscpd → typecheck → test:coverage → build(sas-memo 순서) + 우리 고유 단계 유지 [거버넌스].
- `lint:strict` 를 sas-devc 형태로 도입하고 pre-push·CI 는 `lint` 대신 `lint:strict` 를 쓴다(eslint.config.ts 변경은 사용자 적용) [거버넌스].
- 설정 약화 가드는 공용 `checkSuppressionSettings` + 새 `harness/enforce/settings.grants.json`(config·pathClass)을 정본으로, 공용이 못 하는 부분은 카나리(실제 설정으로 도구를 돌려 동작 확인)와 관계 단언으로 쓴다. 인자 약화 가드는 `harness/enforce/__tests__/suppressionTools.guard.source-scan.test.ts` 로 자동 집행하고 `gitHooks.contract` 의 changeDetectorTest 를 대체한다 [거버넌스].
- 추적 중인 gitignore 대상 검사는 `git ls-files -z --cached --ignored --exclude-per-directory=.gitignore` 의 빈 출력으로 판정한다 [거버넌스].
- pre-commit 은 현 구성 유지 + 상류 성능 개선 제안을 권한다(빼면 표지로 시크릿을 숨긴 커밋이 로컬에 생길 수 있다).

## 2. knip 승격 (조사 1)

### 2.1 현황 측정 [사실]

명령: 클론에서 `pnpm exec knip`(현 `knip.config.ts`), exit 1, 2.6초. 비교용으로 같은 설정에 `ignoreExportsUsedInFile: true` 만 더한 임시 JSON 설정(측정 뒤 삭제)으로 다시 돌렸다.

| 유형                  | 항목 | 파일 | `ignoreExportsUsedInFile: true` 일 때 |
| --------------------- | ---- | ---- | ------------------------------------- |
| Unused exports        | 37   | 7    | 7                                     |
| Unused exported types | 25   | 14   | 0                                     |

- 호출 측 숫자 7·14 는 JSON reporter 의 `issues[]`(파일 단위 원소) 개수와 같다 [추론].
- 같은 파일 안에서만 쓰이는 것: exports 30개, types 25개 전부.
- 완전 미사용 7개(모두 `scripts/test-utils/**`): `driftedVault.ts` `HEALTHY_PATH`·`seedDraftRefVault`, `pollutedVault.ts` `CONTROL_PATH`·`writeMissingTypeDoc`·`writeInvalidIdDoc`·`writeCreatedResidueDoc`, `tmpGitVault.ts` `readDoc`.
- 제품 코드 쪽은 `scripts/lib/ignore.ts` `IGNORE_FEEDS_FILE`(같은 파일 l.67·99·103·108 에서 사용)와 타입 9개(`harness/wiki-documents/documentIntegrity.ts` `DeadlinkSeverity`·`Deadlink`, `scripts/lib/feed.ts` `UnpublishedFeedCommit`·`FeedWarning`, `feedSurvival.ts` `FeedRefReason`, `headState.ts` `HeadDocRef`·`HeadDoc`, `payloads.ts` `BodySource`, `wikilinkPlugin.ts` `WikiLinkTarget`).
- `tsconfig.json` 에 `declaration` 이 없다(`noEmit: true`). 시그니처에 쓰이는 타입의 export 를 떼도 타입 오류가 나지 않는다.
- 같은 파일 사용 예: `ID_HEALTHY` 는 `scripts/` 전체에서 `driftedVault.ts` 안에만 8회 나온다(`git grep -c`).

전체 목록은 `pnpm exec knip` 출력 그대로다(항목별 처리는 2.3).

### 2.2 외부 근거 [사실]

- `rules` 값은 `error`·`warn`·`off`. 기본은 모든 유형 error, `cycles` 만 warn. 종료 코드는 `rules[group] === 'error'` 인 유형의 건수만 센다(`packages/knip/src/cli.ts`, `knip@6.43.0`). warn 유형은 출력되지만 종료 코드에 영향이 없다. 출처: https://knip.dev/features/rules-and-filters, 위 소스.
- knip 에는 baseline 이 없다. 점진 도입은 `rules` 의 warn→error 와 `--max-issues` 예산이다(`guides/adopt-gradually`).
- `ignore` 는 "Avoid ignore patterns. There is almost always a better solution"(https://knip.dev/reference/configuration). 태그는 "usually not recommended … better to refactor"(https://knip.dev/reference/jsdoc-tsdoc-tags).
- `ignoreExportsUsedInFile` 은 같은 파일 안에서만 쓰이는 export 를 무시한다(`true` 또는 유형별 객체).
- `treatConfigHintsAsErrors`(2025-03, #891)·`treatTagHintsAsErrors`(2026-05-30, #1767) 모두 6.43.0 schema 에 있다. 후자는 불필요해진 JSDoc 억제 태그를 실패로 바꾼다.
- `cycles` 유형은 6.x opt-in(2026-07, #1734), 기본 warn. 설정 `include: ["cycles"]` 는 cycles 만 보고한다.
- 상태: knip 은 활발히 유지(최신 6.45.1, 2026-11-11). 위 옵션은 모두 stable 이다. `subpaths` 유형은 6.43.0 schema 에 없다(이후 추가로 추론).

### 2.3 sas-devc 비교 [사실]

| 키                                     | sas-devc `knip.config.ts`(c0a6e91) | 우리     |
| -------------------------------------- | ---------------------------------- | -------- |
| `treatConfigHintsAsErrors`             | true                               | true     |
| `treatTagHintsAsErrors`                | true                               | **없음** |
| `rules`·`ignore`·`ignoreIssues`·`tags` | 없음                               | 없음     |
| `ignoreDependencies`                   | secretlint preset 1개(사유 주석)   | 같음     |
| 스크립트                               | `"knip": "knip"`                   | 같음     |

sas-memo `knip.jsonc` 는 `ignoreIssues`·`ignoreBinaries` 를 쓰고 treat* 키가 없다. 훅은 sas-devc 를 따르므로 sas-devc 가 기준이다.

### 2.4 권고

- [거버넌스, 채택] 같은 파일 안에서만 쓰는 export 30개와 타입 25개는 `export` 키워드만 뗀다. 완전 미사용 7개는 지운다. `ignoreExportsUsedInFile`·태그·`ignore` 는 쓰지 않는다. 근거: knip 공식 권고(표준), README "바깥 계약은 CLI 뿐"(컨벤션, 함수 export 를 줄여도 외부 계약 불변), 공용 suppression-settings 가 `/ignoreExportsUsedInFile` 을 승인이 필요한 약화로 분류(컨벤션).
- [거버넌스, 채택] 정리 뒤 남는 건수가 0이므로 warn 단계와 유형별 건수 비교 가드는 두지 않는다. 기본 심각도를 낮추는 `rules`·`include`·`exclude`·`--max-issues` 는 금지하고 7장의 knip 카나리로 집행한다.
- [거버넌스, 채택] `treatTagHintsAsErrors: true` 를 더한다. 지금 태그가 없어 비용이 없다.
- [거버넌스, 불채택] knip `cycles` 는 켜지 않는다. 순환 검출은 ESLint `import-x/no-cycle` 하나로 둔다(6장). 실측 `knip --include cycles` 도 0건이다.
- 불가피한 예외는 knip 태그 + `inline.grants.json` 승인(이미 `--assigned-type knip`)으로만 둔다.
- 순서 제약: 정리 커밋 → 게이트 연결 커밋. README 의 "knip·jscpd 는 측정용(훅·CI 미연결)" 문구를 같은 phase 에서 고친다.

## 3. jscpd 게이트 (조사 2·10)

### 3.1 현황 측정 [사실]

명령: `pnpm exec jscpd --config .jscpd.json --output <스크래치패드>` exit 0, 0.14~0.17초. 13 clones, 1292줄(8.37%).

| #   | 분류                            | 위치                                                                                                                                                                                                                    | 줄                |
| --- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 1~5 | **벤더 사본**(범위 밖이어야 함) | `.claude/skills/sas-codex-chat/scripts/{codex-chat,core/codexWatch,core/watchRuntime,core/workerProcess}.mjs`, `.claude/skills/sas-visual-recipe/scripts/validate-recipe.mjs` ↔ `sas-devc/.claude/skills/` 의 같은 파일 | 643·15·321·44·173 |
| 6   | CLI 진입부 반복                 | `scripts/checkDocIds.ts:259-275` ↔ `scripts/wiki.ts:31-50`(`main`/`runCli`/`parseArgs`)                                                                                                                                 | 17                |
| 7   | CLI 진입부 반복                 | `scripts/checkDocIds.ts:329-338` ↔ `scripts/feeds.ts:288-297`(직접 실행 가드 + 오류 출력)                                                                                                                               | 10                |
| 8   | CLI 진입부 반복                 | `scripts/feeds.ts:287-297` ↔ `scripts/wiki.ts:67-77`                                                                                                                                                                    | 11                |
| 9   | 같은 파일 내부                  | `scripts/lib/generator.ts:72-89` ↔ `:137-156`(git runner 준비)                                                                                                                                                          | 18                |
| 10  | 제품 ↔ test-utils               | `scripts/lib/git.ts:764-769` ↔ `scripts/test-utils/payloadBuilders.ts:105-109`(run 오버로드)                                                                                                                            | 6                 |
| 11  | 제품 ↔ test-utils               | `scripts/lib/git.ts:892-903` ↔ `scripts/test-utils/vaultFacts.ts:160-171`(C 이스케이프 표)                                                                                                                              | 12                |
| 12  | 같은 파일 내부                  | `scripts/lib/gitWalk.ts:344-354` ↔ `:375-394`                                                                                                                                                                           | 11                |
| 13  | 같은 파일 내부                  | `scripts/test-utils/driftedVault.ts:112-122` ↔ `:140-151`(시드 vault)                                                                                                                                                   | 11                |

- 원인: `.jscpd.json` 은 `path: ["."]`, `pattern: "{scripts,harness}/**/*.{ts,mjs}"` 인데 `.claude/**/scripts/*.mjs` 가 스캔됐다. 패턴이 경로 어디의 `scripts/`·`harness/` 조각에도 맞는 것으로 보인다 [추론, 동작 근거]. `ignore` 에 `.claude`·`sas-devc` 가 없다.
- 범위를 소유 경로로 좁힌 임시 설정 두 방식(① `ignore` 에 `sas-devc/**`·`.claude/**`·`.codex/**`·`.devcontainer/**` 추가, ② `path: ["scripts","harness"]` + `pattern: "**/*.{ts,mjs}"`)이 모두 **57파일·8 clones·96줄(0.77%)** 로 같았다.
- `scripts/*.mjs` 3개(부모용 껍데기)는 어느 쪽에서도 분석 파일 수에 잡히지 않았다. 토큰이 최소 기준보다 적은 파일로 보인다 [추론].

### 3.2 baseline 기능 [사실]

출처: https://github.com/kucherenko/jscpd 의 `rust/CHANGELOG.md`(5.1.0 "Clone baseline (`--baseline`, `--update-baseline`, `--fail-on-new-clones`)", #944), `docs/rust.md`(Baseline·Exit codes), `docs/ci-and-hooks.md`, `rust/crates/cpd-reporter/src/baseline.rs`(master `b79927a`); 설치본 `jscpd --help`(5.4.2).

- 상태: v5 는 Rust 엔진의 안정 계열(설치 5.4.2, 최신 5.4.3 2026-11-08). baseline 은 experimental 표기가 없다.
- CLI: `--baseline <FILE>`, `--fail-on-new-clones [N]`(기본 0, baseline 류 필요), `--update-baseline`(CLI 전용, 없으면 생성, added/removed 출력), `--baseline-from-ref <REF>`, `--changed`.
- 설정 키: `baseline`(상대 경로는 설정 파일 폴더 기준), `baselineFromRef`, `failOnNewClones`. `failOnEmpty` 도 지원한다(5.4.2 `--help`, 거버넌스 확인).
- 형식: `{"version":1,"fingerprints":{"<16hex>":<개수>}}`, 키 정렬·줄당 하나, 원자적 쓰기. 지문은 두 조각 내용의 해시(SARIF `partialFingerprints["jscpdCloneHash/v1"]` 와 같은 값). 경로·줄 번호가 들어가지 않아 줄 이동·이름 변경에 강하고, 조각 내용을 고치면 새 클론이 된다. 개수를 센다. CR 을 해시 전에 제거한다.
- 종료: 게이트 미발동 0(클론이 있어도), `--fail-on-new-clones` 초과 1, baseline 파일 없음 1(`baseline file … not found — run with --update-baseline to create it`), CLI 파싱 오류 2.
- `threshold` 와 독립이다. 문서: "Leave `threshold` out of it, or the old clones fail the build". `--exit-code` 는 클론이 하나라도 있으면 실패하므로 baseline 용도와 맞지 않는다.
- 주의: 5.4.2 에서 `--ignore-identifiers` 기본 매칭이 바뀌었고 5.4.1 에서 `--similarity` 점수가 바뀌었다. 스캔 설정·jscpd 판이 바뀌면 baseline 을 다시 만들어야 할 수 있다.

실측(모의, `--update-baseline` 미사용): 범위를 좁힌 임시 설정에 SARIF reporter 를 더해 8개 지문을 뽑고, 그 지문으로 baseline 형식 파일을 스크래치패드에 직접 만들었다.

| 입력                                            | 결과                                                                                    |
| ----------------------------------------------- | --------------------------------------------------------------------------------------- |
| 8개 모두 담은 baseline + `--fail-on-new-clones` | exit 0                                                                                  |
| 1개 뺀 baseline                                 | exit 1, `[NEW]` 1건, `ERROR: jscpd found 1 new clones not in the baseline (allowed: 0)` |
| 없는 baseline 경로                              | exit 1                                                                                  |

실제 baseline 파일은 사용자가 `--update-baseline` 으로 만든다. 모의 파일은 커밋 대상이 아니다.

### 3.3 권고

- [거버넌스, 채택] 정책은 `.jscpd.json` 한 곳에 둔다: `"baseline": "harness/enforce/jscpd.baseline.json"`, `"failOnNewClones": 0`, `"failOnEmpty": true`. `threshold`·`exitCode` 는 넣지 않는다. 게이트·훅·CI 호출은 `jscpd --config .jscpd.json` 하나로 같아지고, 인자 약화 가드는 "설정 외 인자 금지"로 단순해진다.
- [거버넌스, 채택] 벤더 5건은 baseline 에 넣지 않고 범위로 해결한다. 방식은 사용자 결정(13장 D3). 권장은 ② 소유 경로를 양(+)으로 지정(tsconfig `include` 와 같은 모양, 새 벤더 폴더가 생겨도 자동으로 범위 밖). ① 을 택하면 패턴의 루트 고정 문제는 남는다.
- [거버넌스, 조건부] 소유 8건:
  - 제품↔test-utils 2건(#10·#11)은 baseline 전에 정리한다. test-utils 가 제품 함수를 재사용한다(같은 역할 두 벌). 단 #11 의 이스케이프 표가 테스트 쪽 독립 오라클(정답을 따로 계산하는 참조 구현)이라면 의도된 중복일 수 있으니 구현 단계에서 확인한다 [추론].
  - CLI 진입부 3건(#6~#8)은 사용자 결정(13장 D4).
  - 같은 파일 내부 3건(#9·#12·#13)은 구현자 판단으로 정리하거나 baseline 에 둔다.
- 테스트(`__tests__`·`*.test.ts`)·`*.d.ts` 제외는 유지하고 test-utils 는 범위에 둔다. `minTokens`·`minLines` 는 기본값(올리면 config 승인 필요). 임계(`threshold`)는 쓰지 않는다.
- [거버넌스] baseline 최초 생성 절차:
  1. 범위 정리와 즉시 정리할 클론을 앞선 커밋에서 끝낸다.
  2. 사용자가 `pnpm exec jscpd --config .jscpd.json --update-baseline` 을 실행한다(0.2초 이내).
  3. 출력의 added 수가 baseline 에 남기기로 한 건수와 같은지 확인한다.
  4. `.jscpd.json`(baseline 키)과 `harness/enforce/jscpd.baseline.json` 을 같은 커밋에 넣고 메시지에 사유를 적는다. 설정만 먼저 들어가면 "not found" 로 실패한다.
  5. 게이트 연결은 그다음 커밋에서 한다.
  6. 클론을 없앤 리팩터링 뒤에도 사용자가 같은 명령으로 baseline 을 줄인다. 줄이지 않으면 같은 내용의 클론이 다시 들어와도 통과한다 [추론].
- `.gitattributes` 가 `eol=lf` 이고 지문에 경로가 없으므로 /workspace 와 Linux 클론 어디서 만들어도 같다 [거버넌스, 추론].

### 3.4 승인 파일 계약과의 관계 (조사 10) [사실]

- `harness/enforce/__tests__/approvalFiles.guard.source-scan.test.ts` 는 `harness/enforce/**/*.json` 중 파일명 조각이 공용 스키마 stem 에 해당하거나 `$schema` 가 `.schema.json` 으로 끝나는 파일만 계약 대상으로 본다(l.19, 53-96). 이 테스트가 `jscpd.baseline.json` 을 직접 예시로 들어 "대상 아님"(`undefined`)을 단언한다(l.145-148).
- 다만 guard 는 추적 JSON 후보를 먼저 `JSON.parse` 하므로 baseline 파일이 잘못된 JSON 이면 분류 전에 실패할 수 있다.
- [거버넌스, 유지] 대상 정의를 바꾸지 않는다. baseline 은 jscpd 소유 형식이고, 형식이 깨지거나 없으면 jscpd 가 실패한다. 대신 보호는 ① 보호 훅의 `**/harness/**` 쓰기 차단, ② 설정 약화 가드의 "풀린 baseline 경로가 보호 패턴 아래" 관계 단언과 jscpd 카나리, ③ 인자 약화 가드의 `--update-baseline` 금지, ④ 리뷰·커밋 메시지 사유로 한다. ④를 기계로 강제할지는 사용자 결정(13장 D5).
- 공용 `suppression-grants` 의 `baseline.commit` 은 억제 승인의 Git 증거라 jscpd 지문 파일의 승인을 대신하지 않는다(Codex).

### 3.5 sas-devc·sas-memo 비교 [사실]

| 항목      | sas-devc(c0a6e91)                                                      | sas-memo(3ea066f)                                   | 우리(권고)                            |
| --------- | ---------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------- |
| 스크립트  | `dup:report` = `jscpd --config .jscpd.json`                            | `jscpd`                                             | `jscpd --config .jscpd.json`          |
| 실패 조건 | 없음(보고 전용, 추론)                                                  | `exitCode: 1`(1건이라도 실패)                       | `failOnNewClones: 0`                  |
| baseline  | 없음                                                                   | 없음                                                | `harness/enforce/jscpd.baseline.json` |
| 범위      | `pattern: "{src,harness}/**/*.{js,mjs,ts,mts}"`, 테스트·d.ts·dist 제외 | `minTokens: 25`, `minLines: 3`, `failOnEmpty: true` | 소유 경로 + 테스트·d.ts 제외          |

[추론] 기준 구현에 baseline 선례가 없으므로 baseline 게이트는 사용자가 정한 확장이다. sas-devc 의 `dup:report` 가 실패하지 않는 점은 상류 이슈 후보다.

## 4. pre-push 순서 (조사 3)

### 4.1 기준 구현 [사실]

`/workspace/sas-devc/.husky/pre-push`(c0a6e91, GitHub main HEAD 와 같은 SHA) 직접 확인:

```sh
pnpm run typecheck \
  && pnpm run lint:strict \
  && pnpm run format:check \
  && pnpm run knip \
  && pnpm run dup:report \
  && pnpm run secretlint \
  && pnpm run lint:harness:docs \
  && pnpm run test:strict
```

- Git 환경변수 해제 블록이 앞에 있고 `|| true` 는 없다. v9fs 분기는 없고 test 류 스크립트가 `common-ts copy run` 으로 감싼다.
- sas-memo 의 pre-push 는 `knip → jscpd → typecheck → test → lint:strict` 로 다르다. 사용자 결정상 훅은 sas-devc 를 따른다.

### 4.2 단계별 시간 (클론) [사실]

부하 평균이 10~86 사이로 크게 흔들렸으므로 절대값보다 비율을 본다.

| 단계                                    | 시간                          | 결과                   |
| --------------------------------------- | ----------------------------- | ---------------------- |
| typecheck                               | 5.8초                         | 0                      |
| lint                                    | 36.7~63.9초                   | 0                      |
| lint + `import-x/no-cycle`              | 42.3~63.5초                   | 0, 위반 0              |
| format:check                            | 7.7초                         | 0                      |
| knip                                    | 2.6초                         | 1(현 62건)             |
| jscpd                                   | 0.14초                        | 0(현재 실패 조건 없음) |
| secretlint                              | 0.8초                         | 0                      |
| test                                    | 67.2초(118 files, 1496 tests) | 0                      |
| suppression:grants(pre-commit 모드)     | 4.7초                         | 0                      |
| suppression:secretlint(pre-commit 모드) | 4.7초                         | 0                      |

[추론] knip·jscpd·secretlint 를 더해도 pre-push 증가는 약 4초다. lint→lint:strict 로 약 +6초가 더해진다.

### 4.3 prePushSandbox·v9fs 영향 [사실]

- `scripts/prePushSandbox.ts` 는 게이트 목록을 하드코딩하지 않는다. push 커밋마다 Linux 임시 클론에서 `git fetch` → `checkout --detach <sha>` → `git clean -fdxq -e node_modules` → `node_modules` 링크 후 그 커밋의 `.husky/pre-push` 를 `sh -e` 로 실행한다(`main()` l.55-95). 클론은 v9fs 가 아니라 제자리 게이트 분기로 간다. 단계를 늘려도 이 파일은 바뀌지 않는다.
- 함께 바뀌는 곳: `harness/wiki-documents/__tests__/gitHooks.contract.test.ts` 의 `GATES`(l.54)와 실패 문구 단언(l.285), `scripts/__tests__/prePushHook.integration.test.ts` 의 가짜 pnpm 허용 목록(l.73)과 `GATES`(l.83). 허용 목록에 없으면 가짜 pnpm 이 exit 2 다.
- [추론] `logs/jscpd` 는 `git clean` 으로 매번 지워지고 knip·jscpd·secretlint 는 링크된 `node_modules` 로 돈다. 클론에서 동작은 확인했지만 sandbox 경로에서의 실제 실행은 미검증이다.

### 4.4 권고

- [거버넌스, 채택] typecheck → lint:strict → format:check → knip → jscpd → secretlint → test. sas-devc 와 같다.
- sas-devc 와의 차이:
  - `lint:harness:docs` 는 공용 패키지를 빌드하는 쪽의 단계라 이 저장소에는 대상이 없다.
  - `copy run` 대신 `prePushSandbox.ts` 는 정당한 예외다(공용 수단이 서브모듈에서 오류 #65, 범위가 스크립트 하나). #65 가 고쳐지면 통일 대상이다. 기록 위치는 사용자 결정(D8).
  - `test` 대 `test:strict`(coverage + 순서 섞기)는 정당한 예외가 아니다. 사용자 결정(D1).
- [거버넌스] 테스트 형태: 지금의 `trace` `toEqual(GATES)`·`GATES.slice(0, i+1)` 는 순서를 그대로 비교하는 잠금 단언이다. 필수 게이트가 각각 정확히 한 번 불리고, 게이트 X 가 실패하면 호출이 X 에서 끝나고 push 가 막힌다는 관계 단언으로 바꾸기를 권한다. 순서까지 고정하려면 change-detector 표시와 사유가 필요하다(lock-tests.md).

## 5. CI 순서 (조사 4)

### 5.1 비교 [사실]

sas-memo `.github/workflows/ci.yml`(3ea066f, GitHub MCP) 와 우리 `ci.yml`:

| 순번 | sas-memo                                                          | 우리                                        |
| ---- | ----------------------------------------------------------------- | ------------------------------------------- |
| 1~4  | Checkout(fetch-depth 0) / pnpm / Node / install --frozen-lockfile | 같음                                        |
| 5    | Secret scan                                                       | 같음                                        |
| 6    | Format check                                                      | 같음                                        |
| 7    | Lint = `lint:strict`                                              | Lint = `lint`                               |
| 8    | Dead code (knip)                                                  | **없음**                                    |
| 9    | Duplicate code (jscpd)                                            | **없음**                                    |
| 10   | Typecheck                                                         | Typecheck                                   |
| 11   | Test + coverage                                                   | 같음                                        |
| 12   | Harness enforcement(별도)                                         | 없음(test:coverage 가 harness-enforce 포함) |
| 13   | Patch coverage(PR) / Upload / Build                               | Build → prod 산출물 검증 → 저장(우리 고유)  |

- sas-memo 는 액션을 메이저 태그로 고정하고, 우리는 40자 SHA 로 고정한다(우리 계약 유지).
- `ciPipeline.contract.test.ts` l.118-133 이 단계명과 `run` 을 12개 항목 `toEqual` 로 고정한다. 바뀌는 범위: Lint `run` 을 `pnpm run lint:strict` 로(l.126), `Dead code (knip)`·`Duplicate code (jscpd)` 를 Lint 와 Typecheck 사이에(l.126-127), 머리 주석(l.9-11)과 테스트 제목(l.118). 새 단계에 `if:`·`continue-on-error` 를 붙이면 l.104 단언이 깨진다. 나머지 단언(트리거·전체 이력·SHA 핀·읽기 권한·HUSKY·concurrency)은 영향 없다.
- `ciArtifacts.contract.test.ts` 는 knip·jscpd·lint 단계를 보지 않는다.

### 5.2 권고

- [거버넌스, 채택] Install → Secret scan → Format check → Lint(`lint:strict`) → Dead code (knip) → Duplicate code (jscpd) → Typecheck → Test + coverage → Build → 산출물 검증 → 저장. 우리 고유 단계는 확장으로 유지한다.
- pre-push(typecheck 먼저)와 CI(typecheck 나중)의 순서 차이는 계층별 모범답안을 각각 따르기로 한 결과라 혼용이 아니다.
- [거버넌스] `ciPipeline.contract` 의 `toEqual` 도 순서 잠금이다. secretlint 가 설치 바로 뒤, 정적 검사 전부가 test:coverage 앞, build 가 테스트 뒤, 필수 `run` 이 각각 한 번이라는 관계 단언을 권한다.

## 6. lint:strict (조사 5)

### 6.1 측정 [사실]

- 명령: `pnpm exec eslint . --max-warnings=0 --rule 'import-x/no-cycle:error'`(sas-devc 형태). 220파일, `import-x/no-cycle` 0건, 다른 위반 0건.
- probe: `scripts/lib/` 에 서로 import 하는 임시 파일 두 개를 만들어 같은 명령으로 돌리자 두 파일 모두 `Dependency cycle detected`(측정 뒤 삭제). 현 resolver 설정(`import-x/resolver-next` + TypeScript resolver)에서 규칙이 동작한다.
- 시간(교대 측정): lint 47.2초 / strict 54.3초 / lint 36.7초 / strict 42.3초. 같은 부하 구간 비교로 약 +15%(+5.6~7초).

### 6.2 외부·기준 근거 [사실]

- sas-devc: `"lint:strict": "eslint . --max-warnings=0 --rule import-x/no-cycle:error && pnpm run lint:css && pnpm run lint:harness:boundaries"`, `eslint.config.mjs:289` 에 `'import-x/no-cycle': ['off', { ignoreExternal: true }]`(주석: lint:strict 만 켠다). pre-push 2번째 단계. sas-devc 에는 CI 가 없다.
- sas-memo `lint:strict` 는 no-cycle 이 없다(기준 구현 간 불일치).
- import-x `no-cycle`(4.17.1): 옵션 `maxDepth`·`ignoreExternal`·`allowUnsafeDynamicCyclicDependency` + 공통 `commonjs`·`amd`·`esmodule`·`ignore`. `disableScc` 는 원조 eslint-plugin-import 에만 있고 import-x 에는 없다. 문서 "This rule is comparatively computationally expensive". 타입 전용 import 는 무시한다. 출처: `un-ts/eslint-plugin-import-x` `docs/rules/no-cycle.md`(v4.17.1)·설치본 `lib/rules/no-cycle.js`.
- typescript-eslint 성능 문서는 `import/no-cycle` 류를 "only run them at CI/push time" 으로 권한다(https://typescript-eslint.io/troubleshooting/typed-linting/performance).
- 상태: import-x 활발히 유지(최신 4.18.1, 2026-11-09). master 에 type import·동적 import 판정 수정이 있으나 4.17.1 반영 여부는 미확인.

### 6.3 권고

- [거버넌스, 채택] sas-devc 형태로 도입한다. `package.json` 에 `"lint:strict": "eslint . --max-warnings=0 --rule import-x/no-cycle:error"`, `eslint.config.ts` 에 `'import-x/no-cycle': ['off', { ignoreExternal: true }]` 등록(보호 파일이라 변경안 제안, 사용자 적용). pre-push·CI 는 `lint` 대신 `lint:strict`, `lint`·`lint:fix` 는 개발용으로 남긴다. 설정 파일 분리는 기준 구현에 없는 새 패턴이라 불채택.
- 구현 시 확인할 것:
  - `harness/enforce/rule-decisions.json` 에 off+옵션 결정을 기록해야 rule-decisions 검사(설정 원문 일치)가 통과한다.
  - 공용 lint-bypass 검사가 `--rule …:error` 를 우회 플래그로 보지 않는지. 문서상 대상은 억제 플래그(`--…suppress…`)라 걸리지 않을 것으로 본다 [추론, `harness/common-ts/docs/repository-checks.md` l.235-239].

## 7. 설정 약화 가드 (조사 6)

### 7.1 현 설정의 벤더 제외 [사실]

| 도구                                             | 제외                                                                                                        |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| ESLint `globalIgnores`(eslint.config.ts:149-162) | wiki·sas-devc·docs·.claude·.codex·.agents·.devcontainer·.serena·.cc-suite·harness/common-{ts,hooks,scripts} |
| knip `project` 부정 패턴                         | harness/common-{ts,hooks,scripts}·sas-devc·.claude·.codex·.devcontainer                                     |
| `.prettierignore`                                | knip 과 같은 묶음 + 기타                                                                                    |
| tsconfig                                         | `include` 를 scripts·harness 로 한정, `exclude` harness/common-*                                            |
| `.jscpd.json`                                    | harness/common-* 만 → 벤더 스캔 발생(3.1)                                                                   |
| `.secretlintignore`                              | sas-devc 한 줄(두 줄 선행 주석)                                                                             |

명시 목록의 다섯 도구 동등성은 지금 성립하지 않는다.

### 7.2 공용 `suppression-settings` 의 표현 범위 [사실]

출처: `harness/common-ts/docs/checks/suppression-tools.md:27-37`, `sas-devc/harness/common-ts/core/pure/suppressionSettings.ts:13-50,97-196,247-383`, `core/collect/suppressionSettings.ts:12-171`, `core/pure/grants.ts:644-707`(Codex, 설치본 API 에 메모리 입력을 넣어 경계 확인).

- API: `checkSuppressionSettings({ selections, grants, assignedTypes, completeKinds })`. selection 은 `config`(`{ kind, type, file, setting(JSON Pointer), nativeValue, expectedValue, directOverrideValue? }`) 또는 `pathClass`(`{ kind, types, class, paths, nativeIgnored, expectedIgnored, directOverridePaths }`).
- 수집기는 ESLint·Stylelint 호스트만 있다. knip TS·jscpd JSON·secretlint JSON/ignore·prettier ignore 는 소비자가 읽어 selection 으로 넘긴다.
- 판정 포인터: knip `/ignoreDependencies`·`/ignoreExportsUsedInFile`·`/ignore`·`/ignoreFiles`, jscpd `/ignore`·`/ignorePattern`·`/minTokens`·`/minLines`(증가 = 약화), secretlint `/ignore`·`/rules/N/allows`·`/rules/N/allowMessageIds`·`/rules/N/disabled`.
- `completeKinds` 는 호출 옵션이다. 포함한 종류는 미사용 승인과 미승인 관찰이 모두 위반이고, 빠진 종류는 대조에서 빠진다. 빈 `selections` 는 통과한다.
- 승인 형식 `<이름>.grants.json`: `$schema` + `items[]`, 항목은 `id`·`kind`·한 줄 `reason` + `baseline: { commit }`(40/64자 OID) 또는 `grant: { approvedAt, timeoutSeconds(≤3600) }`. config 범위 `type`·`file`·`setting`·`value`, pathClass 범위 `types`·`class`·`paths`.

| 요구                                          | 판정 | 빠지는 것                                                                                                                                                                                                       |
| --------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a. 다섯 도구 벤더 제외 일치                   | 불가 | pathClass 는 추가 제외의 승인만 대조. `expectedIgnored: true` 인데 실제 제외가 빠져도 위반 없음. 원문 목록을 추출하지 않고 prettier 는 분석기 목록 밖                                                           |
| b. secretlintignore 범위·줄 사유·preset       | 부분 | `/ignore`·pathClass 는 가능. 줄 사유 주석·preset id 유지는 불가(`/rules/0/id` 는 같은 값도 입력 오류)                                                                                                           |
| c. knip ignore 금지·rules 비약화              | 부분 | `/ignoreDependencies` 배열 승인은 가능. `/ignore: []` 는 키가 있어도 통과(키 존재 금지 불가), `rules`·`project`·`ignoreIssues` 등은 범위 밖. `ignoreExportsUsedInFile` 의 불리언·객체 값은 입력 오류(공용 결함) |
| d. jscpd baseline·failOnNewClones·ignore 고정 | 부분 | `/ignore`·`/minTokens` 는 가능. `/baseline`·`/failOnNewClones` 는 입력 오류. `/ignore` 는 약화 방향만 비교                                                                                                      |

### 7.3 sas-devc 실물 [사실]

`src/harness/__tests__/suppressionTools.guard.source-scan.test.ts`(292줄)는 `collectSuppressionInvocations`·`runSuppressionInvocationCheck` 로 호출 7개(eslint lint·lint:strict, stylelint, tsc, vitest test·test:strict, stryker)의 인자·실패 전파와 실제 동작(경고 1건 실패, 순환 검출, CSS 경고, TS7006)만 단언한다. 벤더 목록 일치·`.secretlintignore`·knip `ignore`·`.jscpd.json` 단언은 **없고**, sas-devc 는 `checkSuppressionSettings` 를 쓰지 않는다. 설정 약화 정책 표는 `docs/memory/decisions/suppression-approval-design.md:51-62` 에 있다. 이 phase 의 설정 약화 가드는 기준 구현을 넘는 확장이다 [추론].

### 7.4 권고 (분담) [거버넌스, 조건부 채택]

- **정본**: 새 `harness/enforce/settings.grants.json`(공용 `grants.schema.json`). 기존 승인은 `baseline: { commit }` 으로 적는다(`inline.grants.json` 선례) [의견]. 이름이 `<이름>.grants.json` 이라 승인 파일 계약 guard 의 짝 규칙에 맞는다.
  - `config`: knip `/ignoreDependencies` 의 secretlint preset 1건.
  - `pathClass`: 벤더 경로 분류. 사유가 grant `reason` 에 모이므로 `.secretlintignore` 줄별 사유 주석 규칙은 두지 않는다.
- **경로 분류**:
  - submodule(`sas-devc`): 이 저장소가 커밋하지 않는다. secretlint 포함 모든 도구에서 제외.
  - installed(`harness/common-*`·`.claude`·`.codex`·`.devcontainer`): 우리 저장소에 커밋된다. 품질 도구(eslint·knip·jscpd·prettier·tsc)에서만 제외하고 **secretlint 는 계속 검사**한다. 현 `.secretlintignore` 와 맞다.
- **분담**:

| 대상                                                                                                             | 수단                                                                                                                   | 단언 요지                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| knip `/ignore*` 4종, jscpd `/ignore`·`/ignorePattern`·`/min*`, secretlint `/ignore`·allows·disabled              | 공용 `checkSuppressionSettings`(config). knip.config.ts 는 import 한 값, .jscpd.json·.secretlintrc.json 은 파싱한 값   | 정책과 다른 약화는 모두 승인과 일치                                                                       |
| 벤더 경로 제외(eslint·knip·jscpd·secretlint)                                                                     | 공용 pathClass. ESLint 는 공용 수집기, 나머지는 소비자가 `nativeIgnored` 공급, `completeKinds: ['config','pathClass']` | 승인 없는 제외 실패, 쓰이지 않는 승인 실패                                                                |
| prettier·tsconfig                                                                                                | 커스텀 관계 단언                                                                                                       | 품질 분류 경로마다 대표 추적 파일 하나가 prettier `getFileInfo().ignored === true`, tsconfig 검사 대상 밖 |
| knip 공용 미지원 약화(`rules` 하향·`include`/`exclude`·`ignoreIssues`·`ignoreBinaries`·`tags`·`cycles.allow` 등) | 커스텀 카나리: 임시 작업공간에 실제 knip.config.ts 를 두고 미사용 파일·export·타입·의존성을 심어 실행                  | 각 유형이 보고되고 exit 1                                                                                 |
| jscpd `baseline`·`failOnNewClones`·`failOnEmpty`                                                                 | 커스텀 카나리: 실제 `.jscpd.json` + baseline 사본이 있는 임시 트리                                                     | 소유 경로의 새 클론 exit 1, 벤더 경로 클론 미보고, 빈 범위 exit 1                                         |
| baseline 위치                                                                                                    | 커스텀 관계 단언                                                                                                       | 풀린 baseline 경로가 보호 패턴 `**/harness/**` 아래                                                       |
| secretlint preset 유지                                                                                           | 커스텀 카나리: 런타임에 조립한 합성 토큰 파일을 저장소 `.secretlintrc.json` 으로 검사                                  | 탐지되어 exit 1                                                                                           |

- **잠금 경계**: "knip 설정에 ignore 키가 없다", "baseline 경로 값이 X" 처럼 값·부재를 그대로 비교하는 단언은 잠금 테스트다(lock-tests.md:9). 그래서 동작(카나리)·검사기 입력·관계 단언으로 쓴다. preset id 비교는 카나리가 없을 때만 필수(시크릿 보호) 잠금으로 허용된다(lock-tests.md:28).
- **위치**: `harness/enforce/__tests__/suppressionSettings.guard.source-scan.test.ts`(이름 제안, 자동 실행).
- **전제**:
  - knip·jscpd·secretlint 의 `nativeIgnored` 를 소비자가 glob 으로 다시 계산하면 검증되지 않은 자체 구현이 생긴다. 카나리 실행 결과로 정하기를 권한다 [추론].
  - 정본 위치는 사용자 결정(D6). 대안 `eslint.config.ts` 의 `vendorPaths` export(기존 `code`·`tests` export 선례)는 knip.config.ts 도 import 해 구조적으로 일치시키지만 사유·승인 메타데이터가 없고 보호 파일이다.

## 8. 인자 약화 가드 (조사 7)

### 8.1 공용 `suppression-invocations` 의 범위 [사실]

출처: `harness/common-ts/docs/checks/suppression-tools.md:39-74`, `sas-devc/harness/common-ts/core/collect/suppressionInvocations.ts`, `core/pure/suppressionInvocations.ts`(Codex 설치본 실측 포함).

- 인식 실행 파일: eslint·stylelint·secretlint·vitest·stryker·jscpd·knip·tsc(`analyzer: 'typescript'`). prettier·common-ts 미인식.
- 입력 경로: package.json 은 소비자가 스크립트 문자열과 `scripts` 맵을 넘긴다(직접 호출·정적 `pnpm exec`·추가 인자 없는 `pnpm run <script>` 추적). `.sh`·`.bash` 만 셸 토크나이저 대상이라 확장자 없는 `.husky/pre-commit`·`.husky/pre-push` 는 0건. CI `.yml` 도 0건. `copy run` 래퍼는 지원.
- 검출: ESLint `requiredArgv` 에 `--max-warnings=0` 이면 제거·값 변경 검출. knip `--no-exit-code` 는 `gate: 'report'` 에서 위반. 끝의 `|| true`·`|| :` 는 `swallowed`. `; true` 는 입력 오류로 막힌다.
- 결함: `tsc --noEmit false -p tsconfig.json` 통과(실제 TypeScript 파서로는 `noEmit=false`), secretlint 13 의 `--secretlintrc`·`--secretlintrcJSON`·`--secretlintignore` 미인식, `checkSuppressionInvocations({ invocations: [] })` 통과, `requiredArgv` 는 추가 인자를 막지 않음.
- `common-ts` 미인식 원인: 실행 파일 표에 없고 특례는 `common-ts copy` 뿐이다. `suppression:grants` 문자열을 넣으면 `--assigned-type` 값이 분석기 토큰으로 오인돼 eslint·knip·jscpd 선택에서 _unsupported wrapper_ 오류, 나머지는 0건.
- 우리 `test` 는 `node scripts/testSandbox.ts vitest …` 로 감싸므로 vitest 호출로 수집되지 않는다.

### 8.2 changeDetectorTest 대체 범위 [사실·거버넌스]

현재 `gitHooks.contract.test.ts:95-121` 은 `typecheck`·`lint`·`lint:fix`·`lint:staged`·`lint:staged:check`·`format:staged`·`secretlint`·`secretlint:staged` 8개 문자열을 `toEqual` 로 고정하고, 제거 조건을 "공용 suppression-invocations 가드가 인자 약화를 검사하면" 으로 둔다.

| 스크립트                      | 공용으로 옮길 부분                                                                 | 남길 보강                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| typecheck                     | `tsc`, `-p tsconfig.json`, `--noEmit`                                              | `--noEmit` 뒤 값 토큰 금지(결함 보강)                                           |
| lint·lint:fix·lint:strict     | `.`, `--max-warnings=0`, `--fix`(fix 만), `--rule import-x/no-cycle:error`(strict) | 일반 lint 의 비수정 모드, `--config` 추가 금지                                  |
| lint:staged·lint:staged:check | `--config eslint.untyped.config.ts`, `--max-warnings=0`, `--no-warn-ignored`       | 재검사 비수정 모드, 자체 대상 인자 금지                                         |
| format:staged·format:check    | 없음(prettier 미인식)                                                              | `--write`/`--check` 와 대상 최소 기준                                           |
| secretlint·secretlint:staged  | `--maskSecrets`, `**/*` / `--no-glob --no-gitignore`                               | 설정·ignore 덮어쓰기 플래그 금지(결함 보강)                                     |
| knip·jscpd                    | 실행 파일 인식, knip `--no-exit-code` 금지                                         | 설정 외 인자 금지(jscpd 는 `--config .jscpd.json` 만), `--update-baseline` 금지 |

- [거버넌스, 채택] `harness/enforce/__tests__/suppressionTools.guard.source-scan.test.ts`(sas-devc 와 같은 이름, 자동 실행)로 옮긴다. `requiredArgv` 는 약화될 때만 실패하는 최소 기준 단언이라 잠금이 아니다.
- 훅·CI 는 공용 수집기가 0건으로 통과시키므로 `pnpm run <스크립트>` 줄을 뽑아 package-script 호출자로 넘긴다. 게이트 스크립트마다 수집 호출이 1건 이상인지 확인한다(빈 결과 결함 보강).
- 결함 보강 단언에는 `temporary(condition: 상류 수정)` 를 붙인다. 금지 인자 단언은 "항목이 없어야 함" 비교라 잠금 경계에 있으니 상류에 `forbiddenArgv` 정책을 제안하고, 그전까지는 change-detector 표시와 필수(게이트 무력화 방지) 사유를 붙인다.
- 남길 배선 단언: pre-commit 두 억제 검사의 같은 `--now`, lint-staged 의 secretlint 최종 실행, lint-staged 작업이 스크립트 이름만 부름, pre-push 실패 전파(runPrePush 동작 검사). `suppression:*` 의 인자는 기존 `suppression.guard.source-scan.test.ts` 의 shellWords/parseArgs 단언이 계속 맡는다.

### 8.3 자동·수동 경계 [사실]

`gitHooks.contract`·`ciPipeline.contract`·`prePushHook.integration` 중 앞의 둘은 `harness/wiki-documents/__tests__`(harness-self, 수동 `test:harness`)에 있다. 지금 게이트 인자·순서 약화는 자동 게이트에 걸리지 않는다. 인자 가드를 `harness/enforce` 로 옮기면 자동 집행이 된다. 순서·배선 단언을 자동으로 돌릴지(harness/enforce 로 옮길지)는 계획에서 정한다 [의견].

## 9. gitignore 대상 강제 추가 검사 (조사 8)

### 9.1 근거 [사실]

- `git ls-files -c -i` 는 추적 중이면서 exclude 패턴에 맞는 파일만 나열한다. `-i` 는 exclude 옵션이 하나 이상 필요하다("Standard ignore rules are not automatically activated"; 옵션 없이 실행하면 `fatal: ls-files --ignored needs some exclude pattern`). 결과가 있어도 exit 0 이다(https://git-scm.com/docs/git-ls-files).
- `--exclude-standard` 는 `.git/info/exclude`·디렉터리별 `.gitignore`·"the user's global exclusion file" 을 읽는다. 전역 파일 기본값은 `$XDG_CONFIG_HOME/git/ignore`(또는 `$HOME/.config/git/ignore`)다(https://git-scm.com/docs/gitignore, https://git-scm.com/docs/git-config `core.excludesFile`).
- 클론 실측(가짜 `XDG_CONFIG_HOME/git/ignore` 에 `README.md`):

| 명령                                                        | 결과                               |
| ----------------------------------------------------------- | ---------------------------------- |
| `git ls-files -ci --exclude-standard`                       | README.md 4개 나열(전역 파일 반영) |
| `GIT_CONFIG_GLOBAL=/dev/null` + 위                          | **같음(막히지 않음)**              |
| `git -c core.excludesFile= ls-files -ci --exclude-standard` | 빈 출력                            |
| `git -c core.excludesFile=/dev/null …`                      | 빈 출력                            |
| `git ls-files -ci --exclude-per-directory=.gitignore`       | 빈 출력                            |
| 위 + `--exclude-from=.git/info/exclude`                     | 빈 출력                            |
| 현재 저장소(전역 파일 없음) `--exclude-standard`            | 빈 출력                            |

- `vitest.config.ts` 의 `env: { GIT_CONFIG_GLOBAL: '/dev/null', … }` 만으로는 XDG 기본 ignore 파일을 막지 못한다.

### 9.2 권고 [거버넌스, 채택]

- `git ls-files -z --cached --ignored --exclude-per-directory=.gitignore` 의 출력이 비어 있음을 단언한다. 문서화된 옵션만 쓰고 설정·플랫폼(`/dev/null`)에 기대지 않으며 하위 `.gitignore` 도 반영한다. `-c core.excludesFile=`(빈 값)는 동작이 문서로 보장되지 않는다.
- `.git/info/exclude` 는 넣지 않는다. 클론마다 다른 로컬 파일이라 개발자와 CI 판정이 갈린다.
- 유지 규칙: 추적할 파일은 `git add -f` 대신 `.gitignore` 의 `!` 부정 패턴으로 연다(`!harness/common-ts/dist/` 선례). 승인 목록은 두지 않는다.
- 위치: `harness/enforce/__tests__/`. Git 인덱스 조회라 소스 스캔이 아니므로 `pnpmWorkspace.guard.test.ts` 처럼 `.guard` 종류가 맞아 보인다(이름은 부모 workspace 종류 규칙으로 확정) [추론].
- 동작 검사: 임시 저장소에서 `git add -f` 한 무시 대상은 잡히고, 임시 XDG 전역 ignore 에만 걸리는 파일은 잡히지 않는다.

## 10. v9fs pre-commit 비용 (조사 9)

### 10.1 사실

- pre-commit 은 checkDocIds → lint-staged → `suppression:grants --mode pre-commit --now` → `suppression:secretlint --mode pre-commit --now`. 뒤 둘이 `/workspace`(v9fs)에서 커밋마다 약 48초(호출 측 측정), Linux 클론에서 4.7초씩.
- pre-commit 모드는 스테이징된 소스와 승인 blob 을 읽고 승인 시간 창을 확인한다(`suppression-grants-cli.md:10`). full 모드 두 검사는 `harness/enforce/__tests__/suppression.guard.source-scan.test.ts` 가 pre-push·CI 에서 이미 돈다.
- 승인 시간 창은 시계가 필요해 pre-commit(또는 CI range 모드)에서만 확인된다. secretlint-disable 표지 금지는 시간 창과 무관하다.
- lint-staged 의 `secretlint:staged` 는 표지를 따르므로 표지로 시크릿을 숨기면 통과한다. pre-commit 에서 표지를 막는 것은 `suppression:secretlint` 뿐이다.
- `copy run`(`harness/common-ts/docs/checks/copy.md`): 작업 트리와 `.git` 전체를 복사하지만 "Nested repositories and submodules are an error"(sas-devc #65), "Do not commit to … the source while a copy runs", Git 라우팅 환경변수(`git rev-parse --local-env-vars`)를 제거해 경로 지정 커밋의 임시 인덱스를 보지 못한다.

### 10.2 선택지 [거버넌스]

| 선택지                                                                            | 결과                                                                                                                                         | 판정            |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| (1) 유지                                                                          | 48초 유지, 승인 창과 표지 금지 모두 커밋 전에 막음                                                                                           | 권장            |
| (2) `suppression:secretlint` 를 pre-commit 에서 빼고 full(pre-push·CI)만          | 커밋당 약 24초 절감(추론: 두 검사가 비슷한 시간), 표지로 시크릿을 숨긴 커밋이 로컬 이력에 생길 수 있음. 원격 유출은 pre-push 의 test 가 막음 | 사용자 결정(D2) |
| (3) 상류 제안: pre-commit 모드를 바뀐 경로로 한정하거나 두 프로필을 한 프로세스로 | 플랫폼 무관한 일반 성능 개선                                                                                                                 | (1)과 함께 권장 |
| (4) prePushSandbox 식 자체 Linux 실행                                             | 실제 인덱스·임시 인덱스 동기화가 필요, 세 번째 사본 메커니즘                                                                                 | 불채택          |
| (5) `copy run`                                                                    | 서브모듈 거부(#65)·임시 인덱스 미지원                                                                                                        | 지금 불가       |

[추론] (2)의 절감은 두 검사의 v9fs 시간이 비슷하다는 가정이다. 개별 v9fs 시간은 측정하지 않았다.

## 11. 측정값 모음 [사실]

| 항목                | 값                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| knip                | exports 37(7파일), types 25(14파일), 같은 파일 사용 exports 30·types 25, 완전 미사용 7, `--include cycles` 0, 2.6초 |
| jscpd               | 13 clones(벤더 5, 소유 8), 소유 범위 57파일 8 clones 96줄(0.77%), 0.14초                                            |
| jscpd baseline 모의 | 전체 지문 exit 0, 1건 누락 exit 1, 파일 없음 exit 1                                                                 |
| lint:strict         | no-cycle 0건, probe 검출, lint 대비 +15%                                                                            |
| 게이트 시간         | 4.2절 표                                                                                                            |
| `git ls-files -ci`  | 현재 0건, 전역 ignore 배제는 9.1 표                                                                                 |

## 12. 상류(sas-devc) 이슈 후보

모두 특정 플랫폼 전용이 아닌 일반 개선이다.

1. **suppression-invocations 인자 해석이 네이티브와 어긋남**: `tsc --noEmit false` 통과, secretlint 13 의 `--secretlintrc`·`--secretlintrcJSON`·`--secretlintignore` 미인식, `requiredArgv` 가 추가 인자를 막지 못함. `forbiddenArgv` 정책 제안.
2. **`common-ts` 서브커맨드 호출 미인식**: `suppression-grants check` 등을 검사할 어댑터, `--assigned-type` 값이 분석기 실행으로 오인되는 회귀 사례.
3. **호출 지점 누락·빈 결과 통과**: 확장자 없는 훅·CI `run` 입력 종류, 기대 건수 지정.
4. **suppression-settings 네이티브 모델**: knip `ignoreExportsUsedInFile` 불리언·객체 입력 오류(결함), knip `rules`·`include`/`exclude`·`ignoreIssues`·`ignoreBinaries`·`tags`·`cycles.allow`, jscpd `baseline`·`failOnNewClones`·`failOnEmpty`, secretlint preset, prettier·tsc 분석기 지원. knip `/ignore` 키 존재 판정.
5. **pre-commit 모드 성능**: 바뀐 경로로 한정하거나 여러 프로필을 한 프로세스에서 처리.
6. **sas-devc `dup:report` 가 실패하지 않음**(추론): 실패 조건 없는 jscpd 가 pre-push 게이트 자리에 있다.
7. **문서 명확화**: `completeKinds` 에서 빠진 종류는 미승인 관찰도 대조하지 않는다는 점, 승인 파일 이름·`$schema`·본문·도입 이력이 각각 어느 API 에서 확인되는지.
8. **상류가 배치한 파일의 secretlint-disable 표지**(추론): `suppression:secretlint` 는 `.claude/**`·`harness/common-*/**` 를 제외하고 full `secretlint` 는 표지를 따르므로, 설치 파일 안의 표지는 어느 검사에도 잡히지 않는다. 상류 관리 위험으로 올릴지 검토.
9. **기준 구현 간 불일치**: sas-memo `lint:strict` 에 no-cycle 이 없다(참고용).

## 13. 사용자 결정 항목

되돌리기 쉬운 것은 권고만 적고, 중대하거나 되돌리기 어려운 것은 결정을 요청한다.

### 결정 요청

**D1. pre-push 의 테스트 단계** — sas-devc 는 `test:strict`(coverage + 순서 섞기)다.

| 선택지                            | 결과                                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------------- |
| (a) `test` 유지                   | 지금과 같다. coverage 하한 위반은 CI 에서야 드러나고, 모범답안과의 차이를 예외로 남긴다     |
| (b) `test:coverage` 로 교체(권장) | coverage 측정만큼 push 가 느려진다. v9fs 에서는 sandbox 클론에서 돈다                       |
| (c) (b) + 순서 섞기               | 순서 의존 테스트를 찾는다. vitest 설정 변경과 기존 테스트의 숨은 의존 정리가 필요할 수 있다 |

**D2. pre-commit 48초** — (1) 유지 + 상류 제안(권장) / (2) `suppression:secretlint` 를 pre-commit 에서 뺌. (2)는 커밋당 시간을 줄이지만 표지로 시크릿을 숨긴 커밋이 로컬 이력에 남을 수 있다(push 전 reset 으로 되돌릴 수 있으나 로컬 객체에는 남는다). 보안 방향이라 결정을 요청한다.

**D3. jscpd 범위 방식** — ② `path: ["scripts","harness"]` + `pattern: "**/*.{ts,mjs}"`(권장, 새 벤더 폴더가 생겨도 자동으로 범위 밖, 벤더 일치는 카나리로 확인) / ① `ignore` 에 벤더 추가(다른 도구와 같은 목록 모양, 패턴 루트 고정 문제 잔존). 실측 결과는 둘 다 57파일·8건으로 같다.

**D4. CLI 진입부 중복 3건** — 지금 공용 실행 도우미로 모음(README 의 "얇은 CLI 가드" 계약 안에서 진입 파일 3개를 고침) / baseline 에 둠(코드 변경 없음, 같은 내용의 조각을 고치면 새 클론으로 잡힘).

**D5. baseline 갱신 사유의 기계 강제** — 리뷰·커밋 메시지만(권장, 현 결정 그대로) / commit-msg 훅이나 이력 검사로 트레일러(예: `Baseline-Reason:`) 요구(새 장치).

**D6. 벤더 제외 정본 위치** — `harness/enforce/settings.grants.json` 의 pathClass(권장, 사유·승인 시점이 함께 남음) / `eslint.config.ts` 의 `vendorPaths` export(knip 도 import 해 구조적으로 일치, 메타데이터 없음, 보호 파일). 승인 파일 이름도 정한다.

**D7. eslint.config.ts 변경안 적용** — no-cycle off+옵션 등록(E), D6 에서 export 를 고르면 `vendorPaths`. 보호 파일이라 사용자가 직접 적용한다.

**D8. #65 해결 뒤 `prePushSandbox.ts` 를 `copy run` 으로 통일하는 후속 기록 위치.**

### 권고만 (되돌리기 쉬움)

- knip 정리(un-export 55개, 삭제 7개)와 `treatTagHintsAsErrors: true`.
- jscpd `failOnEmpty: true`, 제품↔test-utils 중복 2건 선정리.
- pre-push·CI 단계 추가 순서(4·5장), 계약 테스트를 관계 단언으로 바꿈.
- `lint:strict` 도입(0건, +15%).
- `git ls-files --exclude-per-directory=.gitignore` guard.
- 인자 약화 가드의 `harness/enforce` 이동과 결함 보강 단언.

## 14. 신뢰도와 남은 불확실성

- 높음: knip·jscpd·no-cycle·git 동작은 클론 실측과 공식 문서·소스 두 출처 이상으로 맞췄다. sas-devc pre-push 는 로컬 서브모듈과 GitHub main SHA 일치로 확인했다.
- 중간:
  - 실제 `--update-baseline` 산출물로는 시험하지 않았다(SARIF 지문 모의). 같은 해시라는 근거는 상류 소스 주석이다.
  - 게이트 시간은 부하 평균 10~86 에서 측정해 흔들린다.
  - sas-devc 일부 파일은 GitHub MCP 호출 일부가 거부돼 로컬 서브모듈 단일 출처로 읽었다(SHA 는 일치).
  - 설정 약화 카나리·`nativeIgnored` 공급의 구현 비용은 측정하지 않았다.
- 미확인: lint-bypass 검사가 `--rule` 을 무시하는지(문서 기준 추론), sandbox 경로에서 knip·jscpd 실행, v9fs 에서 두 억제 검사의 개별 시간, jscpd `--reporters silent` 와 게이트의 관계, import-x 4.17.1 의 type import 판정 수정 반영 여부.
