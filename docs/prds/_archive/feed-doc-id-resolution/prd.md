# 피드 문서 id 해석 단순화와 draft·삭제 판정 책임 이동

## Problem Statement

`feeds` CLI 는 피드가 가리킨 옛 경로를 현재 문서 id 로 바꾸려고, 피드가 몇 건이든 HEAD 문서 67개 전부에 `git log --follow` 를 돌려 "옛 경로 → 현재 id" 장부를 만든다. 이 장부가 `count=100` 조회 1.75초 중 약 1.4초(80%)를 차지한다. 동시에 피드가 draft·삭제 여부를 판정해 참조를 걷어내거나 피드를 버리므로, 판정이 피드와 summary 두 곳에 나뉘고 규칙(생존 사유 4종)이 복잡하다. 개발 서버가 `feeds` 를 호출할 때마다 이 비용을 내고, 규칙이 복잡해 테스트가 이 정책에 묶여 있다(P1 확인: 뒤집히는 기존 단언이 약 45건 안팎).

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

1. 경로 `P` 마다 기준 커밋 `B`(피드 커밋 자신을 포함해 그 이후 그 경로가 처음 삭제된 커밋의 직전, 없으면 `HEAD`)를 정하고, `git log -1 --diff-filter=AM B -- P` 로 "`B` 까지 `P` 에 파일이 있던 마지막 커밋"을 찾아 그 시점의 frontmatter id 를 `docs[].id` 에 싣는다. 못 읽으면 그 참조만 생략한다. git 호출은 `-c log.follow=false`, `--no-renames`, `--literal-pathspecs`, `--first-parent`, `--root` 로 고정한다 (D04, D22, D24).
2. 피드는 draft·삭제·경로 추적을 판정하지 않는다. 판정은 summary 가 소유하고 소비자가 대조한다 (D02, D03, D10).
3. `docs` 가 0건인 피드는 유효하지 않은 피드로 보고 결과에서 뺀다 (D21).
4. `feeds` 에서 `--env` 옵션과 응답의 `env` 키를 제거한다. `schemaVersion` 은 1 로 두고 `docs` 에 `minItems: 1` 을 넣으며, 검증기(`schemaValidator.ts`)가 이 키워드를 검증하도록 함께 고친다 (D13, D23).
5. `DELETED_ID_REUSE` 검사와 검증 리포트의 통계 필드를 제거하고(P4), 하네스의 불변식 1(피드 문서 id 의 summary 포함 검사)은 폐기하며(P2), 결과물에서 빠진 피드는 집행 테스트 콘솔에 요약 `dropped=N` 과 상세 줄로 남긴다 (D14, D12, D17).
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

| Metric                           | Target                                                                               | How Measured                                             |
| -------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| `count=100` 조회 시간 (사본)     | 0.5초 이하 (변경 전 P1 5회 중앙값 2.299초, 1.75초는 구현 전 추정 단계 값) (D16, D38) | 같은 사본·조건에서 변경 전·후 각 3회 이상, 표로 기록     |
| 문서 수에 비례하는 git 호출      | 0 (피드 해석에서 `git log --follow` 호출 없음)                                       | 호출 횟수를 세는 테스트                                  |
| 예제 vault 결과                  | dev 6건 → 4건, 남는 4건의 id·순서·칩 불변 (계약 §6)                                  | 변경 전 결과 저장본과의 비교                             |
| 커서 조회·전량 워크 결과 일치    | 같은 해석 함수 사용, 결과 동일                                                       | 두 경로를 같은 입력으로 비교하는 테스트                  |
| 억제 목록 적용 유지              | `--ignore` 의 피드 id 가 해석 결과와 무관하게 빠진다 (R11)                           | 억제 동작 테스트(현재 목록이 비어 있어 별도 테스트 필요) |
| 문서 집행 테스트 (dev·prod 문서) | 하네스 변경안 적용 뒤 통과                                                           | 사본에서 관련 테스트 실행                                |

## Open Questions

P1(기준선 고정) 결과 `P1.baseline-freeze/findings.md` 로 갱신했다. 열린 항목은 `[ ]`, 확인된 항목은 `[x]`, 일부만 확인된 항목은 `[~]` 로 적는다.

- [ ] sas-webfront 가 summary 와 대조해 draft 문서의 피드 카드를 숨기는가 (이 저장소 밖, 사용자가 수정). P6 에서 규칙을 README 와 상류 후속 항목에 기록했으나 소비자의 적용 여부는 확인하지 못했다 — 열린 위험으로 남는다 (D38).
- [x] `headIds` 등 HEAD 문서 목록을 id 해석 말고 쓰는 곳이 있는가 → 없다. `headIds`·`allHeadIds`·`headDocs` 는 `gitWalk.ts` 안에서만 쓰이며 모두 id 해석용이다(하네스는 읽은 범위 한정). 새 방식에서 제거할 수 있다 (D22).
- [x] `.github/workflows/ci.yml` 이 보호 경로인가, 피드 산출물의 `env` 를 읽는 검사가 있는가 → 보호 경로가 아니다(훅 일부는 미확인). `readArtifact` 가 `env` 를 필수로 강제하고(`artifact.ts:134`) `ci.yml:83` 이 `env: 'prod'` 를 기대하며, `ci.yml:89` 가 summary 와 feeds 의 `generatedAt` 일치를 요구한다 (D23, D26).
- [x] 하네스의 `DELETED_ID_REUSE` 게이트와 회귀 테스트가 어디에 얼마나 걸려 있는가 → 게이트는 `documentState.ts` 하나, `collectDeletedDocEvents`·`readIdAtDeletion` 의 비테스트 소비자도 이것뿐이었다. P4 가 게이트·리포트 스키마·테스트를 한 묶음으로 걷었고 R13 테스트가 부재와 `DUPLICATE_ID`·`ID_TAMPERED` 유지를 고정한다 (D14, D12, D25).
- [x] id 정정·병합 `F..HEAD`·삭제·재생성 반복이 의도대로 읽히는가 → 임시 저장소 시나리오 S1~S8 에서 의도대로 읽혔고 D24 가 어긋나지 않았다. 단 피드 커밋 자신이 삭제 커밋인 경우를 위해 범위를 `F^..HEAD` 로 넓히고 `--root` 를 더한다 (D22, D24).
- [x] 구현 방식 → 이력 1회 훑기 계열(V2b)을 권장한다. 경로별 호출은 합성 100피드에서 이미 2초대다. 확정은 P3, 실데이터 규모는 미확인 (D16).
- [x] 하네스 회귀·집행 테스트가 피드 통계·`env` 에 기대는 범위, `unpublished-feed` 경고의 의미 → `unpublished-feed` 는 문서 id 해석과 무관해 그대로 남는다. 통계는 P4 에서 `FeedWalkStats`·리포트 스키마·`REASON_CODES` 고정 테스트와 함께 정리했고 `test:harness`(60파일 842건)가 통과한다 (D12, D17, D21).
- [ ] 실데이터 vault 에서 id 부여 이전 피드가 이동된 문서를 가리키는 경우의 영향 (D07). 합성 재현(S7)만 했다.
- [x] Node 구현에서의 실제 시간 → 변경 전 `count=100` 이 사본에서 1.6~~2.3초, 새 방식 추정 총시간은 약 0.34~~0.39초(예제 vault). P6 실측: 중앙값 2.299초(P1 5회) → 0.169~0.198초, Git 호출 89회 → 10회 (D16, D38).
- [x] 불변식 1(피드 id ⊂ summary id)을 어떻게 완화하는가 → 사용자가 **A(폐기, 대체 검사 없음)** 로 결정했다. id 대조는 소비자가 summary 로 하고, id 를 잘못 읽는 버그는 P3 시나리오 테스트가 잡는다 (D17).
- [x] feeds 의 `generatedAt` 을 `env` 없이 어떻게 정의하는가 → 응답 item `ts` 의 최댓값(억제 후)으로 정한다. 두 산출물의 같은 세대 판별은 `sourceCommit` 이 맡으므로 `ci.yml:89` 의 `generatedAt` 일치 검사는 P4 에서 정리한다. 이 결정은 P3 plan 에서 했고 구현은 P4 다 (D26).
- [x] P4 를 둘로 나눌 것인가 — 뒤집히는 기존 단언이 PRD 초안(약 20개)의 두 배 이상이다 → 나누지 않고 한 phase 안에서 작업 A·B 로 진행했다 (D28).
- [x] 개인 설정 `diff.relative=true` 에 대비한 `--no-relative` 고정 여부, 오류 분류·경로 파싱 요구(findings §4.4)의 반영 → `--no-relative` 를 고정하고 나머지도 P3 plan 의 Task 2·3 에 반영했다 (D22, P3 plan).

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

