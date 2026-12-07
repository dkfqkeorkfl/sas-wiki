# Plan: P3 위키링크 변환과 가드 동시 전환 (변환기 · 실제 가드 연결 · excerpt · 레거시 삭제)

## Summary

위키링크 289건을 표준 마크다운 링크로 한 번에 바꾸고, Phase 2 검사기를 실제 문서 가드에 연결해 새 실패 조건(진단 8종)을 집행하며, 위키링크를 읽던 옛 코드를 지운다. 변환기는 저장소 밖 `/tmp` 의 일회성 스크립트이고, 변환과 가드 전환·excerpt 전환·레거시 삭제는 **한 커밋**에서 일어난다(PRD 결정). 변환 전에는 실제 가드에 새 실패를 연결할 수 없으므로(위키링크 289건이 `WIKILINK_REMAINS` 로 걸린다) 코드 변경은 모두 작업 트리에 모아 두었다가 변환을 적용한 뒤 함께 커밋한다. 조회 경로(summary·feeds·wiki CLI)는 계약이 바뀌지 않는다. 바뀌는 것은 summary `excerpt` 의 값과 문서 `updated`·`generatedAt` 시각뿐이다.

## User Story

As a 이 저장소의 유지보수자,
I want 위키 내부 링크가 표준 링크로 바뀌고 새 규칙이 실제 위키에 집행되기를,
So that 깨진 링크와 제목 오류가 머지되기 전에 실패로 잡히고, 위키링크 전용 코드가 사라진다.

## Problem → Solution

위키 본문에는 위키링크 289건이 있고, 그 대상·앵커 검사는 정규식과 `derive.ts` 의 옛 해석에 묶여 경고(`warn`)로만 보고된다 → 일회성 변환기가 289건을 `[글](../폴더/문서.md#id)` 로 바꾸고, 같은 커밋에서 `inspectVault` 가 Phase 2 검사기로 제목·링크를 판정해 실패로 올린다. 옛 위키링크·블록 id·대상 해석 코드와 그 테스트·시드는 사라지고, `excerpt` 는 링크 표시문만 남긴다.

## Metadata

- **Complexity**: Large (위키 66개 문서 변환 + 가드 연결 + 레거시 삭제 + 시드·테스트 정리가 한 커밋. 코드 변경 파일은 20개 안팎)
- **Source PRD**: `docs/prds/markdown-links/prd.md`
- **PRD Phase**: 3 — 위키링크 변환과 가드 동시 전환
- **Estimated Files**: 위키 `wiki/**/*.md` 66 + 하네스 모듈 4~5 + 제품 모듈 3 + 테스트·시드 10 내외 + 리포트 스키마 1

---

## UX Design

N/A — 내부 변경. 소비자에게 보이는 변화는 wiki 응답 `md` 의 링크 형태, summary `excerpt` 값, 문서 `updated`·`generatedAt` 시각이다(전달 사항은 Phase 4).

---

## Mandatory Reading

| Priority | File                                                                              | Lines                                                    | Why                                                                                                 |
| -------- | --------------------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| P0       | `docs/prds/markdown-links/contract.md`                                            | §2 · §4 · §5 · §6 · AC9~AC14                             | 링크 해석·진단 8종·변환 규칙·excerpt·수용 기준                                                      |
| P0       | `docs/prds/markdown-links/P3.wikilink-conversion/research.md`                     | §3 코드 인벤토리 · §4 변환 규칙 · §5 가드 연결 · §6 커밋 | 삭제·수정·유지 표, 변환기 최종 규칙 10개, 연결 후보 A, 거버넌스 판정                                |
| P0       | `harness/wiki-documents/documentIntegrity.ts`                                     | `inspectVault` · `collectDeadlinks` 계열                 | 새 진단을 꽂을 자리와 교체될 옛 데드링크 집행                                                       |
| P0       | `harness/wiki-documents/documentMarkdown.ts` · `documentLinks.ts`                 | 공개 export                                              | `parseDocumentMarkdown`·`inspectDocumentMarkdown`·`buildLinkIndex`·`inspectDocumentLinks` 의 입출력 |
| P0       | `harness/enforce/__tests__/wikiDocuments.guard.test.ts`                           | 전체(108줄)                                              | 실제 위키 자동 집행과 리포트 출력                                                                   |
| P0       | `scripts/lib/derive.ts`                                                           | `deriveExcerpt` · `stripMarkdown` · 대상 해석 · 색인     | excerpt 교체와 삭제 대상                                                                            |
| P0       | `scripts/lib/parse.ts`                                                            | 위키링크·블록 id·슬러그 심볼                             | 삭제 대상과 유지 대상(`parseMarkdownFile`·`bodyLineOffset`)의 경계                                  |
| P1       | `scripts/lib/parseVault.ts`                                                       | `ParsedVault.context.derived`                            | 마지막 소비자 제거 뒤 정리할 반환                                                                   |
| P1       | `harness/wiki-documents/documentReport.ts` · `wiki-validation-report.schema.json` | 전체                                                     | `diagnostics` 추가 방식(strict 스키마)                                                              |
| P1       | `harness/wiki-documents/__tests__/documentEnforcement.test.ts`                    | `withProbe`                                              | 현재 `inspectVault` 를 스텁으로 바꾸므로 실제 연결 경로가 필요                                      |
| P1       | `scripts/test-utils/seedExampleVault.ts`                                          | `DOCUMENTS`·이동 커밋                                    | 시드 `[[…]]` 교체와 rename 계약                                                                     |
| P1       | `scripts/__tests__/servingCostProfile.invariant.test.ts`                          | 7개 실행 관측                                            | 조회 경로 로드 재검증                                                                               |
| P2       | `.claude/skills/sas-tdd-implement/references/lock-tests.md`                       | 판정·허용                                                | 값 재기입(잠금) 회피                                                                                |

## External Documentation

| Topic                  | Source                                                        | Key Takeaway                                                                                                     |
| ---------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 링크 목적지 문법       | CommonMark 0.31.2 §6.3                                        | `<>` 없는 목적지는 공백·제어문자를 못 가지고 괄호는 균형이어야 한다. 비 ASCII 의 퍼센트 인코딩은 강제하지 않는다 |
| 표 셀 안 파이프        | GitHub Flavored Markdown 명세 §4.10                           | 셀 안 `\|` 는 이스케이프한다. 인라인 스팬 안에서도 같다                                                          |
| 제목 id                | `Flet/github-slugger` README                                  | 입력은 제목 평문, `slug()` 는 중복을 추적하지 않는다. 변환 앵커는 접미사 없는 기본 `slug` 로 계산한다            |
| 리서치 근거(사실 기록) | `docs/prds/markdown-links/P3.wikilink-conversion/research.md` | 변환 시뮬레이션 289/289 통과·멱등, 가드 연결 설계, 거버넌스 판정 7건                                             |

---

## Patterns to Mirror

### 진단 수집·집행 순서

`inspectVault` 의 현재 실패 순서(커밋 규약 → 제외 허용치 0 → 데드링크 → 산출물 스키마 → 불변식)를 유지하고, 데드링크 자리를 새 진단(제목·링크)으로 바꾼다. 확인 가능한 진단은 정책 실패 **전에** 리포트(JSON·텍스트)로 먼저 쓴다(README 「문서 검사」). 새 진단은 기존 `excluded`(제외 사유 코드 `INVALID_FRONTMATTER`·`DUPLICATE_ID`·`ID_TAMPERED`)와 섞지 않고 `diagnostics` 로 분리한다.

