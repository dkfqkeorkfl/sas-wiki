# Plan: P6 검증·성능 측정·소비자 전달 (수용 기준 전수 대조·전후 성능표·소비자 전달 사항의 영구 위치)

## Summary

P1~~P5 로 구현·하네스·스키마·README 가 모두 끝났다. 이 phase 는 코드를 새로 만들지 않고 **끝났다는 근거를 만든다**: ① 수용 기준 R1~~R16 을 각각 고정하는 테스트·산출물로 전수 대조해 빠진 것을 찾고(있으면 테스트만 보강), ② 최종 상태에서 정적 검사·전체 회귀·빌드·CI 산출물 확인을 한 번 더 돌리고, ③ `count=100` 변경 전·후 시간을 같은 조건에서 3회 이상 재어 표로 남기고, ④ sas-webfront 가 알아야 할 변경 사항과 알려진 한계를 PRD 가 아니라 **완료 후에도 남는 위치**에 적는다. 실제 Windows 호스트 동작은 미검증으로 보고한다.

## User Story

As a 이 저장소의 유지보수자이자 피드 소비자(sas-webfront 개발 서버·미래 실서버)의 담당자, I want 계약의 수용 기준이 모두 충족됐다는 근거와 성능 개선 수치, 소비자가 적용해야 할 규칙·한계가 한곳에 정리되기를, so that 서브모듈 포인터를 올릴 때 무엇을 바꿔야 하는지 PRD 를 뒤지지 않고 알 수 있다.

## Problem → Solution

- 현재(P5 직후): 구현·문서는 끝났지만 R1~R16 이 어느 테스트로 고정되는지의 대응이 phase 별 plan 에 흩어져 있다. 변경 후 성능은 P3(0.25초)·P4(중앙값 0.197초)에서 각각 잰 값이 plan 안에만 있고 변경 전 5회(2.299초)와 한 표로 묶인 적이 없다. 소비자에게 전할 규칙은 README(반환값·참조 규칙·dev/prod)와 contract.md §5 에 나뉘어 있고, 소비자가 해야 할 일의 영구 기록(`docs/memory/follow-ups/upstream-consumer-migration.md`)에는 이번 변경이 없다.
- 변경 후: R1~R16 대응표(빠진 것 0)와 최종 회귀 결과, 전·후 성능표가 PRD 결과 블록에 있고, 소비자 전달 사항은 README 「누가 이걸 소비하나」와 `docs/memory` 의 상류 후속 항목에 있다. 열린 위험과 미검증 범위가 보고에 명시된다.

## Metadata

- **Complexity**: Small~Medium — 코드 변경은 없을 가능성이 높다(Task 1 이 빠진 R 을 찾으면 테스트 보강). 작업량은 조사·측정·문서다
- **Source PRD**: `docs/prds/feed-doc-id-resolution/prd.md`
- **PRD Phase**: 6. 검증·성능 측정·소비자 전달
- **Estimated Files**: 제품 코드 0 + 테스트 0~~2(Task 1 결과에 따름) + 문서 `README.md` 1 + `docs/memory` 1~~2(메모리 관리자) + PRD 문서 4(`prd.md`·`contract.md`·`decisions.md`·이 plan)

---

## UX Design

### Before

```text
수용 기준     R1~R16 이 phase 별 plan 의 표에만 있다. 전체 대응표 없음
성능          P1 timing.md(변경 전 5회), P3·P4 plan 의 단발 측정. 한 표 없음
소비자 전달   README 곳곳 + contract.md §5. 상류 후속 항목(docs/memory)에는 이번 변경 없음
```

### After

```text
수용 기준     R1~R16 ↔ 테스트·산출물 대응표(PRD 결과 블록), 빠진 것은 테스트로 보강
성능          변경 전 5회·변경 후 5회, 중앙값·git 호출 수가 한 표
소비자 전달   README 소비자 절에 적용 규칙, docs/memory 상류 후속 항목에 포인터 갱신 시 할 일·한계
```

### Interaction Changes

| Touchpoint                    | Before                          | After                                                                    | Notes                                                   |
| ----------------------------- | ------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------- |
| 소비자가 포인터를 올릴 때     | README·contract.md 를 두루 읽음 | README 「누가 이걸 소비하나」 + 상류 후속 항목 한 곳에서 할 일을 확인    | sas-webfront 코드는 이 저장소 밖이라 고치지 않는다(D02) |
| 유지보수자가 완료를 판단할 때 | phase 별 plan 을 합산           | PRD 결과 블록의 R1~R16 표                                                | 완료 후 PRD 는 아카이브되므로 장기 기록은 별도 위치     |
| 한계를 알고 싶을 때           | decisions D24·D34·D36 에 흩어짐 | 소비자 관련 한계는 README·후속 항목에, 구현 한계는 코드·테스트 주석 수준 | 임시 문서(PRD·plan)에만 두지 않는다                     |

---

## Mandatory Reading