| Risk                                                                                | Likelihood | Mitigation                                                                                           |
| ----------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------- |
| draft 문서에 대한 피드의 제목·본문이 산출물에 담긴다 (숨김은 소비자 몫)             | H          | D03 확정. sas-webfront 수정은 사용자가 맡는다. 계약 §5·§6 에 명시                                    |
| 하네스 변경 범위가 예상보다 넓다 (`DELETED_ID_REUSE`, 통계 필드, 불변식 1)          | M          | P1 이 읽은 범위로 순서를 정했다(P2 추가만, P4 제거). 하네스 전체 검색은 P2 Task 1 에서 사용자와 확인 |
| 정정된 id·병합 이력·삭제 후 재생성에서 마지막 존재 커밋 방식이 의도와 다르게 읽힌다 | L          | P1 시나리오 S1~S8 에서 의도대로 읽혔다. 문제가 생기면 D22 만 쓰는 안(ㄱ)으로 되돌린다(사용자 결정)   |
| 병합 이력·개인 git 설정에서 id 를 틀리게 읽는다 (리서치 재현)                       | M          | 옵션 고정과 임시 저장소 테스트. 훅이 id 를 채운 이력에서는 드묾                                      |
| 한 PR 브랜치 안에서 만들고 이동된 경로는 읽지 못한다                                | L          | 드물어 수용(D22)                                                                                     |
| 스키마 `minItems` 를 검증기가 무시해 0건 `docs` 를 못 막는다                        | H          | 검증기 지원 추가와 테스트(R15)                                                                       |
| 기사 전용 피드(문서를 건드리지 않는 `feed:` 커밋)가 조용히 사라진다                 | M          | 사용자가 알고 정한 규칙(D21). 경고로 남길지는 D12                                                    |
| 속도 목표가 추정에 기댄다                                                           | L          | P1 프로토타입 추정 총시간 약 0.34~0.39초(예제 vault). P6 에서 같은 조건 전·후 표로 확정              |
| `schemaVersion` 을 올리지 않아 소비자가 의미 변화를 번호로 알 수 없다               | M          | 배포 전이라 수용(D13). 소비자 전달 사항으로 문서화                                                   |
| 이 작업의 PR 에 PR #8 의 커밋이 섞인다                                              | M          | PR #8 머지 순서로 해소(D19)                                                                          |

---

## Implementation Phases

<!--
  STATUS: pending | in-progress | complete
  PARALLEL: phases that can run concurrently (e.g., "with 3" or "-")
  DEPENDS: phases that must complete first (e.g., "1, 2" or "-")
  PRP: link to generated plan file once created
-->

| #   | Phase                       | Description                                                                                                                                                                                              | Status   | Parallel | Depends | PRP Plan                                     |
| --- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------- | ------- | -------------------------------------------- |
| 1   | 기준선 고정                 | 변경 전 결과 저장, Node 프로토타입으로 시간·결과 비교, 하네스·CI·`headIds` 사용처 범위 확인(코드 변경 없음)                                                                                              | complete | -        | -       | [plan](./P1.baseline-freeze/plan.md)         |
| 2   | 하네스 완화(추가·허용 확대) | 불변식 1 폐기(사용자 결정 A)와 `dropped-feed` 보고(콘솔 요약 `dropped=N` + 상세 줄) 추가, 결속된 README·테스트 정합                                                                                      | complete | -        | 1       | [plan](./P2.harness-relaxation/plan.md)      |
| 3   | id 해석 교체                | 마지막 존재 커밋에서 id 읽기로 교체, 장부(`buildPathIndex`) 제거, 커서·전량 경로 공유, 통계 필드 유지(`unresolvedPaths` 만 항상 빈 값, `prunedDocRefs`·`prunedFeeds` 는 P4 까지 유지 — D27), 테스트 먼저 | complete | -        | 2       | [plan](./P3.id-resolution/plan.md)           |
| 4   | 가시성·env 책임 이동        | 생존 사유 제거, 0건 피드 드랍, `--env`·`env` 제거, `DELETED_ID_REUSE`·통계 필드 제거(하네스·스키마·테스트 한 묶음), 억제 고정 테스트                                                                     | complete | -        | 3       | [plan](./P4.visibility-env-shift/plan.md)    |
| 5   | README·스키마·계약 정합     | README, `feeds.schema.json`(`env` 제거·`minItems`), `contract.json`, 빌드 스크립트·CI(`ci.yml:83,89`) 호출                                                                                               | complete | -        | 4       | [plan](./P5.readme-schema-alignment/plan.md) |
| 6   | 검증·성능 측정·소비자 전달  | 관련 테스트 통과(사본), 전·후 성능표, sas-webfront 전달 사항 정리                                                                                                                                        | complete | -        | 5       | [plan](./P6.verification-handoff/plan.md)    |

### Phase Details

**Phase 1: 기준선 고정**

