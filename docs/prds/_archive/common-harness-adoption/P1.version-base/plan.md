# Plan: Phase 1 버전 기반

## Summary

Vitest·`@vitest/coverage-v8` 를 5.0.5 로 올리고, sas-devc 와 겹치는 공용 도구를 sas-devc 락파일이 해석한 버전으로 맞춘다. 남은 `^` 표기 13건을 정확 고정하고 pnpm 12 설정(`strictPeerDependencies`·`saveExact`)을 더한다. coverage 를 Vitest 4/5 에서 측정해 대조하고, 이후 phase 의 기준선으로 남긴다.

## User Story

As a sas-wiki 유지보수자, I want 테스트 러너와 공용 도구 버전이 sas-devc 공용 하네스와 같게, so that 이후 phase 에서 공용 ESLint 조각·집행 테스트를 붙일 때 버전 차이 때문에 생기는 실패를 원인에서 뺄 수 있다.

## Problem → Solution

- 현재: vitest·coverage-v8 `^4.1.8`(락 4.1.10), prettier `^3.8.3`(락 3.9.5), secretlint·preset 13.0.7, typescript-eslint 8.72.0. `^` 표기 13건. pnpm 12 설정은 `engineStrict` 만. pnpm 12.16.1·`packageManager`·락파일 갱신은 Phase 0(`3055406`)에서 이미 끝났고, 이 phase 는 pnpm 12 설정 추가와 문구 정리만 한다.
- 목표: vitest·coverage-v8 5.0.5, prettier 3.9.6, secretlint·preset 13.1.0, typescript-eslint 8.72.1. 모든 레지스트리 의존성 정확 고정. `strictPeerDependencies: true`, `saveExact: true`. 중복 의존성 정리(dedupe). coverage 하한 86/76/92/89 유지.

## Metadata

