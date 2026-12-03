# Plan: Phase 7 — 마무리

## Summary

sas-devc `6977d52`(copy run 의 서브모듈 지원 포함)를 설치한 상태에서, 저장소 전용 v9fs 실행기 두 개(`testSandbox.ts`·`prePushSandbox.ts`)를 걷어내고 테스트 계열 스크립트를 공용 `common-ts copy run` 으로 감싸 훅을 sas-devc 모양에 맞춘다. 공용 하네스의 새 선택 기능 둘(restricted-messages 추가 파일, `docs/memory` 링크 검사)을 들이고, 상류 이슈를 검사기별로 등록한 뒤 `harness/` 보호 복구·커밋 품질 훅 복구·Windows 호스트 검증으로 PRD 를 닫는다.

## User Story

As 이 저장소의 유지 관리자, I want 테스트·push 검사를 공용 하네스의 실행 방식 하나로 돌리고 미룬 마무리 항목을 닫기를, so that 저장소 전용 실행기를 관리하지 않고 공용 하네스 개선을 그대로 받을 수 있다.

## Problem → Solution

v9fs 대응이 저장소 전용 스크립트 두 개(약 1,100행 + 테스트)이고, pre-push 는 v9fs 분기로 sas-devc 와 모양이 다르며, 테스트 게이트는 공용 인자 검사 밖에 있다. 상류 후보·보호 해제·전역 훅 해제·Windows 검증이 열려 있다. → 테스트 계열 4개 스크립트를 `common-ts copy run … -- vitest|stryker` 로, pre-push 는 7게이트 제자리(테스트만 사본), 테스트 게이트를 공용 인자 검사에 넣는다. 남은 항목은 사용자 확인 지점을 묶어 닫는다.

## Metadata

- **Complexity**: Large
- **Source PRD**: `docs/prds/common-harness-adoption/prd.md`
- **PRD Phase**: Phase 7 마무리
- **Estimated Files**: 약 25(삭제 6 포함)

---

## UX Design

### Before

```
git push (v9fs)
 └─ prePushSandbox.ts: push 대상 커밋을 Linux 임시 클론에 받아 7게이트
pnpm test (v9fs)
 └─ testSandbox.ts: 작업 트리를 패치로 재구성한 임시 사본에서 vitest (서브모듈 비움)
pnpm run test:coverage
 └─ 항상 제자리
```

### After

```
git push (어디서나)
 └─ 7게이트 제자리: typecheck → lint:strict → format:check → knip → jscpd → secretlint
                    → test:coverage (= common-ts copy run, v9fs 면 /tmp/sas-wiki/test 사본, 보고서 회수)
pnpm test / test:harness / test:mutation
 └─ common-ts copy run --mode auto(기본): v9fs 면 사본, 아니면 제자리
```

### Interaction Changes

| Touchpoint                 | Before                                  | After                                                  | Notes                                                                                   |
| -------------------------- | --------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `git push` 검사 대상       | push 대상 커밋                          | 현재 작업 트리                                         | 커밋 단위 정확성은 CI(`fetch-depth: 0`). v9fs 위 push 약 3분 → 약 4분(측정, 아래 Notes) |
| `pnpm test` 첫 실행(v9fs)  | 사본 동기화 1초 미만                    | 동기화 13~62초 + 오프라인 설치 약 1초, 사본당 약 505MB | 이후 증분                                                                               |
| `test:coverage` (v9fs)     | 제자리(느림)                            | 사본 실행 + `logs/coverage` 회수                       | `coverage-summary.json` 의 키가 사본 절대 경로(알려진 한계)                             |
| Windows 호스트 `pnpm test` | testSandbox 가 bin 을 node 로 직접 실행 | `-- vitest` 를 셸 없이 띄워 실패 예상(미검증)          | 사용자 결정 D1: 알려진 제한으로 둠                                                      |

---

## Mandatory Reading

| Priority | File                                                                                                                 | Lines                        | Why                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------- |
| P0       | `harness/common-ts/docs/checks/copy.md`                                                                              | all                          | copy run 계약(옵션·사본 구성·환경·제약)                                             |
| P0       | `docs/prds/common-harness-adoption/P7.wrap-up/research.md`                                                           | 1·2·3·4·5장                  | 실측·대안·판정표·절차                                                               |
| P0       | `package.json`                                                                                                       | 16-45                        | 현재 스크립트(`test` 21, `test:coverage` 22, `test:harness` 26, `test:mutation` 27) |
| P0       | `harness/test-utils/vitestProbe.ts`                                                                                  | 52-75                        | `commandArgs` — 래퍼 앞머리를 푸는 곳                                               |
| P0       | `harness/wiki-documents/__tests__/testSelection.contract.test.ts`                                                    | 81-82, 196-240               | `isWrapped`, 래퍼 잠금 테스트, `commandArgs` 사례 표                                |
| P0       | `harness/wiki-documents/__tests__/gitHooks.contract.test.ts`                                                         | 55-75, 288-325               | 게이트 상수·`SANDBOX`·v9fs 위임 describe                                            |
| P0       | `harness/enforce/__tests__/suppressionTools.guard.source-scan.test.ts`                                               | 67-107                       | `analyzerGates` 표(테스트 게이트 추가 위치)                                         |
| P1       | `sas-devc/package.json`                                                                                              | 43-50                        | sas-devc 의 copy run 스크립트 형태(모범)                                            |
| P1       | `sas-devc/.husky/pre-push`                                                                                           | all                          | sas-devc pre-push 모양                                                              |
| P1       | `.husky/pre-push`                                                                                                    | all                          | 지울 2번 구역, 3번 구역 주석                                                        |
| P1       | `harness/wiki-documents/__tests__/sasDevcManifest.guard.test.ts`                                                     | 82                           | `SAS_WIKI_SOURCE_REPO` 사용처                                                       |
| P1       | `eslint.config.ts`                                                                                                   | 420-430                      | env-boundary 예외의 sandbox 두 파일                                                 |
| P1       | `harness/common-ts/docs/checks/restricted-messages.md`                                                               | 95-133                       | `additionalFile` 의미(공용 rules 뒤에 프로젝트 rules 연결)                          |
| P1       | `harness/enforce/restricted-messages.json`, `harness/enforce/__tests__/restrictedMessages.guard.source-scan.test.ts` | all                          | 현행 전체 복제 방식과 포함 관계 가드                                                |
| P1       | `harness/common-ts/docs/checks/citations.md`                                                                         | all                          | citations 검사 입력·표기                                                            |
| P2       | `README.md`                                                                                                          | 53, 886-890, 「git 훅과 CI」 | 바뀔 설명                                                                           |
| P2       | `docs/memory/follow-ups/pre-push-sandbox-copy-run.md`                                                                | all                          | 닫을 후속 메모                                                                      |

## External Documentation

| Topic               | Source                                                                          | Key Takeaway                                                                       |
| ------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Windows `.cmd` 실행 | https://nodejs.org/api/child_process.html#spawning-bat-and-cmd-files-on-windows | 셸 없이 `.cmd` 를 띄울 수 없다 → copy run 의 `-- vitest` 는 Windows 에서 실패 예상 |
| CVE-2024-27980      | https://nodejs.org/en/blog/vulnerability/april-2024-security-releases-2         | `shell:false` 로 `.cmd` 는 `EINVAL`                                                |
| githooks pre-push   | https://git-scm.com/docs/githooks#_pre_push                                     | 훅은 push 를 막을 수 있을 뿐 검사 대상은 정하지 않는다                             |

---

## Patterns to Mirror

### COPY_RUN_SCRIPT (sas-devc 모범)

```jsonc
// SOURCE: sas-devc/package.json:43-50
"test": "pnpm run build:harness && common-ts copy run --dest /tmp/sas-devc/test --prepare \"pnpm install --offline --frozen-lockfile --ignore-scripts\" --prepare-when pnpm-lock.yaml --also \"harness/*/dist/**\" --map-paths -- vitest run",
"test:mutation": "… common-ts copy run --dest /tmp/sas-devc/mutation --prepare \"…\" --prepare-when pnpm-lock.yaml … --collect \"logs/mutation/**\" -- stryker run …",
```

이 저장소 형태(거버넌스 R1~R4, `build:harness`·`--also` 는 필요 없음 — `harness/common-ts/dist` 는 추적 파일):