### 가시 문서 기준

dev 는 draft 까지, prod 는 draft 를 뺀 `visibleDocs` 를 **출발 문서와 대상 색인 양쪽**에 쓴다. 색인 키는 `${relPath}.md`(`HeadDocument.relPath` 는 `wiki/`·`.md` 없는 경로), 대상 상태·h2~h6 의 비어 있지 않은 기본 id(`parseDocumentMarkdown(body, bodyLineOffset)` 결과)를 전달한다.

### 순수 검사기 / 얇은 집행 경계

`documentMarkdown.ts`·`documentLinks.ts` 는 순수 함수로 두고 파일 IO·Git 은 `documentIntegrity.ts` 쪽에서만 한다. 제품 경로(`scripts/**`)는 하네스·`headingIds`·파서를 import 하지 않는다(ESLint import zone·로드 관측). 그래서 `deriveExcerpt` 의 링크 표시문 추출은 `derive.ts` 안의 작은 상한 있는 추출기다.

### 테스트 모양

하네스 자체 회귀(`harness/wiki-documents/__tests__/`)는 합성 입력 + `it.each` 정상·위반 짝, 기대값은 리터럴이다. 파일 이름은 `대상.종류.test.ts`, 테스트 제목에 PRD 사례 ID(R·AC 번호)를 쓰지 않는다. 가드 연결 테스트는 최소 한 경로에서 **실제 `inspectVault`** 를 쓴다(스텁만 쓰면 연결 누락을 못 잡는다).

---

## Files to Change

### 위키 본문 (변환 대상)

| File           | Action | Justification                                                                                                                         |
| -------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `wiki/**/*.md` | UPDATE | 위키링크 289건을 가진 66개 문서의 본문만 바꾼다. frontmatter·id·경로·줄 수는 그대로(`wiki/dev/` 포함 총 67문서 중 변환 없는 1건 제외) |

### 하네스

| File                                                                                                 | Action | Justification                                                                                                       |
| ---------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------- |
| `harness/wiki-documents/documentIntegrity.ts`                                                        | UPDATE | `inspectVault` 에 제목·링크 진단 연결, 옛 `collectDeadlinks` 계열·`deadlinks` 옵션·`InspectionStats.deadlinks` 제거 |
| `harness/wiki-documents/documentLinks.ts`                                                            | UPDATE | disable 문서의 같은 문서 `#fragment` 경계 정리(검사 중인 문서의 실제 상태 사용)                                     |
| `harness/wiki-documents/documentReport.ts` · `scripts/schema/wiki-validation-report.schema.json`     | UPDATE | 리포트에 `diagnostics`(경로·줄·코드·사유·목적지) 추가. 스키마는 추가 키를 거부하므로 함께 바꾼다                    |
| `harness/enforce/__tests__/wikiDocuments.guard.test.ts`                                              | UPDATE | 새 진단을 환경·경로·줄·코드로 표시, 옛 `[[…]]` 재조립·경고 집계 제거                                                |
| `harness/wiki-documents/__tests__/documentIntegrity.options.test.ts` 외 연결 테스트                  | UPDATE | 옛 데드링크 옵션·동명 충돌 사례 삭제, 표준 링크 정상·위반 사례로 교체                                               |
| `harness/wiki-documents/__tests__/documentEnforcement.test.ts` · `documentGuidance.contract.test.ts` | UPDATE | `probe` 스텁 한계 보완(실제 `inspectVault` 경로 1건 이상), README `deadlink` 출력 라벨 단언 정리                    |

### 제품 코드·테스트·시드

| File                                                                                                                                                                            | Action | Justification                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scripts/lib/derive.ts`                                                                                                                                                         | UPDATE | `deriveExcerpt`·`stripMarkdown` 를 표준 링크 표시문 추출로 교체. 위키링크 대상·앵커 해석(`checkAnchorExists`·`resolveTargetPath`·색인 등) 삭제                                                   |
| `scripts/lib/parse.ts`                                                                                                                                                          | UPDATE | `Wikilink`·`WIKILINK_RE`·`extractWikilinks`·`extractBlockIds`·`slugifyHeading`·`withDedupSuffix`·`extractHeadingsWithLines`·`HeadingWithLine` 삭제. `parseMarkdownFile`·`bodyLineOffset` 은 유지 |
| `scripts/lib/parseVault.ts`                                                                                                                                                     | UPDATE | 마지막 소비자가 사라진 `context.derived` 정리(`context.headState` 는 테스트가 참조하므로 유지)                                                                                                   |
| `scripts/lib/__tests__/parse.test.ts` · `derive.test.ts` · `derive.contract.test.ts`                                                                                            | UPDATE | 위키링크·블록 id·슬러그 사례 삭제, excerpt 사례는 표준 링크로 교체, 비용(긴 입력·미종료) 테스트는 표준 링크 입력으로 교체                                                                        |
| `scripts/lib/__tests__/headingIds.contract.test.ts` · `scripts/test-utils/headingIdsModule.ts`                                                                                  | UPDATE | 제목 수집부를 평문 직접 수집으로 교체, 옛 슬러거 차이 비교 삭제(로더는 유지)                                                                                                                     |
| `scripts/test-utils/seedExampleVault.ts`                                                                                                                                        | UPDATE | 시드의 `[[…]]` 를 상대 링크로 교체(파일 이동 커밋 전후 모두 유효하게), 과거 피드 앵커 주석 정리, 피드가 건드리는 문서 집합 보존                                                                  |
| `scripts/__tests__/exampleVault.build.test.ts`·`readmePayloadShape.contract.source-scan.test.ts`·`build.contract.test.ts`·`schema.test.ts` 등 excerpt·옛 앵커를 기대하던 테스트 | UPDATE | MOC excerpt 기대값·`anchor null` 설명 갱신. 피드 필드 거부 테스트(`AN1`)는 유지                                                                                                                  |
| `README.md`                                                                                                                                                                     | UPDATE | **계약 테스트가 단언하는 부분만**(출력 라벨 `deadlink` 어휘 등) 이 커밋에서 맞춘다. 나머지 서술 개정은 Phase 4                                                                                   |

저장소에 **만들지 않는 것**: 변환기(`/tmp` 일회성), 새 의존성.

## NOT Building

- 변환기를 저장소에 남기지 않는다(재사용 요구가 생기면 그때 승격). knip·jscpd·ESLint 대상이 되는 것을 피한다.
- README 의 링크 작성법·제목 규칙·소비자 절, 작성 가이드 2종, `docs/memory` 결정 기록, 소비자 전달 사항은 Phase 4 다.
- 새 파서 의존성·새 진단 코드·`schemaVersion` 변경은 하지 않는다(summary·feeds·wiki 응답 스키마 불변).
- 링크 표시 글자를 파일명만으로 줄이는 개선은 하지 않는다(작성 글자 유지가 결정이다).
- 위키 내용 개정·`feed:` 발행·rename·frontmatter 수정·prettier 일괄 포맷은 변환 커밋에 섞지 않는다.
- 블록 id(`^id`)와 `^` 앵커는 지원하지 않는다(사용 0건, 폐기).
- 뮤테이션 테스트는 PR 직전에만 제안한다. push·PR 은 하지 않는다. 호스트(Windows) 동작과 소비자 렌더링은 검증하지 않는다.

---

## Step-by-Step Tasks

### Task 1: 사전 확정 (코드 변경 없음, 결과는 이 문서 `## Task 1 결과` 에 기록)