- **Goal**: 바뀌기 전의 결과와 시간을 저장하고, 미확인 항목의 범위를 확인한다.
- **Scope**: 예제 vault 의 `feeds` 결과 저장(dev). Node 프로토타입으로 새 방식의 시간·결과 비교. `headIds` 등 HEAD 문서 상태의 다른 사용처, 하네스의 `DELETED_ID_REUSE`·통계 필드·불변식 사용 범위, `ci.yml` 의 `env` 검사 확인. id 정정·병합·삭제 후 재생성 시나리오를 임시 저장소로 재현.
- **Success signal**: 변경 전 저장본과 시간·결과 비교표가 있고, 미확인 항목이 사실로 바뀌어 이후 phase 의 범위가 정해진다.
- **결과 (완료)**: `P1.baseline-freeze/findings.md` 와 부속 문서(`timing.md`·`scenarios.md`·`scope.md`·`tests-baseline.md`·`baseline/`). 예제 vault dev 6건 → 4건이 재현됐고(독립 구현 4개 일치), 시나리오 S1~S8 은 D24 가 의도대로였다. 이후 phase 범위 조정은 아래 각 phase 에 반영했다. 미검증: 하네스 전체 검색, `harness-enforce` 변경 전 통과 상태, Windows 호스트, 실데이터 규모.

**Phase 2: 하네스 완화 (추가·허용 확대만)**

- **Goal**: 새 방식을 문서 집행 테스트가 통과시키도록 하네스를 먼저 완화한다. 완화는 **추가·허용 확대**로 한정한다(사용자 결정). 제거는 P4 로 미룬다.
- **Scope**: 불변식 1(피드 id ⊂ summary id)을 **폐기**한다(사용자 결정 A: 삭제 id 는 dev 에서도 summary 에 없고, 계약이 최종 목표이며 id 대조는 소비자가 summary 로 한다. 대체 검사 없음, 번호는 재사용하지 않는다). 산출물에 실리지 못한 피드는 문서 집행 테스트 콘솔에 요약 줄 `dropped=N` 과 상세 줄 `[wiki] dropped-feed: <sha> <제목>` 으로 보고한다(결과물·`feeds` stdout·리포트 JSON 에는 싣지 않고 실패시키지 않는다). 하네스 보호가 풀려 직접 수정했다. 세부는 `P2.harness-relaxation/plan.md`. 해석 실패 검사(`checkFeedResolution`)는 P1 이 다시 읽은 범위에서 새 방식에 영향이 없어 보이나 plan 때 확인한다.
- **하지 않는 것**: `DELETED_ID_REUSE` 게이트·`collectDeletedDocEvents` 소비 제거, 리포트 필드(`prunedFeeds`·`unresolvedPaths`·`invalidExcludedRefs`)와 `REASON_CODES`·스키마 enum 제거 — 이 필드·코드를 테스트(`documentReport.test.ts`, `documentState.contract.test.ts`)와 리포트 스키마가 함께 고정해, 하네스만 먼저 지우면 "변경 전 코드로도 통과" 조건과 스키마(P5)가 충돌한다. P4 에서 하네스·스키마·테스트를 한 묶음으로 처리한다.
- **P2 에서 필요한 것**: 하네스 전체 파일 목록과 검색 결과(`scope.md` §6 의 검색어). 에이전트는 하네스를 검색하지 못했고 사용자가 Grep·Glob 으로 확인하거나 그 결과를 준다. `harness-enforce` 의 변경 전 통과 상태도 이때 확인한다. plan 은 이를 선결이 아니라 plan Task 1 로 옮겼고, 결과에 따라 plan 의 Files to Change 를 보정한다.
- **Success signal**: 변경안이 적용된 상태에서 변경 전 코드로도 문서 집행 테스트가 통과한다(완화 방향).
- **결과 (완료)**: 하네스 보호를 사용자가 풀어 변경안 준비 단계 뒤 직접 적용했다(커밋 `d86e58c`). 불변식 1 폐기(`documentInvariants.ts`, 번호 재사용 없음), `findDroppedFeeds`(`droppedFeeds.ts` 신규)와 `InspectionStats.droppedFeeds`(`documentIntegrity.ts`), 가드 테스트의 `dropped=N`·`[wiki] dropped-feed` 출력, 단위·가드 테스트 추가, 불변식 1 을 고정하던 테스트 3개 교체. 제품 코드(`scripts/lib`)는 바꾸지 않았다.
  - **plan 이 놓친 결속 (Task 1 발견)**: README 를 코드와 직접 대조하는 테스트가 하네스 `documentGuidance.contract.test.ts`(불변식 번호·종 수·경고 라벨·통계 키 순서)와 제품 쪽 `readmePayloadShape.contract.source-scan.test.ts`(IV1 번호 표)에 있었다. 그래서 README 의 불변식 표·제목·링크, 경고 라벨 목록, 통계 예시 줄을 P2 에서 함께 고쳤다. 훅 통합 테스트(`prePushHook.integration.test.ts`)의 임시 저장소 복사 목록에도 새 파일을 더했고, 새 파일은 `git add` 로 등록해야 `repositoryChecks` 개수 대조가 맞는다.
  - **검증**: 변경 전 `test:harness` 56파일 827건 → 변경 후 57파일 832건, `test` 138파일 1885건, `typecheck`·`lint:strict`·`knip`·`dup:report`·`prettier` 통과. 제품 코드가 변경 전 그대로라 "변경 전 코드로도 통과" 조건을 만족한다.
  - **감사**: Codex mini 감사(`gpt-6.2-sol`, `xhigh`) Low 7건 — README 표시 문구·시제, 예제 테스트 제목, 12자리 id 한계 주석은 수정했고, 기존 패턴인 `undefined` 예외 분기·이전부터 긴 `inspectVault`·테스트 중복은 두었다.
  - **남은 것**: `scripts/test-utils/payloadBuilders.ts` 주석의 불변식 1 언급은 P4 정리 후보다. README 의 불변식·검사 출력 서술은 P2 에서 끝났으므로 P5 는 나머지 항목만 맡는다.

**Phase 3: id 해석 교체**

