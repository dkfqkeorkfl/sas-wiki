# Plan: Phase 2 secretlint·knip·jscpd 도입

## Summary

secretlint 13.1.0 을 설정·스크립트·pre-commit(lint-staged)·CI 에 연결해 시크릿 0 건을 게이트로 지킨다. knip 6.43.0 과 jscpd 5.4.2 는 설정과 스크립트만 두고 Linux 클론에서 측정해 기록한다(훅·CI 미연결). 커밋 이력은 gitleaks 일회성 스캔으로 한 번 확인하고, Phase 6 의 jscpd baseline 위치와 갱신 승인 방식을 정한다.

## User Story

As a sas-wiki 유지보수자(사람·에이전트), I want 커밋과 CI 가 시크릿 유입을 막고 미사용 코드·중복 규모가 측정돼 있기를, so that Phase 6 에서 knip·jscpd 를 근거 있는 기준으로 게이트에 올릴 수 있다.

## Problem → Solution

secretlint·knip·jscpd 가 devDependencies 에만 있고 설정·스크립트·훅·CI 가 없다 → secretlint 는 pre-commit 과 CI 에서 실패 게이트로 돌고, knip·jscpd 는 설정·스크립트와 측정 기록(유형별 건수, 클론 수)을 갖는다. 이력 시크릿 스캔 결과와 baseline 운영 규칙이 문서에 남는다.

## Metadata

- **Complexity**: Medium
- **Source PRD**: `docs/prds/common-harness-adoption/prd.md`
- **PRD Phase**: Phase 2 secretlint·knip·jscpd 도입
- **Estimated Files**: 10(새 파일 4, 수정 4, 사용자 적용 2)

---

## UX Design

### Before

```
git commit → checkDocIds → lint-staged(ESLint·Prettier)
CI: Install → Format → Lint → Typecheck → Test+coverage → Build → …
knip·jscpd·secretlint: 실행 경로 없음
```

### After

```
git commit → checkDocIds → lint-staged(ESLint·Prettier, 마지막에 모든 스테이징 파일 secretlint)
CI: Install → Secret scan (secretlint) → Format → Lint → Typecheck → Test+coverage → Build → …
pnpm run knip / pnpm run jscpd: 수동 측정(훅·CI 미연결)
```

### Interaction Changes

| Touchpoint | Before             | After                                     | Notes                                   |
| ---------- | ------------------ | ----------------------------------------- | --------------------------------------- |
| pre-commit | ESLint·Prettier    | + `secretlint:staged`(모든 스테이징 파일) | 시크릿이 있으면 커밋 차단, 값은 마스킹  |
| CI         | 정적 검사부터 시작 | Install 직후 `pnpm run secretlint`        | 훅을 건너뛴 커밋의 백스톱               |
| 개발 명령  | 없음               | `pnpm run knip`, `pnpm run jscpd`         | 측정용. `knip` 은 지금 exit 1(error 62) |

---

## Mandatory Reading

| Priority       | File                                                               | Lines               | Why                                                               |
| -------------- | ------------------------------------------------------------------ | ------------------- | ----------------------------------------------------------------- |
| P0 (critical)  | `docs/prds/common-harness-adoption/P2.secret-dup-scan/research.md` | 2.4, 3.5, 4.4, 7, 8 | 설정 원문·측정 명령·계약 테스트 수정안·gitleaks 절차              |
| P0 (critical)  | `package.json`                                                     | 14-43               | scripts·lint-staged 의 현재 형태                                  |
| P0 (critical)  | `.github/workflows/ci.yml`                                         | 45-60               | 단계 이름·순서·주석 형식                                          |
| P0 (critical)  | `harness/wiki-documents/__tests__/gitHooks.contract.test.ts`       | 1-11, 57-104        | lint-staged·스크립트 계약(사용자 적용 대상, Read 만)              |
| P0 (critical)  | `harness/wiki-documents/__tests__/ciPipeline.contract.test.ts`     | 1-11, 102-116       | CI 단계 계약(사용자 적용 대상, Read 만)                           |
| P1 (important) | `.prettierignore`                                                  | all                 | ignore 파일의 영어 사유 주석 → 경로 형식, 벤더 사본·서브모듈 묶음 |
| P1 (important) | `tsconfig.json`                                                    | 27-36               | 루트 TS 설정을 하나씩 나열하는 `include`                          |
| P1 (important) | `README.md`                                                        | 62, 885-930         | 구조 표, 훅·CI 표, lint-staged 문단, CI 단계 목록                 |
| P2 (reference) | `vitest.config.ts`, `vitest.harness.config.ts`                     | all                 | knip `vitest.config` 에 둘 다 지정하는 이유                       |
| P2 (reference) | `docs/prds/common-harness-adoption/P1.version-base/plan.md`        | Validation Commands | Linux 클론 검증 절차 선례                                         |

## External Documentation