- **ACTION**: 구현 전에 아래를 직접 확인한다(단순 조사는 루나 위임 가능). 달라진 점은 해당 Task 를 고친다.
- **조사 항목**:
  1. 기준선: 작업 트리가 깨끗한지(사용자 소유 보호 설정 파일의 변경만 허용), 변환 입력 HEAD SHA, `wiki/` 문서 67건(active 66·disable 1·draft 6), 위키링크 289건과 유형별 건수(경로형 276·파일명만 11·같은 문서 2·앵커 9·표시 글자 8·표 행 안 24)를 읽기 전용 스크립트로 다시 센다.
  2. `inspectVault` 의 현재 실패 순서와 리포트 쓰기 시점, `documentEnforcement.test.ts` 의 `withProbe` 가 `inspectVault` 를 어디까지 스텁하는지, 실제 `inspectVault` 를 돌리는 최소 경로(임시 Git 저장소·합성 위키)를 확인한다.
  3. 리포트 스키마에 `diagnostics` 를 선택 속성으로 더하는 방식과 영향 파일(스키마·픽스처·리포트 계약 테스트·`formatReportText`)을 목록으로 만든다.
  4. 시드 예제 vault: `DOCUMENTS` 의 `[[…]]` 리터럴 위치와 이동 커밋(`DOC_HBM`→`DOC_HBM_MOVED`) 전후 경로를 읽고, 이동 전 트리와 이동 후 HEAD 에서 각각 유효한 상대 링크를 만들 수 있는지, rename 전용 커밋 계약(예제 17커밋)이 유지되는지 확인한다.
  5. `servingCostProfile` 의 허용 패키지 목록과 `headingIds` 로드 0건 단언이 `deriveExcerpt` 교체(파서 미사용)와 충돌하지 않는지 확인한다.
  6. 삭제 순서: `extractWikilinks`·`checkAnchorExists`·`resolveTargetPath`·`extractBlockIds`·`slugifyHeading`·`withDedupSuffix`·`extractHeadingsWithLines` 의 호출자를 `tsc` 로 다시 센다(리서치 인벤토리와 대조). 승인표·결속 장치(`rule-decisions.json`·`case-ids.json`·`inline.grants.json`·`restricted-messages`) 중 삭제될 검사를 가리키는 항목이 있는지 확인한다.
  7. README 와 계약 테스트의 결속: `documentGuidance.contract.test.ts` 등이 README 의 `deadlink` 출력 라벨·위키링크 서술을 단언하는지 확인하고, 이 커밋에서 맞춰야 할 최소 줄을 목록으로 만든다(나머지는 Phase 4).
  8. `documentLinks.ts` 의 두 경계: 검사 중인 문서가 `disable` 일 때 같은 문서 `#fragment` 를 어떻게 판정하는지(현재 `ownDocument.status` 는 `active` 고정), 일반 HTML 처리(현재 `<a>`·`<img>`·링크·id 속성만 위반)를 코드로 확인한다. HTML 은 유지, disable 문서의 같은 문서 fragment 는 대상이 `disable` 일 때와 같은 규칙(실패)으로 맞춘다.
- **VALIDATE**: 각 항목(1~8)의 결과가 `## Task 1 결과` 에 한 줄씩 있다.

### Task 2: 변환기 (저장소 밖 `/tmp`, 일회성) — GREEN 위임, 커밋 없음

- **ACTION**: `/tmp/sas-wiki-markdown-links/` 아래에 변환기를 만든다. 저장소에 파일을 두지 않는다. 담당은 `/cc-suite:implement`(솔 high). 작업 트리의 `wiki/` 를 읽는 기본 모드는 dry-run 이고 `--write` 를 줄 때만 쓴다.
- **IMPLEMENT** (규칙 10개, 근거는 리서치 §4.7 와 contract §5):
  1. frontmatter·펜스·들여쓰기 코드·인라인 코드 범위를 같은 길이 공백으로 가린 뒤 기존 위키링크 정규식(`/\[\[([^\]|#]+)?(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g`)으로 찾아 **원문**에서 치환한다.
  2. `\[[` 이스케이프·`![[` 임베드는 변환하지 않고 보고한다. `\|` 는 구분자 `|` 로 읽고 대상·앵커·표시는 trim 한다. 표 안의 이스케이프 없는 `[[a|b]]`(셀이 이미 갈라진 형태)는 변환하지 않고 경고로 낸다(현재 0건).
  3. 대상: 위키 기준 전체 경로 정확 일치 → 유일한 파일명 순. 미해석·동명 충돌은 변환하지 않고 오류로 낸다.
  4. 앵커 3단계(대상 문서 h2~h6): ① 새 id 와 정확 일치 ② `slug(앵커)` 일치 ③ 옛 `slugifyHeading(앵커)` 가 가리키는 제목을 줄 번호로 매핑. 모두 실패하면 오류. **새 앵커 값은 항상 대상 제목 평문에서 `headingIds.slug` 로 계산한 id**. `^블록id`·disable 대상 앵커는 오류. 옛 `slugifyHeading` 은 변환기 안에 **복제**한다(Task 5 에서 저장소 함수를 지우므로).
  5. 링크 글자: `|표시` 가 있으면 표시 글자, 없으면 작성한 글자 그대로, 같은 문서(`[[#앵커]]`)도 작성한 글자(`#앵커`)를 라벨로 쓴다(`[#갱신-트리거](#갱신-트리거)`, 대상 제목 평문으로 바꾸지 않는다). 글자 안의 `\ [ ] * _ ` < ~`와`&이름;`형태의`&`는`\` 이스케이프, **표 셀 안에서는 `|` → `\|`**.
  6. 목적지: 원본 문서 폴더 기준 `path.posix.relative` + `.md`(`./` 없음), 세그먼트별 퍼센트 인코딩(공백·`%`·`#?[]()<>\"'|^{}&+*~!;:@=,$`·제어문자만, 한글·`·` 는 그대로), 앵커가 있으면 `#새id`. 같은 문서는 `(#새id)`.
  7. 변환 직후 만든 링크를 mdast 로 다시 읽어 링크가 정확히 1개 파싱되고 목적지·fragment·글자가 의도와 같은지 자체 검사한다(검사기는 파싱되지 않은 텍스트를 지나치므로 필수). 표 행은 비이스케이프 `|` 개수와 mdast 셀 수가 변환 전후 같아야 한다(열 수 보존).
  8. 전 문서 변환 뒤 Phase 2 검사기(`harness/wiki-documents/` 의 실제 export 를 절대 경로로 import)로 dev(67문서)·prod(61문서)를 모두 재검증한다. 진단 0건이어야 한다.
  9. 2차 실행은 변경 0건이어야 한다(멱등).
  10. 오류가 1건이라도 있으면 파일을 쓰지 않는다. 오류·미변환 목록은 변환 전에 낸다.
