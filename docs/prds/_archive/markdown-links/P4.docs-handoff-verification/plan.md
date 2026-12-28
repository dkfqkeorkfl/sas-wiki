# Plan: P4 문서·소비자 인계·최종 검증

## Summary

사람이 읽는 문서(README, 작성 가이드 2종, `docs/memory`)를 Phase 1~3 의 실제 동작에 맞추고, 소비자(sas-webfront)에 전할 변경을 남기고, 수용 기준 16개를 증거와 대조한다. 제품·하네스 코드의 동작은 바꾸지 않는다.

## User Story

As a 위키 작성자이자 소비자 저장소 담당자,
I want 문서가 지금 집행되는 링크·제목 규칙과 같고 소비자에게 필요한 변경이 한곳에 남아 있기를,
So that 위키링크를 다시 쓰다 실패하거나 소비자 전환에서 빠뜨리는 일이 없다.

## Problem → Solution

README 와 작성 가이드는 `[[ ]]` 작성법과 「없는 대상은 경고」를 설명하고, 소비자 절은 모듈 import 가 없다고 적는다 → 표준 링크·제목 규칙과 실패 정책, 공개 모듈과 전달 사항을 적는다.

## Metadata

- **Complexity**: Small (문서 3개 + `docs/memory` + 대조표 1개)
- **Source PRD**: `docs/prds/markdown-links/prd.md`
- **PRD Phase**: 4 — 문서·소비자 인계·최종 검증
- **Estimated Files**: 5~7

## UX Design

N/A — 문서 변경.

## Mandatory Reading

| Priority | File                                                                            | Lines                                     | Why                                                                   |
| -------- | ------------------------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------- |
| P0       | `docs/prds/markdown-links/contract.md`                                          | §1~§4 · §6 · §7 · §9                      | 서술할 규칙, 소비자 전달 8항목, 수용 기준                             |
| P0       | `docs/prds/markdown-links/prd.md`                                               | Phase 4 상세·Open Questions·Decisions Log | 인계 항목과 결정 이유                                                 |
| P0       | `harness/wiki-documents/documentLinks.ts`·`documentMarkdown.ts`                 | 전체                                      | 서술이 따라야 할 실제 판정                                            |
| P0       | `harness/wiki-documents/documentIntegrity.ts`                                   | 69-127                                    | 실패 순서와 리포트 시점                                               |
| P1       | `harness/wiki-documents/__tests__/documentGuidance.contract.test.ts`            | 전체                                      | README 의 `contract:warning-labels`·`contract:reason-codes` 블록 결속 |
| P1       | `scripts/__tests__/readme*.source-scan.test.ts`                                 | 전체                                      | README 절간 앵커·응답 모양 결속                                       |
| P1       | `docs/memory/INDEX.md`, `docs/memory/follow-ups/upstream-consumer-migration.md` | 전체                                      | 소비자 전달 사항을 둘 기존 자리                                       |

## External Documentation

| Topic | Source | Key Takeaway             |
| ----- | ------ | ------------------------ |
| —     | —      | 새 외부 사실이 필요 없다 |

## Patterns to Mirror

### README_DOC_CHECK_SECTION

// SOURCE: README.md 「문서 검사」
계약 블록은 HTML 주석 표지(`<!-- contract:warning-labels -->`) 안의 코드 블록이다. 표지와 블록 안의 라벨은 가드 출력과 대조되므로 바꾸지 않는다.

### GUIDE_RULE_STYLE

// SOURCE: docs/위키-작성-가이드.md 「4. 컨벤션 — 형식」
`README.md` 의 기술 컨벤션을 따른다고 밝히고 핵심만 한 줄씩 요약한다. 가이드는 README 의 규칙표를 복제하지 않는다.

## Files to Change

| File                                                                  | Action        | Justification                                              |
| --------------------------------------------------------------------- | ------------- | ---------------------------------------------------------- |
| `README.md`                                                           | UPDATE        | 링크·제목 작성법, 실패 정책, 남은 위키링크 서술, 소비자 절 |
| `docs/위키-작성-가이드.md`                                            | UPDATE        | 위키링크 작성 지시 4곳                                     |
| `docs/위키-회사작성-가이드.md`                                        | UPDATE        | `[[…]]`·위키링크 지시 4곳                                  |
| `docs/memory/**`                                                      | UPDATE/CREATE | 결정 이유와 소비자 전달 사항(담당 에이전트가 판단)         |
| `docs/prds/markdown-links/P4.docs-handoff-verification/acceptance.md` | CREATE        | 수용 기준 대조표                                           |