| Topic               | Source                                                                           | Key Takeaway                                                                           |
| ------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| secretlint CLI      | https://github.com/secretlint/secretlint (README, v13 릴리스)                    | v13 부터 `.gitignore` 존중·마스킹 기본. lint-staged 에는 `--no-glob` 권장              |
| knip 설정·점진 도입 | https://knip.dev/overview/configuration, https://knip.dev/guides/adopt-gradually | `knip.config.ts` 지원, 제외는 부정 `project`, `rules` 의 warn 은 종료 코드에 안 들어감 |
| jscpd 5.x(Rust)     | https://github.com/kucherenko/jscpd/blob/v5.4.2/docs/rust.md                     | baseline·`--fail-on-new-clones` 지원, `gitignore` 키는 무시(기본으로 gitignore 따름)   |
| gitleaks            | https://github.com/gitleaks/gitleaks/blob/v8.30.1/README.md                      | `gitleaks git`, `--log-opts` 는 기본 이력 옵션을 대체, exit 1 은 발견 또는 오류        |
| GitHub Actions 보안 | https://docs.github.com/en/actions/reference/security/secure-use                 | action 은 전체 SHA 고정(이번에 새 action 은 없음)                                      |

---

## Patterns to Mirror

### IGNORE_FILE_COMMENT

```gitignore
# SOURCE: .prettierignore (sas-devc 블록)
# `sas-devc` is a git submodule — a separate repository with its own formatting policy. Its files
# are not part of this repo's commits, and CI does not check submodules out, so formatting them
# here only dirties the other repository's working tree.
sas-devc
```

영어 사유 주석 뒤에 경로. 항목마다 사유를 단다.

### CI_STEP

```yaml
# SOURCE: .github/workflows/ci.yml:45-50
- name: Install dependencies
  run: pnpm install --frozen-lockfile
# 정적 검사를 먼저 돌려 테스트·빌드 전에 빠르게 실패를 알린다.
- name: Format check (prettier)
  run: pnpm run format:check
```

단계마다 `name`, 단계 앞 한국어 주석, `run` 은 `pnpm run <script>` 한 줄.

### PACKAGE_SCRIPT / LINT_STAGED

```jsonc
// SOURCE: package.json:31-43
"lint:staged:check": "eslint --config eslint.untyped.config.ts --max-warnings=0 --no-warn-ignored",
"format:staged": "prettier --write --ignore-unknown"
},
"lint-staged": {
  "*.{js,mjs,ts}": ["pnpm run lint:staged", "pnpm run format:staged", "pnpm run lint:staged:check"],
  "!(*.{js,mjs,ts})": ["pnpm run format:staged"]
}
```

lint-staged 작업은 `pnpm run <script>` 만 부르고, 그 스크립트 인자에 `.`·`/` 로 끝나는 디렉터리가 없다(`gitHooks.contract.test.ts:84-104`).

### TS_CONFIG_FILE

```ts
// SOURCE: vitest.harness.config.ts:1-5
import { defineConfig } from 'vitest/config'

import productConfig, { documentGuardTests } from './vitest.config.ts'
```

세미콜론 없음, 작은따옴표, 한국어 주석. 루트 TS 설정은 `tsconfig.json#include` 에 하나씩 나열한다.

### CONTRACT_TEST (사용자 적용 대상의 형식)

```ts
// SOURCE: harness/wiki-documents/__tests__/gitHooks.contract.test.ts:73-82
it('lint-staged 는 코드 파일에 수정 → 포맷 → 재검사를, 나머지에 포맷만 건다', () => {
  expect(pkg['lint-staged']).toEqual({ … })
})
```

### COMMIT_MESSAGE

```text
// SOURCE: git log (Phase 1, e719f96)
chore(deps): Vitest 를 5.0.5 로 올린다

<본문>

PRP-Auto: true
Claude-Session: https://claude.ai/code/session_019io2QWNTeuEj8jETFUg8Nn
```

### ERROR_HANDLING / LOGGING / REPOSITORY / SERVICE

해당 없음 — 설정·스크립트·훅·CI 변경이고 제품 코드를 바꾸지 않는다.

---

## Files to Change

| File                                                           | Action         | Justification                                                               |
| -------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------- |
| `harness/wiki-documents/__tests__/gitHooks.contract.test.ts`   | UPDATE(사용자) | 새 스크립트 2개·lint-staged `"*"` 블록·키 순서 계약(RED)                    |
| `harness/wiki-documents/__tests__/ciPipeline.contract.test.ts` | UPDATE(사용자) | `Secret scan (secretlint)` 단계 순서 계약(RED)                              |
| `.secretlintrc.json`                                           | CREATE         | preset-recommend(sas-devc·sas-memo 와 바이트 동일)                          |
| `.secretlintignore`                                            | CREATE         | 서브모듈 `sas-devc`, `.secret/`(사유 주석)                                  |
| `package.json`                                                 | UPDATE         | `secretlint`·`secretlint:staged`·`knip`·`jscpd` 스크립트, lint-staged `"*"` |
| `.github/workflows/ci.yml`                                     | UPDATE         | Install 직후 `Secret scan (secretlint)` 단계                                |
| `knip.config.ts`                                               | CREATE         | 측정용 설정(entry·부정 project·vitest 설정·ignoreDependencies)              |
| `.jscpd.json`                                                  | CREATE         | 측정용 설정(scripts·프로젝트 소유 harness, 테스트·벤더 제외, 실패 키 없음)  |
| `tsconfig.json`                                                | UPDATE         | `include` 에 `knip.config.ts`                                               |
| `README.md`                                                    | UPDATE         | 구조 표 `.husky/`, 훅·CI 표, lint-staged 문단, CI 단계 목록, 개발 명령      |

`.husky/pre-commit`·`.husky/pre-push`·`scripts/prePushSandbox.ts` 는 바꾸지 않는다.

## NOT Building