- **출력**: dry-run 표(문서 | 변환 | 경로형 | 파일명 | 같은문서 | 앵커 | 변경 줄 | 오류, 합계 289)와 건별 목록(소스 파일:줄 · 원문 → 새 링크 · 경로·제목 매칭)을 `/tmp` 에 저장한다.
- **GOTCHA**: 임시 스크립트는 저장소 안에 두지 않는다. 변환기는 `wiki/` 파일만 쓰고 frontmatter·줄 수·개행(LF)·마지막 개행을 보존한다. 제목 줄 안 위키링크는 현재 0건이다(제목이 바뀌면 id 가 연쇄 변경되므로 발견 시 오류로 낸다). 보호 설정 파일의 경로 문자열을 프롬프트에 쓰지 않는다.
- **VALIDATE**: dry-run 합계 289(276/11/2/9/8/24)·경로 방향(`../` 시작 274·같은 폴더 11·하위 2, 공백 경로 9)·같은 문서 2건의 라벨(`#앵커` 그대로)·앵커 3건 변경(`교차-투자중복-관계` 2건, `xaix-corp-합병이-선례가-되지-못하는-이유` 1건)·오류 0건·dev/prod 재검증 진단 0건·멱등 확인·합성 fixture 자체 시험(표 셀·한 줄 여러 개·코드 구간·이스케이프·앵커 3단계)이 변환기 출력에 있다. 변환기 시험용 음성 대조군(앵커를 옛 슬러그로 되돌리면 3건 실패, `../` 하나 빼면 대량 실패, `.md` 를 빼면 대량 실패)을 확인한다.

### Task 3: 가드 연결 — RED → GREEN (하네스)

#### RED

- **ACTION**: 구현보다 먼저 실패하는 하네스 자체 회귀 테스트를 쓴다(합성 위키, 실제 `inspectVault` 사용). 커밋은 `test(P3)`.
- **테스트 케이스**:
  - 정상 위키(올바른 상대 경로·제목·같은 문서 `#id`·disable 대상 문서 링크·외부 https)는 진단 0건이고 통과한다.
  - 위반: 위키링크 잔존, 금지 스킴, 목적지 형식 오류(내부 쿼리 `[글](a.md?x=1)`·빈 fragment `[글](a.md#)`), 없는 문서, 없는 앵커, 본문 h1, 중복 id, 빈 id 가 각각 실패하고(진단 8종 전부) 리포트의 `diagnostics` 에 `{path, line, code, message, destination?}` 로 남는다. 사람용 출력은 `경로:줄 → 목적지 (사유)` 형식이다. 진단은 정책 실패 **전에** JSON·텍스트로 쓰인다.
  - dev/prod: 공개 문서가 draft 문서를 가리키면 dev 는 통과, prod 는 `LINK_TARGET_MISSING`. draft 문서는 출발 문서로도 prod 에서 검사하지 않는다.
  - 새 진단은 `excluded`(제외 사유 3종)·`summary.included/excluded` 집계와 섞이지 않는다. 기존 제외 사유 흐름은 그대로다.
  - 리포트 스키마: `diagnostics` 가 있는 리포트와 없는 리포트(과거 형태)를 모두 읽는다. 알 수 없는 키는 여전히 거부한다.
  - 옛 데드링크 옵션(`deadlinks` 정책·`ignore`·basename 동명 충돌)과 `stats.deadlinks` 는 없다. 유효·누락·같은 문서·우선순위 사례는 표준 링크로 교체한다.
  - `documentLinks`: 검사 중인 문서가 `disable` 일 때 같은 문서 `#fragment` 는 대상 `disable` 규칙과 같게 실패한다. 반대 짝(active 문서의 같은 문서 `#id` 는 통과)도 단언한다.
  - 실제 위키 가드(`wikiDocuments.guard.test.ts`): 새 진단을 환경·`경로:줄 → 목적지 (사유)`·코드로 표시하는 출력 계약. 이 테스트의 실제 위키 통과는 Task 6 에서 확인한다.
- **MIRROR**: 하네스 자체 회귀의 테스트 모양, 임시 Git 저장소를 만드는 기존 `inspectVault` 테스트.
- **GOTCHA**: 사례 ID 를 제목에 쓰지 않는다. 기대값은 리터럴. 변경 전부터 통과하는 단언이 없어야 한다. 잠금 테스트를 만들지 않는다. `probe` 만 쓰면 연결 누락을 못 잡으므로 실제 `inspectVault` 경로를 최소 하나 둔다.
- **VALIDATE**: 사본에서 새·변경 테스트만 실행 → 실패 사유가 모두 「새 동작 미구현」.

#### GREEN (커밋하지 않고 Task 6 의 한 커밋에 포함)

- **ACTION**: RED 를 통과시키는 구현. 실제 위키는 아직 변환 전이므로 실제 위키 가드는 이 시점에 실패해도 된다.
- **IMPLEMENT**:
  - `auditHeadDocState` 이후 `visibleDocs` 각 문서의 본문을 `parseDocumentMarkdown(doc.body, doc.bodyLineOffset)` 로 한 번 파싱한다. 작성 진단(`inspectDocumentMarkdown`)과 링크 진단(`inspectDocumentLinks`, 색인은 `buildLinkIndex` 에 `${relPath}.md`·상태·h2~h6 기본 id)을 합쳐 진단 목록을 만든다. 실패 판정은 기존 순서 사이(커밋 규약 → 제외 허용치 0 → 본문·링크 → 산출물)에 끼운다.
  - `documentReport.buildReport`·스키마·`formatReportText` 에 `diagnostics` 를 더한다(선택 속성).
  - `documentLinks.ts` 의 같은 문서 fragment 경계 정리(검사 중인 문서의 실제 상태 전달). 색인은 호출자가 문서 경로의 유일성을 보장한다는 가정이므로 `inspectVault` 는 파일 경로(유일)로 색인을 만든다.
  - `inspectVault` 가 `LINK_*` 4종의 첫 소비 지점이 되므로, 이 코드들이 `documentMarkdown.ts` 의 코드 유니온에 선언된 위치(Phase 2 결정으로 이 phase 에 넘긴 재검토 항목)를 점검해 옮길지 유지할지 사유와 함께 커밋 본문에 기록한다.
  - 옛 `collectDeadlinks` 계열·`gateDeadlinks`·`formatDeadlinks`·`deadlinks` 옵션·`stats.deadlinks` 는 **마지막 호출자가 사라지는 Task 5 에서** 지운다(이 Task 에서는 새 경로가 옛 경로를 대체하도록 호출만 끊는다).
- **GOTCHA**: 본문 위반을 `judgeDocs` 의 제외 사유에 넣지 않는다(제외 판정 의미가 바뀐다). 가시 문서 기준을 출발·대상 양쪽에 쓴다. 억제 주석을 쓰지 않는다. 입력을 바꾸지 않는다.
- **VALIDATE**: RED 테스트 통과, `typecheck`, 변경 파일 `eslint`·`prettier`.

### Task 4: excerpt 전환과 시드 — RED → GREEN (제품 코드, Task 3 과 병렬 가능)

#### RED