- **Goal**: 장부 없이 경로별로 기준 커밋(피드 이후 첫 삭제 직전, 없으면 HEAD)까지의 마지막 존재 커밋에서 id 를 읽는다.
- **Scope**: `resolveDocRef` 교체, `buildPathIndex` 의 피드용 사용 제거(`getFileHistory` 는 유지), 커서·전량 워크의 공유 확인, git 옵션 고정(`--root` 포함)·경로별 메모이즈, 구현 방식 확정(P1 권장: 이력 1회 훑기 계열 V2b, 피드가 건드린 경로 목록의 산출 방식 변화와 rename 처리를 테스트로 확인), 시나리오 1~6·10·11 테스트와 병합·반복 삭제·S8(피드 커밋 자신이 삭제 커밋)·`log.showRoot=false` 테스트를 먼저 작성. `feedPathReuse.invariant` 의 기대를 새 동작으로 바꾼다.
- **P1 에서 넘어온 요구**: 오류 분류(정상 부재만 "id 없음"으로, 나머지 git 실패는 throw), 경로 목록 파싱(`-z` 또는 `core.quotepath=false`, A/M/D/T 처리), `--no-relative` 고정 여부, 시드 저장소(`createExampleVault()`, 6건 유지)와 실제 HEAD 이력(4건)의 차이를 분리한 테스트 기대(`findings.md` §4.4·§5).
- **통계 필드는 이 phase 에서 지우지 않는다**: 하네스가 `FeedWalkStats`(`unresolvedPaths`·`invalidExcludedRefs` 등)를 타입으로 import 하므로, 필드는 두고 `unresolvedPaths` 만 항상 `[]` 로 채운다. `prunedDocRefs`·`prunedFeeds` 는 P4 에서 가시성 판정을 걷을 때까지 draft·invalid 걷기를 계속 센다(D27). `collectDeletedDocEvents`·`readIdAtDeletion` 의 하네스 소비자는 P4 에서 걷으므로 그때까지 지우지 않는다. `collectEverDeletedDocPaths` 는 소비자(하네스 포함)가 0 이면 P3 에서 제거하고, 있으면 P4 까지 둔다(P3 plan Task 1 결정 규칙).
- **결정 필요**: feeds 의 `generatedAt` 정의(D26). 현재 값은 `parseVault(env)` 에서 나오며 `ci.yml:89`·FA12 가 summary 와의 일치를 요구한다.
- **Success signal**: `count=100` 시간이 목표 이내이고 결과가 계약 §6 의 기대와 일치한다.
- **결과 (완료)**: `scripts/lib/feedDocIds.ts` 를 새로 만들어 경로별 기준 커밋 B(피드 자신 포함 이후 첫 삭제 직전, 없으면 HEAD)까지의 마지막 A/M/T 커밋에서 id 를 읽는다(첫 부모 이력 1회 훑기 + `git cat-file --batch` 1회, 줄 밖 피드는 경로별 조회). `buildPathIndex`·장부 경로를 걷어내고 커서·전량 경로가 컨텍스트를 한 번만 만들어 공유한다. 가시성(draft·invalid) 판정은 id 해석 뒤에 그대로 둔다(D27). RED 테스트는 `feedDocIdResolution.contract`(27건)·`feedDocIdOracle.invariant`(17건), 오라클은 `scripts/test-utils/` 에 둔다.
  - **결과 비교**: 이 저장소 이력의 `feeds --count 200` 은 dev 6건 → 4건(`8abda5740fe0`·`0192a9222428` 드랍), prod 1건 → 0건이며 남은 4건은 변경 전과 id·순서·`docs[].id` 가 같다. `count=100` 중앙값 2.10초 → 0.25초(목표 0.5초), Git 호출 82회 → 3회, `log --follow` 67회 → 0회.
  - **기존 단언 개정**: 실제로 뒤집힌 것만 새 동작으로 바꿨다 — `feedPathReuse`·`feedLifecycle` BE1·BE2·`feedReferenceScope` CN3 와 시드 저장소 기대, 하네스 PL11·PG7(frontmatter 없는 문서를 가리킨 피드는 `unresolved` 로 드랍되고 제외 진단은 유지, `invalidExcludedRefs` 는 id 가 있는 제외 문서만).
  - **감사 (GREEN·phase 마지막 mini, Codex `gpt-6.2-sol` `xhigh`)**: GREEN 감사의 High(사이드 브랜치 피드가 지운 경로를 같은 브랜치에서 재생성해 병합하면 새 id 를 읽던 결함)는 피드가 지운 경로의 기준을 실제 부모로 바꿔 고쳤다. 마지막 감사 8건 중 오라클 `AMT` 정합, PL11 보강, 죽은 반환값 제거, README 문구를 반영했다. phase 마지막 mini 를 고른 근거는 변경이 한 해석기와 그 호출부에 모여 있고 공용 구조·설정 변경이 없어서다. 전체 단위·통합 회귀(141파일 1932건)와 `test:harness`(57파일 832건), `lint:strict`·`knip`·`dup:report`·`prettier`·`typecheck` 통과.
  - **알려진 한계(수용, D24 에 기록)**: 사이드 브랜치 안에서 피드 **이후** 같은 경로를 지웠다 재생성해 병합하면 첫 부모 이력에는 수정 하나로만 보여 옛 피드가 새 id 를 읽는다. `cat-file --batch` 는 경로 부재와 커밋 부재를 모두 `missing` 으로 답해 후자도 id 없음으로 흡수된다. `cat-file -Z`(개행 경로)는 git 2.42 이상이 필요하다.
  - **P4 로 넘긴 것**: `headState.ts` 의 `invalidRefs`·`strayDocPaths` 산출, `collectEverDeletedDocPaths`(소비자가 테스트뿐), blob 일괄 읽기의 버퍼 상한 분할, `payloadBuilders.ts` 의 옛 불변식 1 주석, 하네스 통계·`DELETED_ID_REUSE`, 리터럴 pathspec 이 디렉터리였던 경로와 맞는 경계(사이드 대체 경로).

**Phase 4: 가시성·env 책임 이동**

