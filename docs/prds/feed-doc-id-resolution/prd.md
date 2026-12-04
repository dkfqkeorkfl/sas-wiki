# 피드 문서 id 해석 단순화와 draft·삭제 판정 책임 이동

## Problem Statement

`feeds` CLI 는 피드가 가리킨 옛 경로를 현재 문서 id 로 바꾸려고, 피드가 몇 건이든 HEAD 문서 67개 전부에 `git log --follow` 를 돌려 "옛 경로 → 현재 id" 장부를 만든다. 이 장부가 `count=100` 조회 1.75초 중 약 1.4초(80%)를 차지한다. 동시에 피드가 draft·삭제 여부를 판정해 참조를 걷어내거나 피드를 버리므로, 판정이 피드와 summary 두 곳에 나뉘고 규칙(생존 사유 4종)이 복잡하다. 개발 서버가 `feeds` 를 호출할 때마다 이 비용을 내고, 규칙이 복잡해 테스트 약 20개가 이 정책에 묶여 있다.

## Evidence

- (실측, Linux 사본, 500커밋·문서 67개·`feed:` 커밋 6건) `count=100` ≈ 1.76초. 장부를 빼면 0.37초(단, 장부 없이는 6건 중 5건이 사라지므로 대체 방법이 필요).
- (실측) `git log --follow` 1회 14.6ms vs `--follow` 없는 조회 6.7ms. 프로세스 시작 4.2ms.
- (실측, bash) 예제 경로 5개에 "마지막 존재 커밋 찾기 + 그 시점 파일 읽기"를 적용하는 데 약 66ms.
- (코드) 장부 생성 `buildPathIndex` (`scripts/lib/git.ts`), 해석 `resolveDocRef` (`scripts/lib/gitWalk.ts`), 생존 판정 `scripts/lib/feedSurvival.ts`.
- (실측) 변경 전 예제 vault 의 `feeds --count 200`: dev 6건, prod 1건. 변경 후 4건.
- (발언) 사용자: "최신 커밋 … 만 보고 여기에서 프론트메타의 id를 조회하면 되는데?", "feed에서는 draft인지 delete되었는지 판단하지 않아 최종 판단은 summary와 함께 사용해야지만 판단할 수 있고 …".
- 상세 측정과 근거는 `decisions.md` 1절·D04 에 있다. 측정은 모두 Linux 사본 기준이며 Windows 호스트 성능은 미측정이다.

## Proposed Solution

피드 해석을 "파일 내용 읽기"로 단순화하고, 문서 상태 판정을 summary 한 곳으로 모은다.

1. 경로 `P` 마다 기준 커밋 `B`(피드 이후 그 경로가 처음 삭제된 커밋의 직전, 없으면 `HEAD`)를 정하고, `git log -1 --diff-filter=AM B -- P` 로 "`B` 까지 `P` 에 파일이 있던 마지막 커밋"을 찾아 그 시점의 frontmatter id 를 `docs[].id` 에 싣는다. 못 읽으면 그 참조만 생략한다. git 호출은 `-c log.follow=false`, `--no-renames`, `--literal-pathspecs`, `--first-parent` 로 고정한다 (D04, D22, D24).
2. 피드는 draft·삭제·경로 추적을 판정하지 않는다. 판정은 summary 가 소유하고 소비자가 대조한다 (D02, D03, D10).
3. `docs` 가 0건인 피드는 유효하지 않은 피드로 보고 결과에서 뺀다 (D21).
4. `feeds` 에서 `--env` 옵션과 응답의 `env` 키를 제거한다. `schemaVersion` 은 1 로 두고 `docs` 에 `minItems: 1` 을 넣으며, 검증기(`schemaValidator.ts`)가 이 키워드를 검증하도록 함께 고친다 (D13, D23).
5. `DELETED_ID_REUSE` 검사와 검증 리포트의 통계 필드를 제거하고, 0건으로 드랍된 피드는 경고 한 줄로 남긴다 (D14, D12).
6. 소비자(sas-webfront)에 "summary(prod)에 있는 문서가 0개인 카드는 숨기고, 있으면 그 문서만 연결한다"는 규칙을 전달한다 (D03).