- **ACTION**: 커밋은 `test(P3)`.
- **테스트 케이스**(합성 입력, 리터럴 기대):
  - `deriveExcerpt`: `[표시](../a.md#id)` → `표시`, 표시문 안 이스케이프(`\|`·`\]`), 한 줄에 링크 여럿, 목적지에 괄호·`%20` 이 든 링크, 외부 `[글](https://example.com/a?b#c)` → `글`, 이미지 `![alt](x)` 와의 구분, 링크 원문 `](` 이 결과에 남지 않는다. 기존 계약(불릿·강조·각주·160자 상한·disable 스텁)은 그대로다.
  - 비용: 긴 표시문·긴 목적지·종료되지 않은 `[글](` 입력에서도 구문 인식 한도(256) 안에서 끝난다(상한이 있다는 것을 입력 길이로 보이는 함수 시험, 시간 측정 아님).
  - 시드 예제 vault: 변환된 링크가 최종 HEAD 트리에서 유효하고(이동 전 중간 커밋 트리의 링크 유효성은 보장하지 않는다), 이동 커밋이 `git mv` 만 담는 rename 전용이라는 점이 이동 커밋의 변경 목록 단언으로 확인된다(기존 테스트는 rename 존재만 본다). 빌드 산출물의 MOC excerpt 기대값은 표시문만 남는다.
- **GOTCHA**: 옛 위키링크 excerpt 사례를 새 기대로 맞추기만 하지 말고(값 재기입) 새 계약의 정상·위반 짝으로 쓴다.
- **VALIDATE**: 사본에서 새·변경 테스트만 실행 → 실패 사유가 「새 동작 미구현」.

#### GREEN (커밋하지 않고 Task 6 에 포함)

- **IMPLEMENT**: `derive.ts` 의 `stripMarkdown`/`deriveExcerpt` 에서 위키링크 분기를 지우고 `[표시](목적지)` → `표시` 로 줄이는 **작은 상한 있는 추출기**를 둔다(파서 미사용, `harness`·`headingIds` import 금지, 정규식은 절마다 상한을 두고 링크 검사에 재사용하지 않는다). 시드 `DOCUMENTS` 의 `[[…]]` 를 이동 전·후 모두 유효한 상대 링크로 바꾼다.
- **GOTCHA**: summary 경로에 새 패키지를 로드하면 `servingCostProfile` 의 허용 목록 관측이 깨진다. 표준 라이브러리·기존 코드만 쓴다.
- **VALIDATE**: RED 통과, `typecheck`, `eslint`·`prettier`, 시드 기반 빌드 테스트.

### Task 5: 레거시 삭제 — GREEN 만 (커밋하지 않고 Task 6 에 포함)

- **ACTION**: Task 3·4 가 호출을 새 경로로 돌린 뒤, 마지막 호출자와 export·테스트·시드를 **같은 변경**에서 지운다. `parse.ts`·`derive.ts`·`parseVault.ts` 는 파일 전체를 지우지 않는다(다른 호출자가 있다).
- **IMPLEMENT**:
  1. `documentIntegrity.ts`: `collectDeadlinks`·`collectDocumentDeadlinks`·`gateDeadlinks`·`formatDeadlinks`·`deadlinks` 옵션·`InspectionStats.deadlinks` 삭제.
  2. `parseVault.ts`: `context.derived`(대상 색인 반환) 삭제, `context.headState` 는 유지.
  3. `derive.ts`: `checkAnchorExists`·`resolveTargetPath`·`buildBasenameIndex`·`makeTargetResolver`·`pathToDoc` 계열·대상 해석 타입·색인 생성 삭제. `DerivableDocument.filePath`(블록 id 오류 메시지 전용 선택 필드)도 호출자와 함께 정리한다.
  4. `parse.ts`: `Wikilink`·`WIKILINK_RE`·`extractWikilinks`·`extractBlockIds`·`slugifyHeading`·`withDedupSuffix`·`extractHeadingsWithLines`·`HeadingWithLine` 삭제.
  5. 테스트: `parse.test`·`derive.test`·`derive.contract.test` 의 위키링크·블록 id·슬러그·`pathToDoc` 사례 삭제(독립 계약인 불릿·강조·각주·160자·disable 스텁은 유지), `headingIds.contract.test` 의 옛 슬러거 차이 비교 삭제와 제목 평문 직접 수집, 폐기 필드 거부 테스트(`AN1`)·`failClosed.test` 의 `context.headState` 참조는 유지.
  6. 삭제된 검사를 가리키는 승인표 항목이 있으면(Task 1-6) 같은 변경에서 갱신한다. 승인표를 잠금 목적으로 늘리지 않는다.
  7. README 는 계약 테스트가 단언하는 줄만 맞춘다(Task 1-7).
- **GOTCHA**: 순서가 틀리면 `tsc`·`knip`·`lint:strict` 가 깨진다(마지막 호출자를 없앤 변경에 export 삭제를 포함). 삭제를 막는 값 재기입 테스트를 만들지 않는다.
- **VALIDATE**: `typecheck`·`knip`·`lint:strict`·`dup:report` 초록. 삭제 심볼의 잔존 참조 0건(대상 파일을 좁혀 `grep`).

### Task 6: 변환 적용과 원자 커밋 (오케스트레이터)

- **ACTION**: Task 3~5 의 GREEN 변경이 작업 트리에 있는 상태에서 변환을 적용하고 전체를 검증한 뒤 **`feat(P3)` 한 커밋**으로 남긴다.
- **절차**:
  1. 작업 트리 상태를 확인한다(GREEN 변경 + 사용자 소유 보호 설정 파일의 변경만). 변환 입력 SHA 를 기록한다.
  2. 변환기 dry-run → 표를 Task 2 의 기대(289·앵커 3건·오류 0)와 대조.
  3. `--write` 로 적용 → 2차 실행 변경 0건 확인.
  4. 변경 범위 확인: `git diff --stat` 이 `wiki/**/*.md` 66개 + 코드·테스트·스키마·시드·README(최소)뿐이고, 위키 diff 에 frontmatter 줄 변경·줄 수 변화·rename 이 0건이다(변경 줄은 위키링크가 든 줄뿐).
  5. 검증: 사본 실행기로 `test:strict`(실제 위키 집행 포함)와 `test:harness:strict`(자체 회귀 포함)를 순차로. 이어 `typecheck`·`lint:strict`·`format:check`·`knip`·`dup:report`·`secretlint`. `servingCostProfile` 7개 실행의 로드 관측(허용 목록 밖 로드 0, `headingIds` 로드 0)을 확인한다.
     - 이어서 `pnpm run build`(prod)와 `pnpm run build-dev` 로 summary → feeds 산출물을 만들고 `cache/summary.prod.json`·`cache/feeds.prod.json` 이 strict 스키마·`sourceCommit` 일치를 통과하는지 확인한다(CI 의 `build` 단계와 같다).
     - 로드 관측은 `servingCostProfile` 의 모든 실행(summary 정상 stdout·`--out`, feeds stdout·`--out`, wiki 정상)에서 `headingIds.ts`·`harness/wiki-documents/*` 로드 0, 허용 목록 밖 패키지 로드 0, 각 실행의 `unexpectedNodeModuleUrls` 빈 배열이어야 한다.
     - 실제 위키의 dev/prod summary `excerpt` 전수에 `](`·`[[` 가 0건임을 확인한다(변환으로 바뀌는 12개 문서와 기존 외부 링크 32개 포함).
     - 변환 전후 dev/prod summary 의 `updated`·`generatedAt` 이 바뀐 문서 수를 비교해 기록한다(Phase 4 소비자 전달 입력, 커밋 본문에 남긴다).
  6. `sas-audit-code --mini --regression none` 으로 GREEN 코드 diff 를 감사(스코프: 아직 커밋하지 않은 코드 변경. 위키 `.md` 는 감사 대상이 아니며 변환 검증은 위 절차가 맡는다). 지적은 「지적 처리 기준」으로 판정·수정한다.
  7. 커밋 `feat(P3): …`. 본문에 변환 입력 SHA·변환 건수(유형별)·표 행 안 건수·앵커 3건 변경·dry-run 과 실제 diff 의 일치·전후 진단(변환 전 `WIKILINK_REMAINS` 289 → 0)을 적는다. `feed:` 접두사를 쓰지 않고 보호 설정 파일은 스테이징하지 않는다. 저장소 밖 딥링크는 제목 id 변경(227개)으로 끊길 수 있으나 이 저장소에서 확인할 수 없다는 점도 보고에 적는다.
