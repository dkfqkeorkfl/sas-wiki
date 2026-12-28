# 위키 내부 링크 표준 마크다운 전환 (markdown-links)

## Problem Statement

위키 문서끼리는 Obsidian 계열의 위키링크 `[[대상#앵커|표시]]`로 잇는다. 이 문법은 표준 마크다운이 아니어서 GitHub·에디터·표준 린터가 이해하지 못하고, 이 저장소가 위키링크용 해석기(파일명 기반 대상 찾기, 동명 문서 충돌 규칙, 블록 id)와 `| ] [ # ^` 같은 구분자 보호 장치를 계속 소유해야 한다. 동시에 제목 앵커 id 규칙(`slugifyHeading`)이 소비자 sas-webfront 에 복사본으로 흩어져 있어, 한쪽만 바뀌면 앵커가 조용히 어긋나고 알려 주는 장치가 없다(이슈 #14).

## Evidence

- `wiki/` 67개 문서에 위키링크 289건(66문서)이 있다. 경로형 `[[폴더/문서]]` 276건, 파일명만 쓴 것 11건, 같은 문서 안 2건이고, 앵커가 있는 것 9건, 표시 글자(`|`)가 있는 것 8건이다. 마크다운 형식 링크는 정규식 기준 984건이며 전부 외부 `http(s)`다(AST 기준 링크 노드 998개, 차이 14개는 맨 URL 자동 링크, 전부 `https`).
- 제목(h2~h6) 845개 중 372개(44%)가 현재 슬러그 규칙에서 지워지는 기호를 포함한다(`—` 225, `·` 210, 괄호 각 55, `&` 37). 본문 h1, 같은 문서 안 슬러그 중복, 빈 슬러그는 0건이고 블록 id(`^id`) 사용도 0건이다.
- 제목 규칙은 이 저장소 안에서도 둘로 갈려 있다. 위키 본문은 `slugifyHeading`, README 앵커 검사는 `scripts/test-utils/githubSlug.ts`(GitHub 근사)를 쓰고, `readme.invariant.source-scan.test.ts`는 「두 규칙은 달라야 한다」를 단언한다.
- 소비자 sas-webfront 는 `src/pages/news/wiki/markdown/slug.ts` 에 `slugifyHeading`·`withDedupSuffix` 복사본을 두고 있고, 상류가 순수 모듈을 공개하면 복사본을 지우고 그대로 쓰겠다고 이슈 #14 에 밝혔다.
- 공식 문서 근거: Obsidian 도움말은 블록 참조 `^` 를 비표준으로 설명하고 호환성이 중요하면 마크다운 링크를 권한다. GitHub·Docusaurus·MkDocs 는 문서 기준 상대경로 `.md` 링크를 권한다. markdownlint MD051 은 「제목 링크는 CommonMark 가 아니며 GitHub 알고리즘을 따른다」고 명시한다.
- 문서 집행(`wikiDocuments.guard`)의 대상·앵커 누락 진단은 현재 경고이고(`deadlinks = 'warn'`), 본문 h1·중복 id·빈 id 검사는 어디에도 없다.

## Proposed Solution

내부 링크를 표준 마크다운 링크 `[글](../폴더/문서.md#id)`(문서 기준 상대경로 + `.md`, 같은 문서는 `#id`)로 전면 전환하고 위키링크는 병행 지원 없이 폐지한다. 제목 id 는 `github-slugger` 2.0.0 동작(GitHub 호환)으로 하나로 정하고, 이를 감싼 순수 모듈 `scripts/lib/headingIds.ts`(`slug(text)`·`createSlugger()`)를 소비자용 공개 계약으로 내보낸다. 링크·제목 검사는 조회 경로(summary·feeds·wiki CLI)가 아니라 `harness/wiki-documents/` 의 문서 집행 경로에 두고, 마크다운 파서(mdast)는 집행 전용 devDependency 로 둔다. 문서·앵커 누락, `[[ ]]` 잔존, 허용되지 않는 스킴, 본문 h1, 같은 id 중복, 빈 id 는 모두 문서 집행 테스트의 실패로 올린다. 기존 289건은 일회성 변환기로 옮기고, 변환과 가드 전환은 한 커밋에서 같이 일어나게 해 모든 커밋에서 pre-push·CI 가 초록이게 한다.

## Key Hypothesis

We believe 위키링크를 폐지하고 표준 마크다운 링크와 GitHub 호환 제목 id 하나로 통일하면 위키 작성자와 소비자가 같은 링크·앵커 계약을 쓰게 되어, 위키링크 전용 해석기와 보호 장치를 없애고 앵커 불일치를 집행 테스트가 먼저 잡게 할 수 있다고 본다.
We'll know we're right when 위키링크 잔존 0건, 변환 후 내부 링크의 대상·앵커 누락 0건, 조회 CLI 의 서드파티 로드 허용 목록 불변, 이 저장소 안 슬러그 규칙이 하나로 합쳐지는 것이다.

## What We're NOT Building

- sas-webfront 의 코드 변경 - 이 저장소 밖 소비자이며 사용자 지시로 이번 범위가 아니다. 소비자에게 전할 변경 사항은 문서로만 남긴다.
- 위키링크와 마크다운 링크의 병행 지원 - README 의 「옛 계약과 새 계약을 동시에 지원하지 않는다」 원칙을 따른다.
- 이미지·HTML 링크·수동 id 허용 - 현재 0건이고 허용 범위를 넓힐 이유가 없다.
- 외부 URL 의 가용성 검사(네트워크) - 링크 형식 검사와 별개 문제다.
- 응답(summary·feeds·wiki)에 제목 id 나 목차를 싣는 것 - wire 와 생성 비용을 바꾸는 별도 범위다.
- 범용 마크다운 평문화 - excerpt 의 링크 원문 노출 수정만 하고 전체 마크다운 렌더는 하지 않는다.
- `docs/memory` 의 `[[노트]]` 폐지 - 메모리 노트끼리의 별도 관례이며 공용 `citations` 검사가 읽는다. 폐지는 `wiki/` 로 한정한다.
- 범위 표기 `2025~2028` 이 취소선이 되는 기존 저작 위험 - 이번 전환과 무관한 별도 과제이다(검사기는 `singleTilde: false` 로 파싱해 영향받지 않는다).

## Success Metrics

| Metric                  | Target                                                              | How Measured                                                                   |
| ----------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `wiki/` 위키링크 잔존   | 0건                                                                 | 문서 집행 테스트의 `[[ ]]` 잔존 검사                                           |
| 변환 대상 해석          | 289건 중 미해결·동명 충돌 0건, 변환 후 새 링크의 대상·앵커 누락 0건 | 변환기 dry-run 표와 실제 가드                                                  |
| 조회 경로 서드파티 로드 | 허용 목록(`ajv` 계열 4개) 불변, `headingIds.ts`·집행 모듈 로드 0    | `servingCostProfile` 로드 관측기를 summary·feeds·wiki 정상·`--out` 실행에 적용 |
| 슬러그 규칙             | 저장소 안 규칙 1개, `githubSlug.ts` 근사 제거                       | 소스 스캔·knip                                                                 |
| 제목 규칙 위반          | h1·중복 id·빈 id 가 합성 문서에서 실패하고 실제 위키는 0건          | 하네스 자체 회귀 + 실제 가드                                                   |
| 변환기 멱등성           | 재실행 시 변경 0건                                                  | 변환기 dry-run                                                                 |
| 수용 기준 대조          | contract.md 수용 기준 전수에 고정 테스트·산출물 연결                | 완료 때 대조표                                                                 |

## Open Questions

- [ ] 중복 접미사의 소비자 전환: 공개 래퍼의 첫 중복은 `-1`(github-slugger)이고 소비자 복사본은 `-2`다. 기존 딥링크·미리보기에 영향이 있는지 소비자에서 확인한다(없으면 복사본 제거 권장).
- [ ] 비활성(`disable`) 문서로의 앵커 링크: 문서 단위 링크는 유지하고 스텁의 fragment 는 실패시키는 안을 권장한다. 소비자가 비활성 문서 본문을 렌더하는 경로가 있는지 확인한다.
- [x] 변환기 수명: phase 3 에서 `/tmp` 일회성으로 만들고 저장소에 남기지 않았다.
- [x] `github-slugger` 의존성 선언 위치: phase 1 에서 `dependencies` 의 정확 버전 `2.0.0` 으로 확정했다(아래 Decisions Log).
- [ ] 내부 쿼리(`문서.md?키=값`)와 빈 fragment(`문서.md#`): 의미를 정하지 않고 둘 다 작성 오류(`LINK_DESTINATION_INVALID`)로 처리하는 안을 권장하며, 소비자가 쿼리나 문서 상단 이동을 쓰는지 확인한 뒤 확정한다. contract.md 는 이 권장안을 기준으로 쓰였다.
- [ ] 참조 링크·링크 정의(`[글][id]`): 현재 0건이다. 실제로 렌더되는 참조 링크는 같은 목적지 정책을 적용하는 안을 권장하며(이미지·HTML 링크·수동 id 는 허용 대상에서 제외), 소비자의 실제 렌더 문법과 함께 확인한다.
- [x] 트리 순회용 `unist-util-visit`(6번째 의존성)과 `@types/mdast` 필요 여부: 불필요로 확정했다. 직접 재귀하고 노드 타입은 `ReturnType<typeof fromMarkdown>` 에서 얻는다(아래 Decisions Log).
- [x] `contract.json` 의 모듈 표면 표현: phase 1 에서 최상위 `modules.headingIds` 와 엄격 키 판독기 갱신, 계약 번호 1 유지로 확정했다(아래 Decisions Log).
- [x] 변환 커밋 시각의 소비자 가시 영향: 내용 개정·피드 발행이 없는 단독 변환 커밋으로 수용했다. 소비자 통지는 phase 4 전달 사항에 넣는다.
- [x] phase 4 에서 남긴 한계 3건: 사용자 지시(작고 되돌리기 쉬운 지적은 바로 수정)에 따라 phase 완료 뒤 `14ada59`(공백 목적지 진단)·`8bf7428`(실패 시 진단 보존)·`189aa98`(excerpt) 에서 고쳤다. 남는 형태는 README 에 적었고 후속 작업으로 두지 않는다: `.md`·`#` 가 아닌 공백 목적지와 이미지는 진단하지 않는다, 진단을 만들기 전(`git blame` 등)의 실패는 그 오류만 알린다, 링크 글자에 참조 링크가 겹치거나 각주 ID 에 백틱이 든 excerpt 는 렌더 결과와 다를 수 있다.

---

## Users & Context

**Primary User**

- **Who**: 위키 문서를 쓰고 유지하는 작성자(이 저장소 관리자)와, 이 저장소를 서브모듈로 소비하는 sas-webfront 의 유지보수자.
- **Current behavior**: 문서끼리 `[[폴더/문서#앵커|표시]]` 로 잇고, 앵커는 작성한 글자가 같은 변환을 거쳐 통과한다. 소비자는 제목 id 규칙을 복사본으로 따로 들고 있다.
- **Trigger**: 제목 규칙을 바꾸거나 문서를 옮길 때, 또는 소비자 화면의 앵커 점프가 어긋났다는 보고가 올 때.
- **Success state**: 링크가 표준 문법이고 GitHub·에디터에서 열리며, 제목 id 가 단일 규칙(공개 모듈)에서 나오고, 어긋남은 CI 가 먼저 잡는다.

**Job to Be Done**
When 위키 문서를 쓰거나 이동하고 소비자가 앵커로 점프하게 할 때, I want to 표준 마크다운 링크와 하나의 제목 id 규칙을 쓰고 싶고, so I can 링크 깨짐과 앵커 불일치를 도구가 바로 알려 주게 할 수 있다.

**Non-Users**
위키 본문을 소비하지 않는 조회 CLI 경로(summary·feeds·wiki)는 링크 해석 대상이 아니다. sas-webfront 의 코드 변경은 이 PRD 의 범위가 아니다.

---

## Solution Detail

### Core Capabilities (MoSCoW)

| Priority | Capability                                                                                              | Rationale                                        |
| -------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Must     | 내부 링크를 문서 기준 상대경로 `.md` 마크다운 링크로 전환(289건 변환기)                                 | 위키링크 폐지의 본체                             |
| Must     | `[[ ]]` 잔존·없는 문서·없는 앵커·허용되지 않는 스킴을 집행 실패로                                       | 폐지의 되돌림 방지와 깨진 링크 차단              |
| Must     | 제목 id 를 `github-slugger` 2.0.0 동작으로 단일화하고 `headingIds.ts` 공개 래퍼(`slug`·`createSlugger`) | 이슈 #14 요청 1·2 와 규칙 중복 제거              |
| Must     | 본문 h1·같은 id 중복·빈 id 를 집행 실패로(펜스 코드 제외)                                               | 이슈 #14 요청 3                                  |
| Must     | 링크·제목 검사는 하네스 경로에만 두고 파서는 devDependency, 조회 경로 로드 불변                         | 조회 비용 가드 보존                              |
| Must     | 변환과 가드 전환을 한 커밋에서 같이 하고 phase 마다 가드가 초록                                         | pre-push·CI 가 실제 문서를 집행함                |
| Must     | excerpt 의 링크 원문 노출 수정(런타임 유일한 링크 관련 변경)                                            | 변환 후 12개 요약문과 기존 외부 링크 32개의 노출 |
| Must     | 블록 id(`^`) 폐지, 위키링크 해석기·동명 충돌 규칙·`pathToDoc` 계열 삭제                                 | 사용 0건이고 보호 장치 제거가 목적               |
| Should   | README·작성 가이드 2종·`docs/memory` 결정 기록 갱신, 소비자 전달 사항 문서화                            | 후속 기록은 PRD·plan 에만 두지 않는다            |
| Could    | 변환기를 `scripts/migrations/` 에 별도 커밋으로 보존                                                    | 재현 이력이 필요할 때                            |
| Won't    | 소비자 코드 수정, 이미지·HTML 링크 허용, 응답에 id 싣기, 외부 URL 가용성 검사                           | 위 「만들지 않는 것」                            |

### MVP Scope

가장 작은 검증 단위는 phase 1~3 이다. 공개 모듈과 규칙 전환(phase 1), 합성 문서로 검증한 검사기(phase 2), 289건 변환과 가드 전환(phase 3)이 끝나면 위키링크가 사라지고 집행이 새 규칙으로 돈다. phase 4 는 문서·소비자 인계와 수용 기준 전수 대조다.

### User Flow

작성자는 `[글](../폴더/문서.md#제목-id)` 로 쓰고 커밋한다. pre-push 의 실제 문서 집행이 `파일:줄 → 목적지 (사유)` 로 깨진 링크·잔존 위키링크·제목 규칙 위반을 알린다. 소비자는 공개 모듈의 `slug` 로 화면 제목 id 를 만들고, `[글](상대경로.md#id)` 를 자기 라우트로 변환한다.

---

## Technical Approach

**Feasibility**: HIGH

**Architecture Notes**

- 조회 경로(summary·feeds·wiki)에는 제목 id 계산이 필요한 곳이 없다. `derive()` 가 매 실행 계산하는 `pathToDoc`·`resolveTargetPath` 는 집행에서만 읽는 헛계산이라 삭제한다. 런타임에서 바뀌는 것은 `excerpt` 한 곳뿐이다.
- 하네스에 `documentMarkdown.ts`(본문 → 위치가 있는 제목·링크·잔존 위키링크)와 `documentLinks.ts`(경로·id 색인과 링크 한 건의 분류·대조)를 새로 둔다. 파서는 `mdast-util-from-markdown` 2.1.0 + `mdast-util-gfm` 3.1.0 + `micromark-extension-gfm` 3.0.0 + `mdast-util-to-string` 4.0.0 을 devDependency 로 정확 고정하고, 취소선은 `singleTilde: false` 로 파싱한다.
- `headingIds.ts` 는 `github-slugger` 2.0.0 을 감싼 래퍼이며 Node 내장 import 가 없다. 조회 경로 도달 불가는 세 겹으로 보장한다: import 금지 zone(`import-x/no-restricted-paths`), 로드 관측기, 릴리스 전 import 그래프 확인.
- 링크 대상은 정규화한 POSIX 상대경로를 파일 색인과 정확히 대조한다(파일명 전역 검색 폐지). fragment 는 첫 `#` 에서 나눈 뒤 한 번만 디코딩해 대상 문서의 제목 id 와 정확히 비교한다.
- 변환기는 일회성이며 앵커 fragment 를 작성자가 쓴 글자를 다시 슬러그화하지 않고 대상 제목에서 계산한 id 로 쓴다(앵커 9건 중 3건이 바뀐다). 새 링크 글자는 표시 글자가 있으면 그것, 없으면 작성한 글자 그대로다.
- 알려진 설계 제약: `github-slugger` 일치는 이 위키 845개 제목에 한정된 사실이며(전체 유니코드 비교와 무관), 공개 계약은 「github-slugger 2.0.0 동작」으로 못 박는다.
- 검사 모듈 책임: `documentLinks.ts` 는 파일 IO·Git 호출을 받지 않는 순수 판정이고, 진단 줄 번호는 `ParsedMarkdown.bodyLineOffset` 을 AST 줄에 더해 원문 위치로 표시한다. 문서별 규칙(h1·빈 id·중복 id·`[[ ]]` 잔존)은 `documentRules.ts`, 가시 문서 기준 dev/prod 대상 검사는 `documentIntegrity.ts` 가 맡는다.

**작업 제약**

- 사용자 지시 없이 push 와 PR 생성을 하지 않는다. 커밋은 phase 단위로 하고 모든 커밋에서 pre-push 와 같은 게이트가 초록이어야 한다.
- `harness/common-hooks/config/protectedPaths.json` 은 사용자 소유의 미커밋 변경이므로 읽거나 수정하거나 스테이징하지 않는다.
- 새 의존성은 공식 문서와 유지보수 저장소 2곳 이상으로 교차검증하며, 이 PRD 에서 검증한 5개 외 추가(예: 트리 순회용 `unist-util-visit`, 타입 `@types/mdast`)는 구현 때 같은 기준으로 확인한다.
- 이력 재작성(rebase·squash·amend·force-push)은 하지 않는다. 피드 커밋 본문은 이력이므로 이후 들어간 링크 문법은 되돌릴 수 없다(현재 `feed:` 커밋 6건에는 링크 문법이 없다).

**Technical Risks**

| Risk                                                                    | Likelihood | Mitigation                                                                                                           |
| ----------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------- |
| 소비자 id 규칙이 R1 로 바뀌지 않아 화면 앵커 점프가 어긋난다            | H          | 소비자 전달 사항을 문서화하고 공개 모듈을 단일 규칙 SSOT 로 삼는다. 소비자 변경은 범위 밖이므로 인계 문서로 알린다   |
| 제목 id 227개(26.9%)가 바뀌어 저장소 밖 기존 딥링크가 끊긴다            | M          | id 는 어떤 응답에도 없고 위키 안 앵커 참조는 9건뿐이다. 변환기가 재계산한다. 저장소 밖 딥링크는 확인 불가로 보고한다 |
| 변환 커밋이 66개 문서를 수정해 `updated`·`generatedAt` 이 일제히 바뀐다 | H          | 변환을 내용 개정·피드 발행과 분리한 단독 커밋으로 묶고 배포 전 소비자에게 알린다                                     |
| phase 3 커밋이 크다(66문서 변환·가드 전환·excerpt·레거시 삭제)          | M          | 변환 사본의 dry-run 표로 리뷰 부담을 줄이고 plan 에서 작업을 쪼개되 한 커밋에서 가드와 문서를 함께 초록으로 만든다   |
| 파서 옵션이 링크·제목 집합을 바꾼다(GFM, `singleTilde`)                 | M          | 위키가 쓰는 표·각주·맨 URL 을 fixture 로 고정하고 옵션을 코드에 명시한다                                             |
| excerpt 새 정규식의 ReDoS                                               | M          | 절마다 상한을 두고 기존 `fba25ee` 선례의 방식을 따르며 탐색 범위를 제한한다                                          |
| 새 의존성의 공급망·knip·정확 고정                                       | L          | 5개를 `saveExact` 로 직접 선언하고 `common-ts` 경유 hoisting 에 기대지 않는다. 억제 주석을 쓰지 않는다               |
| 이 저장소의 README 슬러거 단언이 규칙 전환 커밋에서 깨진다              | H          | phase 1 에서 R1 양성 단언(`slug('dev / prod') === 'dev--prod'`)으로 같은 커밋에 바꾼다                               |

---

## Implementation Phases

<!--
  STATUS: pending | in-progress | complete
  PARALLEL: phases that can run concurrently (e.g., "with 3" or "-")
  DEPENDS: phases that must complete first (e.g., "1, 2" or "-")
  PRP: link to generated plan file once created
-->

| #   | Phase                          | Description                                                                                                                                | Status   | Parallel | Depends | PRP Plan                                                                     |
| --- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | -------- | -------- | ------- | ---------------------------------------------------------------------------- |
| 1   | 제목 id 공개 모듈과 규칙 전환  | `headingIds.ts`(github-slugger 래퍼)·`contract.json` 모듈 표면·knip entry·import 금지 zone·로드 관측 가드·README 슬러거 단언 전환          | complete | -        | -       | [P1.heading-ids-module/plan.md](P1.heading-ids-module/plan.md)               |
| 2   | 링크·제목 검사기               | 파서 devDependency 4개, `documentMarkdown.ts`·`documentLinks.ts`, 새 진단 8종과 제목 규칙, 합성 문서 자체 회귀. 실제 위키는 기존 가드 유지 | complete | -        | 1       | [P2.link-heading-checker/plan.md](P2.link-heading-checker/plan.md)           |
| 3   | 위키링크 변환과 가드 동시 전환 | 변환기 dry-run·289건 변환, 실제 가드에 새 실패 조건 연결, excerpt 교체, 레거시 모듈·테스트 삭제, 조회 경로 로드 재검증                     | complete | -        | 2       | [P3.wikilink-conversion/plan.md](P3.wikilink-conversion/plan.md)             |
| 4   | 문서·소비자 인계·최종 검증     | README·작성 가이드 2종·`docs/memory` 갱신, 소비자 전달 사항, 수용 기준 전수 대조, 전체 테스트 재확인                                       | complete | -        | 3       | [P4.docs-handoff-verification/plan.md](P4.docs-handoff-verification/plan.md) |

### Phase Details

**Phase 1: 제목 id 공개 모듈과 규칙 전환**

- **Goal**: 저장소 안 제목 id 규칙을 GitHub 호환 하나로 만들고 소비자용 공개 모듈을 연다.
- **Scope**: `scripts/lib/headingIds.ts`(`slug`·`createSlugger`, Node 내장 import 없음), `github-slugger` 2.0.0 정확 고정(선언 위치는 plan 에서 확정), `knip.config.ts` entry 추가, 제품 진입점·`parse/derive/parseVault` 에서 `headingIds.ts` 로의 import 금지 zone, `contract.json` 모듈 표면과 엄격 키 판독기·fixture 갱신, `servingCostProfile` 로드 관측 강화, `githubSlug.ts` 제거와 README 앵커 검사의 공개 `slug` 사용, `readme.invariant` 단언을 R1 양성 확인으로 교체. 실제 위키 문서와 기존 위키링크 해석은 그대로 둔다.
- **Success signal**: 모든 정적 게이트와 `test`·`test:harness` 가 초록이고, summary·feeds·wiki 실행에서 `headingIds.ts` 로드가 0 이며 `unexpectedNodeModuleUrls` 가 빈 배열이다.

**Phase 2: 링크·제목 검사기**

- **Goal**: 새 링크·제목 규칙을 검사하는 하네스 모듈을 합성 문서로 검증된 상태로 만든다.
- **Scope**: devDependency 4개 정확 고정, `harness/wiki-documents/documentMarkdown.ts`·`documentLinks.ts`, 진단 8종(제안 이름 `HEADING_H1`·`HEADING_ID_EMPTY`·`HEADING_ID_DUPLICATE`·`WIKILINK_REMAINS`·`LINK_DESTINATION_INVALID`·`LINK_SCHEME_INVALID`·`LINK_TARGET_MISSING`·`LINK_ANCHOR_MISSING`, 문서 제외 사유 코드 3종과의 구분과 최종 이름은 phase 2 plan 에서 확정), 펜스·들여쓰기 코드 제외, Setext h1, 괄호·`#`·`%`·`%20` 경로, 각주·표 안 링크, http(s) 정책, 비활성 문서 규칙. 실제 위키 가드에는 연결하지 않는다.
- **Success signal**: 하네스 자체 회귀가 정상·위반 입력을 모두 검증하고 `test:harness` 가 초록이며, 실제 위키는 기존 가드로 계속 통과한다.

**Phase 3: 위키링크 변환과 가드 동시 전환**

- **Goal**: 위키링크를 없애고 새 규칙을 실제 위키에 집행하는 상태를 한 커밋에서 완성한다.
- **Scope**: `/tmp` 변환기(대상 제목에서 id 계산, 표시 글자·작성 글자 규칙, `%20`, 표 안 `\|`, 치환 뒤 재파싱, dry-run 표, 멱등성), 66개 문서 289건 변환, 실제 가드에 새 실패 조건 연결, `deriveExcerpt` 의 링크 표시문 추출(상한 있음), `parse.ts`·`derive.ts`·`parseVault.ts` 의 위키링크·블록 id·대상 해석 코드와 해당 테스트·시드 제거, 조회 경로 로드 재검증. 변환 커밋은 내용 개정·피드 발행과 분리한다.
- **Success signal**: 위키링크 0건, 실제 가드의 새 실패 조건이 모두 0건으로 통과, dry-run 표와 실제 diff 가 일치, 재실행 변경 0건, 조회 CLI 가드 불변.
- **Phase 2 조사 입력**: 실제 위키 67개 본문 전수 조사에서 변환 대상은 위키링크 289건(표 행 안 24건)이고, 기존 https 링크 998건은 새 검사기를 모두 통과하며, 본문 h1·빈 id·중복 제목은 0건이다. 앵커 9건 중 새 id 로 바뀌는 것은 `·` 가 든 3건뿐이며, `[[환율-체제#달러인덱스dxy-메커니즘]]` 은 현재 깨져 있지 않다(새 id 가 같다). 위키 문서는 67건(active 66·disable 1·draft 6)이다.
- **결과**: 66문서 261줄의 289건을 변환했고 앵커 값이 바뀐 것은 3건이다. dev 67문서·prod 61문서 진단 0건, 재실행 변경 0건이다. 산출물은 `excerpt` 가 링크 치환만으로 12건(prod 11건), 전환 전 `6504d9c` 와 비교하면 37건(dev·prod 각각) 바뀌고, 변환한 문서의 `updated` 66건(prod 61건)이 바뀌며 title·status 는 그대로다.

**Phase 4: 문서·소비자 인계·최종 검증**

- **Goal**: 사람이 읽는 문서를 새 규칙에 맞추고 소비자에게 전할 변경을 남기고 수용 기준을 전수 대조한다.
- **Scope**: README 의 링크 작성법·제목 규칙·실패 정책·피드 앵커 주석·소비자 절, `docs/위키-작성-가이드.md`·`docs/위키-회사작성-가이드.md`, `docs/memory` 결정 기록, 소비자 전달 사항(응답 `md` 의 링크 형태, 제목 id 규칙과 공개 모듈, `updated`·`generatedAt` 변화, 접미사 차이, 비활성 문서 앵커), 수용 기준 대조표, `test`·`test:harness`·조회 로드 관측 최종 재확인. 호스트(Windows) 동작은 미검증으로 보고한다.
- **Phase 3 인계**: README 에 남은 `[[ ]]` 작성법과 「없는 대상은 경고」 설명(「위키링크」 절, 「문서 검사」 절, 예제 브랜치 안내, feeds·불변식 절의 위키링크 언급)을 현재 동작으로 고친다. 소비자 전달 사항에 옛 제목 fragment 를 쓰는 저장소 밖 딥링크가 끊길 수 있음을 더한다.
- **Success signal**: contract.md 수용 기준 전수에 고정 테스트나 산출물이 연결되어 있고 전체 검증이 초록이며, 미검증 범위가 보고에 명시된다.
- **결과**: README·작성 가이드 2종·`docs/memory` 를 새 규칙에 맞췄고 [수용 기준 대조표](P4.docs-handoff-verification/acceptance.md)에서 AC14 만 「부분」(RED 커밋 2개)이다. 소비자 `sas-webfront` `main`(`873cee7`)은 `6504d9c` 를 고정하고 있으며 CLI·피드 계약 전환은 끝났고 위키 렌더러 전환이 남아 있다. 이 브랜치의 `summary`·`feeds` 는 `ajv`(`71570aa` 부터)가 필요하며, 상류는 자기 의존성의 `ajv` 를 Node 의 상위 폴더 탐색으로 쓰게 된다(같은 배치를 재현해 확인). Windows 호스트, 소비자 렌더, GitHub 제목 id 일치, 뮤테이션은 미검증이다.

### Parallelism Notes

phase 는 순차다. phase 2 의 검사기는 phase 1 의 공개 모듈로 id 를 계산하고, phase 3 의 변환과 가드 전환은 검사기가 있어야 하며, phase 4 는 최종 동작을 서술한다. 각 phase 의 커밋은 모두 pre-push 의 실제 문서 집행이 초록이어야 한다.

---

## Decisions Log

| Decision            | Choice                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Alternatives                                                     | Rationale                                                                                                                                                                                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 내부 링크 문법      | 표준 마크다운 링크, 위키링크 전면 폐지(병행 지원 없음)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 위키링크 유지·병행                                               | 사용자 결정. 비표준 문법과 그 보호 장치를 없애고 도구 호환을 얻는다                                                                                                                                                                                                                                    |
| 경로 표기           | 문서 기준 상대경로 + `.md`, 같은 문서 `#id`, 공백 `%20`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 위키 루트 기준, `.md` 생략                                       | 사용자 결정(권장 채택). GitHub·Docusaurus·MkDocs 공통 권고이고 파일 연결성이 유지된다                                                                                                                                                                                                                  |
| 제목 id 규칙        | `github-slugger` 2.0.0 동작(R1, GitHub 호환)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 현행 규칙 유지(R0), 기호 보존, 화면 id·검사 키 분리              | 사용자 결정. 아키텍처 가이드의 R0 권장과 거버넌스 가이드의 R1 권장이 갈렸고 사용자가 R1 을 택했다. 제목 id 227개가 바뀌나 응답에 id 가 없고 위키 안 앵커 참조는 9건뿐이다                                                                                                                              |
| 공개 모듈 형태      | `headingIds.ts`, `github-slugger` 래퍼(`slug`·`createSlugger`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 제로 의존 자체 구현                                              | 사용자 결정. 규칙 정의를 표준 패키지 한 곳에 두고 소비자·검사·README 가 같은 결과를 낸다. 자체 구현은 전체 유니코드에서 17,926개 코드포인트가 달라 대조 관리가 필요하다                                                                                                                                |
| 이슈 #14 흡수 범위  | 요청 1(공개 모듈)·3(h1·중복·빈 id 검사) 수용, 요청 2(금지 글자·기호 보존)는 R1 로 대체, 방어용 접미사는 래퍼에 존치                                                                                                                                                                                                                                                                                                                                                                                                                                  | 검사만 포함, 요청 전부 별도 처리                                 | 사용자 결정(공개 모듈까지 포함). 위키링크 폐지로 `# \| [ ]` 금지 글자 목록이 불필요해지고 인라인 기호는 렌더 평문 입력으로 해결된다                                                                                                                                                                    |
| 집행 심각도         | `[[ ]]` 잔존·없는 문서·없는 앵커·허용되지 않는 스킴·h1·중복·빈 id 모두 실패                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 누락은 경고 유지                                                 | 사용자 결정(권장 일괄). 현재 위반 0건이라 이행 비용이 없고 깨진 링크가 머지되지 않는다                                                                                                                                                                                                                 |
| 블록 id(`^`)        | 폐지                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 유지                                                             | 사용 0건이고 Obsidian 전용 비표준이며 런타임 throw 경로다                                                                                                                                                                                                                                              |
| excerpt             | 이번 범위에 포함(링크 표시문 추출, 상한 있음)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 후속 분리                                                        | 사용자 결정. 분리하면 12개 요약문에 링크 원문이 노출된다                                                                                                                                                                                                                                               |
| 허용 링크 범위      | 이미지·HTML 링크·수동 id 제외                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 허용                                                             | 사용자 결정. 현재 0건이다                                                                                                                                                                                                                                                                              |
| 파서·의존성         | mdast 4개를 집행 전용 devDependency 로 정확 고정                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 정규식, markdown-it, marked, remark-validate-links               | 사용자 결정. 위키는 표·각주·맨 URL 을 쓰고 링크가 표·각주 안에도 있다. remark-validate-links 는 이 저장소의 가시성·스킴 정책을 담지 못한다                                                                                                                                                             |
| 링크 글자           | 표시 글자가 있으면 그것, 없으면 작성한 글자 그대로(281건)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 문서 이름만                                                      | 사용자 결정. 화면 글자 변화가 없고 변환이 기계적이다                                                                                                                                                                                                                                                   |
| 변환과 가드 전환    | 한 커밋에서 문서와 가드를 함께 전환                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 가드를 먼저 연결                                                 | 변환 전에는 실제 가드에 새 실패를 연결할 수 없다. 각 커밋이 pre-push·CI 에서 초록이어야 한다                                                                                                                                                                                                           |
| 위키링크 폐지 범위  | `wiki/` 한정                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `docs/memory` 포함                                               | 메모리 `[[노트]]` 는 별도 관례이고 공용 `citations` 검사가 읽는다                                                                                                                                                                                                                                      |
| 소비자 코드         | 이번 범위 밖, 전달 사항은 문서로만                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 함께 수정                                                        | 사용자 지시                                                                                                                                                                                                                                                                                            |
| 의존성 선언 위치    | `github-slugger` 를 `dependencies` 에 2.0.0 정확 고정                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `devDependencies`                                                | 공개 모듈은 소비자가 import 하는 런타임 의존이다(npm 문서의 정의, pnpm `--prod` 설치, `ajv` 선례). 서빙 격리는 선언 위치가 아니라 import 금지 zone 과 실행 로드 관측(`SCHEMA_VALIDATOR_PACKAGES` 불변)이 보장한다. 「제품 `dependencies` 가 늘면 서빙 비용이 는다」는 오해는 phase 4 문서에서 정리한다 |
| 계약 모듈 표면      | `contract.json` 최상위 `modules.headingIds`(`entry`·`exports`), `contractVersion` 1 유지                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 별도 모듈 명세 파일, 번호 상승                                   | 번호가 응답 `schemaVersion` 과 결속돼 있고 첫 배포 태그가 없다. 엄격 판독기와 fixture 를 같은 커밋 계열에서 갱신했다. 소비자의 gitlink 기준점과 상류의 엄격 판독은 이 저장소 밖이라 phase 4 전달 사항에 「`contract.json` 에 `modules` 키가 늘었다」를 적는다                                          |
| 중복 접미사         | `github-slugger` 그대로(첫 중복 `-1`, 이미 쓰인 id 와 겹치면 다음 번호)                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 소비자 복사본의 `-2`                                             | 접미사는 화면 중복 방어용이고 집행(링크 대상·중복 판정)은 접미사 없는 기본 id 를 쓴다. 소비자 복사본과 다름은 phase 4 전달 사항에 적는다                                                                                                                                                               |
| 제목 id 격리        | import 금지 zone·실행 로드 관측·정적 import 폐쇄 스캔 3층                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 실행 관측만                                                      | 실행 관측은 실행되지 않은 경로의 import 를 못 본다. 잔여 위험: 정적 폐쇄는 공개 파일 도달만 보고 패키지 지정자는 보지 않으므로, 실행하지 않는 분기에 둔 동적 import 로 패키지를 직접 부르는 경우는 놓칠 수 있다(일부러 만든 입력에서만 생긴다)                                                         |
| README 앵커 검사    | 공개 `slug` 로 제목 id 를 계산하고 근사 함수·pin·구두점 목록을 제거, 중복은 기본 id 로 판정, 헬퍼 파일은 `readmeMarkdown.ts`                                                                                                                                                                                                                                                                                                                                                                                                                         | 근사 유지                                                        | 규칙의 정의가 패키지 한 곳이 되어 근사 출력을 고정하던 pin 은 패키지 출력을 다시 적는 잠금이 된다. 새 구두점이 GitHub 렌더와 갈리는지는 사람이 GitHub 에서 확인하는 잔여 위험으로 둔다                                                                                                                 |
| 진단 코드와 모양    | 8종을 제안 이름 그대로 확정(`HEADING_H1`·`HEADING_ID_EMPTY`·`HEADING_ID_DUPLICATE`·`WIKILINK_REMAINS`·`LINK_DESTINATION_INVALID`·`LINK_SCHEME_INVALID`·`LINK_TARGET_MISSING`·`LINK_ANCHOR_MISSING`). 진단은 `{ code, line(원문 기준), message, destination? }`, 링크 하나는 첫 위반 하나만, 줄 기준 안정 정렬                                                                                                                                                                                                                                        | 링크당 위반 전부 보고                                            | 빈 id 제목은 `HEADING_ID_EMPTY` 만 내고 중복 판정에서 빼며 h1 도 중복 판정에서 뺀다. 같은 링크의 연쇄 진단은 작성자에게 잡음이다. `LINK_*` 4종이 `documentMarkdown.ts` 의 코드 유니온에 선언돼 있는 위치는 phase 3 에서 소비 지점이 생길 때 다시 본다                                                  |
| 파서 추출 규칙      | 제목은 `toString` 평문으로 id 를 계산하며 각주 정의 안 제목도 제목으로 센다. 참조 링크(전체·축약)는 사용마다 정의의 목적지로 내고 이미지 참조는 `image` 로 둔다. html 은 href·src·id·name 속성이나 a·img 태그가 있는 노드만 링크로 보고 목적지는 원문 태그 문자열이다. GFM 맨 URL 로 위치가 사라진 노드는 가장 가까운 위치 있는 조상의 시작 줄을 쓰고 `autolink` 로 분류한다. 선행 BOM 하나는 오프셋 계산에서만 벗기고 파서에는 원문을 준다. 위키링크는 코드 가림 사본을 줄 단위 선형 스캐너로 찾고 홀수 개 백슬래시가 앞서면 이스케이프로 본다      | 정규식 일괄 탐색, html 전체를 링크로 집계                        | 위치 없는 노드, UTF-16·BOM 오프셋 어긋남, 이스케이프된 `[[` 가 뒤 위키링크를 삼키는 문제, 닫히지 않은 `[` 의 이차 시간 탐색이 감사에서 실제로 나와 고정했다. 실제 위키에는 html·이미지·참조 링크가 0건이라 이 규칙은 합성 입력으로만 검증된다                                                          |
| 링크 해석 규칙      | 스킴이 있거나 `//host` 이면 외부로 보고 `http(s)://` 바로 뒤에 호스트가 있어야 통과한다(`https:example.com` 은 `LINK_DESTINATION_INVALID`, `//host` 는 `LINK_SCHEME_INVALID`). 내부는 `/` 시작·`?`·빈 fragment·세그먼트 안 `/`·`\` 를 거절하고 경로와 fragment 를 한 번만 디코딩하며(`+` 유지) 문서 디렉터리 기준으로 정규화해 위키 밖으로 나가면 거절한다. fragment 는 대상의 제목 id 와 정확히 같아야 하고(대소문자·NFC/NFD 구분, 재슬러그 없음) `disable` 대상의 fragment 는 실패이며, 같은 문서 `#id` 는 검사 중인 문서 자신의 제목으로 판정한다 | 대소문자 무시 비교, 입력 fragment 재슬러그                       | 링크 확인 키와 화면 id 가 갈라지면 GitHub 렌더와 어긋난다. 색인은 호출자가 문서 경로의 유일성을 보장한다고 가정한다. 비활성 문서 앵커·내부 쿼리·참조 링크의 소비자 확인 항목(Open Questions)은 그대로 남는다                                                                                           |
| 트리 순회와 타입    | 직접 재귀하고 노드 타입은 `ReturnType<typeof fromMarkdown>` 에서 얻으며 `@types/mdast`·`unist-util-visit` 은 선언하지 않는다                                                                                                                                                                                                                                                                                                                                                                                                                         | 6번째 의존성 추가                                                | 재귀가 짧고 `tsc --strict` 를 통과한다. 새 의존성이 늘지 않는다                                                                                                                                                                                                                                        |
| 집행 리포트와 출력  | 리포트에 선택 필드 `diagnostics`(`path`·`line`·`code`·`message`·`destination?`)를 더하고 커밋 규약 → 제외 문서 → 본문·링크 순으로 실패시킨다. TXT·콘솔은 진단 한 건을 한 줄로, JSON 은 원문을 담는다. `LINK_*` 선언은 `documentMarkdown.ts` 에 둔다                                                                                                                                                                                                                                                                                                  | 필수 필드 추가, 코드 선언 이동                                   | 과거 리포트 형태를 계속 읽는다. 두 검사기가 같은 진단 타입을 쓴다                                                                                                                                                                                                                                      |
| 변환 표기와 excerpt | 목적지는 세그먼트별 최소 퍼센트 인코딩(공백·`%`·일부 구두점만, 한글·`·` 은 그대로)이다. excerpt 는 `[글](목적지)` 만 표시문으로 줄이며 표시문·목적지를 각 256자까지 본다                                                                                                                                                                                                                                                                                                                                                                             | 전체 인코딩, 조회 경로에서 파서 사용                             | 조회 경로는 파서를 로드하지 않아야 한다. 실제 산출물의 excerpt 에는 `](` 가 남지 않는다                                                                                                                                                                                                                |
| PR 감사 후 변경     | 위 행보다 우선한다. 제목 id 입력은 인라인 HTML 태그를 뺀 평문이다(사용자 결정). 각주 정의 안 제목은 링크 대상에서 뺀다. `<script>`·`<iframe>`·`on…` 이벤트 속성은 기존 코드 `LINK_DESTINATION_INVALID` 로 실패한다(사용자 결정). 리포트의 JSON 도 URL 사용자 정보를 가린다. excerpt 의 목적지 탐색 상한은 2,048자다                                                                                                                                                                                                                                  | 태그 원문을 id 에 포함, 실행 가능한 HTML 은 소비자 살균에만 맡김 | 화면 제목과 id 가 갈라지지 않아야 하고, 집행에서 막으면 살균이 없는 렌더러에도 실행 코드가 전달되지 않는다. 그 밖의 위험한 HTML 은 소비자 살균 책임이다                                                                                                                                                |

---

## Research Summary

**Market Context**

- Obsidian·Foam·MkDocs·Hugo 의 변환 도구(`obsidian-export`류, MkDocs roamlinks 플러그인, Hugo 용 변환기)는 위키링크를 문서 기준 상대경로 마크다운 링크로 바꾸고, `|표시` 를 링크 글자로, 앵커를 대상 제목의 id 로 다시 계산하며, 코드 블록·인라인 코드는 건드리지 않고, 풀 수 없는 대상은 목록으로 보고한다. Foam 은 마크다운 링크가 제목의 슬러그로 같은 위치에 닿는다고 문서화한다.
- GitHub·Docusaurus·MkDocs 는 상대 `.md` 링크를 권한다(GitHub 는 `/` 를 저장소 루트로 해석해 위키 루트 기준 경로는 미리보기에서 열리지 않는다). 제목 앵커는 CommonMark 표준이 아니고 GitHub 알고리즘이 사실상 표준이다(markdownlint MD051).
- 링크 검사 도구 중 `remark-validate-links` 는 Node API 로 다른 문서의 제목을 검사하지 못하고, `markdownlint` MD051 은 같은 문서 안 fragment 만 검사하며, lychee 는 URL 검출 중심이라, 이 저장소의 가시성(draft·disable)·스킴·중복 id 정책은 자체 검사가 맡는다.

**Technical Context**

- 사실 확인: 위키링크 289건·제목 845개·h1/중복/빈 id 0건·블록 id 0건은 재현됐다. 정정: 앵커 9건 중 `달러인덱스dxy-메커니즘` 은 R1 에서도 일치하고, 불일치는 `·` 가 남는 3건(`교차-투자·중복-관계` 2건, `xAI·X-Corp-…` 1건)이며 대상 제목에서 id 를 다시 계산하면 9/9 가 된다.
- 조회 경로: `scripts/lib/parse.ts` 는 피드 조회·wiki CLI·pre-commit 훅이 공유하는 모듈이라 서드파티 import 가 불가하고(`servingCostProfile`·`feeds.flow` 가 막는다), 런타임에 제목 id 계산이 필요한 곳은 없다. `derive()` 의 `pathToDoc`·`resolveTargetPath`·`extractBlockIds` 는 집행에서만 읽거나 불필요하다. 런타임에서 바뀌는 것은 `excerpt`(첫 문단에 위키링크가 있던 12개 문서와 기존 외부 링크 32개의 원문 노출)뿐이다.
- 제목 id 규칙 시뮬레이션: github-slugger 2.0.0 은 845개 중 227개(26.9%)의 id 를 바꾸며 227개 전부 연속 `-` 축약 차이(`—`·`·`·`&` 앞뒤)이고, 충돌·빈 id 는 0건이다. 결과 id 는 이 코퍼스에서 문자·숫자·`_`·`-` 뿐이다(코퍼스 한정). 이 저장소의 자체 GitHub 근사는 845개에서 일치하나 전체 유니코드로는 17,926개 코드포인트가 다르다.
- 파서: `mdast-util-from-markdown` 2.1.0·`mdast-util-gfm` 3.1.0·`micromark-extension-gfm` 3.0.0·`mdast-util-to-string` 4.0.0, 모두 MIT·ESM·활발히 유지되고 archived·deprecated 아님. 위키에는 표 588·각주 참조 229/정의 144·맨 URL 14·취소선 8(범위 표기)이 있어 AST 가 필요하고, 코드 노드는 0개다. 취소선은 `singleTilde: false` 로 파싱한다. 정확 고정 정책(`saveExact`)에 따라 직접 선언한다.
- 소비자: 어떤 응답에도 링크·앵커·제목 id 가 없고 `md` 원문에만 본문이 실린다. 소비자는 상대 `.md` 링크를 자기 라우트로 바꾸는 처리와 제목 id 계산을 직접 해야 한다.
- `github-slugger` 상태: GitHub 저장소는 archived 가 아니고 마지막 npm 릴리스는 2.0.0(2022-10-27, 마지막 푸시 2023-09-30), ISC, 의존성 0개, ESM 이다. deprecated·experimental 이 아니며 활동은 낮지만 `rehype-slug`·`mdast-util-toc` 가 의존한다. 유니코드 데이터가 2022~2023년 시점이라 희귀 문자에서 Node 24 의 `\p{L}` 과 다를 수 있다(한국어·영문·숫자 코퍼스에서는 0건).
- 파서 의존성 규모: 후보 패키지 설치 시 전이 포함 약 56개 패키지·약 5 MB 이며, `mdast-util-from-markdown`·`mdast-util-to-string` 은 이미 잠금 파일에 있어 직접 선언만 필요하다. 트리 순회에 `unist-util-visit` 을 쓰면 의존성이 하나 늘고(직접 재귀하면 불필요), `@types/mdast` 필요 여부는 구현 때 확인한다. 과거 이 저장소는 렌더 파이프라인(`remark-parse` 등)을 하네스 전용이라는 이유로 제거한 선례가 있어 이번에도 집행 전용으로 한정한다.
- 이동 시 링크 갱신: 문서 기준 상대경로는 파일을 옮기면 오가는 링크를 함께 고쳐야 한다. 완화책은 에디터(VS Code `markdown.updateLinksOnFileMove`, 사용자 설정이라 저장소가 강제하지 못함), 「문서는 지우지 말고 `git mv`」 원칙, 깨진 링크를 실패시키는 집행이다.
- 피드: `feed:` 커밋 본문은 이력이라 재작성이 금지된다. 이후 본문에 들어간 링크 문법은 되돌릴 수 없고, 현재 `feed:` 커밋 6건에는 링크 문법이 없다.
- 두 가이드의 합의: 상대경로+`.md`, 파서 devDependency 집행 전용, 런타임·집행 분리, excerpt 포함, 블록 id 폐지. 갈렸던 제목 id·슬러거 소유·접미사는 사용자 결정으로 정리됐다.
- 아키텍처 결정 요약: 하네스에 `documentMarkdown.ts`·`documentLinks.ts`, 공개 래퍼 `headingIds.ts`(약 10~25줄), `contract.json` 최상위 `modules.headingIds`, knip entry 추가로 억제 주석 없이 통과, import 금지 zone·로드 관측기·import 그래프 확인으로 도달 불가 보장, 커밋 순서(래퍼·계약 → 검사기 → 변환과 가드 동시 전환)를 권장한다.
- 위험 요약: 소비자 id 규칙 불일치, 변환 커밋의 `updated`·`generatedAt` 일괄 변경, excerpt 정규식 ReDoS, 파서 옵션 의존.
- 미확인: sas-webfront 의 현재 렌더·라우트 코드, GitHub 실제 렌더와 github-slugger 의 희귀 문자 일치, VS Code 링크 검증의 슬러그 알고리즘, `markdown-it`·`marked`·lychee 의 위치·참조·로컬 앵커 동작(메타데이터만 확인), pnpm `minimumReleaseAge` 기본값(1440분)이 적용되는 pnpm 버전, 새 의존성 설치·가드 실행(구현 단계 과제), 호스트(Windows) 동작.
- 조사 방법의 한계: Serena 심볼 참조 도구가 보호 훅에 막혀 호출 경로 표는 `rg`·import 대조의 정적 읽기 결과이고, Context7 은 월간 한도로 조회하지 못해 Exa·GitHub MCP·npm 레지스트리로 대체했다.

## 보조 문서

- `research.md` — 기술 타당성 리서치 아카이브.
- `architecture.md` — 아키텍처 가이드 산출 구조 설계.
- `contract.md` — 링크 문법·fragment·진단·변환 규칙·소비자 전달 사항·작업 제약과 수용 기준.

---

_Generated: 2026-12-07_
_Status: DRAFT - needs validation_