- pre-push 에 secretlint·knip·jscpd 추가(Phase 6, PRD 의 pre-push 순서에 이미 있음).
- knip `rules`(warn/error 래칫)와 `treatTagHintsAsErrors`(Phase 6).
- jscpd baseline 파일 생성, `.jscpd.json` 의 `baseline`·`failOnNewClones`(Phase 6). 이번엔 위치·승인 방식만 정한다.
- knip·jscpd CI 단계(실패를 숨기는 `|| true`·`continue-on-error` 금지 원칙 때문에 측정 단계를 두지 않는다).
- 설정 약화를 막는 자동 가드 G1~G6 과 gitignore 대상 강제 추가 검사(`git ls-files -ci --exclude-standard` 가 비어 있음, research.md 2.3·7.4)(위치는 Phase 3 의 `harness/enforce/` 수집 연결 뒤 Phase 5·6 에서 정함).
- `Bash(*--update-baseline*)` 차단 규칙(사용자 설정 파일, Phase 6 에서 결정).
- knip·jscpd 위반 해소(측정만). secretlint 14.x 전환.
- gitleaks 상시 게이트, 바이너리 저장소 반입.

---

## Step-by-Step Tasks

공통 규칙

- `harness` 문자열을 Bash 명령에 쓰지 않는다. 그 아래 파일은 Read 로만 읽는다. `.secret`·`.npmrc` 를 읽거나 Bash 명령 문자열에 쓰지 않는다(`.secretlintignore` 는 Write 로 만든다).
- 보호 경로의 두 계약 테스트는 `blocked-edit-fallback` 으로만 고친다(사용자 결정 2026-11-17).
- 검증은 Linux 클론(「Validation Commands」)에서 한다. `node_modules` 를 `/workspace` 로 링크하지 않는다.
- 새 패키지 설치 없음(세 도구 모두 정확 고정으로 이미 설치).
- 커밋은 Task 의 COMMIT 줄대로, 명시 경로만 스테이징한다.

### Task 0: 기준선 확인(커밋 없음)

- **ACTION**: 현재 HEAD 의 Linux 클론에서 측정값을 다시 잰다.
- **IMPLEMENT**: 「Validation Commands」 의 클론 절차로 설치한 뒤 secretlint·knip·jscpd 측정 명령(research.md 2·3.5·4.4)을 실행한다. 설정 파일은 이 단계에 아직 없으므로 research.md 의 설정안을 클론에 두고 실행한다(클론은 버린다).
- **MIRROR**: P1 Task 0.
- **GOTCHA**: secretlint 는 glob 매칭 0 이면 exit 2. 리서치 실측과 다르면 원인을 먼저 확인한다.
- **VALIDATE**: secretlint 0 건, knip exports 37·types 25·나머지 0·hint 0, jscpd(테스트 제외) 8 클론 0.71%. knip·jscpd 값이 다르면 기록하고 이후 Task 의 기대값을 그 값으로 쓴다. secretlint 는 기대값을 바꾸지 않는다 — 발견이 있으면 위양성인지 먼저 가르고, 위양성은 억제 주석이 아닌 수단으로 근거와 함께 해당 항목만 제외하며, 실제 시크릿이면 값 없이 위치만 사용자에게 보고한다.

### Task 1 (RED): 계약 테스트 변경안 → 사용자 적용

- **ACTION**: `blocked-edit-fallback` 절차로 두 계약 테스트의 변경안을 스크래치패드(`/tmp/claude-1000/-workspace/f7fe2ec2-e668-4026-9f9c-d65e416fb07b/scratchpad/p2/draft-1`, `draft-2`)에 만들고 `!mv -- '<draft>' '<원본>' && mv …` 한 줄을 안내한다.
- **IMPLEMENT**(research.md 7.3):
  - `gitHooks.contract.test.ts`: 57-71행 `expected` 에 `secretlint: 'secretlint --maskSecrets "**/*"'`, `'secretlint:staged': 'secretlint --maskSecrets --no-glob'` 추가(테스트 제목에 시크릿 검사 포함). 73-82행 lint-staged 기대값에 `'*': ['pnpm run secretlint:staged']` 를 마지막 키로 추가하고 `Object.keys` 순서 단언(`['*.{js,mjs,ts}', '!(*.{js,mjs,ts})', '*']`)을 더한다(제목에 "마지막에 모든 파일 시크릿 검사"). 1-6행 머리 주석에 "모든 스테이징 파일을 마지막에 secretlint 로 검사한다"를 더한다.
  - `ciPipeline.contract.test.ts`: 102-116행 단계 목록에서 `Install dependencies` 다음에 `{ name: 'Secret scan (secretlint)', run: 'pnpm run secretlint' }`, 제목을 "설치 → 시크릿 검사 → 포맷 → …" 으로. 9-10행 머리 주석의 순서 설명도 고친다.
- **MIRROR**: CONTRACT_TEST.
- **GOTCHA**: `toEqual` 은 객체 키 순서를 보지 않아 순서 단언을 따로 둔다. 두 테스트는 `test:harness`(수동) 전용이라 RED 확인은 Linux 클론에서 `vitest.harness.config.ts` 로 두 파일만 돈다. 사용자 적용 전에는 커밋하지 않는다.
- **VALIDATE**: 적용 후 클론에서 두 파일이 새 단언 때문에만 실패(gitHooks: 스크립트·lint-staged·키 순서, ciPipeline: 단계 목록). 다른 단언은 통과.
- **COMMIT**: `test(P2): secretlint 훅·CI 연결 계약을 먼저 고친다` — 두 파일만.

### Task 2 (GREEN): secretlint 설정·스크립트·lint-staged·CI·README