```jsonc
"test": "common-ts copy run --dest /tmp/sas-wiki/test --prepare \"pnpm install --offline --frozen-lockfile --ignore-scripts\" --prepare-when pnpm-lock.yaml --map-paths -- vitest run --project scripts --project harness-enforce",
"test:coverage": "common-ts copy run --dest /tmp/sas-wiki/test --prepare \"pnpm install --offline --frozen-lockfile --ignore-scripts\" --prepare-when pnpm-lock.yaml --collect \"logs/coverage/**\" --map-paths -- vitest run --coverage --project scripts --project harness-enforce",
"test:harness": "common-ts copy run --dest /tmp/sas-wiki/test --prepare \"pnpm install --offline --frozen-lockfile --ignore-scripts\" --prepare-when pnpm-lock.yaml --map-paths -- vitest run --project harness-self",
"test:mutation": "common-ts copy run --dest /tmp/sas-wiki/mutation --prepare \"pnpm install --offline --frozen-lockfile --ignore-scripts\" --prepare-when pnpm-lock.yaml --collect \"logs/mutation/**\" -- stryker run stryker.config.ts",
```

규칙: `--mode` 를 적지 않는다(R2). vitest 세 스크립트는 `--dest` 를 공유한다(R3). `--collect` 대상은 `vitest.config.ts` 의 `coverage.reportsDirectory` 와 같다(R4). 저장소 코드에서 v9fs 를 따로 판별하지 않는다(R5). 훅·CI 는 `pnpm run <스크립트>` 로만 부른다(R6).

### ANALYZER_GATE_TABLE

```ts
// SOURCE: harness/enforce/__tests__/suppressionTools.guard.source-scan.test.ts:67-95
const analyzerGates = {
  typecheck: { analyzer: 'typescript', gate: 'typecheck', requiredArgv: ['--noEmit', '-p', tsconfigFile] },
  …
  jscpd: { analyzer: 'jscpd', gate: 'report', requiredArgv: ['--config', jscpdConfigFile] },
} as const satisfies Record<string, AnalyzerGate>
```

추가할 항목의 `analyzer`·`gate` 값은 공용 `harness/common-ts/dist/core/collect/suppressionInvocations.js` 의 vitest 분석기 정의와 `sas-devc/src/harness/__tests__/suppressionTools.guard.source-scan.test.ts:63-71,100-126` 의 집행 예를 그대로 따른다(추측해 적지 않는다).

### CHANGE_DETECTOR_TEST

```ts
// SOURCE: harness/wiki-documents/__tests__/testSelection.contract.test.ts:196-212
it(
  'test·test:harness 는 느린 마운트 래퍼를 거치고 test:coverage 는 직접 계측한다',
  changeDetectorTest({ reason: '…' }),
  () => { … },
)
```

값 고정은 `changeDetectorTest` 로 표시하고 관계 단언을 우선한다(`.claude/skills/sas-tdd-implement/references/lock-tests.md`).

### PRE_PUSH_TRACE

```ts
// SOURCE: harness/wiki-documents/__tests__/gitHooks.contract.test.ts:55-75
const STATIC_GATES = ['pnpm run typecheck', 'pnpm run lint:strict', …]
const TEST_GATE = 'pnpm run test:coverage'
const REQUIRED_GATES = [...STATIC_GATES, TEST_GATE]
const gateCounts = (trace: readonly string[]) => …
```

### HOOK_SECTION_COMMENTS

`.husky/pre-push` 는 「━━ N. sas-devc 공통 ━━」·「━━ N. sas-wiki 전용 ━━」 구역 주석과 줄별 설명을 쓴다(Phase 6 사용자 결정). 구역을 지우면 번호를 다시 매긴다.

---

## Files to Change

| File                                                                                                                                                                                                                                           | Action               | Justification                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------- |
| `package.json`                                                                                                                                                                                                                                 | UPDATE               | `test`·`test:coverage`·`test:harness`·`test:mutation` 을 copy run 형태로                       |
| `scripts/testSandbox.ts`, `scripts/__tests__/testSandbox.test.ts`                                                                                                                                                                              | DELETE               | copy run 이 대체                                                                               |
| `scripts/prePushSandbox.ts`, `scripts/__tests__/prePushSandbox.test.ts`                                                                                                                                                                        | DELETE               | D2                                                                                             |
| `scripts/lib/sandbox.ts`, `scripts/lib/__tests__/sandbox.test.ts`                                                                                                                                                                              | DELETE               | 쓰는 곳이 없어짐                                                                               |
| `.husky/pre-push`                                                                                                                                                                                                                              | UPDATE               | 2번 구역(v9fs 분기) 삭제, 주석 번호·설명 갱신                                                  |
| `eslint.config.ts`                                                                                                                                                                                                                             | UPDATE(사용자 `!mv`) | env-boundary 예외에서 sandbox 두 파일 삭제, `node:fs` 의 `statfs`·`statfsSync` import 금지(E4) |
| `harness/test-utils/vitestProbe.ts`                                                                                                                                                                                                            | UPDATE               | `commandArgs` 가 `common-ts copy run <옵션> -- vitest run …` 을 푼다                           |
| `harness/wiki-documents/__tests__/testSelection.contract.test.ts`                                                                                                                                                                              | UPDATE               | 래퍼 잠금·사례 표를 새 형태로, 관계 단언(E3)                                                   |
| `harness/wiki-documents/__tests__/gitHooks.contract.test.ts`                                                                                                                                                                                   | UPDATE               | v9fs describe·`SANDBOX` 삭제, pre-push 본문 단언(E5)                                           |
| `harness/wiki-documents/__tests__/sasDevcManifest.guard.test.ts`                                                                                                                                                                               | UPDATE               | `SAS_WIKI_SOURCE_REPO` 제거                                                                    |
| `harness/enforce/__tests__/suppressionTools.guard.source-scan.test.ts`                                                                                                                                                                         | UPDATE               | 테스트 게이트 추가(E1), 보강 규칙 `temporary(condition)` 에 상류 이슈 번호                     |
| `harness/enforce/__tests__/suppressionSettings.guard.source-scan.test.ts`                                                                                                                                                                      | UPDATE               | 보강 규칙에 상류 이슈 번호                                                                     |
| `harness/enforce/restricted-messages.json`(또는 새 추가 파일), `harness/enforce/__tests__/restrictedMessages.guard.source-scan.test.ts`, `eslint.config.ts` 사용처                                                                             | UPDATE               | `additionalFile` 방식                                                                          |
| `harness/enforce/__tests__/citations.guard.source-scan.test.ts`                                                                                                                                                                                | CREATE               | `docs/memory` 링크 검사                                                                        |
| `harness/wiki-documents/__tests__/documentInvariantsPrefix.commits.test.ts`                                                                                                                                                                    | UPDATE               | SUBJECTS 를 `scripts/test-utils/feedSubjects.ts` 에서 import                                   |
| `scripts/test-utils/driftedVault.ts`, `scripts/feeds.ts`, `scripts/lib/generator.ts`, `scripts/test-utils/generatorRace.ts`, `scripts/__tests__/feeds.{contract,flow,suppression}.test.ts`, `scripts/__tests__/summaryGenerator.build.test.ts` | UPDATE               | 임시 문서 참조 주석 정리(동작 불변)                                                            |
| `README.md`                                                                                                                                                                                                                                    | UPDATE               | 구조 목록, 「개발」 의 임시 사본 단락, 「git 훅과 CI」 의 push 직전 훅·v9fs 단락·#76 문장      |
| `docs/memory/follow-ups/pre-push-sandbox-copy-run.md`, `docs/memory/INDEX.md`                                                                                                                                                                  | UPDATE/DELETE        | 후속 메모 닫기(`sas-memory-manager`)                                                           |
| `docs/prds/common-harness-adoption/prd.md`                                                                                                                                                                                                     | UPDATE               | Status, 결과, Decisions Log                                                                    |

## NOT Building