이 접근을 택한 이유와 버린 대안(장부 병렬화, 이력 일괄 조회, `git show -M` 등)은 `decisions.md` 에 있다.

## Key Hypothesis

We believe 경로별 마지막 존재 커밋(삭제 직전 기준)에서 id 를 읽는 방식으로 바꾸고 문서 상태 판정을 summary 로 옮기면 `feeds` 의 조회 시간과 규칙 복잡도를 함께 줄일 수 있다.
We'll know we're right when `count=100` 조회가 같은 조건에서 0.5초 이하로 내려가고(D16, 구현 뒤 측정으로 확정), 예제 vault 의 결과가 계약 §6 의 기대(6건 → 4건)와 일치하며, 커서 조회와 전량 워크가 같은 해석 함수로 같은 결과를 낸다.

## What We're NOT Building

- `--doc` 이 `--count` 건을 채우도록 바꾸기 — 이슈 #9 는 설계상 제약으로 종료됐다 (D01).
- 2배치(2배 → 추가 4배) 조회 구조 변경 — 훑는 범위를 줄이면 오래된 피드가 늦게 나타난다 (D15).
- sas-webfront 코드 수정 — 사용자가 따로 맡는다 (D02, D03).
- 예제 피드 추가 — 임시 저장소 테스트로 시나리오를 고정한다 (D11).
- `schemaVersion` 상향과 마이그레이션 — 배포된 적이 없어 기준점이 없다 (D13).
- 문서 내용 수정, 히스토리 재작성.

## Success Metrics

| Metric                           | Target                                                     | How Measured                                             |
| -------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------- |
| `count=100` 조회 시간 (사본)     | 0.5초 이하 (변경 전 1.75초) (D16)                          | 같은 사본·조건에서 변경 전·후 각 3회 이상, 표로 기록     |
| 문서 수에 비례하는 git 호출      | 0 (피드 해석에서 `git log --follow` 호출 없음)             | 호출 횟수를 세는 테스트                                  |
| 예제 vault 결과                  | dev 6건 → 4건, 남는 4건의 id·순서·칩 불변 (계약 §6)        | 변경 전 결과 저장본과의 비교                             |
| 커서 조회·전량 워크 결과 일치    | 같은 해석 함수 사용, 결과 동일                             | 두 경로를 같은 입력으로 비교하는 테스트                  |
| 억제 목록 적용 유지              | `--ignore` 의 피드 id 가 해석 결과와 무관하게 빠진다 (R11) | 억제 동작 테스트(현재 목록이 비어 있어 별도 테스트 필요) |
| 문서 집행 테스트 (dev·prod 문서) | 하네스 변경안 적용 뒤 통과                                 | 사본에서 관련 테스트 실행                                |

## Open Questions

- [ ] sas-webfront 가 summary 와 대조해 draft 문서의 피드 카드를 숨기는가 (이 저장소 밖, 사용자가 수정).
- [ ] `feeds.ts`·`gitWalk.ts` 에서 HEAD 문서 목록(`headIds` 등)을 id 해석 말고 쓰는 곳이 있는가 (D22, P1 에서 확인).
- [ ] `.github/workflows/ci.yml` 이 보호 경로인가, 그리고 피드 산출물의 `env` 값을 읽는 검사가 있는가 (D23).
- [ ] 하네스의 `DELETED_ID_REUSE` 게이트와 회귀 테스트가 어디에 얼마나 걸려 있는가, `collectEverDeletedDocPaths` 의 다른 사용처 (D14, D12).
- [ ] id 정정 시나리오(id 줄 삭제 → 새 id 커밋), 병합 이력에서 `F..HEAD` 범위, 삭제·재생성이 여러 번 반복되는 경우가 새 방식에서 의도대로 읽히는가 (D22, D24, 임시 저장소로 재현).
- [ ] 구현 방식(경로별 git 호출 vs 이력 1회 훑기 + 일괄 읽기)을 실제 규모에서 무엇으로 정할 것인가 (D16, P1 측정). 실데이터 vault 의 피드·문서 규모는 미확인이다.
- [ ] 하네스 회귀 테스트(`harness/wiki-documents/__tests__/`)와 집행 테스트가 피드 통계·`env` 에 기대는 범위, `unpublished-feed` 경고의 의미 (D12, D17, D21).
- [ ] 실데이터 vault 에서 id 부여 이전 피드가 이동된 문서를 가리키는 경우의 영향 (D07).
- [ ] Node 구현에서의 실제 시간. 0.2~0.3초는 추정이다 (D16).