- **ACTION**: secretlint 를 pre-commit 과 CI 에 연결한다.
- **IMPLEMENT**:
  - `.secretlintrc.json`: `{"rules":[{"id":"@secretlint/secretlint-rule-preset-recommend"}]}`(Prettier 형식, research.md 2.4).
  - `.secretlintignore`: research.md 2.4 원문(`sas-devc` 와 `.secret/`, 각 영어 사유 주석). 벤더 사본은 넣지 않는다(이 저장소에 커밋되는 파일).
  - `package.json` scripts: `"secretlint": "secretlint --maskSecrets \"**/*\""`, `"secretlint:staged": "secretlint --maskSecrets --no-glob"`. lint-staged 에 `"*": ["pnpm run secretlint:staged"]` 를 **마지막 키**로.
  - `ci.yml`: `Install dependencies` 바로 뒤에 research.md 7.1 의 주석과 `- name: Secret scan (secretlint)` / `run: pnpm run secretlint`. 기존 "정적 검사를 먼저 …" 주석은 Format 앞에 그대로 둔다.
  - `README.md`: 62행 `.husky/` 설명에 시크릿 검사 추가, 888행 pre-commit 칸 끝에 `→ secretlint(모든 스테이징 파일)`, CI 행 칸 앞에 `시크릿 검사 →`, 906행 lint-staged 문단에 "마지막으로 모든 스테이징 파일을 `secretlint:staged` 로 검사하고, 시크릿이 있으면 값을 가린 채 커밋을 막는다", 925행 앞(CI 목록)에 `pnpm run secretlint` 단계를 넣고 번호를 고친다. 「개발」 명령 블록에 `pnpm run secretlint` 를 추가한다.
- **MIRROR**: IGNORE_FILE_COMMENT, PACKAGE_SCRIPT, CI_STEP.
- **GOTCHA**: `--maskSecrets` 는 13.1.0 기본값이지만 상류와 같은 문자열로 둔다. `--output`·JSON 포매터는 쓰지 않는다(발견해도 exit 0, JSON 에 원문 포함). `"*"` 블록을 마지막에 둬야 `--concurrent false` 순차 실행에서 수정이 끝난 내용을 스캔한다. Bash 명령에 `.secretlintignore` 를 쓸 때 보호 훅이 `.secret` 접두로 오인하면 Read·Write 도구로 대신한다.
- **VALIDATE**: 클론에서 `pnpm run secretlint` exit 0(0 건), Task 1 의 두 계약 테스트 통과, 클론에서 가짜 토큰 파일(AWS 문서 예제 키 형식)을 스테이징한 `pnpm exec lint-staged --concurrent false` 가 실패하고 출력이 마스킹됨(확인 뒤 클론째 버림), `format:check`·`lint`·`typecheck` 통과.
- **COMMIT**: `feat(P2): secretlint 를 pre-commit 과 CI 에 연결한다`.

### Task 3 (GREEN): knip·jscpd 측정 설정

- **ACTION**: knip·jscpd 설정과 스크립트를 두고 측정한다(훅·CI 미연결).
- **IMPLEMENT**:
  - `knip.config.ts`: research.md 3.5 원문(`entry: ['scripts/*.{ts,mjs}']`, 부정 `project` 4줄, `vitest.config` 두 개, `ignoreDependencies: ['@secretlint/secretlint-rule-preset-recommend']` 와 사유 주석, `treatConfigHintsAsErrors: true`, `satisfies KnipConfig`). `rules`·`ignore` 키는 두지 않는다.
  - `tsconfig.json#include` 에 `"knip.config.ts"`(eslint 설정 뒤).
  - `.jscpd.json`: research.md 4.4 원문(`path ["."]`, `pattern "{scripts,harness}/**/*.{ts,mjs}"`, 벤더 3개·`**/*.d.ts`·`**/__tests__/**`·`**/*.test.ts` ignore, reporters console·json, output `logs/jscpd`). `exitCode`·`threshold`·`baseline`·`failOnNewClones` 는 두지 않는다.
  - `package.json` scripts: `"knip": "knip"`, `"jscpd": "jscpd --config .jscpd.json"`.
  - `README.md` 「개발」 명령 블록에 두 명령과 "측정용, 훅·CI 미연결(Phase 6 에서 게이트로 승격)" 설명.
- **MIRROR**: TS_CONFIG_FILE, PACKAGE_SCRIPT.
- **GOTCHA**: `knip` 은 지금 exit 1(exports·types error 62 건)이 정상이다 — 측정은 `--no-exit-code` 로 한다. jscpd 5.4.2 는 Rust 구현이라 v4 문서 키(`gitignore` 등)는 무시된다. `output` 은 cwd 기준이라 저장소 루트에서 실행한다. 갱신 스크립트(`--update-baseline`)는 만들지 않는다.
- **VALIDATE**: 클론에서 `pnpm exec knip --no-progress --no-exit-code --reporter json` 유형별 건수와 hint 0(설정 hint 가 있으면 `treatConfigHintsAsErrors` 때문에 원인을 고친다), knip 결과에 `files`·`devDependencies`·`unlisted` 0, `pnpm run jscpd` 클론 수·비율, `typecheck`·`lint`·`format:check` 통과(새 `knip.config.ts` 포함).
- **COMMIT**: `feat(P2): knip·jscpd 측정 설정을 둔다`.

### Task 4: gitleaks 일회성 이력 스캔(사용자 실행, 커밋 없음)