- 정적 게이트 6개를 copy run 으로 감싸기(sas-devc 형태 아님, 게이트마다 동기화 비용).
- 뮤테이션 실행(PR 직전만). `test:mutation` 은 형태만 바꾼다.
- Windows 호스트용 회피책(node 직접 실행) — D1.
- 상류 이슈의 정책·편의 제안 5건(A03·A14·A17·A18·A21)과 #6 과 겹치는 A04. A04 에 대응하는 PRD Technical Risks 「서브모듈 유지로 출처가 둘」 행은 저장소 안에서 수용한다: 재설치 때 설치기의 「설치본 외 파일」 안내와 diff 로 옛 파일을 지우는 방식을 유지한다(21493a9 에서 19개 제거로 시행). Task 12 에서 그 행을 갱신한다.
- copy run 의 고정 `--dest` 가 원본 하나만 받는 점(거버넌스 상류 후보 ③, 낮음): 문서화된 안전 규칙(`copy.md` 「Marker names another source」)이고 이 저장소는 원본이 하나라 영향이 없어 올리지 않는다.
- 공용 source-scan 검사 도입과 `@sourceScan` 태그(후속), 테스트 프로젝트 소유 검사(b6461bb)·explicit-rules 확장 채택, wiki 문서 citations 18건.
- `scripts/*.mjs` 껍데기 삭제(부모 저장소 이전 미확인 — Task 11 에서 확인만).
- `.claude/`·`.devcontainer/` 의 설치본 외 파일 정리, `.devcontainer` 실행 비트.
- push·PR.

---

## Step-by-Step Tasks

순서 제약: `harness/` 를 고치거나 `harness/...` 경로를 명령에 적는 검증은 **모두 Task 9(보호 복구) 전에** 끝낸다. 복구 뒤에는 클론 경로까지 `harness/` 를 가리키는 Bash 명령이 막힌다.

### Task 0: 기준선

- **ACTION**: `/workspace` HEAD 를 스크래치패드 Linux 클론에 받고 서브모듈을 채운 뒤 기준 건수를 잰다.
- **IMPLEMENT**: `git -c safe.directory='*' clone`, sas-devc 를 `/workspace/sas-devc` 에서 클론해 `6977d52` 체크아웃(Phase 7 준비 때와 같은 절차), `pnpm install --frozen-lockfile`, `pnpm exec vitest list --filesOnly --json` 의 project 별 건수, `pnpm run test:coverage`·`test:harness` 결과(기대 1,679·323).
- **MIRROR**: 사용자 메모 verify-in-linux-clone.
- **GOTCHA**: 클론에 sas-devc 작업 트리를 채워야 copy run 의 서브모듈 경로를 시험할 수 있다.
- **VALIDATE**: 건수 기록(plan 「구현 결과」).

### Task 1: 테스트 계열 스크립트를 copy run 으로 (RED → GREEN)

- **ACTION**: 계약 테스트를 새 형태로 먼저 바꾸고(RED), `package.json`·삭제·도우미를 고친다(GREEN).
- **IMPLEMENT**:
  - RED: `testSelection.contract.test.ts` 의 `isWrapped` 를 「`common-ts copy run ` 으로 시작하고 `-- vitest run` 을 감쌈」으로, 196-212 잠금 테스트를 「test·test:coverage·test:harness 셋 다 copy run 을 거치고 test:coverage 는 `--coverage` 와 `--collect "logs/coverage/**"` 를 갖는다」로 바꾸고 사유를 새로 쓴다. 214-240 사례 표: 허용 — copy run + `--project`·`--config`·`--coverage`, 앞머리 없는 직접 실행 / 거부 — 옛 `node scripts/testSandbox.ts …`, `-- vitest list`, `-- vitest run && echo leaked`, `--` 없는 copy run, `pnpm exec vitest run`, `node vitest run`. E3 관계 단언 추가: 세 스크립트에 `--mode` 없음, 세 스크립트의 `--dest` 값이 같음, `test:coverage` 의 `--collect` 앞부분이 `vitest.config.ts` 의 `coverage.reportsDirectory` 와 같음.
  - GREEN: `package.json` 네 스크립트(Patterns COPY_RUN_SCRIPT). `vitestProbe.ts` 의 `commandArgs`: `common-ts copy run` 앞머리면 첫 `--` 뒤만 취하고, 셸 문자 검사(`vitestProbe.ts:63` 의 정규식)는 `--` 뒤 인자에만 한다(앞의 `--prepare` 따옴표 값 때문). `--prepare` 값은 따옴표째 `split(/\s+/)` 되므로 `--` 위치는 따옴표 밖 첫 단독 `--` 로 찾는다. `sasDevcManifest.guard.test.ts:82` → `repoRoot`. `scripts/testSandbox.ts`·테스트 삭제.
  - E1: `suppressionTools.guard` 의 게이트 표에 `test`·`test:coverage`(필수 인자 `--coverage`)·`test:harness` 를 공용 vitest 분석기로 추가한다. 값은 공용 수집기 정의와 sas-devc 집행 예를 따른다. `test:mutation`(stryker)은 공용 수집기가 stryker 를 아는지 먼저 확인해, 알면 추가하고 모르면 사유를 plan 에 적는다.
- **MIRROR**: COPY_RUN_SCRIPT, ANALYZER_GATE_TABLE, CHANGE_DETECTOR_TEST.
- **IMPORTS**: 기존 import 만. 새 패키지 없음.
- **GOTCHA**: `testSelection` 의 다른 테스트는 `commandArgs`/`configuredArgs` 로 vitest 인자를 재현한다 — `--` 뒤만 넘겨야 `--project` 선택이 그대로다. copy run 은 원본 store 가 락파일 패키지를 모두 가질 때만 오프라인 prepare 가 성공한다(의존성 변경 뒤 원본 `pnpm install` 필요 — README 에 적는다). 같은 `--dest` 를 다른 원본이 쓰면 `copy-destination/foreign`(exit 2).
- **VALIDATE**: Linux 클론에서 `pnpm test`·`pnpm run test:harness`·`pnpm run test:coverage`(제자리 auto), `common-ts copy run --mode copy …` 강제 1회(서브모듈 포함 통과, `logs/coverage` 회수), `pnpm run knip`(삭제 뒤 미사용 없음), 관련 테스트. 인자 가드의 약화 사례(`|| true`, `--coverage.enabled=false`)가 실패하는지. **[사용자 확인 뒤]** 실제 `/workspace`(v9fs)에서 `pnpm run test:harness` 1회 — stderr 의 `common-ts/copy` 결과 줄에서 auto 가 사본(copy)을 골랐는지 본다(리서치는 `--mode copy` 강제로만 v9fs 원본을 시험했다).

### Task 2: pre-push 를 sas-devc 방식으로 (RED → GREEN)

- **ACTION**: v9fs 분기를 지우고 7게이트 제자리 체인만 남긴다.
- **IMPLEMENT**:
  - RED: `gitHooks.contract.test.ts` 의 `SANDBOX` 상수와 「v9fs 위 pre-push 의 임시 클론 위임」 describe 를 지우고, E5 「pre-push 본문(주석 제외)의 `pnpm run` 호출 = 필수 게이트 집합이고 각 1회, `node ` 호출 0건, `stat ` 0건」을 단언한다. fsType 이 `v9fs` 여도 필수 게이트를 제자리에서 각 1회 도는 사례를 남긴다.
  - GREEN: `.husky/pre-push` 2번 구역 삭제, 3번 → 2번, 첫 줄 주석 「push 할 커밋의 저장소 전체」를 「작업 트리 전체(커밋 단위 정확성은 CI)」로, 「sas-devc 와 다른 점」 주석 유지. `scripts/prePushSandbox.ts`·`scripts/lib/sandbox.ts` 와 두 테스트 삭제.
  - `eslint.config.ts`(사용자 적용, Task 1·3 의 변경과 묶어 한 번): env-boundary 예외에서 `scripts/prePushSandbox.ts`·`scripts/testSandbox.ts` 삭제, `no-restricted-imports` 에 `node:fs` 의 `statfs`·`statfsSync` 금지(E4, 메시지: v9fs 판별은 copy run 이 한다). blocked-edit-fallback 으로 스크래치패드 초안 → Linux 클론에서 lint 통과 확인 → 사용자 `!mv`.
- **MIRROR**: PRE_PUSH_TRACE, HOOK_SECTION_COMMENTS.
- **GOTCHA**: `.husky/pre-push` 문자열을 Bash 명령에 그대로 쓰면 커밋 검사 훅이 막을 수 있으므로 Read/Edit 도구로 고친다. 훅 본문 단언은 주석 줄을 빼고 센다.
- **VALIDATE**: `gitHooks.contract` 관련 테스트(test:harness), knip(삭제한 export 잔여 없음), `lint:strict`, Linux 클론에서 실제 pre-push 훅 본문을 `sh -e` 로 1회.