- **Goal**: 피드가 draft·삭제·환경을 판정하지 않게 하고 0건 피드를 드랍한다.
- **Scope**: `feedSurvival` 삭제(D33), 문서 0건 피드 드랍(`count` 계산 앞), `feeds` 의 `--env`·`env` 제거(위치 인자 `env` 호출 약 43곳 포함), 정책을 고정하던 기존 단언 갱신(P1 확인: 약 45건 안팎 — `scripts/` 쪽 파일 단위 9개와 부분 개정, 하네스 쪽은 읽은 범위만 약 15 케이스), 억제 목록 고정 테스트(R11 중 ①해석과 무관하게 id 가 빠진다, ③커서 조회 ↔ 전량 워크 일치만 새로 쓴다. ②는 `feeds.flow.test.ts` WA7·WA8 이 이미 고정), 리포트 통계 필드·`DELETED_ID_REUSE` 제거(하네스·스키마·테스트 한 묶음, 사용자 적용).
- **분할 검토 (결정: 나누지 않음, D28)**: 한 phase 안에서 작업 A(판정·통계 제거)와 작업 B(`env` 제거)를 순서대로 RED→GREEN 으로 진행한다. 같은 테스트 파일을 두 축이 공유해 나누면 파일마다 두 번 손대고, phase 번호 변경 비용이 크다.
- **범위 조정 (D29)**: `env` 를 응답에서 빼는 순간 strict 스키마·`readArtifact`·CI 검증·빌드 스크립트가 같은 커밋에서 맞아야 하므로 `feeds.schema.json` 의 `env` 제거, `contract.json` 의 `--env` 삭제, `package.json` 빌드 스크립트와 `ci.yml` 의 feeds 호출은 P4 에서 처리한다. P5 는 README 정합, `minItems`·`schemaValidator.ts` 지원, `docs[].id` 설명만 남는다.
- **Success signal**: 수용 기준 R3·R4·R8·R11·R12·R13 이 테스트로 고정되어 통과한다.
- **결과 (완료)**: 작업 A(판정·통계 제거)와 작업 B(`feeds` 의 env 제거)를 RED→GREEN 으로 순서대로 끝냈다. 피드는 읽은 문서 id 를 draft·삭제·제외 판정 없이 그대로 싣고, 문서 0건 피드는 중요도와 무관하게 `count` 계산 앞에서 드랍한다. `scripts/lib/feedSurvival.ts` 는 단순화가 아니라 삭제했다(D33, 모듈 부재 + 행동 테스트가 R4 를 고정). `FeedWalkStats` 는 `unpublishedFeedCommits`·`warnings` 만 남고, `DELETED_ID_REUSE`·`checkFeedResolution`·리포트의 `prunedFeeds`·`invalidExcludedRefs`·`unresolvedPaths` 는 하네스·리포트 스키마·테스트와 함께 제거했다(D14, D12, D25).
  - **env 제거**: `feeds` CLI·함수·응답·`--out` 파일·`feeds.schema.json`·`contract.json`·빌드 스크립트에 env 가 없다. `--env` 는 `Unknown option` 으로 exit 2 이고 summary 는 `--env`·`env` 를 그대로 가진다(D23). 빌드는 두 환경 이름으로 같은 내용의 `cache/feeds.<env>.json` 을 쓴다. `generatedAt` 은 억제 뒤 응답 항목 `ts` 의 최댓값이고 0건이면 `1970-01-01T00:00:00.000Z` 이며 라이브와 `--out` 이 같은 정의를 쓴다(D26, D31). `ci.yml` 의 prod 산출물 확인은 `sourceCommit` 일치로 같은 세대를 판별하고 env 는 summary 만 본다. 페이지 봉투는 `payloads.buildFeedsPage` 한 곳에서 조립하고, 이력 열기·피드 이력 읽기는 `gitWalk.ts`(`openHistory`·`loadFeedHistory`)로 옮겨 `generator.ts` 가 파싱·파생 툴체인을 정적으로 끌어오지 않는다(D30).
  - **결과 비교**: 이 저장소 이력의 `feeds --count 200` 은 4건(`bd8bf74279b0`·`4eb6ee1c9d6b`·`eca3be1e87bd`·`fdabfe65a127`)으로 변경 전 저장본과 `docs[].id` 가 같고, 드랍된 2건은 `8abda5740fe0`(문서 0건)과 `0192a9222428` 이다. `count=100` 은 Linux 디스크 복제본에서 5회 0.189~0.206초(중앙값 0.197초, P3 0.25초, 목표 0.5초). `/workspace` 에서 직접 재면 약 5초가 나오는데 Windows 마운트의 I/O 지연이라 비교 기준은 복제본 값이다.
  - **기존 단언 개정**: 의미가 바뀐 단언만 새 규칙으로 바꿨다. 대상이 사라져 지운 것은 `feedSurvival` 전용 테스트·`gitWalk.invariant` RR5·`feedLifecycle` BE3·통계 전용 단언 등이고, 지운 통계 단언이 보호하던 "걷힌 참조가 조용히 사라지지 않는다"는 정확한 `docs[].id` 단언과 `dropped-feed` 보고가 이어받는다. summary·feeds 의 `generatedAt` 동치 단언이 빠진 자리는 `sourceCommit` 동치가 맡는다.
  - **감사와 회귀**: GREEN 마다 mini 감사(작업 B 는 12건 중 8건 반영, 2건 이월, 2건 REFACTOR 이관)를 하고 REFACTOR 를 한 번 했다. phase 마지막은 **full** 감사를 골랐다 — 변경이 제품·하네스·스키마·`contract.json`·CI·README 와 공용 조립 함수에 걸치고 104파일(+2515/−2275)이라 영향 범위가 넓어서다(Codex `gpt-6.2-sol` `xhigh`, 10건과 추가 페르소나 3종 10건). 고친 것은 blob 일괄 조회의 바이트 한도 초과 시 반분 재시도, 원본 응답이 메모이즈 러너에 남던 메모리 누적, `--after` 페이지 `generatedAt`·`--out` 의 모듈 로드 단언 보강, 쓰지 않는 `invalidDocs`, 산출물의 절 번호 참조다. 나머지는 변경 전부터 있던 동작이거나 이월 결정이라 D36 에 기록했다. 전체 단위·통합 회귀 141파일 1938건, `test:harness` 59파일 841건, `typecheck`·`lint:strict`·`knip`·`dup:report`·`prettier` 통과.
  - **알려진 한계(수용, D35·D36)**: 문서 삭제·재생성은 훅으로 막지 못한다 — 지운 경로의 새 문서는 `id:` 를 비울 때만 새 id 를 받고, 옛 id 를 다시 쓰면 소비자 매칭이 과거 피드를 새 문서에 붙인다. 하네스가 같은 경로·다른 경로 재사용을 모두 허용한다. 문서는 되도록 지우지 않는 것이 운영 원칙이다.
  - **P5·P6 으로 넘긴 것**: D36 에 모았다. P5 — feeds 스키마의 `docRef.id` UUIDv7 패턴 정합, `readArtifact` 가 옛 feeds 파일(`env` 포함, 같은 `schemaVersion`)을 fresh 로 읽는 점의 README 조건, D35 원칙과 "id 정정은 메인 줄기에서 직접 커밋한다" 규칙. P6 — 소비자 전달 사항(draft 피드의 제목·본문이 prod 산출물에 담김, `generatedAt` 의미, 옛 id 재사용 시 과거 피드가 이어짐).

**Phase 5: README·스키마·계약 정합**