| Priority       | File                                                                                                           | Lines                                                             | Why                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------- |
| P0 (critical)  | `docs/prds/feed-doc-id-resolution/contract.md`                                                                 | §5 소비자 규칙, §6 결과, §10 수용 기준                            | R1~R16 의 통과 조건과 소비자에게 전하는 규칙의 정본 |
| P0 (critical)  | `docs/prds/feed-doc-id-resolution/prd.md`                                                                      | Phase 4·5·6 결과·범위                                             | 이월 항목(D36·D37)과 P6 범위                        |
| P0 (critical)  | `docs/prds/feed-doc-id-resolution/decisions.md`                                                                | D03·D13·D21·D23·D24·D26·D34~D37                                   | 소비자 규칙, 한계, 이월 목록                        |
| P0 (critical)  | `docs/prds/feed-doc-id-resolution/P1.baseline-freeze/timing.md`                                                | §1~§3                                                             | 변경 전 시간·git 호출 수와 측정 조건(명령·환경)     |
| P1 (important) | `docs/prds/feed-doc-id-resolution/P3.id-resolution/plan.md`, `P4.visibility-env-shift/plan.md`                 | 각 R 표·Task 9 결과                                               | R 별 고정 테스트 목록의 1차 출처                    |
| P1 (important) | `README.md`                                                                                                    | 「누가 이걸 소비하나」, 「피드의 문서 참조 규칙」, 「dev / prod」 | 소비자 규칙이 이미 있는 곳과 빠진 곳                |
| P1 (important) | `docs/memory/INDEX.md`, `follow-ups/upstream-consumer-migration.md`, `follow-ups/windows-host-verification.md` | 전체                                                              | 소비자 후속·미검증 범위의 기존 기록 위치와 형식     |
| P2 (reference) | `package.json`, `.github/workflows/ci.yml`, `scripts/__tests__/readme*.source-scan.test.ts`                    | build 스크립트·검증 블록·앵커                                     | 최종 검증 명령, README 를 읽는 테스트의 제약        |

## External Documentation

신규 외부 의존·버전 호환 판단이 없다. 외부 문서 조사는 하지 않는다.

---

## Patterns to Mirror

### R 대응표 (P4 plan 의 형식)

```text
// SOURCE: docs/prds/feed-doc-id-resolution/P4.visibility-env-shift/plan.md (「수용 기준 ↔ Task」 표)
| R8 | `feeds --env` 는 exit 2, 응답·파일에 `env` 없음, 이 저장소 6건→4건 | Task 6.1·6.2 (`feedsEnvFree.contract`), … |
```

→ P6 표는 Task 번호 대신 **테스트 파일·케이스 또는 산출물**을 적는다(phase 가 끝난 뒤에도 읽히도록).

### 성능 측정 (P1 timing.md 의 조건을 그대로)

```text
// SOURCE: P1.baseline-freeze/timing.md §1
`node scripts/feeds.ts --vault <사본> --env dev --count N` 전체 프로세스 시간, 5회, 최솟값/중앙값, `GIT_TRACE` 로 git 프로세스 수.
```

→ 변경 후는 `--env` 없이 같은 사본 방식(Linux 디스크 복제본)·같은 N·같은 횟수로 재고, 변경 전 수치는 P1 저장본을 인용한다. 같은 이력(이 저장소 HEAD)이 아니므로 **이력이 자라 달라진 점**을 표 아래에 적는다(비교의 한계).

### 영구 기록 형식 (`docs/memory/follow-ups`)

```text
// SOURCE: docs/memory/follow-ups/upstream-consumer-migration.md
frontmatter(title·tags·status·trigger·decided) → 「지금 상태」→「상류가 할 일」→「sas-wiki 쪽 후속」→「확인 방법」
```

→ 상류 후속 항목에 이번 변경(소비자 규칙·한계)을 더하는 일은 메모리 관리자가 맡는다(프로젝트 지침: `docs/memory` 편입 판단·수정은 `sas-memory-manager`).

---

## Files to Change

### 문서

| File                                                                    | Action | Justification                                                                                     |
| ----------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------- |
| `README.md`                                                             | UPDATE | 「누가 이걸 소비하나」에 소비자가 적용할 규칙과 포인터 갱신 시 확인할 것(Task 1 이 필요분만 확정) |
| `docs/memory/follow-ups/upstream-consumer-migration.md` 외              | UPDATE | 상류 후속 항목과 stale `feeds … --env` 표기. 메모리 관리자 위임(Task 5)                           |
| `docs/prds/feed-doc-id-resolution/{prd,contract,decisions}.md`, 이 plan | UPDATE | P6 결과(R 표·성능표·결과 블록), 새 결정이 있으면 D38 이후만 추가, 전체 phase complete             |

### 테스트 (Task 1 이 빠진 R 을 찾은 경우에만)

| File                                   | Action        | Justification                                                                                  |
| -------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------- |
| Task 1 이 확정하는 `대상.종류.test.ts` | UPDATE/CREATE | 대응이 없거나 약한 R 하나당 고정 테스트. 제품 코드는 바꾸지 않는다(필요해지면 보고하고 멈춘다) |

## NOT Building

- sas-webfront 코드·서브모듈 포인터 수정(D02, 이 저장소 밖).
- 변경 없이 통과 중인 구현의 개선(D36 의 "구현 정리 후보": `parseVault` 의 summary 전량 수집, 억제 경로 해석 분산 등). 알려진 한계로 적고 고치지 않는다.
- `HEAD` 다중 조회·도달 불가 커서·커밋 0개 저장소의 동작 변경(D36).
- 뮤테이션 테스트(PR 직전 수동 정책 — `sas-prp-pr` 가 실행을 제안한다).
- `schemaVersion` 올리기(D13), 예제 피드 추가(D11).
- 실제 Windows 호스트 실행(미검증으로 보고, 기존 `windows-host-verification` 항목이 이미 추적한다).