## NOT Building

- 제품·하네스 코드와 위키 본문의 변경.
- sas-webfront 수정, 이슈 #14 댓글, push·PR.
- PRD Open Questions 의 후속 3건(검사기 맹점·excerpt 잔여 형태·파생 실패 시 진단 유실) 구현. 기록 위치는 사용자가 정한다. (phase 완료 뒤 사용자 지시로 별도 `fix(audit)` 커밋에서 구현했다. PRD Open Questions 참고)
- 문서 문구를 고정하는 새 테스트(잠금 테스트).

## Step-by-Step Tasks

### Task 1: README 를 현재 동작에 맞춘다

- **ACTION**: 아래 자리를 고친다. 줄 번호는 작성 시점 기준이므로 문구로 찾는다.
- **IMPLEMENT**:
  1. 「위키링크」 절(약 636~646)을 「문서 간 링크와 제목」 절로 바꾼다. 담을 내용:
     - 작성은 인라인 링크 `[글](목적지)` 하나다. 목적지는 현재 문서 기준 상대경로 + `.md`(+`#id`), 같은 문서는 `#id`.
     - 공백은 `%20`, 파일명의 `%`·`#`·`?` 는 퍼센트 인코딩, 한글은 그대로 쓴다. 표 셀 안 링크 글자의 `|` 는 `\|`.
     - 외부 링크는 호스트가 있는 `http`·`https` 뿐이다. `[[ ]]`·이미지·HTML 링크·수동 id·다른 스킴·`//host` 는 위반이다. 내부 쿼리와 빈 fragment 도 위반이다.
     - `aliases` 는 링크 대상이 아니다. 파일명만으로는 찾지 않는다. 문서를 옮기면 오가는 상대 링크를 함께 고친다.
     - 제목 id 는 `github-slugger` 2.0.0 의 `slug()` 로 제목 평문에서 만든다(공개 모듈 `scripts/lib/headingIds.ts`). 예: `## 메모리 로드맵` → `#메모리-로드맵`, `## 교차 투자·중복 관계` → `#교차-투자중복-관계`. fragment 는 대소문자까지 같아야 한다.
     - 본문 h1(ATX·Setext), 빈 id, 한 문서 안 중복 id 는 금지다.
     - `disable` 문서는 앵커 없는 링크만 허용한다. prod 에서 draft 로 숨는 문서로의 링크는 실패한다.
     - 진단 8종과 조건을 표로 적는다(contract §4). 모두 실패이며 `파일:줄 → 목적지 (사유)` 로 보고한다.
     - 피드의 `docs[]` 는 문서만 가리키고 위치는 가리키지 않는다는 기존 안내를 유지한다. 폐기한 피드 필드 이름(`anchor`)을 피드 설명에 되살리지 않는다.
  2. 「문서 검사」 절: 실패 순서를 「커밋 컨벤션 → 문서 제외(허용치 0) → 본문 제목·링크 → 억제 목록 → 산출물 스키마(strict) → 불변식」으로 고치고, 「없는 문서·앵커는 기본 경고, 동명 문서 충돌은 실패」를 지운다. 정책 실패 전에 남는 진단은 제외 진단과 본문·링크 진단이다(`diagnostics`).
  3. 「게이트는 어디서 도는가」의 `deadlink`, 「dev / prod」의 데드링크 검사, 예제 브랜치 안내의 위키링크·데드링크, 「summary 반환값」의 disable 설명, 「feeds 반환값」의 `[위키링크](#위키링크)` 링크, 「불변식 5종」 머리 설명의 위키링크 앵커 문장을 새 용어와 새 절 앵커로 바꾼다.
  4. 「누가 이걸 소비하나」와 「저장소 구조」 아래 「프로세스 경계(CLI)뿐」 설명: 예외로 공개 모듈 `headingIds.ts`(`scripts/contract.json` 의 `modules.headingIds`)가 있음을 적는다. 「sas-webfront 의 현재 개발 서버는 CLI 만 부른다」는 사실과 구분한다.
     모듈 import 에도 서브모듈 루트의 `pnpm install` 이 필요하고 상류의 호이스팅에 기대지 않는다. 「빠른 시작」·「저장소 구조」의 `contract.json` 설명에도 모듈 표면을 적는다.
  5. 소비자 절에 contract §7 의 1~8 을 현재 사실로 옮겨 적는다. 옛 제목 fragment 를 쓰는 저장소 밖 딥링크가 끊길 수 있다는 항목과 `excerpt` 값 변화도 더한다.
     함께 적을 것: 비활성 문서의 fragment 는 집행 실패이고 소비자가 비활성 본문을 렌더하는 경로는 미확인이다. fragment 는 한 번 디코딩해 제목 id 로 점프하며, 본문과 목차는 같은 id 를 쓰고 문서를 순회할 때마다 새 `createSlugger()` 를 만든다. 제목 id 의 입력은 제목 평문(인라인 코드·링크 글자·해석한 엔티티·이미지 alt 포함)이므로 소비자의 렌더 제목과 fixture 로 대조한다. 전환 전 `6504d9c` 대비 `updated` 66건(prod 61건)과 `excerpt` 37건(dev·prod 각각)이 바뀌었다.