---

## Users & Context

**Primary User**

- **Who**: `feeds` CLI 를 자식 프로세스로 호출하는 sas-webfront 개발 서버(그리고 미래의 서버)와, 이 저장소에서 문서·피드를 발행하는 작성자.
- **Current behavior**: 호출마다 약 1.75초(`count=100`)를 기다리고, prod 에서는 draft 문서의 피드가 CLI 에서 사라진다.
- **Trigger**: 피드 화면을 열거나 다음 페이지를 요청할 때 `feeds --count N [--after 커서]` 를 호출한다.
- **Success state**: 같은 호출이 훨씬 빨리 끝나고, `--env` 만 빠진 같은 사용법으로 같은 형태의 JSON 을 받는다.

**Job to Be Done**
When 피드 목록을 요청할 때, I want to 빠르고 규칙이 단순한 `feeds` 결과를 받고, so I can 문서 상태 판정을 summary 한 곳에서만 처리할 수 있다.

**Non-Users**
`wiki` 엔드포인트(마크다운 1건 파싱)와 `summary` 만 쓰는 호출자는 이 변경의 직접 대상이 아니다. `summary` 의 `--env` 는 그대로다.

---

## Solution Detail

### Core Capabilities (MoSCoW)

| Priority | Capability                                                                | Rationale                                                                |
| -------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Must     | 경로별 마지막 존재 커밋에서 id 읽기, 못 읽으면 참조만 생략 (D22, D04)     | 1.4초 장부를 없애는 핵심                                                 |
| Must     | draft·삭제·경로 추적 판정 제거, 생존 사유 4종 제거 (D02, D10)             | 판정을 summary 로 모은다                                                 |
| Must     | `docs` 0건 피드 드랍과 `minItems: 1` (D21, D13)                           | 연결을 잃은 피드가 새는 구멍을 막는다                                    |
| Must     | `feeds` 의 `--env`·`env` 제거 (D23)                                       | 환경을 모르는 명령이 된다                                                |
| Must     | 하네스 완화 변경안 준비와 사용자 적용 (D17)                               | 불변식 1 등이 새 방식과 충돌한다                                         |
| Must     | 억제 목록 적용 유지와 고정 테스트 (D20)                                   | 구현 중 빠져도 잡을 테스트가 없다                                        |
| Must     | README·스키마·`contract.json`·리포트 스키마 정합 (D12, D13, D14)          | 문서가 동작과 어긋나면 안 된다                                           |
| Must     | 검증기의 `minItems` 지원과 git 호출 옵션 고정 (D13, D22)                  | 검증기가 `minItems` 를 무시하고, 옵션 없이는 설정에 따라 결과가 달라진다 |
| Should   | `DELETED_ID_REUSE` 검사 제거 (D14)                                        | 막을 대상이 사라졌다. 하네스 범위는 P1 에서 확인                         |
| Should   | 검증 리포트 통계 필드 폐기 (D12)                                          | 값이 항상 0 이다                                                         |
| Could    | 소비자(sas-webfront)에 전할 변경 사항 정리 문서                           | 수정은 사용자가 하지만 전달 사항은 남긴다                                |
| Won't    | `--doc`·`--count` 의미 변경, 2배치 변경, 예제 피드 추가, 스키마 버전 상향 | 위 「What We're NOT Building」 참고                                      |

### MVP Scope

P1~P4 가 최소 단위다. 마지막 존재 커밋 id 읽기, 판정 제거, 0건 드랍, `--env` 제거가 같은 입력에서 계약 §6 의 결과를 내면 가설의 핵심(시간·결과)을 검증할 수 있다. P5·P6 은 문서 정합과 최종 검증이다.

### User Flow

`feeds --count 20 [--after 커서]` → 최근 `feed:` 커밋 선별(2배치) → 커밋이 건드린 경로마다 마지막 존재 커밋에서 id 읽기 → `docs` 0건 피드 드랍 → 억제 목록 적용 → 페이징(`count`, `nextCursor`). 최종 결과 형태와 시나리오 11종은 `contract.md` §3·§4 가 정본이다.