- **ACTION**: research.md 8절 스크립트를 스크래치패드(`/tmp/claude-1000/-workspace/f7fe2ec2-e668-4026-9f9c-d65e416fb07b/scratchpad/p2/gitleaks-scan.sh`)에 두고, 동작·대상·지우는 범위를 설명해 확인받은 뒤 사용자가 `!bash -- '<경로>'` 로 실행한다.
- **IMPLEMENT**: 스크립트는 (1) `/workspace` 를 스크래치패드 아래로 `git clone` 하고 원격 브랜치 ref 를 fetch, (2) v8.30.1 linux_x64 아카이브와 체크섬 파일을 임시 폴더에 받고 `sha256sum -c` 와 GitHub 자산 digest `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb` 를 대조, (3) `gitleaks git <클론> --redact=100 --report-format=json --report-path=<임시> --log-opts="--full-history --all --diff-filter=tuxdb --ignore-submodules=all --no-ext-diff --no-textconv"`, (4) 건수·커밋 SHA·파일·룰 ID 만 출력, (5) 보고서와 바이너리 폴더 삭제.
- **GOTCHA**: 에이전트는 curl·wget 이 막혀 직접 받지 않는다(사용자 결정 2026-11-17: 구현 중 직접 실행). exit 1 은 발견 또는 오류 — 보고서로 먼저 구분한다. `-v` 를 쓰지 않는다(가려지지 않는 출력). 체크섬 파일 형식은 추론이라 `awk` 추출이 실패하면 스크립트가 멈춘다.
- **VALIDATE**: 0 건이면 기록. 발견이 있으면 값 없이 위치만 기록하고 사용자에게 보고해 처리(위양성 판단·키 폐기)를 정한다. 히스토리 재작성은 하지 않는다(README 금지 규칙).
- **COMMIT**: 없음. 결과는 「구현 결과」와 PRD 반영 커밋에 남긴다.

### Task 5: 측정 기록과 baseline 운영 규칙(PRD 반영 단계에서)

- **ACTION**: 측정값과 결정을 plan 「구현 결과」와 PRD(Phase 2 결과, Decisions Log, Phase 6 Scope)에 반영한다(sas-prp-task 의 PRD 반영 커밋).
- **IMPLEMENT**:
  - secretlint 건수(제외 항목이 있으면 그 근거)·`secretlint-disable` 주석 건수, gitleaks 결과, knip 유형별 건수(제품·test-utils 구분), jscpd 클론 수·비율·남은 8 건 목록.
  - baseline: 위치 `harness/enforce/jscpd.baseline.json`, 갱신은 사용자만(`pnpm exec jscpd --config .jscpd.json --update-baseline` 을 사용자가 실행하거나 승인, 커밋 메시지에 사유), `package.json` 에 갱신 스크립트 없음, 파일 생성은 Phase 6, 측정 범위에서 테스트 제외(사용자 결정 2026-11-17).
  - Phase 6 로 넘길 항목: knip warn 건수 증가 차단 여부(knip 자체로는 못 막음), `treatTagHintsAsErrors`, `--update-baseline` 차단 규칙, 설정 약화 가드 G1~G6·gitignore 대상 강제 추가 검사의 위치.
  - PRD Technical Approach 정정: preset-recommend 13.1.0 은 `filter-comments` 룰을 내장해 `secretlint-disable` 주석이 기본으로 동작한다(research.md 2.2). "filter-comments 를 설치하지 않는다"로는 억제가 막히지 않으므로, secretlint 억제 차단은 Phase 5 의 `suppression-grants check --forbidden-type secretlint` 가 맡는다고 고친다.
- **VALIDATE**: PRD 와 plan 의 용어·수치 일치.

---

## Testing Strategy

새 제품 코드가 없으므로 단위 테스트를 새로 만들지 않는다. 스크립트 문자열·단계 순서는 기존 계약 테스트의 패턴(배선 계약)을 그대로 넓힌다. 버전·설정값만 고정하는 잠금 테스트는 두지 않는다.

### Contract Tests

| Test                  | Input                      | Expected Output                                                       | Edge Case? |
| --------------------- | -------------------------- | --------------------------------------------------------------------- | ---------- |
| 게이트 스크립트 정의  | `package.json#scripts`     | `secretlint`·`secretlint:staged` 정확한 문자열                        | No         |
| lint-staged 블록      | `package.json#lint-staged` | 세 키, `"*"` 가 마지막, 작업은 `pnpm run secretlint:staged`           | Yes(순서)  |
| lint-staged 작업 인자 | 같음                       | `secretlint:staged` 인자에 `.`·`/` 끝 인자 없음(기존 단언, 변경 없음) | No         |
| CI 단계 순서          | `ci.yml`                   | Install 다음 `Secret scan (secretlint)`                               | No         |

### Behavior Checks (Linux 클론, 커밋 없음)

| Check          | Input                                      | Expected          |
| -------------- | ------------------------------------------ | ----------------- |
| 전체 스캔      | `pnpm run secretlint`                      | exit 0, 0 건      |
| 스테이징 차단  | 가짜 토큰 파일 스테이징 + lint-staged      | 실패, 값 마스킹   |
| 한글·괄호 경로 | 가짜 토큰을 넣은 `wiki/…(가).md` 형태 파일 | 검출(`--no-glob`) |

### Edge Cases Checklist