---

## Step-by-Step Tasks

이 phase 는 코드 변경이 없을 가능성이 높아 RED/GREEN 대신 **검증 Task** 로 구성한다. Task 1 이 빠진 R 을 찾으면 그 R 에 한해 `sas-tdd-implement --red`(필요하면 `--green`)를 쓴다.

### Task 1: 수용 기준 전수 대조와 결속 조사 (코드 변경 없음, 결과는 Notes 의 「Task 1 결과」)

- **ACTION**: 아래를 조사해 Notes 에 표로 채운다. 조사는 `rtk rg` 로 폴더를 좁혀 수행한다(하네스 광역 검색이 보호 훅에 막힐 수 있다).
- **IMPLEMENT**:
  1. **R1~R16 ↔ 고정 테스트·산출물 표**: 각 R 의 통과 조건(contract.md §10)을 읽고, 이를 단언하는 테스트 파일·케이스 또는 산출물(결과 저장본·CI 블록 등)을 실제로 열어 확인한다. 출발 후보(확정 대상): R1·R2·R5·R14 `feedDocIdResolution.contract`·`feedDocIdOracle.invariant`·`feedDocIdSideBranch.invariant`, R3·R12 `feeds.flow`·`feeds.contract`·`exampleVault.build`, R4 `feedSurvival` 모듈 부재를 확인하는 테스트, R6 `readme*.source-scan`·`publicContract.contract`·`documentGuidance.contract`, R7 `wikiDocuments.guard`(dev·prod), R8 `feedsEnvFree.contract`·`feeds.options`, R9 성능 측정(Task 3), R10 PRD 폴더·「보조 문서」 절, R11 `feeds.flow` 의 억제 케이스·`feeds.suppression`, R13 `DELETED_ID_REUSE` 부재(코드·리포트 스키마·README)와 `documentStateIdReuse.identity` — 같은 R13 의 "`DUPLICATE_ID`·`ID_TAMPERED` 는 그대로 동작한다"는 조건은 이 두 코드를 단언하는 하네스 테스트로 따로 짝짓는다, R15 `schemaValidator`·`schemaKeywords.guard`, R16 `droppedFeeds`·`documentEnforcement`. R8 의 "산출 파일에 `env` 키가 없다"는 `feedsEnvFree.contract` 와 Task 2.3 의 실행 확인 두 곳에 짝짓는다. **대응이 없거나 단언이 약한 R 은 목록으로 남긴다.**
  2. **README↔코드 결속**: 소비자 절에 규칙을 더할 때 걸리는 테스트를 확인한다. P5 에서 확인된 제약(새 제목 금지, 계약 마커 안 코드 블록·표 첫 칸 제한, 영어 `anchor` 단어 금지 등)이 소비자 절에도 적용되는지, 소비자 절을 읽는 테스트가 있는지 본다.
  3. **전달 사항 수집**: 소비자가 알아야 할 항목을 코드·README 와 대조해 한 목록으로 만든다 — `--env` 제거(feeds 만), 응답·파일의 `env` 키 제거, `docs[].id` 의미(읽은 id 그대로·summary 에 없을 수 있음), 0건 피드 드랍, 산출물에 draft 피드의 제목·본문 포함, "summary(prod)에 있는 문서가 0개인 카드는 숨기고 있으면 그 문서만 연결", `generatedAt` 정의(응답 항목 `ts` 최댓값·0건이면 epoch), 옛 id 재사용 시 과거 피드가 이어짐(D35), 출력 스키마는 생성 시점에 검증하지 않음(D37), 옛 feeds 파일 환경별 재빌드, 억제 목록 동작 불변, `schemaVersion` 은 1 로 유지되고 소비자가 이 저장소를 gitlink 로 고정한 커밋을 배포 기준점으로 본다면 그 커밋부터는 계약 모양이 바뀔 때 번호를 올린다는 조건, `docs[]` 는 항상 1개 이상. 이월된 "README 의 커서 1페이지 예시는 예제 vault 기준 값이라 이 저장소 이력에서 재현되지 않고 어떤 테스트도 그 값을 고정하지 않는다"는 이미 README 예시 주석에 밝혀져 있으므로 새 서술 없이 "README 에 있음"으로 표시한다. 각 항목이 **README 에 이미 있는지**를 표시한다(중복 서술 금지).
  4. **알려진 한계 수집**: decisions D07·D22·D24·D34·D35·D36 과 §3(열린 위험)·§4(검증하지 못한 것), prd.md Phase 3·4 결과에서 추려 목록으로 만든다 — 사이드 브랜치 재생성, 한 PR 브랜치 안에서 만들고 이동된 경로는 읽지 못함, `cat-file -Z` 는 git 2.42 이상, `cat-file --batch` 가 경로 부재와 커밋 부재를 모두 `missing` 으로 답해 후자도 id 없음으로 흡수됨, 리터럴 pathspec 이 디렉터리였던 경로와 맞는 경계, 페이지 사이 병합 시 커서 건너뜀, `HEAD` 다중 조회, 도달 불가 커서, 커밋 0개 저장소, id 부여 이전에 만들어진 피드의 문서가 이동돼 연결이 없어지는 경우(실데이터 건수 미확인·수용됨), 하네스가 옛 id 재사용을 막지 않음(소비자 전달 목록의 같은 항목과 상호 참조). 각 항목의 영구 위치를 정한다(README 에 이미 있으면 그곳, 없으면 상류 후속 항목).
  5. **최종 검증 명령 확인**: `package.json` 스크립트(`typecheck`·`lint:strict`·`knip`·`dup:report`·`format:check`·`test`·`test:strict`·`test:harness`·`build`·`build-dev`)와 `ci.yml` 의 `Verify prod artifact pair` 블록의 현재 모양을 확인하고 Task 2 의 명령 목록을 확정한다.
  6. **성능 측정 조건**: P1 timing.md 의 변경 전 명령·환경(사본 위치·git/Node 버전)을 확인하고, 변경 후 측정에 쓸 사본 준비 방법(`replica` 와 같은 Linux 디스크 복제본)을 정한다.