---

## Technical Approach

**Feasibility**: HIGH — 해석 방식은 기존 git 명령의 조합이고, 변경 지점이 `scripts/lib/gitWalk.ts`·`git.ts`·`feedSurvival.ts` 에 모여 있다. 불확실한 부분은 하네스(보호 경로) 변경의 범위와 소비자 쪽 동작이다.

**Architecture Notes**

- 해석 함수는 커서 조회(`makeFeedItemResolver`)와 전량 워크(`collectFeedItems`)가 공유한다. 두 경로를 함께 바꾸고 같은 결과를 테스트로 고정한다 (D04, R5).
- `summary` 의 `created`/`updated` 계산(`getFileHistory`, `--follow`)은 그대로 둔다 (D06).
- 하네스(`harness/**`)는 보호 경로다. 변경안을 `/tmp` 에 준비하고 사용자가 적용한다 (D17). P2 의 완화는 변경 전 코드에도 통과해야 한다.
- 속도 측정은 Linux 사본 기준이며 호스트(Windows) 성능은 미검증으로 보고한다.

**Technical Risks**

| Risk                                                                                | Likelihood | Mitigation                                                                                |
| ----------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------- |
| draft 문서에 대한 피드의 제목·본문이 산출물에 담긴다 (숨김은 소비자 몫)             | H          | D03 확정. sas-webfront 수정은 사용자가 맡는다. 계약 §5·§6 에 명시                         |
| 하네스 변경 범위가 예상보다 넓다 (`DELETED_ID_REUSE`, 통계 필드, 불변식 1)          | M          | P1 에서 Read 로 범위를 먼저 파악한다                                                      |
| 정정된 id·병합 이력·삭제 후 재생성에서 마지막 존재 커밋 방식이 의도와 다르게 읽힌다 | M          | P1 에서 임시 저장소로 시나리오를 재현한다(R14). D24 가 문제면 D22 만 쓰는 안으로 되돌린다 |
| 병합 이력·개인 git 설정에서 id 를 틀리게 읽는다 (리서치 재현)                       | M          | 옵션 고정과 임시 저장소 테스트. 훅이 id 를 채운 이력에서는 드묾                           |
| 한 PR 브랜치 안에서 만들고 이동된 경로는 읽지 못한다                                | L          | 드물어 수용(D22)                                                                          |
| 스키마 `minItems` 를 검증기가 무시해 0건 `docs` 를 못 막는다                        | H          | 검증기 지원 추가와 테스트(R15)                                                            |
| 기사 전용 피드(문서를 건드리지 않는 `feed:` 커밋)가 조용히 사라진다                 | M          | 사용자가 알고 정한 규칙(D21). 경고로 남길지는 D12                                         |
| 속도 목표가 추정에 기댄다                                                           | M          | P1 에서 Node 프로토타입으로 시간 확인, P6 에서 전·후 표로 확정                            |
| `schemaVersion` 을 올리지 않아 소비자가 의미 변화를 번호로 알 수 없다               | M          | 배포 전이라 수용(D13). 소비자 전달 사항으로 문서화                                        |
| 이 작업의 PR 에 PR #8 의 커밋이 섞인다                                              | M          | PR #8 머지 순서로 해소(D19)                                                               |

---

## Implementation Phases

<!--
  STATUS: pending | in-progress | complete
  PARALLEL: phases that can run concurrently (e.g., "with 3" or "-")
  DEPENDS: phases that must complete first (e.g., "1, 2" or "-")
  PRP: link to generated plan file once created
-->