- **MIRROR**: README_DOC_CHECK_SECTION.
- **IMPORTS**: 없음.
- **GOTCHA**: `contract:*` 블록의 라벨·코드를 바꾸지 않는다. README 절간 앵커는 `readme.invariant` 가 공개 `slug` 로 검사한다. `docs/memory` 인용 검사(`citations`)가 읽는 파일·제목을 지우지 않는다.
- **VALIDATE**: `rg -n '\[\[|위키링크|데드링크|deadlink|동명 문서' README.md` 에 남는 것은 「`[[ ]]` 는 위반」 같은 금지 서술뿐이다. `--project scripts readme` 와 `--project harness-self documentGuidance` 통과.

### Task 2: 작성 가이드 2종

- **ACTION**: 위키링크 작성 지시를 표준 링크 지시로 바꾼다.
- **IMPLEMENT**:
  - `docs/위키-작성-가이드.md`: 「4. 컨벤션」의 「`[[대상]]` 위키링크만 유효」, 「5. 구조 원칙」의 통폐합 문장, TREND·REPORT 의 표시 이름 예시(출발 문서의 위치 기준 상대 경로임을 밝힌다), 「다른 문서와의 관계」.
  - `docs/위키-회사작성-가이드.md`: 경쟁사 절의 `[[competition/...]]`, 「관련 문서」, 종합 문서의 `[[...]]` 2곳.
- **MIRROR**: GUIDE_RULE_STYLE.
- **GOTCHA**: 상대 경로 예시는 어느 문서에서 쓰는지에 따라 달라진다. 예시마다 출발 문서를 적는다.
- **VALIDATE**: `rg -n '\[\[|위키링크' docs/위키-작성-가이드.md docs/위키-회사작성-가이드.md` 가 0건. 예시 목적지를 실제 `wiki/` 경로 규칙으로 풀어 확인한다.

### Task 3: `docs/memory` 에 결정과 전달 사항을 남긴다

- **ACTION**: `sas-codex-chat --sub-agent sas-memory-manager --sandbox :workspace` 에 후보를 넘긴다. 편입·분류는 담당자가 판단한다.
- **IMPLEMENT**: 후보
  - 소비자 전환에서 확인할 항목: 링크 형태, 제목 id 규칙과 공개 모듈, 접미사 `-1` 대 복사본 `-2`, `updated`·`generatedAt` 일괄 변화, `contract.json` 의 `modules` 키, 비활성 문서 앵커·내부 쿼리·참조 링크의 렌더 확인, 배포 동시성, 옛 fragment 딥링크.
    여기에 summary·feeds·wiki 응답 스키마는 바뀌지 않는다는 사실, 집행이 빈 fragment(문서 상단 이동 용도 확인 필요)·내부 쿼리·이미지·HTML 링크를 허용하지 않는다는 것, 소비자 렌더·id 점프·호스트 동작은 미검증이라는 것, `feed:` 커밋 본문에 들어간 링크 문법은 되돌릴 수 없다는 것을 더한다.
  - 코드·README 에 이유가 남지 않는 결정: `github-slugger` 규칙 선택(기존 규칙 유지안 기각), 상대경로+`.md`, 파서는 집행 전용 devDependency 이고 `github-slugger` 는 `dependencies`(선언 위치가 아니라 import 금지 zone·로드 관측이 서빙 비용을 막는다), 블록 id 폐지, `wiki/` 한정 위키링크 폐지(`docs/memory` 의 `[[노트]]` 는 유지).
  - 기존 항목 정정: `follow-ups/deferred-harness-adoptions.md` 의 옛 앵커 값(`교차-투자·중복-관계`)과 `follow-ups/feed-generation-maintenance.md` 의 「데드링크」 실패 단계 서술.