- **Goal**: 문서·스키마·계약 파일이 새 동작과 일치한다.
- **Scope**: README(`--env` 제거, `schemaVersion` 상시 규칙과 gitlink 기준점 조건, id 해석, 생존 규칙, 예제 데이터 규칙, 불변식·검사 출력(P2 분량은 완료, 남은 서술만), 커서 페이징 예시, `DELETED_ID_REUSE` 서술, **문서 삭제 최소화 원칙(D35)과 "id 정정은 메인 줄기에서 직접 커밋한다" 운영 규칙·삭제·재생성의 한계**), `schemaValidator.ts` 의 `minItems` 지원, `feeds.schema.json`(`env` 제거, `docs` `minItems: 1`, `docs[].id` 설명), `scripts/contract.json`, 리포트 스키마 enum(필드·코드 제거와 같은 묶음이 P4 에서 먼저 끝나지 않았다면 여기서 정합), 빌드 스크립트와 CI 의 feeds 호출. P1 확인 사항: `ci.yml` 은 보호 경로가 아니며(일부 훅 미확인) `ci.yml:83` 의 `readArtifact` 가 `env: 'prod'` 를 기대하고 `ci.yml:89` 가 두 산출물의 `generatedAt` 일치를 요구하므로 feeds 쪽을 분기해야 한다. `feedsArtifactPath`(`artifact.ts:69`, 호출자는 테스트 지원 `prebuildArtifacts.ts:41` 뿐)·`cliEnv.ts:3` 주석·`contract.json:8,29,48-49` 도 목록에 넣는다. CI 변경은 push 후에만 검증되므로 `ci.yml` 의 `node --input-type=module` 블록을 로컬에서 그대로 실행해 사전 확인한다.
- **P4 에서 넘어온 것(D36)**: feeds 스키마 `docRef.id` 의 UUIDv7 패턴과 non-UUIDv7 id 의 관계 정리, `readArtifact` 가 `expect.env` 없이 옛 feeds 파일(`env` 포함)을 fresh 로 읽는다는 점을 gitlink 기준점 조건과 함께 README 에 명시. README 의 코드 대조 서술 중 feeds env·`generatedAt`·CI 단계는 P4 에서 이미 맞췄다.
- **Success signal**: README 계약 테스트와 스키마 검증이 통과하고 문서 서술이 동작과 어긋나지 않는다.
- **결과 (완료)**: 검증기 `schemaValidator.ts` 가 `minItems` 를 처리하고 `feeds.schema.json` 의 `docs` 는 `minItems: 1` 이다(문서 id 가 하나도 없는 피드는 싣지 않는다는 D21 을 스키마가 한 번 더 보장). `docRef.id` 의 UUIDv7 패턴은 유지하고 설명에 "읽은 id 그대로라 summary 에 없을 수 있다"와 각 검사가 자신이 검증하는 페이로드의 형식 위반을 거부한다는 점을 적었다(D37). 스키마가 쓰는 키워드를 검증기가 모두 처리하는지 가드 테스트(`schemaKeywords.guard.test.ts`)가 스키마 6개를 구조적으로 걸어 확인하고, 검증기가 `$ref` 노드를 대상으로 교체하므로 `$ref` 옆에 둔 검증 키워드를 거부한다(조용히 무시되기 때문). README 는 계약 번호의 상시 규칙(첫 태그 전에는 올리지 않는다)과 gitlink 기준점 조건, 옛 feeds 파일은 환경별로 다시 빌드한다(`build`·`build-dev`), `docs` 1개 이상·`docs[].id` 의미, 문서는 되도록 지우지 않는다(D35)와 id 정정은 메인 줄기에서 직접 커밋한다는 규칙과 이유(첫 부모 이력만 읽음), `--count` 상한 10000, 커서 예시를 코드와 맞췄다. `contract.json`·리포트 스키마 enum·빌드 스크립트·`ci.yml`·`feedsArtifactPath` 주석은 P4 결과가 맞는지 확인만 했고 `ci.yml` 의 `Verify prod artifact pair` 블록을 사본에서 그대로 실행해 통과를 확인했다.
  - **계획 정정**: 조사에서 스키마 검증이 도는 곳이 plan 과 달랐다. 생성 시점(`stdout`·`--out`)에는 출력 스키마 검증이 없고(억제 목록 입력만 검증), 문서 집행 테스트(자르기 전 전체 피드)와 CI 의 prod 산출물 쌍 확인(최근 200건)이 strict 로 검증한다. README·스키마 설명을 그대로 적었고 D36 ① 의 "빌드가 크게 실패한다"는 이에 맞춰 정정했다(D37).
  - **테스트 개정**: feeds 스키마 검증을 거치는 샘플의 `docs: []` 는 `readme.contract.source-scan.test.ts` 한 곳뿐이라 UUIDv7 id 1건으로 바꿨다(나머지 `docs: []` 는 summary 이거나 스키마를 거치지 않는다). 계약 버전 상시 규칙을 고정하던 임시 잠금 테스트는 REFACTOR 에서 제거했다(코드와 대조할 값이 없는 운영 규칙이고 서술은 감사가 사실 검증).
  - **감사와 회귀**: GREEN mini 감사 7건(README·스키마 설명 정확성)과 phase 마지막 mini 감사 7건(Medium 2: `$ref` 병치 가드 틈·`build` 가 prod 만 갱신하는 점, Low 5)을 모두 고쳤다. phase 마지막은 **mini** 를 골랐다 — 코드 변경이 검증기 한 함수와 스키마 한 곳이고 공용 구조·설정 변경이 없어서다(Codex `gpt-6.2-sol` `xhigh`). 전체 단위·통합 회귀 142파일 2010건, `test:harness` 59파일 841건, `typecheck`·`knip`·`dup:report`·`prettier` 통과.
  - **범위 밖 정리(별도 커밋)**: P4 에서 걷은 통계 키(`prunedDocRefs`·`prunedFeeds`·`unresolvedPaths`·`invalidExcludedRefs`)가 테스트 픽스처 두 곳에 남아 있어 걷었다(`4b9adb5`).
  - **P6 으로 넘긴 것**: 소비자 전달에 "출력 스키마는 생성 시점에 검증하지 않는다(문서 집행·CI 가 검증)"는 점을 포함한다(D37). README 의 커서 1페이지 예시는 예제 vault 기준 값이라 이 저장소 이력에서는 재현되지 않는다(주석으로 밝힘, 어떤 테스트도 고정하지 않음).

**Phase 6: 검증·성능 측정·소비자 전달**