- [ ] 빈 입력 — 해당 파일이 없으면 lint-staged 가 작업을 부르지 않는다
- [ ] 특수 경로(한글·괄호·공백) — `--no-glob`(리서치 실측, Task 2 에서 재확인)
- [ ] gitignore 대상 폴더 — 클론에는 없음, `/workspace` 에서는 gitignore·`.secretlintignore` 이중 제외(리서치 실측)
- [ ] 서브모듈 — `sas-devc` gitlink 는 lint-staged 가 넘기지 않음, 전체 스캔은 `.secretlintignore`

---

## Validation Commands

### Linux 클론 준비

```bash
B=/tmp/claude-1000/-workspace/f7fe2ec2-e668-4026-9f9c-d65e416fb07b/scratchpad/p2; S=$B/store
git -c safe.directory='*' clone -q /workspace "$B/c" && git -C "$B/c" checkout -q <검사할 커밋>
cd "$B/c" && CI=1 HUSKY=0 pnpm install --frozen-lockfile --store-dir "$S"
```

미커밋 변경을 검사할 때는 P1 의 `fv1.sh`(`/tmp/claude-1000/-workspace/f7fe2ec2-e668-4026-9f9c-d65e416fb07b/scratchpad/p1/fv1.sh`)처럼 작업 트리 변경을 클론에 적용하는 스크립트를 쓴다.

### Static Analysis

```bash
pnpm run typecheck && pnpm run lint && pnpm run format:check
pnpm run secretlint
```

EXPECT: 모두 exit 0, secretlint 0 건.

### Contract Tests

```bash
./node_modules/.bin/vitest run --config vitest.harness.config.ts --passWithNoTests=false gitHooks.contract ciPipeline.contract
```

EXPECT: Task 1 뒤 실패(새 단언만), Task 2 뒤 통과.

### Measurements

```bash
pnpm exec knip --no-progress --no-exit-code --reporter json > logs/knip.json
pnpm exec knip --no-progress --no-exit-code --reporter symbols
pnpm run jscpd
```

EXPECT: 유형별 건수·클론 수 기록(기준선: exports 37, types 25, 그 외 0, hint 0 / 8 클론 0.71%).

### Full Test Suite

```bash
./node_modules/.bin/vitest run
./node_modules/.bin/vitest run --config vitest.harness.config.ts --passWithNoTests=false
./node_modules/.bin/vitest run --coverage
```

EXPECT: test 111 파일 1,449 건, test:harness 36 파일 307 건(Task 1 단언 추가로 건수가 바뀌면 바뀐 값 기록), coverage 하한 86/76/92/89 이상(제품 코드 무변경).

### Build

```bash
pnpm run build
```

EXPECT: exit 0(제품 코드 무변경).

### Manual Validation

- [ ] 사용자가 두 계약 테스트 변경안을 적용(`!mv`)
- [ ] 사용자가 gitleaks 스크립트 실행, 결과 건수 기록
- [ ] 각 커밋의 `git diff --stat` 이 그 Task 파일만 담는다
- [ ] 마지막 커밋 뒤 `/workspace` 에서 `pnpm install --frozen-lockfile` 이 변경 없이 통과(새 의존성 없음)

---

## Acceptance Criteria

- [ ] Task 0~4 완료, Task 5 는 PRD 반영 단계에서 완료
- [ ] secretlint 0 건(위양성은 근거와 함께 제외), pre-commit·CI 연결, 두 계약 테스트 통과
- [ ] knip·jscpd 측정값 기록(훅·CI 미연결)
- [ ] gitleaks 이력 스캔 결과 기록
- [ ] baseline 위치·갱신 승인 방식 기록
- [ ] typecheck·lint·format:check·test·test:harness·test:coverage·build 통과

## Completion Checklist

- [ ] ignore 파일 사유 주석이 `.prettierignore` 형식을 따른다
- [ ] CI 단계 이름·주석이 기존 형식을 따른다
- [ ] lint-staged 작업이 `pnpm run <script>` 형태다
- [ ] 측정 전용 설정에 실패 키·`ignore` 키가 없다
- [ ] README 의 훅·CI 서술이 실제 배선과 같다
- [ ] 범위 밖 변경 없음(pre-push·prePushSandbox·rules·baseline 파일)

## Risks

| Risk                                                                                               | Likelihood | Impact | Mitigation                                                                                                                 |
| -------------------------------------------------------------------------------------------------- | ---------- | ------ | -------------------------------------------------------------------------------------------------------------------------- |
| 사용자 적용 대기로 RED 커밋이 늦어짐                                                               | M          | L      | Task 2 구현을 클론에서 먼저 검증해 두고 적용 직후 커밋                                                                     |
| wiki 문서 추가 시 secretlint 위양성으로 커밋 차단                                                  | L          | M      | 0 건 기준선. 위양성은 근거와 함께 해당 항목만 제외(억제 주석이 아닌 수단)                                                  |
| gitleaks 가 과거 커밋에서 실제 시크릿 발견                                                         | L          | H      | 값 없이 위치만 기록, 사용자가 폐기·위양성 판단. 히스토리 재작성 금지                                                       |
| knip 설정 hint 로 exit 1(`treatConfigHintsAsErrors`)                                               | L          | L      | 측정은 `--no-exit-code`, hint 는 원인 수정(리서치 실측 0)                                                                  |
| jscpd baseline 은 내용 해시라 중복 조각 내부 수정 시 새 클론으로 잡힘                              | M          | L      | Phase 6 운영 규칙에 기록(갱신은 사용자 승인)                                                                               |
| Phase 3 과 병렬로 진행하면 둘 다 `package.json` 을 고칠 수 있음                                    | M          | L      | 각 phase 커밋 전에 다른 phase 진행 여부를 확인해 순서를 맞추고, 충돌하면 나중 쪽이 rebase 해 맞춘다(PRD Parallelism Notes) |
| preset-recommend 내장 `filter-comments` 로 `secretlint-disable` 주석이 이번 phase 동안 막히지 않음 | L          | M      | 이번 phase 는 억제 주석 건수를 재서 기록하고, 차단은 Phase 5 의 suppression-grants 검사가 맡는다. PRD 정정은 Task 5        |