- **MIRROR**: P4·P5 plan Task 1 의 방식과 「Task 1 결과」 표 형식.
- **GOTCHA**: 같은 R 이 여러 phase 에서 나뉘어 고정됐을 수 있다(예: R3 은 P3 이 읽기, P4 가 드랍). 대응표에는 **최종 상태에서 실제로 단언하는** 테스트만 적는다. 이미 개정·삭제된 테스트를 인용하지 않는다.
- **VALIDATE**: 표가 Notes 에 있고 R1~R16 모두에 고정 수단이 적혔거나 "빠짐"으로 분리돼 있다. 빠진 R 의 목록이 확정됐다.

### Task 2: 최종 상태 검증 실행

- **ACTION**: Task 1.5 의 명령을 최종 HEAD 에서 한 번 돈다. 무거운 배치는 Linux 사본에서(작업 트리 `/workspace` 는 Windows 마운트라 느리다). 환경: `export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/workspace`.
- **IMPLEMENT**:
  1. 정적 검사: `pnpm run typecheck`, `pnpm run lint:strict`, `pnpm run knip`, `pnpm run dup:report`, `pnpm run format:check`, `pnpm run secretlint`.
  2. 테스트: `pnpm run test:strict`(커버리지·순서 섞기 — pre-push 게이트와 같다), `pnpm run test:harness`(하네스 자체 회귀는 이 feature 가 하네스를 바꿨으므로 포함).
  3. 빌드·CI 블록: 사본에서 `pnpm run build` 와 `pnpm run build-dev` 를 실행하고, `ci.yml` 의 `Verify prod artifact pair` 블록(`node --input-type=module`)을 그대로 실행해 통과를 확인한다. 두 환경의 `cache/feeds.<env>.json` 내용이 같고 `env` 키가 없는지 확인한다.
  4. 이 저장소 이력의 `feeds --count 200` 이 4건(`bd8bf74279b0`·`4eb6ee1c9d6b`·`eca3be1e87bd`·`fdabfe65a127`, `nextCursor: null`)이고 변경 전 저장본(`P1.baseline-freeze/baseline/`)의 같은 id 의 `docs[].id` 와 같은지 확인한다(R8). 이력이 늘었으면 새 피드를 구분해 설명한다.
- **GOTCHA**: 코드·설정이 phase 중에 바뀌지 않았으므로 실패하면 환경(사본 동기화·git safe.directory)부터 본다. 실패를 약화하거나 건너뛰지 않는다. `test:mutation` 은 돌리지 않는다.
- **VALIDATE**: 모든 명령 exit 0, 건수(파일·테스트)를 결과로 적는다. 실행하지 못한 항목은 사유와 함께 미검증으로 분리한다.

### Task 3: `count=100` 전·후 성능 측정

- **ACTION**: 변경 후 시간을 P1 과 같은 조건에서 5회 재고 변경 전 저장 수치와 한 표로 만든다.
- **IMPLEMENT**:
  1. Linux 디스크 복제본(이 저장소 HEAD 이력)에서 `node scripts/feeds.ts --vault <사본> --count 100` 을 5회 실행해 각 회차·최솟값·중앙값을 기록한다. `--count 50`·`node -e 0` 기동 시간도 같은 방식으로 재 보조 행으로 둔다.
  2. `GIT_TRACE=1` 로 `--count 100` 1회의 git 프로세스 수와 `--follow` 호출 수를 센다(변경 전 89회·67회).
  3. 표: 변경 전(P1 timing.md 인용: 중앙값 2.299초·git 89·`--follow` 67) / 변경 후(이번 측정) / 목표(0.5초). 변경 전 수치는 P1 timing.md 의 5회 저장본 하나만 쓴다. prd.md Phase 3 결과의 2.10초·82회와 Success Metrics·D16 의 1.75초는 측정 시점·조건이 달라 같은 표에 섞지 않으며, 표 아래에 이 선택과 이유를 한 줄 적는다. 표 아래에 비교의 한계를 적는다 — 변경 전은 P1 시점 이력(HEAD 문서 67개), 변경 후는 현재 이력이라 문서·피드 수가 다를 수 있다. 이력 규모가 다르면 같은 규모로 맞춘 비교(P1 의 변경 전 사본 + 변경 후 코드)가 가능한지 먼저 본다. 불가능하면 한계로 적고 해석을 과장하지 않는다.