- **GOTCHA**: 변환은 본문만 바꾼다(id·경로 보존, `created` 유지, `updated` 는 이 커밋 시각이 된다 — 히스토리 재작성이 금지라 피할 수 없고 Phase 4 에서 소비자에게 전달한다). 커밋 훅이 id 를 확인하므로 frontmatter 를 건드리지 않는다. 위키는 prettier 제외이므로 포맷하지 않는다.
- **VALIDATE**: 커밋 후 같은 트리에서 `test:strict`·`test:harness:strict` 초록, 위키링크 0건, 새 링크의 대상·앵커 누락 0건. 이어서 커밋 자체를 독립 사본(`/tmp` 의 `git clone` 후 사본 실행기)에서 `test:strict`·`test:harness:strict` 로 한 번 더 검증한다. 독립 사본을 만들 수 없으면 미검증으로 보고한다.

---

## Testing Strategy

### 하네스 자체 회귀 (Task 3)

| Test                           | Input                                             | Expected Output                                        | Edge Case? |
| ------------------------------ | ------------------------------------------------- | ------------------------------------------------------ | ---------- |
| 정상 위키                      | 상대 링크·같은 문서 `#id`·disable 대상·외부 https | 진단 0건, 통과                                         | -          |
| 위키링크 잔존                  | `[[대상]]`                                        | `WIKILINK_REMAINS`, 리포트 `diagnostics` 에 경로·줄    | -          |
| 없는 문서·앵커                 | `[글](없음.md)`·`[글](a.md#없음)`                 | `LINK_TARGET_MISSING`·`LINK_ANCHOR_MISSING`            | -          |
| 목적지 형식                    | `[글](a.md?x=1)`·`[글](a.md#)`                    | `LINK_DESTINATION_INVALID`                             | -          |
| 금지 스킴                      | `[글](javascript:x)`·`//host`                     | `LINK_SCHEME_INVALID`                                  | -          |
| 제목 규칙                      | h1·중복 id·빈 id                                  | `HEADING_H1`·`HEADING_ID_DUPLICATE`·`HEADING_ID_EMPTY` | -          |
| draft 대상                     | 공개 → draft 링크                                 | dev 통과, prod `LINK_TARGET_MISSING`                   | ✔          |
| disable 문서의 같은 문서 `#id` | disable 문서 안 `[글](#제목)`                     | 실패(대상 disable 규칙과 같음). active 문서는 통과     | ✔          |
| 리포트 호환                    | `diagnostics` 가 있는/없는 리포트, 알 수 없는 키  | 앞 둘은 통과, 알 수 없는 키는 거부                     | ✔          |

### 제품 테스트 (Task 4)

| Test                 | Input                                | Expected Output                            | Edge Case? |
| -------------------- | ------------------------------------ | ------------------------------------------ | ---------- |
| 링크 표시문          | `[표시](../a.md#id)`                 | `표시`, `](` 미노출                        | -          |
| 이스케이프·여러 링크 | `[a\|b](x.md)`·한 줄 3개             | 표시문 모두, 순서 유지                     | ✔          |
| 상한                 | 256자 초과 표시문·종료 안 된 `[글](` | 한도 안에서 끝남, 입력 그대로 남음         | ✔          |
| 시드 HEAD·이동 커밋  | 최종 HEAD 트리·이동 커밋의 변경 목록 | HEAD 에서 링크 유효, 이동 커밋은 rename 만 | ✔          |

### Edge Cases Checklist

- [ ] 표 셀 안 링크(`|` 이스케이프)와 표시 글자 8건
- [ ] 한 줄 여러 링크(19줄)·인용·목록 안 링크
- [ ] 공백·`·`·`.` 이 든 경로의 퍼센트 인코딩(공백 11·`.` 3·`·` 1)
- [ ] 앵커 3건 변경(`·` 때문), 같은 앵커 6건 유지, 같은 문서 2건
- [ ] 제목 줄·강조·링크 텍스트 안 위키링크(현재 0건 — 발견 시 오류)
- [ ] 변환 후 줄 수·개행·frontmatter 보존
- [ ] dev(67문서)·prod(61문서) 양쪽 진단 0건

---

## Validation Commands

### Static Analysis

```bash
pnpm run typecheck
pnpm run lint:strict
pnpm run format:check
pnpm run knip
pnpm run dup:report
```

EXPECT: 모두 통과(억제 주석 없음)

### 관련 테스트 (사본 실행기, 동시에 두 개 돌리지 않는다)

```bash
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/workspace
pnpm exec common-ts replica sync --dest /tmp/sas-wiki/test --run "sh -c 'pnpm install --offline --frozen-lockfile --ignore-scripts && pnpm exec vitest run --project harness-self <파일들>'"
```

EXPECT: 새·변경 테스트 통과(프로젝트는 `harness-self`·`harness-enforce`·`scripts` 중 해당 파일의 것)

### Full Test Suite (Task 6, 순차)

```bash
pnpm run test:strict
pnpm run test:harness:strict
```

EXPECT: 실제 위키 집행 포함 초록, 하네스 커버리지 하한(문장 96·분기 90·함수 98·줄 97) 유지

### Manual Validation

- [ ] dry-run 표와 실제 diff 의 건별 일치, 재실행 변경 0건
- [ ] 변환 커밋의 위키 diff 가 본문 링크 줄뿐(frontmatter·줄 수 불변)
- [ ] `servingCostProfile` 관측: `headingIds`·허용 목록 밖 패키지 로드 0

---

## Acceptance Criteria

- [ ] Task 1~6 완료, 모든 검증 초록(contract AC9·AC10·AC11·AC12·AC13)
- [ ] 위키링크 0건, 새 링크의 대상·앵커 누락 0건, 새 실패 조건이 모두 0건으로 통과
- [ ] `excerpt` 에 `](` 가 노출되지 않고 정규식에 상한이 있다
- [ ] 위키링크·블록 id·대상 해석 코드와 그 테스트·시드가 삭제되고 `tsc`·`knip` 이 통과(README 서술 개정은 Phase 4)
- [ ] 조회 CLI 가드 불변(로드 관측)
- [ ] 변환 커밋이 단독이고 `feed:` 접두사가 없으며 보호 설정 파일을 건드리지 않았다
- [ ] 최종 상태에서 contract AC14(실제 가드 초록)가 성립한다. 이탈 1건: RED 커밋(`test(P3)`)은 구조상 실패 테스트를 포함하며(앞선 phase 와 같은 관행), 하네스 회귀(`harness-self`)는 사전 검사의 `test:strict` 범위 밖이다. 제품 쪽 RED(excerpt)는 원격 반영 전 끝 상태에서 초록이 된다. 판정은 이 phase 의 끝 상태와 위 독립 사본 검증으로 한다.