## Notes

research.md(`P2.secret-dup-scan/research.md`) 요약:

- **secretlint 13.1.0**: `.gitignore` 존중·마스킹이 기본이고, gitignore 된 폴더는 내려가기 전에 잘린다. `.secretlintignore` 는 `--no-glob`·`--no-gitignore` 에도 적용된다. 저장소 전체 868 파일 0 건(실측). lint-staged 17.6.0 은 절대 경로·별도 argv 로 넘기며 한글·괄호·`[]`·`$` 경로도 `--no-glob` 으로 검출. `--output` 이면 발견해도 exit 0, JSON 에 원문이 실린다 → 게이트·보고서에 쓰지 않음. 14.x 는 내장 룰·고속이지만 이번엔 13.1.0 유지.
- **knip 6.43.0**: 형식은 `knip.config.ts`(기존 TS 설정 컨벤션·sas-devc 와 동일·`satisfies` 로 타입 검사. Codex 는 jsonc 를 권했으나 거버넌스 의견 채택). husky 플러그인이 `checkDocIds.ts` 를 entry 로 잡지 못해(실측) `entry` 명시. 제외는 부정 `project`(`ignore` 는 보고만 숨기고 sas-devc 억제 결정이 금지). 하네스 vitest 설정은 래퍼 때문에 자동 감지 안 됨. `warn` 은 종료 코드에 안 들어가고 유형별 warn 건수 래칫이 없다. 실측 exports 37(test-utils 36)·types 25(test-utils 16)·그 외 0·hint 0.
- **jscpd 5.4.2**: Rust 구현. baseline·`--fail-on-new-clones`·`--baseline-from-ref` 지원. baseline 은 경로·줄 없이 내용 해시→횟수라 줄 삽입·이름 변경에 강하고 재생성이 바이트 동일, Prettier·secretlint 통과. `--update-baseline` 을 검사 명령에 섞으면 래칫이 무력화된다. 클론을 지워도 baseline 은 줄지 않아 중복 제거 뒤 갱신이 필요하다. 실측: 테스트 포함 117 클론 3.13%, 제외 8 클론 0.71%, 벤더 0.
- **baseline 위치**: (b) `harness/enforce/jscpd.baseline.json` 이 직접 쓰기를 막지만 간접 갱신(`--update-baseline`)·설정 약화는 남아 자동 가드와 차단 규칙이 함께 필요하다(Phase 6). knip 래칫 정본은 `knip.config.ts#rules`.
- **기준점**: secretlint 설정·스크립트는 sas-devc 그대로. sas-memo 는 staged 에 `--no-glob` 이 없어 따르지 않음. sas-devc·sas-memo 는 knip·jscpd 를 처음부터 error 로 둔다(이 저장소는 측정 후 승격).
- **CI·훅**: Install 직후 `Secret scan (secretlint)` 한 단계. knip·jscpd 측정 단계는 실패를 숨겨야 해서 두지 않는다. 계약 테스트 두 개는 보호 경로라 사용자 적용, `test:harness` 수동 전용이라 게이트는 아니다.
- **gitleaks**: v8.30.1 이 최신 안정(유지보수 모드). `gitleaks git`, `--log-opts` 가 기본을 대체, exit 1 은 발견·오류 공통. 서명 없음 — 체크섬은 전송 무결성만 확인. 에이전트는 curl 차단으로 사용자가 실행.
- **리서치 미결의 처리**: Q1(가드 위치) Phase 5·6 / Q2(pre-push secretlint) Phase 6 PRD 순서에 이미 포함 / Q3 테스트 제외(사용자 결정) / Q4 `--update-baseline` 차단 규칙 Phase 6 / Q5 벤더 사본 secretlint 대상 유지(권고 채택) / Q6 warn 건수 래칫 Phase 6 / Q7 `.secret/` 명시(권고 채택, `--no-gitignore` 실측 근거) / Q8 `treatTagHintsAsErrors` Phase 6.

사용자 결정(2026-11-17):

- 계약 테스트 두 개는 `blocked-edit-fallback` 변경안을 사용자가 적용한다(보호 해제 안 함).
- jscpd baseline 위치 `harness/enforce/jscpd.baseline.json`, 갱신은 사용자만.
- jscpd 측정·baseline 범위에서 테스트(`__tests__`·`*.test.ts`) 제외, `test-utils` 는 포함.
- gitleaks 는 구현 중 사용자가 스크립트로 직접 실행한다.

---

## 구현 결과

실행 환경: Node 24.22.1, pnpm 12.16.1. 검증은 `/tmp` 아래 Linux 클론에서 자체 설치(`--store-dir` 분리, `node_modules` 링크 없음)로 했다.