| #   | Phase                      | Description                                                                                                 | Status      | Parallel | Depends | PRP Plan                             |
| --- | -------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------- | -------- | ------- | ------------------------------------ |
| 1   | 기준선 고정                | 변경 전 결과 저장, Node 프로토타입으로 시간·결과 비교, 하네스·CI·`headIds` 사용처 범위 확인(코드 변경 없음) | in-progress | -        | -       | [plan](./P1.baseline-freeze/plan.md) |
| 2   | 하네스 완화                | 불변식 1·해석 실패·`DELETED_ID_REUSE`·통계 필드 변경안을 `/tmp` 에 준비하고 사용자가 적용                   | pending     | -        | 1       | -                                    |
| 3   | id 해석 교체               | 마지막 존재 커밋에서 id 읽기로 교체, 장부(`buildPathIndex`) 제거, 커서·전량 경로 공유, 테스트 먼저          | pending     | -        | 2       | -                                    |
| 4   | 가시성·env 책임 이동       | 생존 사유 제거, 0건 피드 드랍, `--env`·`env` 제거, `DELETED_ID_REUSE`·통계 필드 정리, 억제 고정 테스트      | pending     | -        | 3       | -                                    |
| 5   | README·스키마·계약 정합    | README, `feeds.schema.json`(`env` 제거·`minItems`), `contract.json`, 리포트 스키마, 빌드 스크립트·CI 호출   | pending     | -        | 4       | -                                    |
| 6   | 검증·성능 측정·소비자 전달 | 관련 테스트 통과(사본), 전·후 성능표, sas-webfront 전달 사항 정리                                           | pending     | -        | 5       | -                                    |

### Phase Details

**Phase 1: 기준선 고정**

- **Goal**: 바뀌기 전의 결과와 시간을 저장하고, 미확인 항목의 범위를 확인한다.
- **Scope**: 예제 vault 의 `feeds` 결과 저장(dev). Node 프로토타입으로 새 방식의 시간·결과 비교. `headIds` 등 HEAD 문서 상태의 다른 사용처, 하네스의 `DELETED_ID_REUSE`·통계 필드·불변식 사용 범위, `ci.yml` 의 `env` 검사 확인. id 정정·병합·삭제 후 재생성 시나리오를 임시 저장소로 재현.
- **Success signal**: 변경 전 저장본과 시간·결과 비교표가 있고, 미확인 항목이 사실로 바뀌어 이후 phase 의 범위가 정해진다.

**Phase 2: 하네스 완화**

- **Goal**: 새 방식을 문서 집행 테스트가 통과시키도록 하네스를 먼저 완화한다.
- **Scope**: 불변식 1(피드 id ⊂ summary id) 완화, 해석 실패 검사 조정, `DELETED_ID_REUSE` 게이트와 회귀 테스트 제거, 통계 필드 폐기와 0건 드랍 경고 한 줄(`dropped-feed`) 추가의 변경안을 `blocked-edit-fallback` 절차로 `/tmp` 에 준비. 사용자가 적용.
- **Success signal**: 변경안이 적용된 상태에서 변경 전 코드로도 문서 집행 테스트가 통과한다(완화 방향).

**Phase 3: id 해석 교체**

- **Goal**: 장부 없이 경로별로 기준 커밋(피드 이후 첫 삭제 직전, 없으면 HEAD)까지의 마지막 존재 커밋에서 id 를 읽는다.
- **Scope**: `resolveDocRef` 교체, `buildPathIndex` 의 피드용 사용 제거(`getFileHistory` 는 유지), 커서·전량 워크의 공유 확인, git 옵션 고정·경로별 메모이즈, 구현 방식(경로별 호출 / 이력 1회 훑기) 선택, 시나리오 1~6·10·11 테스트와 병합·반복 삭제 이력 테스트를 먼저 작성. `feedPathReuse.invariant` 의 기대를 새 동작으로 바꾼다.
- **Success signal**: `count=100` 시간이 목표 이내이고 결과가 계약 §6 의 기대와 일치한다.

**Phase 4: 가시성·env 책임 이동**

- **Goal**: 피드가 draft·삭제·환경을 판정하지 않게 하고 0건 피드를 드랍한다.
- **Scope**: `feedSurvival` 단순화, 문서 0건 피드 드랍(`count` 계산 앞), `feeds` 의 `--env`·`env` 제거, 정책을 고정하던 테스트 약 20개 갱신, 억제 목록 고정 테스트(R11), 리포트 통계 필드·`DELETED_ID_REUSE` 정리.
- **Success signal**: 수용 기준 R3·R4·R8·R11·R12·R13 이 테스트로 고정되어 통과한다.

**Phase 5: README·스키마·계약 정합**