- **GOTCHA**: README 와 같은 내용을 복제하지 않는다. PRD·plan 경로를 근거로 인용하지 않는다(완료 후 보관된다).
- **VALIDATE**: `--project harness-enforce citations` 통과. `INDEX.md` 에 새 항목이 실린다.

### Task 4: 수용 기준 대조표

- **ACTION**: `acceptance.md` 에 AC1~AC16 을 한 행씩 적는다.
- **IMPLEMENT**: 열은 `AC | 판정(충족/부분/미검증) | 증거(테스트 파일·명령 결과·산출물) | 비고`. 증거는 파일이 실재하는지 확인하고, 일회성 결과(변환 dry-run·diff 대조)는 해당 커밋 해시를 적는다.
- **GOTCHA**: 확인하지 못한 것을 충족으로 적지 않는다. 호스트(Windows) 동작과 소비자 렌더링은 미검증이다.
- **VALIDATE**: 16행이 모두 있고 인용한 파일 경로가 실재한다.

### Task 5: 최종 검증

- **ACTION**: 최종 상태에서 정적 게이트와 전체 테스트를 돌린다.
- **IMPLEMENT**: Validation Commands 전부. 결과를 `acceptance.md` 의 AC14·AC16 에 적고, 조회 로드 관측(`scripts/__tests__/servingCostProfile.invariant.test.ts`) 결과는 AC2 에 적는다. P4 의 커밋마다 pre-push 와 같은 게이트를 확인하고, P1~P3 커밋의 증거를 AC14 에 적는다(증거가 없으면 미검증).
- **GOTCHA**: 사본 실행기를 동시에 두 개 돌리지 않는다.
- **VALIDATE**: 전부 종료 코드 0.

### Task 6: 후속 3건의 기록 위치를 정한다

- **ACTION**: PRD Open Questions 의 후속 3건을 설명하고 기록 위치를 사용자에게 묻는다.
- **IMPLEMENT**: 정해진 곳(PRD·plan 밖)에 기록한다. `docs/memory` 를 고르면 담당 에이전트에게 맡긴다.
- **GOTCHA**: 사용자 답 없이 위치를 정하지 않는다.
- **VALIDATE**: 기록한 위치를 보고한다. 답을 받지 못하면 미결로 완료 보고에 남긴다.

## Testing Strategy

코드 동작이 바뀌지 않으므로 새 테스트와 RED 단계가 없다. 문서와 코드의 결속은 기존 계약 테스트(README 라벨·사유 코드·절간 앵커·응답 모양, `docs/memory` 인용)가 확인한다. `sas-prp-task` 의 RED→GREEN 자리는 문서 작성과 `docs` 커밋으로 대신하고, mini 감사와 전체 단위·통합 회귀는 그대로 수행한다.

### Edge Cases Checklist

- [ ] README 절 이름을 바꾼 뒤 옛 절 앵커를 가리키는 링크가 남지 않는다
- [ ] 예시 링크가 실제 경로 규칙으로 풀린다

## Validation Commands

### Static Analysis

```bash
pnpm run typecheck && pnpm run lint:strict && pnpm run format:check && pnpm run knip && pnpm run dup:report && pnpm run secretlint
```

EXPECT: 모두 종료 코드 0

### Full Test Suite

```bash
pnpm run test:strict
pnpm run test:harness:strict
```

EXPECT: 실패 0

### Manual Validation

- [ ] host-only 미검증으로 보고: Windows 호스트 동작, 소비자의 실제 렌더·id 점프

## Acceptance Criteria

- [ ] AC13 의 README 부분, AC14, AC15, AC16 충족
- [ ] AC1~AC16 대조표 작성

## Completion Checklist

- [ ] 문서 서술이 실제 코드와 일치
- [ ] 범위 밖 변경 없음

## Risks

| Risk                                 | Likelihood | Impact | Mitigation                                   |
| ------------------------------------ | ---------- | ------ | -------------------------------------------- |
| README 수정이 계약 테스트를 깨뜨린다 | M          | L      | 관련 테스트를 Task 1 에서 바로 실행          |
| 문서 서술이 검사기 동작과 어긋난다   | M          | M      | mini 감사에 「문서 서술 ↔ 코드」 대조를 명시 |

## Notes

SAS Research: 생략 — 문서 갱신·인계·검증 phase 로 신규 외부 의존과 버전 호환성 판단이 없고 기존 문서 구조만 쓴다.