- **GOTCHA**: `/workspace` 에서 직접 재면 Windows 마운트 I/O 지연으로 수 초가 나온다(P4 에서 확인). 비교 기준은 항상 Linux 디스크 복제본이다. 첫 실행은 캐시 영향이 있으니 회차 표에 그대로 적고 최솟값·중앙값을 함께 낸다.
- **VALIDATE**: 표가 3회 이상(목표 5회)이며 중앙값이 목표 0.5초 이하인지 판정이 적혀 있다. 초과하면 보고하고 원인(이력 규모·환경)을 설명한다.

### Task 4: 빠진 R 의 보강 (Task 1 이 빠짐을 찾은 경우에만)

- **ACTION**: 빠진 R 하나당 고정 테스트를 `sas-tdd-implement --red` 로 쓴다. 제품 코드가 이미 만족하면 테스트가 곧바로 통과하는 **회귀 고정 테스트**이므로 인계 사항에 "변경 전부터 통과(미구현 실패 없음)"를 적는다. 만족하지 못하면 제품 결함이므로 멈추고 보고한다(범위 확대는 컨펌).
- **IMPLEMENT**: Task 1 이 확정한 목록대로. 테스트 제목에 `R9` 같은 사례 ID 를 쓰지 않는다(`harness/enforce/case-ids.json` 충돌). 새 테스트 파일은 `git add`(호출 측)한다.
- **MIRROR**: 해당 영역의 기존 테스트 구성(`대상.종류.test.ts`, 임시 저장소 `scripts/test-utils/tmpGitVault.ts`).
- **GOTCHA**: 잠금 테스트(기대값을 다시 적는 테스트)가 되지 않게 한다 — `.claude/skills/sas-tdd-implement/references/lock-tests.md`.
- **VALIDATE**: 새 테스트 통과, 관련 범위 회귀 통과. 빠진 R 이 없으면 이 Task 는 건너뛰고 근거를 Notes 에 적는다.

### Task 5: 소비자 전달 사항의 영구 기록

- **ACTION**: 위치 결정(Notes 의 근거)대로 두 곳에 쓴다.
- **IMPLEMENT**:
  1. `README.md` 「누가 이걸 소비하나」: Task 1.3 에서 "README 에 없음" 으로 표시된 규칙만 짧게 더한다(새 제목 없이 문단·목록으로). 이미 「피드의 문서 참조 규칙」·「반환값」에 있는 내용은 그 절을 가리키고 반복하지 않는다. README 를 읽는 테스트의 제약(Task 1.2)을 지킨다.
  2. `docs/memory`: `sas-memory-manager` 에 위임한다(Codex `sas-memory-manager` 1순위, `--sandbox :workspace`, 후순위 Claude). 넘기는 후보와 근거: ⓐ 상류 후속 항목(`upstream-consumer-migration`)에 이번 변경으로 포인터 갱신 시 소비자가 해야 할 일(카드 숨김 규칙 적용, `--env`·`env` 에 의존하는 호출·타입 제거, 옛 feeds 파일 재빌드)과 알려진 한계, ⓑ 결정 번호 D36 에 적힌 "아직 `feeds … --env` 표기가 남아 있을 수 있다"에 따른 낡은 서술 정리, ⓒ 이 feature 의 결정 증류(`docs/memory/decisions`)가 필요한지의 판단은 메모리 관리자가 한다. ⓓ 구현 정리 후보(`parseVault` 의 summary 전량 수집, 억제 경로 해석의 `generator.ts`·`feeds.ts` 분산, 하네스 `ciPipeline.contract` 의 줄 단위 정규식 집행)와 코드에 남은 결정 번호 주석(D12·D30 등) — 번호 주석은 기존 `docs/memory/follow-ups/comment-temp-doc-references.md`(status open) 편입이 후보이고, 나머지는 신규 follow-up 후보로 제시한다. 위치가 애매하면 사용자에게 묻는다. 담당자의 분류·편입 판단을 선점하지 않고 자료와 사용자 합의를 구분해 전달한다.
  3. 사용자 지시("메모리 매니저가 요청한 작업도 README 도 이번 작업에 따라 모두 갱신")에 따라 메모리 관리자가 요청하는 갱신은 이번 phase 안에서 반영한다. 파괴적이거나 범위가 큰 요청만 사용자에게 보고한다.
- **GOTCHA**: `docs/memory` 에는 현재 코드·설정으로 검증된 사실만 적는다. PRD·plan 번호(D번호·Task 번호)를 코드·README·memory 본문에 남기지 않는다(임시 문서 참조 금지). sas-webfront 쪽 사실(예: 현재 포인터 커밋)은 이 세션에서 확인하지 못하면 단정하지 않는다.
- **VALIDATE**: README 대조 테스트(`readme*.source-scan`, 하네스 `documentGuidance.contract`) 통과, 문서 `prettier --check`, `docs/memory/INDEX.md` 의 항목 규칙을 지켰는지 메모리 관리자 보고 확인.

### Task 6: PRD 반영·완료 전이