### Task 3: restricted-messages 를 `additionalFile` 로

- **ACTION**: 공용 기본 목록을 복제하던 `harness/enforce/restricted-messages.json` 을 프로젝트 추가분만 담는 파일로 바꾼다.
- **IMPLEMENT**: 공용 기본(`harness/common-ts/dist/schemas/restricted-messages.json`)과 현행 파일의 차이를 계산해 추가분만 남긴다(리서치: 순수 추가는 `eslint/no-restricted-properties` 하나, `import-x` 별칭 고정은 공용의 제공자별 별칭 탐색으로 대체). 집행 테스트를 `additionalFile`(또는 CLI `--additional-file`)로 부르고, 「공용 기본 ⊆ 실효 정책」 포함 관계 가드는 공용이 병합을 보장하므로 「추가 파일 항목이 공용과 중복되지 않음 + 실효 정책이 저장소 ESLint 설정에서 실제로 검사됨」으로 정리한다. 파일 이름은 승인 파일 이름 규칙(`approvalFiles` 가드)을 따른다.
- **MIRROR**: 기존 `restrictedMessages.guard.source-scan.test.ts` 구조.
- **GOTCHA**: 추가 파일과 `policy` 를 함께 넘기면 오류다. namespace 생략 항목은 제공자의 모든 별칭을 고르므로 명시 항목과 충돌한다.
- **VALIDATE**: 해당 가드 통과, 추가분을 지운 합성 입력에서 가드 실패(감도), `approvalFiles` 가드 통과.

### Task 4: `docs/memory` 링크 검사(citations)

- **ACTION**: 공용 citations 검사로 `docs/memory/**/*.md` 의 끊긴 링크를 집행 테스트로 막는다.
- **IMPLEMENT**: `harness/enforce/__tests__/citations.guard.source-scan.test.ts` 를 만든다. 입력: `documents: ['docs/memory/**/*.md']`, `headingRoots: ['docs/memory']`, `patterns: []`·`patternIds: []`(인용 검사만). 결과가 0건이어야 한다. wiki 문서는 넣지 않는다(앵커 규칙 차이로 18건, 후속).
- **MIRROR**: 같은 폴더의 공용 check 호출 가드(`repositoryChecks.guard.source-scan.test.ts`).
- **GOTCHA**: 저장소 루트 링크(앞 `/`)·이름 검색은 지원하지 않는다. 공용 수집기는 Git 인덱스 파일만 본다.
- **VALIDATE**: 현재 0건 통과, 끊긴 링크를 넣은 임시 문서(합성 입력)에서 실패.

### Task 5: README·문서 갱신