- **Goal**: 최종 검증과 전·후 성능 기록, 소비자 전달 사항 정리.
- **Scope**: 관련 테스트 사본 실행, `count=100` 변경 전·후 3회 이상 측정표, sas-webfront 에 전할 변경 사항(`--env` 제거, `env` 키 제거, `docs.id` 의미 변화, 0건 피드 드랍, 산출물에 draft 피드 포함, "summary(prod)에 있는 문서가 0개인 카드는 숨기고 있으면 그 문서만 연결" 규칙) 문서화.
- **P5 에서 넘어온 것(D37)**: 소비자 전달 문서에 출력 페이로드는 생성 시점에 스키마 검증이 없고 문서 집행 테스트(전체 피드)와 CI 의 prod 산출물 쌍 확인(최근 200건)이 strict 로 검증한다는 점, 같은 `schemaVersion` 의 옛 feeds 파일(`env` 포함)은 `readArtifact` 가 번호만 보고 읽으므로 환경별로 다시 빌드해야 한다는 점을 넣는다.
- **P4 에서 넘어온 것(D36)**: 소비자 전달 문서에 feeds `generatedAt` 이 응답 항목 `ts` 최댓값(항목이 없으면 epoch)이라는 점, 옛 id 를 다시 쓴 문서가 과거 피드를 이어받는다는 점(D35)을 넣는다. 변경 전부터 있던 생성기의 `HEAD` 다중 조회·도달 불가 커서·커밋 0개 저장소 동작은 고치지 않고 알려진 한계로 적는다.
- **Success signal**: 수용 기준 R1~R16 이 충족되고 미검증 범위(Windows 호스트 동작)가 보고에 명시된다.
- **결과 (완료)**: 코드는 바꾸지 않고 검증·측정·문서만 했다. 수용 기준 R1~R16 을 최종 상태의 테스트·산출물과 하나씩 대조했고, 약했던 두 기준(R11·R16)은 테스트를 보강했다. 정적 검사·전체 회귀·두 환경 빌드·CI 블록이 통과하고 `count=100` 은 목표 0.5초 이하를 만족한다. 소비자 전달 사항은 완료 후에도 남는 `README.md` 와 `docs/memory` 에 기록했다(D38). 커밋: plan `2852b8e`, 테스트 `ccdf8a0`, 문서 `733ab18`, 감사 수정 `5cd7fc4`.
  - **R1~R16 고정 수단 (최종 상태)**:

    | R   | 고정 수단                                                                                                                                                                             |
    | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | R1  | `feedDocIdResolution.contract` 의 시나리오 `it.each` 와 `feedDocIdOracle.invariant`(§4 사례 1~11). 이 저장소 이력의 4건은 `feedVisibility` LK2·`feedDraftLeakage` FDL2 와 저장본 대조 |
    | R2  | `feedDocIdResolution.contract` — 무관 문서 8개·32개에서 `log --follow` 0회, 전체 호출 상한                                                                                            |
    | R3  | `feeds.flow` JS2, `feedVerdictFree.invariant` — 읽은 draft·삭제 id 는 싣고 0건 피드는 드랍                                                                                            |
    | R4  | `feedSurvival.ts` 부재 + R3 행동 테스트                                                                                                                                               |
    | R5  | 커서·전량 경로가 `resolveFeedItems` 를 공유, 세 경로 동일 결과 단언과 `feeds.contract` FC3 (아티팩트 deep-equal)                                                                      |
    | R6  | `readmePayloadShape`·`readme.contract`·`publicContract`·`feeds.options`                                                                                                               |
    | R7  | `wikiDocuments.guard` 의 dev·prod 실제 문서 집행                                                                                                                                      |
    | R8  | `feedsEnvFree.contract`(exit 2, 응답·`--out`·두 환경 파일의 `env` 부재와 스키마 통과), `feeds.options`, 이 저장소 이력 `feeds --count 200` 4건                                        |
    | R9  | 아래 성능표                                                                                                                                                                           |
    | R10 | 이 폴더의 `contract.md`·`decisions.md` 와 「보조 문서」 절                                                                                                                            |
    | R11 | `feeds.flow` IW6·WA7, `feeds.suppression`, `feedVerdictFree.invariant` — **P6 에서 문서 0건 피드 id 가 억제 목록에 든 경우를 더했다**(라이브·CLI·`--out`·전량 일치, 커서 이어짐)      |
    | R12 | `feedVerdictFree.invariant`·`feedLifecycle.invariant` IM4 — 네 중요도 드랍, 삭제 id 유지, 페이지 채움·커서                                                                            |
    | R13 | `documentState.contract`·`documentGuidance.contract`·`documentStateIdReuse.identity` — 코드·스키마·README 에서 `DELETED_ID_REUSE` 부재, `DUPLICATE_ID`·`ID_TAMPERED` 유지             |
    | R14 | `feedDocIdResolution.contract` S5(개인 설정 5종)·S3~S4·반복 삭제, `feedDocIdSideBranch.invariant`                                                                                     |
    | R15 | `schema.test`·`schemaValidator.test`·`schemaKeywords.guard`                                                                                                                           |
    | R16 | `droppedFeeds`·`documentEnforcement`·가드 출력 + **P6 신규 `droppedFeeds.integration`**(콘솔 요약·상세 줄, CLI stdout·`--out`·리포트 JSON 의 진단 부재를 스키마로 검증)               |

  - **최종 검증**: 정적 검사 6종(`typecheck`·`lint:strict`·`knip`·`dup:report`·`format:check`·`secretlint`) 통과. `test:strict` 제품 124파일 1575건·집행 19파일 477건, 커버리지 문장 87.13·분기 72.35·함수 85.38·줄 87.36(하한 87·70·85·87). `test:harness` 60파일 842건. `pnpm run test` 143파일 2052건. `build`·`build-dev` 가 `env` 없는 같은 내용의 feeds 파일을 만들고 `ci.yml` 의 `Verify prod artifact pair` 블록을 그대로 실행해 통과했다. 이 저장소 이력의 `feeds --count 200` 은 4건이며 `docs[].id` 가 P1 저장본과 같고 저장본에만 있던 2건은 의도대로 드랍됐다.
  - **성능 (R9)**: Linux 디스크 복제본, 같은 명령 `node scripts/feeds.ts --vault <사본> --count 100`, 5회씩.

    | 구분                      | 이력                | 중앙값  | 최솟값  | Git 호출 | `--follow` |
    | ------------------------- | ------------------- | ------- | ------- | -------- | ---------- |
    | 변경 전 (P1 `timing.md`)  | P1 이력 (`f7387b9`) | 2.299초 | 2.185초 | 89회     | 67회       |
    | 변경 후, 코드만 바꾼 비교 | 같은 P1 이력        | 0.169초 | 0.167초 | 10회     | 0회        |
    | 변경 후, 현재 이력        | 현재 HEAD 의 이력   | 0.198초 | 0.178초 | 10회     | 0회        |

    비교의 한계: 현재 이력이 P1 시점보다 커서 변경 전 수치와 같은 규모가 아니므로 P1 이력으로 한 번 더 쟀다. 변경 전 수치는 P1 5회 기록 하나만 쓰며, Phase 3 결과의 2.10초·82회와 Success Metrics 의 1.75초(구현 전 추정)는 측정 조건이 달라 섞지 않았다. `/workspace` 에서 직접 재면 Windows 마운트 I/O 때문에 약 30배 느려 비교 기준이 아니다.

  - **소비자 전달 위치 (D38)**: `README.md` 「누가 이걸 소비하나」에 카드 숨김·연결 규칙(summary(prod) 와 대조해 매칭 0개면 숨기고 1개 이상이면 매칭된 문서만 연결)을, 「문서 id」에 옛 id 재사용이 다른 경로와 숨겨졌던 카드의 재노출까지 이어진다는 서술을 더했다. 나머지 전달 사항(`--env`·`env` 제거, `docs` 1개 이상, `generatedAt`, 옛 feeds 파일 재빌드, 출력 스키마 검증 위치)은 README 의 기존 절에 이미 있다. `docs/memory` 에는 상류가 포인터를 올릴 때 할 일, 알려진 한계 11건, 구현 정리 후보, 결정 증류를 편입했다(결정 문서 1건·후속 항목 3건 신규, 3건 갱신 — 신규 중 하나는 감사 뒤 나온 테스트 정리 후보로, 커서 배치 배수와 자식 Vitest 시간 제한에 묶인 테스트를 다룬다).
  - **감사와 회귀**: 이 phase 의 변경은 테스트 7파일과 문서뿐이라 phase 마지막 감사는 **mini** 로 했다(Codex `gpt-6.2-sol` `xhigh`, 테스트 파일을 감사 대상에 명시). High 0건, Medium 1건, Low 7건 — 드랍 피드 통합 테스트의 단언 보강(스키마 검증·집계·요약 줄)과 시간 예산·실패 원인 보존, `git.errors`·`gitWalkClone.errors` 의 조회 대상·로캘, `feedVerdictFree.invariant` 의 시딩 중복과 배치 크기 결속 단언, 결정 문서의 사이드 브랜치 서술을 고쳤다. 기존 주석에 남은 결정 번호 1건은 이번 변경이 아니고 후속 항목에 이미 기록돼 있어 두었다. 고친 뒤 `knip`·`test:strict`·`test:harness` 를 다시 돌려 같은 건수로 통과했다.
  - **계획 정정**: 최종 검증에서 `test:strict` 가 제품 커버리지 하한 미달로 실패했다(문장 85.65·줄 85.91·함수 84.38). 분기점 커밋은 통과하므로 이 브랜치가 만든 하락이며, P3 에서 장부 경로를 걷으며 그 경로가 간접으로 실행해 주던 코드가 덜 실행된 것이 원인이다. 이전 phase 는 `pnpm run test` 만 돌려 놓쳤다. 하한을 낮추지 않고 특성화 테스트를 보강해 Task 4 의 범위를 넓혔다(D38). 하한과의 여유가 얇은 것은 자식 프로세스 커버리지 집계가 수치를 낮추는 측정 왜곡 때문으로 보이며, 이는 `docs/memory` 후속 항목으로 남겼다.
  - **미검증**: 실제 Windows 호스트 동작(모든 실행은 컨테이너·Linux 사본). sas-webfront 의 카드 노출·summary 대조 동작(저장소 밖이며, 소비자가 규칙을 적용하지 않으면 draft 피드의 제목·본문이 노출된다는 열린 위험). 실데이터 vault 의 규모와 레거시 피드 비중(속도 결론의 전제). id 부여 이전 + 이동 유형 피드의 실데이터 건수. 커버리지 측정 왜곡의 원인(추론). 뮤테이션 테스트(PR 직전 수동 정책이라 실행하지 않았다).
  - **후속**: 모든 phase 가 complete 이므로 `sas-prp-pr`(최종 full 감사·E2E 포함 전체 회귀·결함 수정·PR)로 이어진다. 뮤테이션은 그때 실행을 제안한다.