- **ACTION**: `sas-prp-task` 의 PRD 반영 단계. Task 1·2·3 의 결과를 PRD 에 옮긴다.
- **IMPLEMENT**: `prd.md` Phase 6 결과 블록(R1~R16 표, 최종 회귀 건수, 전·후 성능표, 미검증 범위, 소비자 전달 위치와 요약), 표 Status `in-progress → complete`. 미검증 범위에는 실제 Windows 호스트 동작에 더해 sas-webfront 의 카드 노출·summary 대조 동작(저장소 밖이며, 소비자가 규칙을 적용하지 않으면 draft 피드 제목·본문이 노출된다는 열린 위험 포함), 실데이터 vault 의 규모와 레거시 피드 비중(속도 결론이 이 규모에 좌우됨), id 부여 이전 + 이동 유형 피드의 실데이터 건수를 적는다. prd.md Open Questions 의 열린 항목을 정리한다(sas-webfront 숨김·id 부여 이전 + 이동 건수는 미검증으로 유지, "P4 를 둘로 나눌 것인가"는 나누지 않기로 한 결정으로 해소). Success Metrics 첫 행의 변경 전 수치(1.75초)와 이번 표의 변경 전 수치(2.299초)가 다른 이유를 한 줄로 맞춘다. `contract.md` §9 P6 행에 적용 결과, §8 「소비자」 행이 선택한 영구 위치(README·`docs/memory`)를 가리키게 갱신, §10 에 충족 확인 표기가 필요하면 반영. `decisions.md` 는 §3 열린 위험의 "속도 목표는 추정 … P6 에서 3회 이상" 행을 해소로, §4 검증하지 못한 것을 갱신한다. `decisions.md` 에는 위치 결정(소비자 전달 사항의 영구 위치)과 성능 비교의 한계 처리를 D38 로 기록하고 색인에 행을 더한다. 모든 phase 가 complete 가 되면 후속은 `sas-prp-pr`(최종 full 감사·E2E 포함 회귀·PR)임을 결과에 적는다.
- **VALIDATE**: PRD↔plan 일관성(건수·커밋·감사 타입·R 표), `prettier --check`.

---

## Testing Strategy

### 검증 항목 (이 phase 는 새 단위 테스트가 없을 수 있다)

| 검증                      | 방법                                                                       | 기대 결과                                  | Edge Case? |
| ------------------------- | -------------------------------------------------------------------------- | ------------------------------------------ | ---------- |
| R1~R16 고정 수단          | Task 1 표 — 테스트 파일·케이스를 열어 단언 확인                            | 모든 R 에 수단 있음, 빠짐은 Task 4 로 보강 |            |
| 정적 검사·전체 회귀       | `typecheck`·`lint:strict`·`knip`·`dup:report`·`test:strict`·`test:harness` | 전부 통과                                  |            |
| 빌드 두 환경·CI 블록      | 사본에서 `build`·`build-dev`·`Verify prod artifact pair`                   | 통과, 두 환경 feeds 내용 동일·`env` 없음   | 예         |
| 이 저장소 이력의 `feeds`  | `feeds --count 200`                                                        | 4건, 변경 전 저장본과 `docs[].id` 일치     | 예         |
| `count=100` 시간          | 5회, 최솟값·중앙값, git 호출 수                                            | 중앙값 0.5초 이하, `--follow` 0회          |            |
| README 대조·하네스 가이드 | `readme*.source-scan`·`documentGuidance.contract`                          | 소비자 절 추가 뒤에도 통과                 |            |

### Edge Cases Checklist

- [ ] 대응표의 테스트가 이미 개정·삭제된 것이 아니다(최종 상태 기준)
- [ ] 성능 비교의 이력 규모 차이를 표 아래에 적었다
- [ ] README 소비자 절에 새 제목·금지 단어(`anchor`)·계약 마커 위반이 없다
- [ ] `docs/memory` 본문에 PRD·plan·결정 번호 참조가 없다
- [ ] 실제 Windows 호스트 동작은 미검증으로 보고했다

---

## Validation Commands

### Static Analysis

```bash
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/workspace
pnpm run typecheck && pnpm run lint:strict && pnpm run knip && pnpm run dup:report && pnpm run format:check && pnpm run secretlint
```

EXPECT: 모두 exit 0

### Tests

```bash
pnpm run test:strict      # 제품 + 집행, 커버리지·순서 섞기 (Linux 사본)
pnpm run test:harness     # 집행 + 하네스 자체 회귀
```

EXPECT: 실패 0. 파일·테스트 건수를 결과로 적는다.

### Build·CI 블록 (사본)

```bash
pnpm run build && pnpm run build-dev
# ci.yml 의 "Verify prod artifact pair" 블록(node --input-type=module)을 사본에서 그대로 실행
```

EXPECT: 통과, 두 `cache/feeds.<env>.json` 내용 동일·`env` 키 없음

### 성능

```bash
# Linux 디스크 복제본에서 5회
node scripts/feeds.ts --vault <사본> --count 100
GIT_TRACE=1 node scripts/feeds.ts --vault <사본> --count 100 2>&1 | rtk rg -c "trace: built-in: git"
```

EXPECT: 중앙값 0.5초 이하, `git log --follow` 0회

### Manual Validation

- [ ] R1~R16 표의 각 테스트 파일을 열어 단언을 확인했다
- [ ] 소비자 전달 목록의 각 항목이 README 또는 상류 후속 항목 중 한 곳에 있다
- [ ] 미검증 범위(Windows 호스트)가 보고에 있다

---

## Acceptance Criteria