- **ACTION**: 바뀐 실행 방식과 상류 반영을 README 에 적는다.
- **IMPLEMENT**: 저장소 구조 목록에서 `prePushSandbox.ts`·`testSandbox.ts`·`lib/sandbox.ts` 를 지운다. 「개발」 의 임시 사본·잠금 단락을 copy run 설명으로(목적지 `/tmp/sas-wiki/{test,mutation}`, 서브모듈 포함, 사본에 오프라인 설치 — 의존성 변경 뒤 원본 `pnpm install`, 첫 동기화 비용, 목적지는 원본 하나 전용, Windows 호스트 제한). 「push 직전 훅」 은 7게이트 제자리·테스트만 사본, 검사 대상은 작업 트리, 커밋 단위는 CI, v9fs 위 약 4분. 「git 훅과 CI」 의 「공용 수집기가 `.sh`·`.toml`·확장자 없는 파일을 건너뛰어 … (sas-devc #76)」 문장을 6977d52 동작(확장자 무관 스캔)으로 고치고, v9fs 「약 50초」 수치는 다시 재거나 지운다. restricted-messages·citations 집행 테스트를 집행 테스트 목록에 더한다. 「부모가 쓰는 `.mjs` 진입점」 은 그대로.
- **VALIDATE**: README 계약 테스트(`readme*.contract`·`repositoryGuidance` 등 source-scan), `format:check`, secretlint.

### Task 6: 저장소 후속 정리

- **ACTION**: (c) SUBJECTS 복제 제거, (b) 임시 문서 참조 주석 정리.
- **IMPLEMENT**: (c) `documentInvariantsPrefix.commits.test.ts:13` 의 `{ chore, feed, legacy }` 를 `scripts/test-utils/feedSubjects.ts` export 로 바꾼다(import 경계 규칙은 lint 로 확인). (b) `sas-refactoring-master` 에 위임 — 대상 8파일(Files to Change), 키워드 `tdd`·`§`·`D<숫자>` 46행 중 저장소 안 임시 문서(PRD·plan·tdd 노트)를 가리키는 것만 배경을 주석으로 옮기고, `case-ids.json` 대상인 현행 사례 식별자는 보존한다. 동작 불변.
- **VALIDATE**: 관련 테스트, `lint:strict`, 테스트 이름 목록 불변(`vitest list --json` 건수).

### Task 7: 상류 이슈 등록 (사용자 승인 지점)

- **ACTION**: 재현 결함과 후속을 검사기별 3건으로 묶어 등록하고, 이 저장소의 보강 규칙에 번호를 연결한다.
- **IMPLEMENT**:
  1. 등록 직전에 결함을 다시 확인한다(사용자 2026-11-20 「결함인 것을 확인하고 올린다」). sas-devc 원격 main 의 최신 커밋을 받아(서브모듈 `git fetch`, 이 저장소 gitlink 는 바꾸지 않음) 스크래치패드 클론에서 그 커밋의 common-ts 를 빌드하거나 소스로 각 후보(A01·A02·A05~A13·A15·A16·A19·A20·A22)를 합성 입력으로 다시 재현한다. 6977d52 이후 고쳐진 후보는 빼고 그 커밋을 적는다. 열린·닫힌 이슈도 다시 대조한다(GitHub MCP, 읽기). 남은 결함만 초안에 넣는다.
  2. 본문 3건 초안(#12 형식: 증상·원인·영향·제안·완료 조건, 항목별 체크리스트, 재현 근거는 이 저장소 보강 규칙 위치와 합성 입력, 플랫폼 중립):
     - (i) `suppression-invocations`: A05 금지 인자 정책, A06 검사 없이 끝나는 옵션, A07 tsc 불리언·대소문자(부분), A08 secretlint 옵션, A09 ESLint `--fix`·`--quiet`·`--no-config-lookup`, A10 jscpd `--update-baseline`, A11 빈 수집 통과, A12 확장자 없는 훅·YAML 미수집, A13 Prettier 미지원.
     - (ii) `suppression-settings`: A15 secretlint 설정 모델, A16 실효 제외 경로 수집 범위, A19 knip 키, A20 jscpd 키, A22 기준 트리 증거 수집기.
     - (iii) 공용 ESLint 구성: A01 rule-decisions 줄바꿈 불일치(#72 후속), A02 eslint-comments 이름 공간 이중 보고. 사용자가 A02 를 따로 원하면 4건.
  3. **[사용자 확인]** 초안을 보여 주고 승인받은 뒤 게시한다.
  4. 게시한 번호를 `suppressionTools`·`suppressionSettings` 가드의 `temporary(condition)` 과 `eslint.config.ts` 의 eslint-comments 끔 주석(사용자 적용 묶음)에 연결한다.
- **GOTCHA**: copy run 의 셸 없는 실행(Windows)은 Task 11 실측으로 실패가 확인될 때만 플랫폼 중립 문장으로 별도 판단한다. 등록은 이 저장소 진행을 막지 않는다.
- **VALIDATE**: 게시 URL 기록, 가드 통과.

### Task 8: 메모 정리

- **ACTION**: `sas-memory-manager` 에 `docs/memory/follow-ups/pre-push-sandbox-copy-run.md`(trigger #65 충족, D2 로 해소)와 `INDEX.md` 정리를 맡긴다. 자동 메모리 `gate-role-models.md`(「v9fs 위 push 는 임시 클론 검사」)는 메인이 D2 로 고친다.
- **IMPLEMENT**: 같은 위임에 이번 phase 의 후속 과제 기록을 맡긴다 — wiki 문서 citations 18건(게시 앵커 규칙과 공용 제목 대조의 차이), 공용 source-scan 검사 도입과 `@sourceScan` 태그(한 단위), 테스트 프로젝트 소유 검사(b6461bb)·explicit-rules 확장 채택 재검토, 보류한 상류 후보(A03·A14·A17·A18·A21, A04 는 #6 재논의 조건), `.mjs` 껍데기 삭제 조건(Task 11 결과에 따라). 기록 위치·편입 여부·갱신 범위는 `sas-memory-manager` 가 정의의 판단·승인 절차로 정하고, 메인은 그 결과와 필요한 승인 사항을 사용자에게 전달한다(PRD·plan 에만 두지 않는다).
- **VALIDATE**: Task 4 의 citations 가드, README 계약.

### Task 13: package.json 스크립트를 sas-devc 구성으로 (RED → GREEN, 2026-11-20 추가)

Task 9 전에 한다(`harness/` 를 고친다). 사용자 결정(2026-11-20, D6): 저장소 고유 스크립트(`summary`·`feeds`·`wiki`·`build`·`build-dev`)와 sas-wiki 전용 게이트(`suppression:grants`·`suppression:secretlint`) 밖의 스크립트는 sas-devc 6977d52 와 같은 이름·구성으로 둔다. sas-devc 의 하네스 빌드 관련(`build:harness`·`lint:harness:docs`·`pnpm run build:harness &&` 접두·`--also "harness/*/dist/**"`)과 대상이 없는 것(`lint:css`·`lint:css:staged`·`lint:harness:boundaries` — CSS 없음, 경계 검사는 sas-devc 자체 도구)은 두지 않는다. 하네스와 제품은 나눈다(사용자, Q1): `test`·`test:strict`·`test:watch` 는 `scripts`·`harness-enforce` project 만, `harness-self` 는 `test:harness*` 에만. 하네스 커버리지·뮤테이션 스크립트는 추가한다(Q2). PR 직전 품질 점검 흐름(뮤테이션·커버리지·knip·jscpd 등)의 정리는 이 Task 뒤 별도로 다룬다(사용자).

- **ACTION**: 계약 테스트를 새 구성으로 먼저 바꾸고(RED) 스크립트·설정·호출처를 고친다(GREEN).
- **IMPLEMENT** (COPY = `common-ts copy run --dest /tmp/sas-wiki/test --prepare "pnpm install --offline --frozen-lockfile --ignore-scripts" --prepare-when pnpm-lock.yaml --prepare-when "harness/common-ts/**"`):
  - 이름: `dup:report` = `jscpd --config .jscpd.json`, `jscpd` = `pnpm run dup:report`. `typecheck` = `pnpm run typecheck:node`, `typecheck:node` = `tsc --noEmit -p tsconfig.json`. `lint`·`lint:fix`·`lint:strict` 는 지금 그대로(sas-devc 의 eslint 부분과 같음).
  - 테스트: `test` = COPY `--map-paths -- vitest run --project scripts --project harness-enforce`(그대로). `test:strict` = COPY `--collect "logs/coverage/**" --map-paths -- vitest run --config vitest.config.strict.ts --project scripts --project harness-enforce`, `test:coverage` 는 지운다. `test:harness` = `… --project harness-enforce --project harness-self`, `test:harness:enforce`·`test:harness:self`(지금 `test:harness` 자리) 신규. `test:harness:strict` = COPY `--collect "logs/coverage-harness/**" --map-paths -- vitest run --config vitest.config.strict-harness.ts`. `test:watch` = `vitest --watch --project scripts --project harness-enforce`(copy run 없음, sas-devc 와 같음).
  - 뮤테이션: `test:mutation` = 지금 형태 `&& common-ts mutation-floor check --report logs/mutation/mutation-report.json --options '{"floor":65,"recommended":75,"expectedMutate":[…stryker.config.ts 의 mutate…]}'`(공용 문서 `harness/common-ts/docs/checks/mutation-floor.md`, sas-devc 와 같은 65·75). `test:harness:mutation` = `--dest /tmp/sas-wiki/mutation-harness … --collect "logs/mutation-harness/**" -- stryker run stryker.config.harness.ts && common-ts mutation-floor check --report logs/mutation-harness/mutation-report.json …`. `expectedMutate` 와 각 stryker 설정의 `mutate` 가 같은지 계약 테스트로 묶는다. 뮤테이션은 실행하지 않는다(형태만, 하한 검사기는 합성 보고서로 1회 시험).
  - 설정: `vitest.config.ts` 의 세 project 를 named export(sas-devc `vitest.config.ts` 처럼 `scriptsProject`·`harnessEnforceProject`·`harnessSelfProject`). `vitest.config.strict.ts` = sas-devc 와 같은 내용(coverage `enabled`·`autoAttachSubprocess`·`reportOnFailure`, `sequence.shuffle: { files: true, tests: true }`). `vitest.config.strict-harness.ts` = strict 기반에 projects `[harnessEnforceProject, harnessSelfProject]`, coverage include `harness/**/*.ts`, 설치본(`harness/common-*/**`)·`__tests__`·`test-utils` 아닌 지원 코드 판단·`*.d.ts` 제외, `reportsDirectory: 'logs/coverage-harness'`, 하한은 실측해 내림(기존 coverage 하한과 같은 방식). `stryker.config.harness.ts`·`vitest.config.mutation-harness.ts` = sas-devc 의 `.harness` 판을 이 저장소 범위(`harness/wiki-documents`·`harness/test-utils` 제품 코드, `harness-self` 에서 source-scan 제외)로. knip 의 stryker 플러그인 config 에 새 파일 추가.
  - 호출처: `.husky/pre-push` 는 `pnpm run dup:report`·`pnpm run test:strict`(sas-devc 와 같은 이름). 「sas-devc 와 다른 점」 주석은 「테스트 범위에서 하네스 자체 회귀를 뺀다(하네스와 제품 구분, 사용자 결정)」와 `lint:harness:docs` 부재로 고친다. CI 6단계 `test:coverage` → `test:strict`(정적 검사 단계의 `jscpd` 이름은 sas-memo 와 같아 그대로).
  - 계약 테스트(RED): `testSelection.contract`(스크립트 목록·잠금·`--collect` 와 각 설정의 `reportsDirectory` 관계, strict 두 설정의 shuffle·coverage 켬), `gitHooks.contract`·`scripts/__tests__/prePushHook.integration`(게이트 `dup:report`·`test:strict`), `ciPipeline.contract`, `suppressionTools.guard` 의 vitest 게이트 표(sas-devc 집행 예 `['test:strict', 'coverage']` — `--config` 로 coverage 를 켜는 경우를 공용 분석기가 어떻게 보는지 확인해 인계).
  - 순서 섞기 시험(2026-11-20, Linux 클론, strict 설정 3회): 2회 통과(1,608건, 약 120초), 1회 `renderWikilink.contract` 의 ReDoS 회귀 테스트가 30초 제한 초과(단독 실행 커버리지 없이 4.3초, 커버리지 켬 10.9초 — 계측 아래 부하 민감, 순서 의존 아님[추론]). GREEN 에서 근본 원인을 고친다: 상대 비율 검사는 유지하고 입력 크기를 줄이는 등 커버리지 계측·병렬 부하에서도 30초 안에 끝나게 하되, 수정 전 정규식(무제한 `+`)이면 여전히 실패하는지 확인한다. 테스트별 시간 늘리기는 최후 수단(사유 주석).
  - README: 「개발」 스크립트 목록, 「느린 마운트의 테스트 사본」(사본을 거치는 스크립트 목록·`logs/coverage-harness`·`logs/mutation-harness`·`/tmp/sas-wiki/mutation-harness`), 「문서 검사」·「git 훅과 CI」 표·「push 직전 훅」·CI 6단계, 뮤테이션 단락(파일별 하한 검사), 「하네스 회귀 테스트」(test:harness 범위 변경).
- **MIRROR**: COPY_RUN_SCRIPT, ANALYZER_GATE_TABLE, CHANGE_DETECTOR_TEST, sas-devc `vitest.config.strict.ts`·`vitest.config.strict-harness.ts`·`vitest.config.mutation-harness.ts`·`stryker.config.harness.mjs`.
- **GOTCHA**: `autoAttachSubprocess` 로 커버리지 수치가 바뀐다(시험: 93.88/82.15/94.70/94.31, 기존 91.62/86.06/95.04/93.24 — 분기가 내려가도 하한 76 통과). `sequence.shuffle` 은 루트 옵션이다(project 안에 두지 않는다). `.husky/pre-push` 문자열은 Bash 명령에 쓰지 않고 Read/Edit 로 고친다. jscpd 범위 밖(루트 설정 파일)이라 기준선은 바뀌지 않는다.
- **VALIDATE**: 바꾼 계약 테스트, Linux 클론에서 `test:strict` 2회 이상(다른 seed)·`test:harness`·`test:harness:strict`·`typecheck`·`lint:strict`·`format:check`·`knip`·`dup:report`·`secretlint`, 하한 검사기 합성 보고서 시험, pre-push 본문 `sh -e` 1회. GREEN 뒤 mini 감사, Task 13 변경의 REFACTOR 와 감사(+ `--regression unit-integration`).

### Task 14: 뮤테이션 파일별 하한 통과 — 측정 한계 해소와 테스트 공백 보강 (RED → GREEN, 2026-11-20 추가)

Task 9 전에 한다(`harness/wiki-documents` 테스트를 고친다). 배경: 사용자 요청(2026-11-20)으로 Linux 클론(HEAD cac74eb)에서 처음 돌린 뮤테이션이 파일별 하한(65)에서 실패했다 — 제품 75.99점에 65 미만 7파일(`checkDocIds` 59.9·`feeds` 57.4·`summary` 52.9·`atomic` 58.4·`cliEntry` 55.6·`sanitizeSchema` 0·`slugPlugin` 56.3), 하네스 81.40점에 `documentReport` 62.1. 원인을 조사해 셋으로 나눴다.

- 측정 한계 A(자식 프로세스): CLI 계약 테스트가 `spawnSync` 로 프로그램을 띄워 시험하므로 Stryker 가 그 실행을 보지 못하고 NoCoverage·Survived 로 센다. 손 변이 확인: `checkDocIds.ts` 의 `blocked.length > 0` 을 거짓으로 바꾸면 `checkDocIds.test.ts` 3건이 실패하는데 Stryker 는 NoCoverage. `summary.ts` 의 `--out` 분기를 끄면 `summary.errors` OT2 가 실패하는데 Stryker 는 Survived.
- 측정 한계 B(모듈 수준 값): `perTest` + `ignoreStatic: true` 에서 모듈을 처음 읽을 때만 계산되는 값의 뮤턴트가 테스트 중에 처음 읽혔으면 hybrid 로 남아, 처음 읽은 테스트만으로 판정된다. 이미 계산된 값은 뮤턴트를 켜도 바뀌지 않아 거짓 생존이 된다(Stryker 공식 문서 「Static mutants — Hybrid mutants」). 손 변이 확인: `sanitizeSchema.ts` 의 `'wiki-link'`·`'dataPath'` 를 지우면 `render.security`·`renderWikilink.contract`·`derive.render` 5건이 실패하는데 Stryker 는 Survived(그 파일 33건 전부).
- 실제 공백: 위를 뺀 생존 142건을 분류한 결과(Codex Sol high 읽기 전용, 표본 4건 손 변이로 일치 확인) GAP 65·EQUIV 16·ARTIFACT 27·LOW 34. LOW(사람용 문구·줄바꿈·SHA 표시 길이)와 EQUIV 는 테스트하지 않는다.

사용자 결정(2026-11-20, D7): 측정에서 빼지 않고 도구가 볼 수 있게 고친다 + GAP 보강. `ignoreStatic: true` 는 sas-devc 관행대로 유지한다(sas-devc `stryker.config.mjs`: 정적 뮤턴트는 뮤턴트마다 전체 스위트를 다시 돌려 실행 시간 대부분을 쓰므로 Ignored 로 둔다). 프로세스 진입부 처리도 sas-devc 관행을 따른다 — 진입 파일은 argv·스트림·종료 코드를 export 한 함수에 잇기만 하고, 그 함수는 같은 프로세스에서 시험한다(sas-devc 는 그런 순수 진입 파일만 `mutate` 에서 뺀다). 이 저장소의 CLI 파일은 인자 해석·종료 코드 판단이 export 한 `main(argv)` 안에 있으므로 `mutate` 에서 빼지 않고 `main` 을 같은 프로세스에서 시험한다.

- **ACTION**: 측정 한계를 없애는 테스트·작은 구조 변경과 GAP 테스트를 먼저 쓰고(RED — 손 변이로 실패를 보인다), 필요한 구현 변경을 한다(GREEN).
- **IMPLEMENT**:
  - CLI 같은 프로세스 시험(측정 한계 A): `summary.ts`·`feeds.ts`·`checkDocIds.ts`·`wiki.ts` 의 export `main(argv)` 를 직접 부르는 테스트를 더한다. `console.log`·`console.error` 를 가로채 stdout·stderr 를 보고 `process.exitCode` 를 단언하며, 테스트마다 `process.exitCode` 를 되돌린다. 자식 프로세스 계약 테스트는 그대로 둔다(실제 프로세스 경계 계약). 대상 계약: 성공 stdout JSON 한 줄·`--out` 이면 stdout 비움과 파일 생성·알 수 없는 옵션·위치 인자·값 누락·잘못된 `--env`·`--count`(0·`01`·`1.9`·경계 `10000`/`10001`)·잘못된 `--after` 의 exit 2·stdout 침묵, `checkDocIds` 의 막힘 exit 1·경로 지정 커밋 안내. `scripts/lib/cliEntry.ts` 는 `runCliEntry`(main 이 던지면 메시지·exit 1)·`parseCliInvocation`(해석기가 던지면 메시지·exit 2·undefined) 를 같은 프로세스에서 시험한다.
  - 모듈 수준 값(측정 한계 B): `sanitizeSchema.ts` 의 스키마를 모듈 상수 대신 호출할 때 만드는 함수(`createSanitizeSchema()` 등)로 바꾸고 `render.ts` 가 렌더할 때 부른다. 메모하지 않는다(메모하면 처음 부른 테스트만으로 판정되는 같은 문제가 남는다). 스키마 내용·렌더 결과는 바뀌지 않는다. `slugPlugin.ts` 도 같은 원인인지 확인해 같으면 같은 방식으로 고친다(생존 6건 전부 hybrid).
  - GAP 보강(묶음, 위치는 기존 파일·describe):
    - `atomic` 15건 — rename 이 null·undefined 를 던질 때 그 값을 그대로 전달, 재시도 횟수 상한(`retries: 2` 면 rename 3회), 시간 예산 소진과 경계(정확히 같은 시각), 대기 인자(첫 25ms·두 번째 50ms·잔여 예산 상한), `NaN` 예산에서 NaN 대기 금지(가짜 시계·wait 스텁, `scripts/lib/__tests__/atomicGit.errors.test.ts`).
    - `checkDocIds` 11건 — 이미 커밋된 `id: null` 훼손의 「이미 이력」 안내와 README 정정 안내, stage 뒤 작업 트리에서 지운 문서(예외 없이 인덱스만 채움), staged 쪽만 또는 작업 트리 쪽만 보정 불가(막힘·양쪽 무변경).
    - `feeds` 10건 — 비 저장소 경로 + `count: 0` 에서 count 오류가 Git 오류보다 먼저(모듈 API), 위치 인자·`--count=01`·상한 경계·`--after=main` 의 exit 2(같은 프로세스), 해석 계층 Git 호출에 timeout·SIGKILL 전달.
    - `summary` 1건 — 마지막 인자 `--out` 값 누락 exit 2.
    - 하네스 `documentReport` 9건 — TXT 보고서에 JSON 과 같은 진단(생성 시각·env·집계 세 값·제외 항목의 경로·사유·id(null 포함)·미해석 경로와 커밋)이 있는지(README 「문서 검사」가 TXT 를 같은 내용의 사람용 보고서로 정한다).
    - 하네스 `documentIntegrity` 19건 — 자기 앵커 `[[#정의]]`·`[[#없는앵커]]` 와 다른 문서 앵커 `[[대상]]`·`[[대상#정의]]`·`[[대상#없는앵커]]` 에서 누락 앵커만 정확한 진단 객체(anchor·from·target·reason `대상 앵커 없음`)로 남는지, 정상 vault 에 `deadlinks: 'error'` 가 성공하는지, 보고서 쓰기 실패 시 원래 정책 오류가 `Error.cause` 로 남는지.
  - 판정이 잠정인 EQUIV 3건(`feeds` 날짜 처리 L156·L158 — epoch 이전·빈 날짜가 실제 Git 입력으로 도달하는지 미확인)은 RED 에서 도달 가능성을 확인해, 도달하면 GAP 으로 테스트한다.
- **MIRROR**: CHANGE_DETECTOR_TEST(잠금 테스트는 `changeDetectorTest` 표시), 기존 `atomicGit.errors.test.ts` 의 가짜 시계·스텁, `cli.integration.test.ts`·`summary.errors.test.ts` 의 계약 이름, sas-devc `stryker.config.mjs` 의 진입부 관행.
- **GOTCHA**: 같은 프로세스 `main()` 시험은 `process.exitCode` 와 콘솔을 테스트 사이에 남기지 않는다(`test:strict` 는 순서를 섞는다). `main()` 의 기본 `argv` 는 `process.argv` 이므로 항상 인자를 넘긴다. `vitest.config.mutation*.ts` 가 source-scan 을 빼므로 새 테스트를 `*.source-scan.test.ts` 로 만들지 않는다. 뮤테이션 러너는 개발 중 돌리지 않는다 — RED 의 실패 확인은 손 변이(파일 하나를 바꾸고 관련 테스트만 실행한 뒤 되돌림)로 한다.
- **VALIDATE**: 바꾼·새 테스트, 손 변이 표본(각 묶음 1건 이상)이 새 테스트로 잡히는지, Linux 클론에서 push 게이트 7개(`typecheck`·`lint:strict`·`format:check`·`knip`·`dup:report`·`secretlint`·`test:strict`)·`test:harness`. 마지막에 `test:mutation`·`test:harness:mutation` 을 1회 다시 돌려 파일별 하한(65) 통과를 확인한다(이 Task 의 완료 조건, 사용자 요청 2026-11-20 의 뮤테이션 점검 연장). 남는 권장(75) 미달은 보고만 한다. GREEN 뒤 mini 감사, REFACTOR 와 감사(+ `--regression unit-integration`).

### Task 9: `harness/` 보호 복구 (사용자 실행)

- **ACTION**: Task 0~8 의 `harness/` 편집·검증·커밋을 모두 끝낸 뒤 사용자가 복구한다.
- **IMPLEMENT**: 사용자 `!git -C /workspace restore -- harness/common-hooks/config/protectedPaths.json`(HEAD 와 같아져 커밋 불필요). 확인: Read 로 첫 항목이 `**/harness/**` 인지, `git status --short`(경로 인자 없이)에 그 파일이 없는지, 무해한 `ls harness/enforce` 가 「harness 폴더 잠금」으로 막히는지. `.claude/settings.json` 의 `Bash(*--update-baseline*)` 차단 줄이 남아 있는지 Read 로 확인(재설치 때 유지함).
- **GOTCHA**: 이후 `harness/` 수정은 blocked-edit-fallback, 검증은 경로를 적지 않는 `pnpm run <스크립트>`.
- **VALIDATE**: 위 세 확인.

### Task 10: 커밋 품질 훅 복구 (사용자 실행 + 확인)

- **ACTION**: 사용자가 `ECC_DISABLED_HOOKS` 에서 `pre:bash:commit-quality` 를 빼고 Claude Code 를 다시 시작한다. 이 훅은 ECC strict 프로필에서만 등록된다.
- **IMPLEMENT**: 스크래치패드 새 Linux 클론에서 Bash 도구로 (a) `docs/` 변경 커밋, (b) `scripts/` `.ts` 주석 변경 커밋, (c) 부정 대조 `debugger;` 커밋이 막히는지, (d) 경로 지정 커밋(`git commit -F <msg> -- <paths>`) 1회. 클론 커밋은 `/workspace` 에 반영하지 않는다. 메모 `commit-quality-hook-off.md` 를 닫는다.
- **VALIDATE**: (a)(b)(d) 통과, (c) 차단. 프로필이 strict 가 아니어서 훅이 등록되지 않으면 그 사실을 보고한다.

### Task 11: Windows 호스트 검증 요청 (사용자 실행)

- **ACTION**: 사용자에게 한 번에 요청하고 결과를 기록한다(host-only).
- **IMPLEMENT**: W1 `node -v`·`pnpm -v`(engines `>=24.15.0`, pnpm 12.16.1), W2 `pnpm install`(husky·`file:harness/common-ts`), W3 `stat -f -c %T .` 는 D2 로 항목 삭제, W4 `pnpm run typecheck`·`lint:strict` 시간, W5 `pnpm test`·`test:harness`(D1 으로 `spawn vitest ENOENT` 예상 — stderr 의 `common-ts/copy` 결과 줄 확인), W6 `test:coverage`(제자리라 `logs/coverage` 직접 생성), W7 제자리에서 `/tmp/sas-wiki/test` 를 만들지 않는지, W8 pre-commit(문서 1건)·pre-push 시간. 알려진 위험 R1 `GIT_CONFIG_GLOBAL=/dev/null`(`scripts/__tests__/exampleVault.identity.test.ts:27-30`), R2 `sh` 로 훅을 띄우는 테스트(`gitHooks.contract.test.ts` 의 `spawnSync('sh', …)`), R3 uuid. 같은 요청에서 부모 저장소가 `scripts/*.ts` 경로로 옮겼는지 묻는다(`.mjs` 껍데기 삭제 조건).
- **GOTCHA**: W5 실패가 확인되면 상류 이슈 여부(플랫폼 중립 문장)를 사용자와 정한다. 실행하지 않은 항목은 미검증으로 PRD 에 남긴다.
- **VALIDATE**: 결과 표.
- **결과**: 사용자 결정(2026-12-03)으로 호스트 검증을 생략했다. PRD 에 미검증으로 기록한다.

### Task 12: REFACTOR·phase 감사·PRD 반영

- **결과**: 별도 REFACTOR 단계와 phase 전체 full 감사는 사용자 결정(2026-12-03)으로 생략하고, 변경 단위 mini 감사 두 차례(Medium 이상 처리)로 대체했다. PRD 반영(Status complete·결과·Decisions Log·Open Questions)은 끝냈다.

- `sas-prp-task` 절차대로 REFACTOR(Phase 7 커밋들이 바꾼 파일), 규모가 넓으면 full 감사 + `--regression unit-integration`, PRD 반영(Status complete, 결과, Decisions Log D1~D5, Open Questions 체크, Technical Risks 의 「서브모듈 유지로 출처가 둘」·「v9fs stat 판별 실패」 행 갱신, Task 8 에서 정한 후속 기록 위치). Task 9 이후라 `harness/` 수정이 필요하면 blocked-edit-fallback.

---

## Testing Strategy

### Unit Tests

| Test                        | Input                                                                                           | Expected Output                                          | Edge Case?                 |
| --------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------- |
| `commandArgs` copy run 해석 | `common-ts copy run --dest /tmp/x --prepare "pnpm install --offline" -- vitest run --project a` | `['--project','a']`                                      | `--prepare` 따옴표 안 공백 |
| `commandArgs` 거부          | 옛 `node scripts/testSandbox.ts …`, `-- vitest list`, `&& echo`                                 | throw                                                    | 예                         |
| testSelection 관계          | 실제 package.json                                                                               | `--mode` 없음, `--dest` 공유, collect = reportsDirectory | —                          |
| 인자 가드 테스트 게이트     | `test:coverage` 에 실패 삼키기(`\|\| true`)·`--coverage.enabled=false`                          | 실패                                                     | 예                         |
| pre-push 본문               | `.husky/pre-push`                                                                               | 필수 게이트 각 1회, `node`·`stat` 0건                    | 주석 제외                  |
| restricted-messages         | 추가분 제거 합성                                                                                | 실패                                                     | 예                         |
| citations                   | 끊긴 링크 합성 문서                                                                             | 실패                                                     | 예                         |

### Edge Cases Checklist

- [ ] 빈 수집(`No test files found`)이 copy run 을 거쳐도 실패로 전달된다.
- [ ] copy run 사본 실행에서 서브모듈 작업 트리가 있어도 테스트가 통과한다(a092e3c 관련).
- [ ] 오프라인 prepare 실패(store 누락) 시 exit 2 가 게이트 실패로 이어진다.
- [ ] `--collect` 대상 `logs/coverage` 에 추적 파일이 없다(`.gitignore:2`).

---

## Validation Commands

전체 검증은 Linux 클론에서 한다(`/workspace` 는 v9fs).

### Static Analysis

```bash
pnpm run typecheck && pnpm run lint:strict && pnpm run format:check && pnpm run knip && pnpm run jscpd && pnpm run secretlint
```

EXPECT: 모두 exit 0

### Unit Tests

```bash
pnpm exec vitest run <바꾼 테스트 파일들>
```

EXPECT: 통과

### Full Test Suite

```bash
pnpm run test:coverage && pnpm run test:harness
# copy 강제 1회
node_modules/.bin/common-ts copy run --mode copy --dest <스크래치패드>/copytest --prepare "pnpm install --offline --frozen-lockfile --ignore-scripts" --prepare-when pnpm-lock.yaml --collect "logs/coverage/**" --map-paths -- vitest run --coverage --project scripts --project harness-enforce
```

EXPECT: test:coverage·test:harness 통과(건수는 삭제한 sandbox 테스트만큼 기준선에서 줄어든 값으로 설명), 커버리지 하한 통과

### Manual Validation

- [ ] Linux 클론에서 pre-push 훅 본문 1회 통과
- [ ] `/workspace` 에서 바뀐 훅으로 실제 커밋(pre-commit) 통과
- [ ] Task 9·10·11 확인 결과

---

## Acceptance Criteria

- [ ] Task 0~12 완료 또는 사유와 함께 미검증 표시
- [ ] 저장소 전용 v9fs 실행기 0개(`testSandbox`·`prePushSandbox`·`lib/sandbox` 삭제), 저장소 코드의 `statfs` 사용 0건
- [ ] 테스트 게이트가 공용 인자 검사에 포함
- [ ] 상류 이슈 게시(승인분)와 보강 규칙 번호 연결
- [ ] `harness/` 보호 복구 확인
- [ ] 모든 정적 검사·테스트 통과, 산출물 불변(build·build-dev)

## Completion Checklist

- [ ] 훅 구역 주석 관례 유지
- [ ] 잠금 테스트는 `changeDetectorTest` 표시, 관계 단언 우선
- [ ] README 와 실제 스크립트 일치
- [ ] 사용자 적용 지점(eslint.config.ts `!mv`, 이슈 게시 승인, 보호 복구, 훅 복구, Windows 검증) 묶어서 요청

## Risks

| Risk                                                                       | Likelihood | Impact | Mitigation                                                    |
| -------------------------------------------------------------------------- | ---------- | ------ | ------------------------------------------------------------- |
| Windows 호스트에서 `pnpm test`·pre-push 테스트 게이트 실패                 | M(추론)    | M      | D1 로 수용, Task 11 실측, 확인되면 플랫폼 중립 상류 이슈 검토 |
| 의존성 변경 뒤 원본 `pnpm install` 없이 테스트하면 오프라인 prepare exit 2 | M          | L      | README 안내, 오류가 게이트 실패로 드러남                      |
| pre-push 가 미커밋 변경을 섞어 검사                                        | M          | L      | README 명시, CI 가 커밋 단위 백스톱                           |
| 사본당 약 505MB·첫 동기화 13~62초                                          | H          | L      | `/tmp/sas-wiki/{test,mutation}` 두 곳으로 고정                |
| 보호 복구 뒤 `harness/` 수정 필요                                          | M          | M      | Task 9 를 마지막에, 이후는 blocked-edit-fallback              |
| restricted-messages 별칭 탐색으로 검사 범위가 달라짐                       | L          | M      | Task 3 에서 실효 규칙이 실제 검사되는지 가드                  |

## Notes

### 사용자 결정 (2026-11-19~20)

- **D1 명령 형태**: copy run 의 도구는 `-- vitest`(sas-devc 와 같음). 테스트 게이트를 공용 인자 검사에 넣는다. Windows 호스트에서 테스트를 직접 돌리는 것은 알려진 제한으로 둔다.
- **D2 pre-push**: sas-devc 방식. v9fs 분기·`prePushSandbox.ts`·`lib/sandbox.ts` 삭제, 7게이트 제자리, 테스트만 copy run. 2026-11-14 결정(push 대상 커밋을 임시 클론에서 검사)을 바꾼다. 측정(/workspace v9fs, load 12~22): 정적 6게이트 제자리 138초(typecheck 7·lint:strict 113·format 13·knip 3·jscpd 1·secretlint 1) 대 Linux 클론 약 97초 → push 약 4분 대 약 3분. 차이가 작아 sas-devc 와의 일관성을 택했다.
- **D3 선택 채택**: restricted-messages `additionalFile`, `docs/memory` citations, `test:mutation` 의 copy run 형태(실행은 PR 직전).
- **D4 상류 이슈**: 검사기별로 묶어 등록(Task 7), 게시 전 본문 승인.
- **D5 `--dest` 값(메인 기본값, 사용자 보고)**: vitest 세 스크립트 `/tmp/sas-wiki/test`, 뮤테이션 `/tmp/sas-wiki/mutation`. sas-devc 의 `/tmp/sas-devc/{test,mutation}` 와 같은 구조다. 관례 기본값이라 따로 묻지 않고 보고하며, 사용자가 바꾸면 따른다.
- 참고: `--prepare-when` 은 sas-devc 와 같이 `pnpm-lock.yaml` 하나만 쓴다(`package.json`·`pnpm-workspace.yaml` 추가는 미시험). 보호 해제의 원래 의도 확인(research 5.1)은 Task 9 를 사용자가 직접 실행하므로 따로 묻지 않는다.

### 리서치 요약 (research.md)

- copy run 은 작업 트리를 Git 목록으로 증분 복사하고 `.git`·서브모듈까지 재귀 복사한다. 실측: Linux 클론과 실제 v9fs 원본에서 1,679·323건 통과, 복사량 약 47MB(1 GiB 한도의 4%), 오프라인 prepare 약 1초, `--collect "logs/coverage/**"` 로 하한 통과. `SAS_WIKI_SOURCE_REPO` 불필요. `--also` 불필요(`harness/common-ts/dist` 추적). `--ignore-scripts` 로 사본의 husky prepare 를 막는다(sas-devc 와 같음).
- Windows: copy 는 도구를 `shell:false` 로 띄우고 libuv 는 `.com`·`.exe` 만 붙여 찾으므로 pnpm 의 `.cmd` shim 을 실행하지 못한다(Node 문서·libuv 소스, 미실측).
- 상류 후보 22건 중 6977d52 에서 고쳐진 것은 없다(부분 2건: A01·A07). 관련 기존 이슈 #72(닫힘)·#6(닫힘, 계획 없음). #65·#67·#75·#76 은 닫힘·완료.
- 6977d52 자동 반영: 금지 표지 확장자 무관 스캔(README #76 문장 수정 필요), 승인 실패 진단, import-equals 수정. 보류: 테스트 프로젝트 소유 검사, explicit-rules 확장, wiki citations 18건.
- 보호 복구는 마지막에 사용자가 `git restore`. 복구 뒤 `harness/` 를 가리키는 Bash 는 클론 경로까지 막힌다.
- 커밋 품질 훅은 strict 프로필에서만 등록되고, 문서 커밋은 형식 경고만 낸다.
- 저장소 후속: SUBJECTS 재사용·임시 문서 참조 주석은 처리, `@sourceScan` 은 공용 source-scan 검사를 안 돌려 효과가 없어 보류, `.mjs` 는 부모 이전 미확인으로 유지.
- 거버넌스: 결정 1·2 모두 통일 대상, 강제 하네스 E1(인자 가드 테스트 게이트)·E3(관계 단언)·E4(`statfs` import 금지)·E5(pre-push 본문 단언)·E6(knip 잔여 export). E2(testSelection 잠금을 실행 기반으로)는 Task 1 의 관계 단언으로 갈음한다.

### 이미 끝난 Phase 7 준비 (plan 이전 커밋)

- `a092e3c` prettier 무시 판정이 벤더 설정을 읽지 않게 함(서브모듈을 채운 사본 실행의 전제).
- `21493a9` sas-devc 6977d52 설치(common-ts·`.claude/CLAUDE.md`·락파일), `3166d9d` 경로 보호 훅 개정(사용자 커밋).
- PRD Phase 7 (3) 의 `.claude/settings.json` 차단 규칙: 상류본이 지우는 것을 확인하고 현재 파일을 유지했다(Task 9 에서 다시 확인).