## Completion Checklist

- [ ] 변환기는 저장소에 없다
- [ ] 코드 주석에 PRD·plan 같은 임시 문서 참조가 없다
- [ ] 억제 주석·검사 제외·규칙 비활성화가 없다
- [ ] 테스트 제목에 PRD 사례 ID 가 없고 기대값은 리터럴이며 잠금 테스트가 없다
- [ ] `docs/` 의 사람용 문서(README 서술 개정·작성 가이드·memory)는 Phase 4 로 남겼다
- [ ] 뮤테이션은 돌리지 않았다

## Risks

| Risk                                                                        | Likelihood | Impact | Mitigation                                                                                                                                                                                            |
| --------------------------------------------------------------------------- | ---------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 변환기 오변환이 검사기의 맹점(파싱되지 않은 텍스트)으로 통과한다            | M          | H      | 변환기가 만든 링크를 mdast 로 재독해 자체 검사하고 dry-run 표와 실제 diff 를 대조한다                                                                                                                 |
| 한 커밋이 커서 리뷰가 어렵다                                                | H          | M      | dry-run 표·건별 목록·위키 diff 가 본문 링크 줄뿐이라는 기계 검증을 커밋 본문에 남긴다. 코드와 위키 diff 를 구분해 읽게 한다                                                                           |
| 시드 vault 의 이동(rename) 때문에 이동 전 중간 트리에서 상대 링크가 끊긴다  | M          | L      | 다른 문서가 HBM 을 가리키는 링크는 이동 전후 경로가 달라 한 링크로 양쪽을 만족할 수 없다. 가드는 HEAD 트리만 검사하므로 HEAD 기준으로 쓰고, 이동 커밋이 rename 전용으로 남는 계약만 단언으로 보강한다 |
| 삭제 순서 오류로 중간 상태에서 `tsc`·`knip` 이 깨진다                       | M          | L      | 호출 전환과 마지막 호출자·export 삭제를 같은 변경에 둔다. 작업 트리에서 `typecheck`·`knip` 을 반복 확인한다                                                                                           |
| 66개 문서의 `updated` 가 변환 커밋 시각으로 바뀐다                          | H          | L      | 피할 수 없음(히스토리 재작성 금지). Phase 4 소비자 전달 사항에 남긴다                                                                                                                                 |
| 제목 id 227개가 변경돼 저장소 밖 딥링크가 끊길 수 있다                      | L          | L      | 변환기가 앵커를 대상 제목에서 재계산한다. 저장소 밖 링크는 확인할 수 없으므로 보고에 남긴다                                                                                                           |
| excerpt 추출 정규식이 긴·종료 안 된 입력에서 느려진다                       | L          | M      | 절마다 상한(구문 인식 256)·탐색 범위 제한, 비용 테스트를 둔다                                                                                                                                         |
| `harness-self` 는 자동 게이트에 없어 가드 변경 회귀를 pre-push 가 못 잡는다 | M          | M      | Task 6 에서 `test:harness:strict` 를 직접 실행한다                                                                                                                                                    |
| 호스트(Windows)·소비자 렌더링은 검증되지 않는다                             | -          | L      | 미검증으로 보고한다                                                                                                                                                                                   |

## Notes

- **SAS Research 요약**(전체는 같은 폴더 `research.md`): ① 변환 시뮬레이션은 위키링크 289건 전량이 Phase 2 검사기를 통과하고 멱등이다(dev 67문서 1,287링크·prod 61문서 1,276링크 진단 0건, 변환 전 기준선은 `WIKILINK_REMAINS` 289건뿐). ② 사실 정정: 위키 문서는 67건(active 66·disable 1)이고, `[[환율-체제#달러인덱스dxy-메커니즘]]` 앵커는 현재 깨져 있지 않다(새 id 가 같다). 새 id 로 바꿔야 하는 앵커는 `·`(U+00B7)가 든 3건이다. ③ 거버넌스(`sas-governance-guide`): 변환기는 저장소 밖 `/tmp`, 변환·가드·excerpt 는 원자 전환, 삭제는 호출 전환 뒤 마지막 호출자와 함께, 본문만 바꾸면 id 불변성은 안전(`updated` 만 이동), `feed:` 금지는 phase 정책(저장소 전역 규약 아님), pre-push 는 현재 작업 트리를 검사하므로 「커밋마다 초록」은 독립 트리에서 확인해야 하고 `harness-self` 는 자동 게이트 밖이다. ④ 가드 연결은 `inspectVault` 안 환경별 수집(후보 A)을 권장하고 리포트에 `diagnostics` 를 더한다.
- **이번 plan 이 따른 확정 사항(재결정 아님, 근거는 PRD·contract·architecture)**: 변환·가드 한 커밋, 누락·잔존 모두 실패, 링크 글자는 작성한 글자 그대로(같은 문서 링크도 `[#갱신-트리거](#갱신-트리거)` — architecture 의 예시), 경로는 문서 기준 상대·`.md`, 같은 문서는 `#id`, 공백 `%20`, HTML 은 링크·id 만 위반(현재 유지), 변환기는 `/tmp/sas-wiki-markdown-links/` 일회성(PRD 미결 질문 「변환기 수명」을 이 plan 이 이것으로 닫는다).
- **이 plan 이 정한 사항(작고 되돌릴 수 있어 사용자 확인 없이 정했고 완료 보고에서 알린다)**: ① 리포트 스키마에 선택 속성 `diagnostics` 추가(내부용 스키마라 상류 계약이 아니다), ② 퍼센트 인코딩은 한글·`·` 를 그대로 두고 공백 등 예약 문자만 인코딩하는 최소 방식(CommonMark 가 비 ASCII 의 퍼센트 인코딩을 강제하지 않고 289/289 통과), ③ 변환 커밋이 문서 `updated`·summary `generatedAt` 을 변환 커밋 시각으로 일제히 바꾸는 것을 수용한다(히스토리 재작성 금지라 피할 수 없다. PRD 미결 질문 「변환 커밋 시각의 소비자 가시 영향」은 이것으로 닫고 소비자 전달은 Phase 4).
- **Phase 4 로 이월하는 PRD 미결 질문**: 중복 접미사(`-1` 대 소비자 복사본 `-2`), 비활성 문서 앵커·내부 쿼리·참조 링크의 소비자 확인. 이 phase 는 저장소 안 집행만 다루고 소비자 렌더링은 확인하지 않는다.
- **리서치 한계**: 리서치는 실제 가드·`tsc`·`knip`·전체 Vitest 를 실행하지 않았고(순수 검사기 실행과 읽기 전용 조사만), 소비자 렌더링은 확인하지 못했다. 그래서 「커밋별 초록」과 삭제 순서의 최종 확인은 Task 5·6 의 실행 검증이 맡는다.
- **작업 제약 재확인**: 원격 반영·PR 금지, 이력 재작성(rebase·squash·amend·force)·훅 우회·억제 주석 금지, 보호 설정 파일은 읽거나 수정하거나 스테이징하지 않는다.
- **GREEN 커밋은 하나다**: PRD 결정(변환과 가드 전환은 한 커밋)에 따라 Task 3~5 의 GREEN 변경은 중간 커밋 없이 작업 트리에 두고 Task 6 에서 변환과 함께 `feat(P3)` 한 커밋으로 남긴다. RED 커밋(`test(P3)`)만 앞서 만든다. 리서치가 제안한 3단계 절충안(검사기 연결 → 변환 → 집행 켜기)은 PRD 결정과 달라 채택하지 않았다.
- **후속 후보(이번 범위 밖, 사용자 판단 필요)**: 검사기는 링크로 파싱되지 않는 텍스트(예: 공백을 인코딩하지 않은 `[글](a b.md)`)에 진단을 내지 않는다. 변환기는 자체 검사로 막지만 이후 작성자가 직접 쓰는 링크에는 같은 맹점이 있다. 대응(`](` 패턴 탐지)은 Phase 2 모듈과 contract 를 건드리므로 이 phase 에서는 하지 않고 완료 보고에서 사용자에게 묻는다.
- **PRD 정정 1건**: Phase 3 상세의 「Phase 2 조사 입력」이 말한 "알려진 깨진 앵커 `[[환율-체제#달러인덱스dxy-메커니즘]]` 를 변환 때 새 id 로 고친다"는 사실과 다르다(현재 깨져 있지 않다). 이 plan 의 커밋에서 PRD 문구를 정정한다.