- [ ] 수용 기준 R1~R16 이 모두 최종 상태의 테스트·산출물로 고정돼 있다(빠진 것은 보강)
- [ ] 정적 검사·전체 회귀·빌드·CI 블록이 최종 HEAD 에서 통과한다
- [ ] 전·후 성능표(3회 이상)와 비교의 한계가 PRD 에 있다
- [ ] 소비자 전달 사항과 알려진 한계가 완료 후에도 남는 위치(README·`docs/memory`)에 있다
- [ ] 미검증 범위가 명시돼 있다

## Completion Checklist

- [ ] 코드 변경이 있었다면 기존 패턴을 따른다(없을 가능성이 높다)
- [ ] 새 테스트가 있다면 제목에 사례 ID 를 쓰지 않았다
- [ ] README·`docs/memory` 에 임시 문서(PRD·plan·결정 번호) 참조가 없다
- [ ] 범위 밖 제안(구현 정리 후보)은 한계로만 기록했다
- [ ] 자기완결 — 구현 중 추가 질문이 필요 없다

## Risks

| Risk                                                      | Likelihood | Impact | Mitigation                                                                             |
| --------------------------------------------------------- | ---------- | ------ | -------------------------------------------------------------------------------------- |
| 빠진 R 이 제품 결함을 드러낸다                            | 낮음       | 중     | 테스트만 쓰고 제품 수정은 멈춰 보고(범위 확대 컨펌)                                    |
| 이력이 자라 변경 전·후 시간이 같은 규모로 비교되지 않는다 | 중         | 낮음   | 같은 규모로 맞출 수 있으면 맞추고, 아니면 한계를 적고 호출 수(89→3)를 보조 근거로 쓴다 |
| 소비자 절 추가가 README 대조 테스트와 충돌한다            | 낮음       | 낮음   | Task 1.2 에서 제약 확인, 새 제목 없이 문단·목록으로만 쓴다                             |
| 메모리 관리자의 편입 판단이 plan 의 후보와 다르다         | 중         | 낮음   | 후보와 근거만 넘기고 판단은 담당자에게 맡긴다. 결과를 보고에 반영                      |
| 최종 회귀가 환경 이유로 실패한다                          | 낮음       | 낮음   | 사본 동기화·`safe.directory` 먼저 확인, 실패를 약화하지 않는다                         |

## Notes

- **SAS Research: 생략 — 신규 외부 의존·버전 호환 판단이 없고 이 저장소의 확립된 패턴(검증·측정·문서·`docs/memory` 편입)만 쓴다.**
- **Open Questions → Task 대응**:

  | Open Question (prd.md·decisions.md)                               | 처리                                                                         |
  | ----------------------------------------------------------------- | ---------------------------------------------------------------------------- |
  | R1~R16 전수 충족 확인                                             | Task 1(대응표)·Task 2(최종 회귀)·Task 4(보강)                                |
  | R9 변경 전·후 `count=100` 3회 이상 표                             | Task 3                                                                       |
  | 소비자 전달 사항(D36 P6 항목·D37 이월 포함)                       | Task 1.3(수집)·Task 5(영구 기록)                                             |
  | 알려진 한계(HEAD 다중 조회·도달 불가 커서·커밋 0개·사이드 브랜치) | Task 1.4(수집)·Task 5(기록 위치)                                             |
  | 미검증 범위(Windows 호스트)                                       | Task 6 결과 블록, 기존 `windows-host-verification` 항목과 중복 서술하지 않음 |
  | sas-webfront 의 카드 숨김·summary 대조(저장소 밖, 열린 위험)      | Task 6 미검증 범위, Task 5 상류 후속 항목(소비자 규칙 적용 여부 확인)        |
  | 실데이터 vault 규모·레거시 피드 비중(속도 결론의 전제)            | Task 3 비교의 한계, Task 6 미검증 범위                                       |
  | id 부여 이전 + 이동 유형 피드의 실데이터 건수                     | Task 1.4 한계 목록, Task 6 미검증 범위                                       |
  | D36 의 구현 정리 후보·결정 번호 주석의 기록 위치                  | Task 5.2 ⓓ                                                                   |
  | D37 이월: README 커서 예시가 이 저장소 이력에서 재현되지 않음     | Task 1.3(README 에 이미 있음으로 표시, 새 서술 없음)                         |
  | prd.md Open Questions 와 decisions §3·§4 의 열린 항목 정리        | Task 6                                                                       |
  | D36 의 `docs/memory` 낡은 `--env` 표기                            | Task 5.2 ⓑ                                                                   |

- **소비자 전달 사항의 위치 결정(근거)**: 후보 셋을 비교했다.
  1. **PRD 결과 블록** — 완료 후 아카이브되므로 장기 기록 위치로는 부적합하다(AGENTS.md 의 후속 기록 원칙). 요약과 포인터만 둔다.
  2. **README 「누가 이걸 소비하나」** — 계약을 설명하는 정본이고 소비자가 가장 먼저 읽는다. 이미 반환값·참조 규칙·dev/prod 에 규칙 대부분이 있어 **빠진 것만** 더한다(중복 서술은 코드와 어긋날 위험을 키운다).
  3. **`docs/memory/follow-ups/upstream-consumer-migration.md`** — "상류가 서브모듈 포인터를 올릴 때 할 일"을 이미 담는 기존 컨벤션 위치다(`trigger`·`status` 가 있고 `INDEX.md` 에 등록됨). 새 문서를 만들기보다 확장한다. 편입 판단은 프로젝트 지침에 따라 `sas-memory-manager` 가 한다.

  → 2(계약의 정본, 빠진 규칙만)와 3(상류 할 일·한계)을 쓰고 1 은 요약만. 새 `docs/` 전달 문서는 만들지 않는다 — 같은 내용이 README 와 `docs/memory` 에 이중으로 생기면 어긋나는 쪽이 생긴다.