- **Complexity**: Medium(파일 수는 적지만 락파일·실행 환경이 넓게 바뀐다)
- **Source PRD**: `docs/prds/common-harness-adoption/prd.md`
- **PRD Phase**: Phase 1 버전 기반
- **Estimated Files**: 5(`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `scripts/lib/sandbox.ts` 주석, `README.md` 한 줄)

---

## UX Design

### Before

N/A — internal change

### After

N/A — internal change

### Interaction Changes

| Touchpoint          | Before             | After                                                 | Notes                                        |
| ------------------- | ------------------ | ----------------------------------------------------- | -------------------------------------------- |
| `pnpm add <pkg>`    | `^x.y.z` 로 기록   | `x.y.z` 로 기록(`saveExact: true`)                    | 손으로 쓴 `^` 는 막지 못한다(강제는 Phase 3) |
| `pnpm install`      | peer 불일치는 경고 | peer 불일치·누락이면 실패(`strictPeerDependencies`)   | 현재·목표 그래프 모두 0건(실측)              |
| `pnpm install` 출력 | —                  | `WARN deprecated @secretlint/...preset-recommend` 1줄 | 13.0.7 에도 같은 문구. 실패 아님             |
| `pnpm run test` 등  | Vitest 4.1.10      | Vitest 5.0.5(fsModuleCache 기본 활성)                 | 실행 시간 단축 관측(참고)                    |

---

## Mandatory Reading

| Priority       | File                                                            | Lines                  | Why                                                 |
| -------------- | --------------------------------------------------------------- | ---------------------- | --------------------------------------------------- |
| P0 (critical)  | `docs/prds/common-harness-adoption/P1.version-base/research.md` | 12-25, 97-196, 309-449 | 목표 버전·실측·측정 절차·커밋 순서                  |
| P0 (critical)  | `package.json`                                                  | 45-81                  | 바꿀 의존성 선언                                    |
| P0 (critical)  | `pnpm-workspace.yaml`                                           | all                    | pnpm 설정 위치(`.npmrc` 아님), 기존 주석 형식       |
| P1 (important) | `vitest.config.ts`                                              | all                    | coverage include/exclude·임계(수정 없음, 대조 대상) |
| P1 (important) | `vitest.harness.config.ts`                                      | all                    | 하네스 수집(수정 없음)                              |
| P1 (important) | `sas-devc/package.json`, `sas-devc/pnpm-lock.yaml`              | devDependencies        | 맞출 기준값                                         |
| P2 (reference) | `scripts/lib/sandbox.ts`                                        | 45-53                  | `pnpm_config_verify_deps_before_run` 주석           |
| P2 (reference) | `README.md`                                                     | 30                     | "이 리포의 pnpm(11.x)" 문장                         |
| P2 (reference) | `.github/workflows/ci.yml`                                      | 34-56                  | pnpm·Node 설정(수정 없음 확인용)                    |

## External Documentation

| Topic                       | Source                                                                         | Key Takeaway                                                        |
| --------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Vitest 5 마이그레이션       | https://github.com/vitest-dev/vitest/blob/v5.0.5/docs/guide/migration/index.md | coverage glob 루트 상대, 계측기 교체, fsModuleCache 기본 활성       |
| Vitest 5.1.0                | https://github.com/vitest-dev/vitest/releases/tag/v5.1.0                       | 5.0.5 의 캐시 경쟁(`ENOTEMPTY`, PR #11697) 수정. 이번엔 올리지 않음 |
| pnpm 설정                   | https://pnpm.io/settings, https://pnpm.io/settings/peer-dependencies           | 설정은 `pnpm-workspace.yaml`, `strictPeerDependencies`·`saveExact`  |
| minimumReleaseAge           | https://pnpm.io/settings/dependency-resolution                                 | 기본 1440분·non-strict, 젊은 버전 add 시 Exclude 자동 기록          |
| Prettier 설치               | https://prettier.io/docs/install                                               | 패치에도 출력이 바뀔 수 있어 정확 고정 권장                         |
| typescript-eslint 의존 범위 | https://typescript-eslint.io/users/dependency-versions/                        | 8.72.1 peer: eslint ^10, typescript <6.1.0 — 현재 범위 안           |
| 의존성 고정 관행            | https://docs.renovatebot.com/dependency-pinning/                               | 앱은 모든 의존성 고정                                               |

---

## Patterns to Mirror

### PNPM_WORKSPACE_SETTING

설정마다 위에 영어 주석으로 왜 두는지를 적는다. 키는 camelCase.

```yaml
# SOURCE: pnpm-workspace.yaml:7-9
# Fail `pnpm install` on a Node older than package.json engines (>=24.15.0, which sas-devc common-ts needs; type
# stripping is stable since 24.12). Without this pnpm 11 only warns and installs anyway.
engineStrict: true
```

### MANIFEST_EXACT_PIN

이 저장소의 정확 고정 표기. 연산자 없이 `x.y.z`. `file:` 프로토콜은 표기 규칙 대상이 아니다.

```json
// SOURCE: package.json:47-50
"@eslint/js": "10.0.1",
"@sas/eslint-plugin-common-ts": "file:harness/common-ts",
"@secretlint/secretlint-rule-preset-recommend": "13.0.7",
```

### CODE_COMMENT

코드 주석은 한국어, 이유를 적는다.

```ts
// SOURCE: scripts/lib/sandbox.ts:49-51
// node_modules 는 원본 링크라 사본의 의존성 검사는 의미가 없고 설치가 원본 의존성을 지울 수 있다.
// pnpm 11 은 pnpm_config_ 접두만 읽으므로 npm_config_ 대신 이 이름을 쓴다.
pnpm_config_verify_deps_before_run: 'false',
```

### COMMIT_MESSAGE

이 phase 의 Task 는 제품 코드가 아니라 의존성·설정 갱신이다. sas-prp-task 의 GREEN 커밋을 Task 마다 하나씩 두되, 제목은 각 Task 의 COMMIT 줄을 쓰고 본문에 `Phase: P1` 줄을 둔다.

```text
chore(deps): <무엇을 한다>

<왜·실측 근거>

Phase: P1
PRP-Auto: true
Claude-Session: https://claude.ai/code/session_019io2QWNTeuEj8jETFUg8Nn
```

### ERROR_HANDLING / LOGGING / REPOSITORY / SERVICE / TEST_STRUCTURE

해당 없음 — 제품 코드·테스트를 새로 쓰지 않는다.

---

## Files to Change

| File                     | Action | Justification                                                                    |
| ------------------------ | ------ | -------------------------------------------------------------------------------- |
| `package.json`           | UPDATE | `^` 13건 정확 고정, 공용 도구 4건, vitest·coverage-v8 5.0.5                      |
| `pnpm-lock.yaml`         | UPDATE | `pnpm install`·`pnpm add`·`pnpm dedupe` 결과                                     |
| `pnpm-workspace.yaml`    | UPDATE | `strictPeerDependencies: true`, `saveExact: true`, engineStrict 주석의 pnpm 버전 |
| `scripts/lib/sandbox.ts` | UPDATE | 주석 한 줄(pnpm 11 → pnpm 11 이상). 동작 변화 없음                               |
| `README.md`              | UPDATE | 30행 "pnpm(11.x)" 을 12 기준으로. `--` 전달 동작을 실측해 맞춘다                 |

## NOT Building

- secretlint·knip·jscpd 설정·스크립트·훅·CI 연결(Phase 2).
- 정확 고정·sas-devc 하한·성숙 예외 형식을 강제하는 린트·테스트(사용자 결정 2026-11-17: Phase 3 린트와 Phase 5 집행 폴더).
- sas-devc 에만 있는 패키지(stryker, eslint-plugin-n·promise·jsonc·eslint-plugin, prettier-plugin-packagejson, stylelint 등) 설치.
- Vitest 5.1.0, secretlint 14 전환·preset 제거, lint-staged·knip·jscpd 최신 패치.
- `engines.node` 표기 변경(Node 25 문제), coverage 임계값 조정, `vitest.config.ts` 주석의 옛 실측값 갱신.
- `.github/workflows/ci.yml`·`.husky/*` 수정(실측상 필요 없음).
- pnpm 12 자체로의 전환(Phase 0 `3055406` 에서 완료).
- 뮤테이션 실행(PR 직전까지 금지).

---

## Step-by-Step Tasks

공통 규칙(모든 Task):

- `/workspace` 에서 매니페스트를 고친 직후 `pnpm install`(또는 `pnpm add`)을 **명시적으로** 실행하고 결과 락을 같은 커밋에 담는다. pnpm 12 의 `verifyDepsBeforeRun` 기본 동작 때문에 매니페스트를 고친 뒤 `pnpm run …` 을 먼저 하면 자동 설치가 락을 바꿔 커밋 경계가 섞인다.
- 매 Task 후 `git diff -- pnpm-workspace.yaml` 에 `minimumReleaseAgeExclude` 가 자동 추가되지 않았는지 본다. 추가됐다면 멈추고 보고한다(목표 버전은 모두 게시 하루 이상이라 예외가 필요 없다는 것이 실측 전제).
- 스테이징은 명시 경로만. `git add -A` 금지. 커밋은 단독 `git -C /workspace commit -F <msgfile>`.
- 넓은 검증(전체 test·test:harness·test:coverage)은 「Validation Commands」의 Linux 클론 절차로 돌린다. `/workspace` 는 9p 라 느리다.
- `harness/` 경로는 Bash 명령 문자열에 쓰지 않는다(보호 훅). 이 phase 는 그 아래 파일을 고치지 않는다.
- 새 RED 테스트는 두지 않는다. 기능 변화가 없는 의존성·설정 변경이고, 버전 값·설정 존재를 단언하는 테스트는 잠금 테스트라 두지 않는다(`.claude/skills/sas-tdd-implement/references/lock-tests.md`). 기존 스위트가 회귀를 판정한다.

### Task 0: Vitest 4 기준선 확인(커밋 없음)

- **ACTION**: 기준선을 이 plan 의 「구현 결과」에 기록한다.
- **IMPLEMENT**: 리서치가 같은 코드 트리(`dbf331e`, 이후 커밋은 문서뿐)에서 측정한 값을 기준선으로 쓴다: test 111파일 1,449건, test:harness 36파일 307건, coverage 대상 31파일, statements 1657/1817(91.19), branches 1146/1341(85.45), functions 309/323(95.66), lines 1493/1623(91.99). 실행 환경 Node 24.22.1, pnpm 12.16.1 도 함께 적는다. Task 1 시작 전 `git diff dbf331e HEAD --stat -- scripts vitest.config.ts vitest.harness.config.ts package.json pnpm-lock.yaml` 가 비어 있지 않으면 「Validation Commands」의 클론 절차로 v4 를 다시 잰다.
- **MIRROR**: research.md 5.1 표 형식.
- **IMPORTS**: 없음.
- **GOTCHA**: `coverage-summary.json` 키는 절대 경로다. 비교할 때 클론 루트 접두사를 뗀다.
- **VALIDATE**: 기준선 표가 「구현 결과」에 있다.

### Task 1 (C1): 남은 범위 표기 정확 고정 + pnpm 엄격 설정

- **ACTION**: `package.json` 의 `^` 13건을 **현재 락 해석값**으로 고정하고, `pnpm-workspace.yaml` 에 설정 두 개를 더한다.
- **IMPLEMENT**:
  - devDependencies: `@vitest/coverage-v8` `4.1.10`, `husky` `9.1.7`, `prettier` `3.9.5`, `uuid` `14.0.2`, `vitest` `4.1.10`.
  - dependencies: `hast-util-to-string` `3.0.1`, `mdast-util-find-and-replace` `3.0.2`, `rehype-sanitize` `6.0.0`, `rehype-stringify` `10.0.1`, `remark-parse` `11.0.0`, `remark-rehype` `11.1.2`, `unified` `11.0.5`, `unist-util-visit` `5.1.0`.
  - 값은 쓰기 전에 `pnpm-lock.yaml` importers 의 `version` 으로 다시 확인한다(리서치 실측값과 다르면 락값을 따른다).
  - `pnpm-workspace.yaml` 의 `engineStrict` 블록 뒤에 추가:

    ```yaml
    # Fail install when a peer dependency is missing or out of range (e.g. vitest and @vitest/coverage-v8 must
    # match exactly, common-ts pins typescript/eslint ranges). `pnpm peers check` reports nothing today.
    strictPeerDependencies: true

    # `pnpm add` writes exact versions; this repo pins every registry dependency. This is only a default:
    # hand-edited ranges are not rejected here.
    saveExact: true
    ```

  - `pnpm install` 실행.

- **MIRROR**: PNPM_WORKSPACE_SETTING, MANIFEST_EXACT_PIN.
- **IMPORTS**: 없음.
- **GOTCHA**: 락 diff 는 importer `specifier` 13줄뿐이어야 한다(실측). 해석 버전이 바뀌면 멈추고 원인을 본다. `savePrefix` 는 쓰지 않는다(D6).
- **VALIDATE**: `git diff -- pnpm-lock.yaml` 가 specifier 줄만; `pnpm install --frozen-lockfile` 성공; `pnpm peers check` exit 0; typecheck·lint·format:check 통과; test 는 Linux 클론.
- **COMMIT**: `chore(deps): 남은 범위 표기를 정확 고정하고 peer 를 엄격히 검사한다`

### Task 2 (C2): 공용 도구를 sas-devc 락 값에 맞춤

- **ACTION**: 겹치는 공용 도구 4종을 sas-devc 락 해석값으로.
- **IMPLEMENT**: `pnpm add -D -E prettier@3.9.6 secretlint@13.1.0 @secretlint/secretlint-rule-preset-recommend@13.1.0 typescript-eslint@8.72.1`
- **MIRROR**: MANIFEST_EXACT_PIN.
- **IMPORTS**: 없음.
- **GOTCHA**:
  - `WARN deprecated @secretlint/secretlint-rule-preset-recommend@13.1.0` 는 예상 출력이다(13.0.7 도 같음, secretlint 14 내장 안내).
  - prettier 3.9.6 재포맷은 실측 0건. `pnpm run format:check` 가 실패하면 포맷 결과만 담은 `style:` 커밋으로 나누고 그 SHA 를 `.git-blame-ignore-revs` 에 등록한다.
  - typescript-eslint 만 올려도 `@typescript-eslint/*` 8.72.0 계열이 남는다(다른 플러그인이 잡음). Task 3 에서 정리한다.
  - 나머지 겹치는 패키지는 이미 sas-devc 선언 범위를 만족하므로 건드리지 않는다(research.md 3.1). "하한 정렬"은 sas-devc 선언 범위를 semver 로 만족하는 것으로 정의한다(D7).
- **VALIDATE**: `pnpm peers check` exit 0; `pnpm-workspace.yaml` 변화 없음; typecheck·lint(위반 0)·format:check; test 는 Linux 클론.
- **COMMIT**: `chore(deps): 공용 도구를 sas-devc 락 값에 맞춘다`

### Task 3 (C2b): 중복 의존성 정리

- **ACTION**: `pnpm dedupe` 를 별도 커밋으로(D3).
- **IMPLEMENT**: `pnpm dedupe` 실행. 결과 락만 커밋.
- **MIRROR**: —
- **IMPORTS**: 없음.
- **GOTCHA**: 런타임 의존성 `mdast-util-from-markdown` 이 2.0.3 → 2.1.0 으로 바뀐다. 제품 출력이 바뀌지 않았음을 확인해야 한다. 별도 커밋인 이유는 문제가 생기면 이것만 되돌리기 위해서다.
- **VALIDATE**:
  - `pnpm dedupe --check` exit 0; `pnpm peers check` exit 0.
  - Linux 클론에서 같은 커밋 이력 위에 Task 2 락과 Task 3 락으로 각각 설치해 `node scripts/summary.ts --env dev`·`--env prod`, `node scripts/feeds.ts --env dev --count 200 --ignore ignore-feeds.json`·`--env prod …` stdout 을 비교한다. 커밋이 다르면 `sourceCommit`·`generatedAt` 이 달라질 수 있으므로 그 두 필드를 뺀 나머지가 같아야 한다.
  - test 통과(Linux 클론).
- **COMMIT**: `chore(deps): 중복 의존성을 합친다`

### Task 4 (C3): Vitest 5.0.5

- **ACTION**: vitest·`@vitest/coverage-v8` 를 한 커밋에서 5.0.5 로.
- **IMPLEMENT**: `pnpm add -D -E vitest@5.0.5 @vitest/coverage-v8@5.0.5`. `vitest.config.ts`·`vitest.harness.config.ts` 는 수정하지 않는다(실측상 필요 없음).
- **MIRROR**: MANIFEST_EXACT_PIN.
- **IMPORTS**: 없음.
- **GOTCHA**:
  - coverage-v8 의 peer 가 `vitest: 5.0.5` 정확 일치라 둘을 나누면 strict peer 설치가 실패한다.
  - vite 는 8.1.4 유지(peer `^6.4 || ^7 || ^8` 범위 안). 직접 선언하지 않는다.
  - `ast-v8-to-istanbul` 은 1.0.8 로 해석된다(sas-devc 락은 1.0.7). v5 수치는 1.0.8 기준.
  - 5.0.5 의 fsModuleCache 동시 삭제 경쟁(`ENOTEMPTY`)으로 간헐 실패가 날 수 있다. 하네스 수집 계약 테스트가 Vitest 안에서 `vitest list` 를 띄우기 때문이다. 실패하면 로그에 `ENOTEMPTY` 가 있는지부터 보고, 있으면 멈추고 보고한다(5.1.0 은 sas-devc 와 함께 올리는 후속 과제).
- **VALIDATE**: `pnpm peers check` exit 0; typecheck·lint·format:check; Linux 클론에서 test·test:harness·test:coverage; v4/v5 coverage 파일 목록·4지표 대조(파일 31개 동일, 하한 86/76/92/89 이상). 하한 미만이면 파일 목록 변화 → 계측 카운터 변화 → 실제 누락 순으로 분류해 보고하고 사용자 결정을 받는다.
- **COMMIT**: `chore(deps): Vitest 를 5.0.5 로 올린다`(본문에 v4/v5 4지표 표)

### Task 5: pnpm 12 기준 문구 정리(부수 수정, 별도 커밋)

- **ACTION**: pnpm 11 을 가리키는 낡은 문구 세 곳을 고친다.
- **IMPLEMENT**:
  - `pnpm-workspace.yaml` engineStrict 주석: "Without this pnpm 11 only warns" → "Without this pnpm only warns"(12 에서도 기본값은 경고).
  - `scripts/lib/sandbox.ts:50`: "pnpm 11 은 pnpm_config_ 접두만 읽으므로" → "pnpm 11 이상은 pnpm_config_ 접두만 읽으므로"(리서치가 12.16.1 에서 동작을 실측).
  - `README.md:30`: 먼저 `/workspace` 에서 `pnpm run summary -- --env dev` 가 pnpm 12.16.1 에서도 `Unexpected argument '--env'` 로 끝나는지 확인한다. 같으면 "pnpm(11.x)" → "pnpm(11 이상)". 다르면 문장을 실제 동작에 맞게 고치고 그 사실을 보고한다.
- **MIRROR**: CODE_COMMENT.
- **IMPORTS**: 없음.
- **GOTCHA**: sandbox.ts 는 주석만 바꾼다. 동작 변경 금지.
- **VALIDATE**: format:check; `scripts/__tests__/testSandbox.test.ts`, `scripts/__tests__/readme.contract.test.ts` 통과.
- **COMMIT**: `docs: pnpm 12 기준으로 버전 언급을 고친다`

---

## Testing Strategy

### Unit Tests

새 테스트 없음(공통 규칙). 기존 스위트로 판정한다.

| Test                     | Input               | Expected Output                                   | Edge Case? |
| ------------------------ | ------------------- | ------------------------------------------------- | ---------- |
| `pnpm run test`          | 각 Task 커밋        | 111파일 1,449건 통과                              | No         |
| `pnpm run test:harness`  | Task 4 커밋         | 36파일 307건 통과(수집 계약이 Vitest 5 에서 성립) | Yes        |
| `pnpm run test:coverage` | Task 4 커밋         | 하한 86/76/92/89 통과, 파일 31개                  | Yes        |
| summary·feeds 출력 비교  | Task 2 vs Task 3 락 | `sourceCommit`·`generatedAt` 외 동일              | Yes        |
| `pnpm peers check`       | 각 Task 커밋        | exit 0                                            | No         |

### Edge Cases Checklist

- [ ] 락 해석값이 리서치 실측과 다를 때(Task 1) — 락값을 따른다
- [ ] `minimumReleaseAgeExclude` 자동 기록 — 멈추고 보고
- [ ] prettier 재포맷 발생 — `style:` 커밋 분리 + blame-ignore
- [ ] `ENOTEMPTY` 간헐 실패 — 멈추고 보고
- [ ] coverage 하한 미만 — 분류 뒤 사용자 결정
- [ ] pre-push 사본은 `/workspace/node_modules` 를 링크한다 — push 전 `/workspace` 설치 상태가 마지막 커밋 락과 같아야 한다

---

## Validation Commands

### Static Analysis

```bash
pnpm run typecheck && pnpm run lint && pnpm run format:check
pnpm peers check
pnpm install --frozen-lockfile
```

EXPECT: 모두 exit 0. lint 위반 0.

### Full Test Suite (Linux 클론, 커밋별 분리 설치)

```bash
B=/tmp/claude-1000/-workspace/f7fe2ec2-e668-4026-9f9c-d65e416fb07b/scratchpad/p1; S=$B/store
git -c safe.directory='*' clone -q /workspace "$B/c" && git -C "$B/c" checkout -q <검사할 커밋>
cd "$B/c" && CI=1 HUSKY=0 pnpm install --frozen-lockfile --store-dir "$S"
./node_modules/.bin/vitest run
./node_modules/.bin/vitest run --config vitest.harness.config.ts --passWithNoTests=false
./node_modules/.bin/vitest run --coverage
```

EXPECT: Unit Tests 표의 수치. `node_modules` 를 `/workspace` 로 링크하지 않는다(v4·v5 가 섞인다). store 도 `/workspace` 밖에 둔다(전역 storeDir 가 `/workspace` 안). v4·v5 를 비교할 때는 클론 폴더를 나눈다.

### coverage 대조

research.md 5.2 의 `covdiff.mjs` 를 스크래치패드에 두고 v4(Task 0 기준선 또는 Task 3 커밋 클론)와 v5(Task 4 커밋 클론)의 `logs/coverage/coverage-summary.json` 을 비교한다.

EXPECT: 파일 목록 동일(31), 4지표 하한 이상.

### Build

```bash
node scripts/summary.ts --env prod --out cache/summary.prod.json && node scripts/feeds.ts --env prod --count 200 --ignore ignore-feeds.json --out cache/feeds.prod.json
```

EXPECT: exit 0(Linux 클론에서).

### Manual Validation

- [ ] 각 커밋의 `git diff --stat` 이 그 Task 파일만 담는다
- [ ] `pnpm-workspace.yaml` 에 Exclude 자동 기록 없음
- [ ] 마지막 커밋 뒤 `/workspace` 에서 `pnpm install --frozen-lockfile` 로 설치 상태를 맞춘다

---

## Acceptance Criteria

- [ ] Task 0~5 완료, 커밋 5개(+재포맷 시 `style:` 1개)
- [ ] typecheck·lint·format:check·test·test:harness·test:coverage 통과
- [ ] coverage 하한 86/76/92/89 유지, v4/v5 파일 목록 동일
- [ ] 레지스트리 의존성 모두 정확 고정, `strictPeerDependencies`·`saveExact` 설정
- [ ] `pnpm peers check`·`pnpm dedupe --check` exit 0
- [ ] summary·feeds 출력 불변(dedupe 전후)

## Completion Checklist

- [ ] 설정 주석이 기존 형식(영어, 이유)을 따른다
- [ ] 코드 주석은 한국어
- [ ] 범위 밖 패키지·설정을 건드리지 않았다
- [ ] 뮤테이션을 돌리지 않았다
- [ ] 「구현 결과」에 기준선·v5 수치·커밋 SHA 를 적었다

## Risks

| Risk                                                      | Likelihood | Impact | Mitigation                                                                                                                                      |
| --------------------------------------------------------- | ---------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Vitest 5.0.5 fsModuleCache `ENOTEMPTY` 간헐 실패          | L          | M      | 로그 확인 후 보고, 5.1.0 은 sas-devc 와 함께(후속)                                                                                              |
| 상류 플러그인의 peer 범위 지연으로 strict 설치 막힘(미래) | M          | M      | 좁은 `peerDependencyRules.allowedVersions` 예외(12.16.1 유효, 12.19 부터 deprecated → `overrides` 의 `:peer` 문법) + 사유·추가일·제거 조건 주석 |
| dedupe 로 런타임 파서 버전 변화                           | L          | M      | 별도 커밋, 출력 비교, 문제 시 그 커밋만 되돌림                                                                                                  |
| 9p 위 `pnpm install` 이 느리거나 중단                     | M          | L      | 재실행, 락 diff 확인                                                                                                                            |
| 매니페스트 수정 뒤 `pnpm run` 자동 설치로 커밋 경계 섞임  | M          | L      | 공통 규칙: 수정 직후 명시 설치                                                                                                                  |
| Node 25 에서 Vitest 5 엔진 불일치로 설치 실패             | L          | L      | 현재 CI·컨테이너 Node 24. `engines` 표기는 후속 검토                                                                                            |

## Notes

리서치 요약(`P1.version-base/research.md`):

- 목표 상태(Vitest 5.0.5 + 공용 도구 정렬)를 Linux 클론에서 실측했다. typecheck·lint·format:check, test:coverage 111파일 1,449건, test:harness 36파일 307건 통과.
- coverage: 대상 31파일이 v4·v5 동일. v5 91.08/85.37/95.67/91.99(v4 91.19/85.45/95.66/91.99), 차이 최대 0.11%p, 카운터 변화 6파일은 계측기 차이.
- Vitest 5.0.5 고정은 sas-devc·common-ts devDependencies 와 같은 조합이라 유지. 5.0.6 이상 5.0.x 없음. 5.1.0 의 캐시 경쟁 수정은 남은 위험.
- 목표 버전은 sas-devc 락 해석값. 모두 게시 하루 이상이라 `minimumReleaseAgeExclude` 불필요. 기본(non-strict)에서 젊은 버전을 add 하면 Exclude 가 자동 기록되므로 diff 를 확인한다. 예외가 필요하면 `이름@정확버전` + 사유·추가일·제거 조건 주석.
- `strictPeerDependencies`: 현재·목표 그래프 peer 문제 0건. `saveExact` 와 `savePrefix: ''` 는 같은 결과. 둘 다 `pnpm-workspace.yaml`(pnpm 11 이상은 `.npmrc` 에서 인증 계열만 읽음). 표기 강제 수단은 아니다.
- `engineStrict`·`engines.node >=24.15.0` 유지. 목표 락의 모든 패키지가 Node 24.15.0·24.22.1 허용, Node 25 에서만 vitest 위반.
- prettier 3.9.6 재포맷 0건(3.9.10·3.10.1 도 0건). CI·훅 수정 없음. preset-recommend 는 13.x 모두 deprecated 표시(secretlint 14 내장).
- 강제 하네스 후보: H1 정확 고정(린트 `package-json/restrict-dependency-ranges`), H3 sas-devc 범위 satisfies·H4 Node·pnpm 정렬(수동 `.contract`), H5 Exclude 형식(guard). 버전 값·설정 존재 단언은 잠금 테스트라 두지 않는다.

사용자 결정(2026-11-17):

- D1 목표 버전: sas-devc 락 값.
- D2 고정 범위: `^` 13건 전부(dependencies 포함) — 권고대로.
- D3 `pnpm dedupe`: 별도 커밋으로 포함.
- D4 강제 하네스: Phase 3(린트)·Phase 5(집행 폴더)에서. 이 phase 에는 두지 않는다.
- D5 `minimumReleaseAge`: 기본 유지, 단계마다 diff 확인 — 권고대로.
- D6 `saveExact: true` — 권고대로.
- D7 sas-devc 하한 관계: 선언 범위 semver satisfies — 권고대로.

후속(범위 밖): secretlint 14 전환과 preset 제거, Vitest 5.1.0(간헐 실패 시 sas-devc 와 함께), sas-devc 의 사유 없는 `minimumReleaseAgeExclude` 3건(이슈 후보), `engines.node` 의 Node 25 허용 표기 검토.

## 구현 결과

실행 환경: Node 24.22.1, pnpm 12.16.1. 검증은 `/tmp` 아래 Linux 클론에서 자체 설치(`--store-dir` 분리, `node_modules` 링크 없음)로 했다.

**기준선(Task 0)**: 기준 커밋 뒤 코드 변경이 없어 리서치 측정값을 쓴다. Task 3 상태에서 다시 재도 같았다.

| 지표       | v4.1.10          | v5.0.5(Task 4)   | 하한 |
| ---------- | ---------------- | ---------------- | ---- |
| statements | 1657/1817 91.19% | 1656/1818 91.08% | 86   |
| branches   | 1146/1341 85.45% | 1150/1347 85.37% | 76   |
| functions  | 309/323 95.66%   | 310/324 95.67%   | 92   |
| lines      | 1493/1623 91.99% | 1493/1623 91.99% | 89   |

- 대상 파일 31개 동일. 카운터가 바뀐 6파일(derive·git·parse·parseVault·schemaValidator·wikilinkPlugin)은 리서치 실측과 같고 계측기 차이다.
- test 111파일 1,449건, test:harness 36파일 307건: Task 1~5 모든 단계에서 통과.

**커밋**

| Task | 커밋      | 내용                                                                           |
| ---- | --------- | ------------------------------------------------------------------------------ |
| 1    | `e6b1687` | `^` 13건 정확 고정, `strictPeerDependencies`·`saveExact`. 락은 specifier 13줄  |
| 2    | `c434863` | prettier 3.9.6, secretlint·preset 13.1.0, typescript-eslint 8.72.1. 재포맷 0건 |
| 3    | `b244b33` | `pnpm dedupe`. mdast-util-from-markdown 2.0.3→2.1.0, micromark 4.0.2→4.0.3     |
| 4    | `e719f96` | vitest·coverage-v8 5.0.5. 설정 수정 없음                                       |
| 5    | `7c28d60` | pnpm 12 문구 세 곳                                                             |

**특이사항**

- 매 단계 `minimumReleaseAgeExclude` 자동 기록 없음, `pnpm peers check` 0건.
- Task 1 설치 출력에 `Packages: -100` 이 나왔다. 락 해석은 그대로(specifier 13줄만)였고 frozen 설치·정적 검사·테스트가 통과해, 이전 설치가 남긴 `node_modules` 의 여분을 정리한 것으로 판단한다.
- Task 3 검증: stdout summary·summary 아티팩트에는 본문 HTML 이 없어, wiki 문서 67개 본문을 dedupe 전후 `renderMarkdownToHtml` 로 렌더해 sha256 을 비교했다(전부 동일). summary·feeds(dev·prod)도 `sourceCommit`·`generatedAt` 외 동일.
- Task 5: pnpm 12 도 `--` 를 스크립트에 넘긴다. README 의 옛 오류 문구 `Unexpected argument '--env'` 는 실제 출력과 달라 `알 수 없는 인자: --`(exit 2)로 바로잡았다.
- REFACTOR: 의존성·설정·주석 변경뿐이라 정리 대상 코드가 없어 생략했다.
- phase 감사: mini(로직 변경 없음, 도구 영향은 전체 스위트·출력 비교로 이미 확인) + 단위·통합 회귀(test 1,449건·test:harness 307건 통과). 지적 1건(Medium): `engines.node >=24.15.0` 이 Vitest 5.0.5 가 거부하는 Node 25 를 허용한다. 사용자 결정(2026-11-17)으로 sas-devc 와 같은 값을 유지하고 sas-devc #70 으로 보고했다.