- **Goal**: 문서·스키마·계약 파일이 새 동작과 일치한다.
- **Scope**: README(`--env` 제거, `schemaVersion` 상시 규칙과 gitlink 기준점 조건, id 해석, 생존 규칙, 예제 데이터 규칙, 불변식, 검사 출력, 커서 페이징 예시, `DELETED_ID_REUSE` 서술), `schemaValidator.ts` 의 `minItems` 지원, `feeds.schema.json`(`env` 제거, `docs` `minItems: 1`, `docs[].id` 설명), `scripts/contract.json`, 리포트 스키마 enum, 빌드 스크립트와 CI 의 feeds 호출.
- **Success signal**: README 계약 테스트와 스키마 검증이 통과하고 문서 서술이 동작과 어긋나지 않는다.

**Phase 6: 검증·성능 측정·소비자 전달**

- **Goal**: 최종 검증과 전·후 성능 기록, 소비자 전달 사항 정리.
- **Scope**: 관련 테스트 사본 실행, `count=100` 변경 전·후 3회 이상 측정표, sas-webfront 에 전할 변경 사항(`--env` 제거, `env` 키 제거, `docs.id` 의미 변화, 0건 피드 드랍, 산출물에 draft 피드 포함, "summary(prod)에 있는 문서가 0개인 카드는 숨기고 있으면 그 문서만 연결" 규칙) 문서화.
- **Success signal**: 수용 기준 R1~R16 이 충족되고 미검증 범위(Windows 호스트 동작)가 보고에 명시된다.

### Parallelism Notes

모든 phase 가 앞 phase 의 결과에 의존해 순차로 진행한다. P2(하네스 완화)는 사용자 적용 시점이 가장 불확실하므로 P3 보다 먼저 둔다(D17). P5 의 문서 작업은 P4 와 겹칠 수 있으나 동작이 확정된 뒤 쓰는 편이 안전해 순차로 둔다.

---

## Decisions Log

결정별 이유·근거·버린 대안은 `decisions.md` 가 정본이다. 아래는 확정된 결정의 요약이다.