**기준선(Task 0)**: plan 커밋(`3f64fbd`) 클론에 리서치 설정안을 두고 측정. secretlint 0 건, knip exports 37·types 25·devDependencies 2(스크립트가 없던 jscpd·secretlint)·hint 0, jscpd 8 클론 0.71%. 리서치와 같다.

**커밋**

| Task      | 커밋      | 내용                                                                                                         |
| --------- | --------- | ------------------------------------------------------------------------------------------------------------ |
| 1 (RED)   | `cef95d3` | 계약 테스트 두 개(사용자 적용). 새 단언 3 건만 실패, 22 건 통과                                              |
| 2 (GREEN) | `8603134` | `.secretlintrc.json`·`.secretlintignore`, 스크립트 2 개, lint-staged `"*"`, CI 단계, README                  |
| 3 (GREEN) | `adb1c03` | `knip.config.ts`·`.jscpd.json`, tsconfig include, 스크립트 2 개, README                                      |
| 감사 수정 | `175a689` | `secretlint:staged --no-gitignore`, `.secretlintignore` 에서 토큰 폴더 제거, CI 계약 테스트 무력화 방지 단언 |

**측정값(Task 3, 5)**

- secretlint: 작업 트리 0 건(제외 항목 없음), `secretlint-disable` 주석 0 건(scripts·wiki·README).
- gitleaks v8.30.1(사용자 실행, 체크섬·GitHub digest 일치): ref 8·커밋 371, 스캔 커밋 360, 발견 0 건. 360 은 gitleaks 가 diff 를 낸 커밋 수로 보인다(병합 커밋 등 제외, 추론).
- knip: exports 37 건 7 파일(제품은 `scripts/lib/ignore.ts` 의 `IGNORE_FEEDS_FILE` 1 건, 나머지 test-utils), types 25 건 14 파일(test-utils 16), 그 외 유형·devDependencies·hint 0. `pnpm run knip` 은 exit 1.
- jscpd(테스트 제외): 61 파일 13,537 줄, 8 클론 96 줄(0.71%), exit 0. 남은 8 건: checkDocIds↔wiki(17 줄)·checkDocIds↔feeds(10)·feeds↔wiki(11), generator 내부(18), gitWalk 내부(11), git↔test-utils/payloadBuilders(6)·git↔test-utils/vaultFacts(12), test-utils/driftedVault 내부(11).

**검증**

- 가짜 GitHub 토큰을 한글·괄호·대괄호 경로(`wiki/dev/시험 (가)/토큰 [1].md`)에 두고 스테이징하면 lint-staged 가 exit 1 로 막고 값을 가린다. `git add -f` 로 넣은 gitignore 대상 파일도 감사 수정 뒤에는 막힌다(수정 전에는 통과).
- CI 계약 테스트: 시크릿 단계에 `continue-on-error: true`(일반·첫 키), `- if: false`, job 수준 `if: false` 를 넣은 변형이 모두 실패한다.
- 회귀(HEAD 클론): test 111 파일 1,449 건, test:harness 36 파일 307 건(수정 뒤 308 건), coverage 91.08/85.37/95.67/91.99, build exit 0. typecheck·lint·format:check 통과.

**감사**

- GREEN 감사(Task 2·3 각각, mini, Codex gpt-6.1-sol xhigh): CLEAN.
- phase 감사(mini + 단위·통합 회귀): 제품 코드 변경이 없고 설정 5 개·테스트 2 개뿐이며 영향이 훅·CI 배선에 한정돼 mini 를 골랐다. 지적 3 건: (Medium) 강제 스테이징한 gitignore 대상 파일을 secretlint 가 건너뜀 → 수정, (Medium) CI 계약 테스트가 `if:`·`continue-on-error` 무력화를 못 잡음 → 수정(1차 수정에서 첫 키 형태를 놓쳐 2차 수정), (Low) knip `treatConfigHintsAsErrors` → 유지(sas-devc 와 같음, 측정은 `--no-exit-code`, 감사자 수용). 재감사 CLEAN. CI 전체 스캔의 같은 사각지대는 Phase 6 가드로 넘겼다.

**특이사항**

- REFACTOR: 설정·스크립트 문자열·CI 단계·README·계약 테스트 단언만 바뀌어 정리할 코드 구조가 없어 생략했다(Phase 1 과 같은 판단).
- `.secretlintignore` 의 토큰 폴더 항목은 plan(리서치 Q7 권고 채택)과 달리 감사 수정에서 뺐다. 스테이징 검사가 `--no-gitignore` 라 남겨 두면 그 폴더의 강제 스테이징 파일이 검사를 비켜 간다. 전체 스캔은 `.gitignore` 를 따라 그 폴더를 열지 않는다.
- gitleaks 스크립트는 `/workspace` 의 소유자 검사(`dubious ownership`)로 첫 실행이 미러 복제에서 멈췄다. 복제 한 명령에만 `-c safe.directory='*'` 를 줘 다시 실행했다.
- 커밋: 출력 압축 훅(rtk)이 `git commit` 을 `rtk git commit` 으로 바꾸면 auto 모드가 판정하지 못하고, 바뀐 형태는 커밋 사전 검사 훅이 거부해 일부 커밋은 사용자가 `!git commit -F` 로 실행했다. `harness/` 파일이 든 커밋은 보호 훅 때문에 스테이징부터 사용자가 했다.
- `pnpm exec`·`pnpm run` 이 `/workspace` 에서 자동 설치(`Packages: +1 -100`)를 돌린다(Phase 1 과 같은 현상, 락파일 변화 없음).