- **검증 Task 구성의 사유**: 이 phase 의 산출물은 측정값·대응표·문서이고 제품 코드는 P1~P5 에서 끝났다. 대응이 약한 R 이 나올 때만 테스트를 추가하므로 RED→GREEN 을 기본 절차로 두지 않았다. `sas-prp-task` 의 phase 마지막 감사·전체 회귀는 그대로 적용한다. 코드 변경이 없으면 감사는 문서·테스트 변경분 기준 mini 로 하고 그 근거를 보고한다.
- **뮤테이션**: 이번 phase 에서 실행하지 않는다(PR 직전 수동 정책). `sas-prp-pr` 가 실행을 제안한다.
- **사용자 지시 적용**: 열린 결정(전달 위치, 측정 조건, 메모리 관리자 위임 범위)은 contract 목표와 표준으로 정했다. 중대·파괴적인 사안(제품 결함 발견, 계약 변경)이 나올 때만 사용자에게 묻는다.

## 실행 결과

- **Task 1 (대조)**: R1~R16 대응표는 `prd.md` Phase 6 결과에 옮겼다. 약했던 곳은 R1·R8(예제 이력 전체 비교를 직접 단언하는 케이스 없음 — Task 2.4 의 `feeds --count 200` 대조로 갈음), R11(문서 0건 피드 id 가 억제 목록에 든 경우), R16(같은 드랍 사례에서 세 출력의 진단 부재). README 에 없던 전달 규칙은 두 가지였다 — 매칭된 문서만 연결한다는 분기, 옛 id 재사용이 다른 경로까지 이어진다는 범위. 알려진 한계 11건 중 README 에 온전히 있던 것은 하나(페이지 사이 병합)뿐이라 나머지는 `docs/memory` 로 갔다.
- **Task 2 (최종 검증)**: 정적 검사 6종, `test:strict`(제품 124파일 1575건·집행 19파일 477건), `test:harness`(60파일 842건), `pnpm run test`(143파일 2052건), 두 환경 `build`·CI 블록, 이 저장소 이력 `feeds --count 200` 4건과 P1 저장본의 `docs[].id` 일치.
- **Task 3 (성능)**: 현재 이력 중앙값 0.198초(최솟값 0.178초), P1 이력으로 한 번 더 잰 값 0.169초(0.167초), Git 호출 10회, `--follow` 0회. 변경 전은 P1 5회 기록(2.299초·89회·67회)만 쓴다.
- **Task 4 (보강)**: R11·R16 테스트를 더했다(`feedVerdictFree.invariant` 2건, `droppedFeeds.integration` 신규). 제품 코드 결함은 나오지 않았다.
- **Task 5 (전달 기록)**: README 두 곳, `docs/memory` 결정 문서 1건과 후속 항목 3건 신규·3건 갱신(신규 하나는 감사 뒤 나온 테스트 정리 후보). 메모리 관리자의 편입 판단이 plan 후보와 일부 달랐고(후보 ⓒ 결정 증류 편입, ⓓ 구현 정리 후보 신규 후속 항목) 그대로 따랐다.
- **Task 6 (반영)**: `prd.md` 결과 블록·Open Questions 정리·Status complete, `contract.md` §8·§9·§10, `decisions.md` D38·§3·§4.
- **계획 정정 (Task 2 에서 발견)**: plan 은 Task 4 를 "빠진 R 이 있을 때만"으로 한정했지만 최종 검증에서 `test:strict` 가 제품 커버리지 하한 미달로 실패했다(문장 85.65·줄 85.91·함수 84.38, 하한 87·87·85). 분기점 커밋은 통과하므로 이 브랜치가 만든 하락이다. P3 에서 장부 경로를 걷으며 그 경로가 간접으로 실행해 주던 코드가 덜 실행됐다. 하한을 낮추지 않고 특성화 테스트를 보강해 Task 4 의 범위를 넓혔고(87.13·72.35·85.38·87.36), 측정 왜곡은 후속 항목으로 남겼다(D38). 이전 phase 들은 게이트와 같은 `test:strict` 를 phase 마지막 검증에 넣지 않고 `pnpm run test` 만 돌려 놓쳤다.
- **감사**: phase 마지막 mini(변경이 테스트 7파일과 문서뿐). High 0, Medium 1, Low 7 중 6건을 고쳐 `5cd7fc4` 로 커밋했고, 기존 주석의 결정 번호 1건은 이번 변경이 아니고 후속 항목에 있어 두었다. 재검증 `knip`·`test:strict`·`test:harness` 통과.
- **워크플로 교훈**: 위임·백그라운드 작업은 띄운 직후 `Monitor` 를 걸어 15분 안에 상태를 확인한다. 출력 파일 시각만 보는 감시는 에이전트 상태를 반영하지 못해, 대상 파일의 실제 변경이나 에이전트 목록 상태를 본다.