## Task 1 결과

조사 주체는 Codex 루나(high, 읽기 전용)이고, 시드·삭제 순서 등 설계에 걸린 항목은 메인이 확인했다. Serena 심볼 조회는 보호 훅에 차단돼 6번은 `rg` 호출 참조로 대신했다(심볼 참조 수가 아니라 텍스트 참조다).

1. **기준선**: HEAD `85545c5e7b9a3244508d241d80b36a30804ba162`, 작업 트리 변경은 사용자 소유 보호 설정 파일 하나뿐. 문서 67(활성 66·비활성 1, draft 6은 활성 문서의 `draft: true` 표기), 위키링크 289(경로형 276·파일명만 11·같은 문서 2, 앵커 9·표시 글자 8·표 행 안 24)로 계획값과 일치.
2. **`inspectVault`**: 이력·문서·파생·피드를 모은 뒤 리포트를 먼저 쓰고 `onReport` 를 부른 다음 커밋 규약 → 제외 → 데드링크 → 피드 억제·누락 → payload 스키마 → 불변식 순으로 검사한다(`documentIntegrity.ts:96·106·119`). `documentEnforcement.test.ts` 의 `withProbe` 는 `documentIntegrity.ts` 를 합성 구현으로 통째로 대체한다(14·46행). 실제 `inspectVault` 를 돌리는 최소 경로는 `scripts/test-utils/tmpGitVault.ts` 의 `initVault`·`writeDoc`·`commit` 이고 `documentIntegrity.integration.test.ts`(30·127행)가 같은 방식으로 호출한다. Task 3 RED 의 실제 경로는 이것을 쓴다.
3. **리포트 `diagnostics`**: 스키마(`required` 는 그대로, 선택 속성 추가), `documentReport.ts` 의 `buildReport`(44행)·`formatReportText`(72행), 테스트·픽스처 `documentReport.test.ts`·`documentReport.contract.test.ts`·`scripts/__tests__/deadValues.guard.test.ts`(`REPORT_ENVELOPE`)·`wikiDocuments.guard.test.ts`·`documentGuidance.contract.test.ts` 와 README 경고 라벨 블록이 영향 범위다.
4. **시드 vault**: `DOCUMENTS` 의 위키링크 리터럴은 `seedExampleVault.ts` 117·138·150~157·198·235행. HBM 은 12번째 예제 커밋에서 `concept/HBM` → `tech/HBM` 으로 `git mv` 된다(345행). **결정**: 다른 문서가 HBM 을 가리키는 링크는 이동 전(`../concept/HBM.md`)·후(`../tech/HBM.md`) 경로가 달라 한 링크로 양쪽을 만족할 수 없고 가드는 HEAD 트리만 검사하므로, 링크는 최종 HEAD 기준으로 쓴다. HBM 문서 안에서 나가는 링크는 폴더 깊이가 같아 양쪽 모두 유효하다. 기존 rename 테스트는 rename 존재만 단언하고 이동 커밋이 rename 만 담는지는 단언하지 않으므로 Task 4 RED 에 그 단언을 더한다. 예제 커밋 17개(루트 포함 18)는 테스트가 단언한다. 과거 피드의 문서 참조(`exampleVault.build.test.ts` 253·278·322행)는 이동 전 경로 → 현재 id, 피드별 비어 있지 않은 참조, 삼성전자·SK하이닉스 다중 문서 집합이며 본문 링크 문자열과 무관하다.
5. **`servingCostProfile`**: 일곱 관측 실행 각각에서 `headingIds` 로드 0건·허용 목록 밖 패키지 0건을 단언한다(`servingCostProfile.invariant.test.ts:381`, 판정 `runtimeLoad.ts:52`). 파서·하네스·`headingIds`·새 패키지를 로드하지 않는 상한 있는 추출기는 충돌하지 않는다.
6. **삭제 호출 그래프(`rg`)**: `documentIntegrity` → `extractWikilinks`·`checkAnchorExists`·`resolveTargetPath`, `derive` → `extractBlockIds`·`extractHeadingsWithLines`·`pathToDoc`·`buildBasenameIndex`·`makeTargetResolver`, `parseVault` → `context.derived`, `derive` 내부의 `withDedupSuffix`. 테스트 호출자는 `parse.test.ts`·`derive.test.ts`·`headingIds.contract.test.ts`. 승인·결속 JSON 다섯 개(`rule-decisions`·`case-ids`·`inline.grants`·`restricted-messages.project`·`text-requirements.project`)에는 삭제 심볼·테스트를 가리키는 항목이 없다.
7. **README 결속**: `documentGuidance.contract.test.ts`(44·76행)가 README 경고 라벨 블록과 실제 가드 출력의 라벨 집합을 맞추며 `deadlink` 라벨 제거도 감지한다. 계약에 묶인 최소 README 위치는 경고 예시(`README.md` 328~331행). 위키링크 설명은 `readmePayloadShape.contract.source-scan.test.ts`(475행)가 관련 표현 허용만 보고 문구를 고정하지 않는다.
8. **`documentLinks.ts` 경계**: `inspectDocumentLinks` 가 `ownDocument.status` 를 `active` 로 고정(160행)해 disable 문서의 같은 문서 `#fragment` 가 active 처럼 판정된다. 색인의 disable 대상에 붙인 fragment 는 실패한다(205행). HTML 위반은 `<a>`·`<img>` 또는 `href`·`src`·`id`·`name` 속성이 있는 HTML 노드다(`documentMarkdown.ts:66·67·151`, `documentLinks.ts:184`). **plan 정정**: HTML 속성 목록에 `name` 이 빠져 있었다(이 절이 정본). 방침은 그대로 — HTML 은 링크·id 위반만 유지하고, disable 문서의 같은 문서 fragment 는 대상이 disable 일 때와 같은 규칙(실패)으로 맞춘다.