### Parallelism Notes

모든 phase 가 앞 phase 의 결과에 의존해 순차로 진행한다. P2(하네스 완화)는 사용자 적용 시점이 가장 불확실하므로 P3 보다 먼저 둔다(D17). P5 의 문서 작업은 P4 와 겹칠 수 있으나 동작이 확정된 뒤 쓰는 편이 안전해 순차로 둔다.

---

## Decisions Log

결정별 이유·근거·버린 대안은 `decisions.md` 가 정본이다. 아래는 확정된 결정의 요약이다.

| Decision                 | Choice                                               | Alternatives                                       | Rationale                                                         |
| ------------------------ | ---------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------- |
| D01 `--count` 의미       | 바꾸지 않는다 (이슈 #9 종료)                         | `--doc` 이 건수를 채우도록 변경                    | 설계상 제약                                                       |
| D02 판정 책임            | draft·삭제 판정은 summary, 피드는 id 만 싣는다       | 현행(피드가 판정)                                  | 판정을 한 곳으로                                                  |
| D03 draft 카드 숨김      | 소비자가 summary 와 대조해 숨긴다                    | CLI 가 숨김, 둘 다                                 | `--env` 제거(D23)로 CLI 는 환경을 모른다                          |
| D04·D22 id 해석          | 경로의 마지막 존재 커밋에서 id 읽기 (옵션 고정)      | 장부 병렬화, 이력 일괄 조회, 피드 시점 읽기 병행   | 장부 80% 제거, 규칙 단순화                                        |
| D06 `--follow`·`show -M` | 피드 해석에서 쓰지 않는다                            | 유지                                               | 이동+id 없음 케이스가 드물다                                      |
| D07 id 없던 시절+이동    | "연결 없음"                                          | `--follow` 로 추적                                 | 예제(테스트) 한정                                                 |
| D08 같은 경로 재생성     | 경로의 상태를 따른다 (구체 규칙은 D24)               | 새 문서로 취급                                     | 사용자 결정                                                       |
| D24 경로 재사용          | 피드(자신 포함) 이후 첫 삭제 직전을 기준으로 id 읽기 | 최신 문서에 연결(ㄱ), 금지 검사, 피드 시점 id 우선 | 옛 피드는 옛 문서에, 새 피드는 새 문서에. 문제 시 ㄱ 로 복귀      |
| D13 스키마               | `schemaVersion` 1 유지, `docs` `minItems: 1`         | 2 로 상향                                          | 배포된 적 없음(태그 0개)                                          |
| D14 재사용 금지 검사     | 이번 작업에서 제거                                   | 후속 분리                                          | 막을 대상이 사라졌다. `DUPLICATE_ID` 등은 유지                    |
| D19 브랜치               | 현재 HEAD 에서 `feat/feed-doc-id-resolution`         | -                                                  | 사용자 지시                                                       |
| D21 0건 피드             | 유효하지 않은 피드로 드랍 (모든 중요도)              | 기사 전용 피드 생존                                | 연결을 잃은 피드의 노출 방지. README 규칙을 깬다                  |
| D23 `--env`              | `feeds` 에서 `--env`·`env` 제거                      | 유지                                               | 판정이 summary 로 옮겨가 용도가 사라졌다                          |
| D25 하네스 변경 순서     | P2 는 추가·허용 확대만, 제거는 P4 에 한 묶음         | P2 에서 필드·`DELETED_ID_REUSE` 도 제거            | 필드·코드를 테스트·스키마가 함께 고정해 먼저 지우면 충돌한다      |
| D26 `generatedAt`        | 응답 item `ts` 최댓값 (구현은 P4)                    | 별도 파싱 구조 유지                                | 세대 판별은 `sourceCommit` 이 맡아 일치 검사가 중복 신호다        |
| D27 P3 범위 경계         | 가시성(draft·invalid) 판정은 P4 까지 유지            | P3 에서 함께 제거                                  | P4 의 단언 개정과 섞이지 않게 한다. 성공 신호가 가시성과 독립이다 |
| D38 소비자 전달 위치     | README(빠진 규칙만)와 `docs/memory`, PRD 는 요약만   | 새 `docs/` 전달 문서, PRD 결과 블록만              | 완료 후 아카이브되는 PRD 에 두지 않고 이중 기록을 피한다          |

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
- **P1 확인(`P1.baseline-freeze/findings.md`)**: 병합 이력·반복 삭제·재생성은 임시 저장소에서 의도대로 읽혔다(S1~S8). 피드 커밋 자신이 삭제 커밋인 경우를 위해 범위를 `F^..HEAD` 로 넓히고 `--root` 를 더한다.
- **미확인**: 실데이터 규모, Windows 호스트 동작, 하네스 전체 검색 결과.

## 보조 문서

- [`contract.md`](./contract.md) — 목적·의도·최종 결과물(텍스트 다이어그램·표). 이유·근거는 `decisions.md` 에 두고 여기에는 결정 번호만 단다.
- [`decisions.md`](./decisions.md) — 결정별 이유·근거(실측·코드·추론·발언 구분)·버린 대안·상태, 열린 위험과 미검증 항목.
- [`research.md`](./research.md) — 기술 타당성 리서치(git 동작 검증, 대안 탐색, 거버넌스 검토).

---

_Generated: 2026-12-04_
_Status: DRAFT - needs validation_