| Decision                 | Choice                                          | Alternatives                                       | Rationale                                                    |
| ------------------------ | ----------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| D01 `--count` 의미       | 바꾸지 않는다 (이슈 #9 종료)                    | `--doc` 이 건수를 채우도록 변경                    | 설계상 제약                                                  |
| D02 판정 책임            | draft·삭제 판정은 summary, 피드는 id 만 싣는다  | 현행(피드가 판정)                                  | 판정을 한 곳으로                                             |
| D03 draft 카드 숨김      | 소비자가 summary 와 대조해 숨긴다               | CLI 가 숨김, 둘 다                                 | `--env` 제거(D23)로 CLI 는 환경을 모른다                     |
| D04·D22 id 해석          | 경로의 마지막 존재 커밋에서 id 읽기 (옵션 고정) | 장부 병렬화, 이력 일괄 조회, 피드 시점 읽기 병행   | 장부 80% 제거, 규칙 단순화                                   |
| D06 `--follow`·`show -M` | 피드 해석에서 쓰지 않는다                       | 유지                                               | 이동+id 없음 케이스가 드물다                                 |
| D07 id 없던 시절+이동    | "연결 없음"                                     | `--follow` 로 추적                                 | 예제(테스트) 한정                                            |
| D08 같은 경로 재생성     | 경로의 상태를 따른다 (구체 규칙은 D24)          | 새 문서로 취급                                     | 사용자 결정                                                  |
| D24 경로 재사용          | 피드 이후 첫 삭제 직전을 기준으로 id 읽기       | 최신 문서에 연결(ㄱ), 금지 검사, 피드 시점 id 우선 | 옛 피드는 옛 문서에, 새 피드는 새 문서에. 문제 시 ㄱ 로 복귀 |
| D13 스키마               | `schemaVersion` 1 유지, `docs` `minItems: 1`    | 2 로 상향                                          | 배포된 적 없음(태그 0개)                                     |
| D14 재사용 금지 검사     | 이번 작업에서 제거                              | 후속 분리                                          | 막을 대상이 사라졌다. `DUPLICATE_ID` 등은 유지               |
| D19 브랜치               | 현재 HEAD 에서 `feat/feed-doc-id-resolution`    | -                                                  | 사용자 지시                                                  |
| D21 0건 피드             | 유효하지 않은 피드로 드랍 (모든 중요도)         | 기사 전용 피드 생존                                | 연결을 잃은 피드의 노출 방지. README 규칙을 깬다             |
| D23 `--env`              | `feeds` 에서 `--env`·`env` 제거                 | 유지                                               | 판정이 summary 로 옮겨가 용도가 사라졌다                     |

권장안대로 진행하기로 한 항목(D10 생존 사유 4종 제거, D11 예제 피드 미추가, D12 통계 필드 폐기, D15 2배치 유지, D16 성능 목표 0.5초, D17 하네스 선행, D18 좁은 리서치, D20 억제 유지)과 폐기·흡수된 항목(D05 폐기, D09 → D21)은 `decisions.md` 에 있다.

---

## Research Summary

**Market Context**
해당 없음 — 이 저장소 내부 CLI 의 성능·책임 재배치 작업이며 시장 조사 대상이 아니다. 대안 탐색은 아래 Technical Context 에서 다룬다.

**Technical Context**
전체는 `research.md` 에 있고, 설계에 영향을 준 요점만 옮긴다(사실은 git 2.51.1 재현 기준).

- **옵션 고정이 필요하다**: `log.follow`·`log.showRoot`·`diff.relative` 같은 개인 설정과 병합 이력에서 `git log -- P` 결과가 달라진다. `-c log.follow=false`, `--no-renames`, `--literal-pathspecs`, `--first-parent` 를 고정하고 같은 경로는 한 번만 계산한다 (D22).
- **병합 한계**: 한 갈래가 id 를 넣고 다른 갈래가 id 없이 본문만 고친 뒤 병합하면 id 를 못 읽는다. 프리커밋 훅이 id 를 채우므로 훅 도입 이후 이력에서는 드물어 전용 보정은 두지 않는다. 한 PR 브랜치 안에서 만들고 이동된 경로는 읽지 못하며 수용한다 (D22).
- **경로 재사용**: 삭제 뒤 같은 경로에 새 문서가 생기면 마지막 존재 커밋만 보는 방식은 옛 피드에 새 id 를 붙인다. "피드 이후 첫 삭제 직전"을 기준으로 읽으면 해결됨을 임시 저장소에서 확인했다 (D24).
- **성능**: 현재 방식의 비용은 문서 수가 아니라 서로 다른 피드 경로 수와 이력 길이에 비례한다. 경로별 호출은 67개 경로에서 약 0.4~0.7초, 이력 1회 훑기 + 일괄 읽기는 약 0.03초이며 결과가 같았다. 정상 상태(레거시 피드 없음)에서는 현재 방식보다 빠르지 않을 수 있어 구현 방식은 P1 측정으로 고른다 (D16, D22).
- **스키마 검증기**: `schemaValidator.ts` 가 `minItems` 를 무시한다. 스키마만 고치면 `docs: []` 를 못 막으므로 검증기를 함께 고친다 (D13).
- **거버넌스 검토**: `--env`·`env` 제거를 "부적합"으로 보고 `feeds` 가 `--env` 를 유지하는 안을 권고했다. 사용자가 소비자 수정을 전제로 제거를 유지했고 반대 의견과 되돌리는 조건을 `decisions.md` D23 에 병기했다.
- **대안 탐색**: 신뢰된 id 를 커밋 트레일러로 기록하는 방식 등은 이번 범위에 비해 크다고 보아 채택하지 않았다.
- **미확인**: 병합 이력의 `F..HEAD` 동작, 반복 삭제·재생성, 실데이터 규모, Windows 호스트 동작.

## 보조 문서

- [`contract.md`](./contract.md) — 목적·의도·최종 결과물(텍스트 다이어그램·표). 이유·근거는 `decisions.md` 에 두고 여기에는 결정 번호만 단다.
- [`decisions.md`](./decisions.md) — 결정별 이유·근거(실측·코드·추론·발언 구분)·버린 대안·상태, 열린 위험과 미검증 항목.
- [`research.md`](./research.md) — 기술 타당성 리서치(git 동작 검증, 대안 탐색, 거버넌스 검토).

---

_Generated: 2026-12-04_
_Status: DRAFT - needs validation_
