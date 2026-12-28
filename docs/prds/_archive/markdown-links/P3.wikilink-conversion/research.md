# Phase 3 리서치 — 위키링크 변환과 가드 동시 전환

작성 기준일: 2026-12-08. 브랜치 `feat/markdown-links`. 이 문서는 plan 작성을 위한 사실 조사 결과이며 저장소 파일은 수정하지 않았다(변환 시뮬레이션은 `/tmp` 스크래치패드에서만 수행).

표기: **[사실]** 코드·실행·공식 문서로 확인, **[추론]** 사실에서 이끌어낸 판단(근거 병기), **[의견]** 권장(최종 결정은 사용자).

---

## 1. 요약 (결론 먼저)

1. **변환은 기술적으로 가능하고, 변환 결과 전량이 Phase 2 검사기를 통과한다.** [사실] 위키링크 289건(경로형 276·파일명만 11·같은 문서 2·앵커 포함 9·표시 글자 8·표 행 안 24)을 전수 변환해 메모리에서 재파싱한 결과 dev 67문서 1,287링크·prod 61문서 1,276링크에서 진단이 0건이다. 변환 전 기준선은 `WIKILINK_REMAINS` 289건만 있고 나머지 7개 진단 코드는 0건이었다. 변환기를 두 번 돌려도 변화가 없다(멱등). 독립적으로 수행한 두 조사(Sol 코드 조사, Sonnet 시뮬레이션)가 건수와 통과 결과에서 서로 일치했다.
2. **과제 전제 두 가지가 현재 데이터와 다르다.** [사실]
   - 위키 문서는 66건이 아니라 **67건**이다(active 66 + disable 1, draft 6건은 전부 `wiki/dev/` 아래). 66은 active 수다.
   - **"알려진 깨진 앵커" `[[환율-체제#달러인덱스dxy-메커니즘]]`은 현재 깨져 있지 않다.** 대상 제목 `달러인덱스(DXY) 메커니즘`의 새 id(github-slugger 2.0.0)가 `달러인덱스dxy-메커니즘`으로 기존 앵커와 정확히 같다(직접 재확인). 새 id로 **바뀌어야 하는 앵커는 `·`(U+00B7)가 든 3건**이다(§4.5 표).
3. **가드 연결 위치 권장은 `inspectVault`(환경별)** 이다(후보 A). 문서마다 한 번 파싱해 작성 진단(제목·잔존 위키링크)과 링크 진단을 합쳐 리포트에 `diagnostics`로 싣고, 기존 `excluded` 제외 사유 코드와는 분리한다. 리포트 스키마에 키 추가가 필요하다.
4. **커밋 편성은 사용자 결정이 필요하다.** 거버넌스 판정은 "변환 + 새 가드 집행 + excerpt 전환을 한 커밋으로 묶고 독립 레거시 정리만 후속 분리"를, 코드 조사는 "(1) 준비 (2) 본문·시드·excerpt 변환 (3) 가드 전환+마지막 소비자 삭제"를 권했다. 두 안이 갈리는 지점과 내가 제안하는 절충안(§6.1)을 선택지로 정리했다.
5. **사용자 확인이 필요한 정책 항목이 8건** 나왔다(§8.2). 특히 ① 같은 문서 `#앵커` 링크 허용 여부(Phase 2 검사기는 허용, 이번 과제의 허용 목록 문구는 `.md` 경로 필수), ② 일반 HTML(`<br>` 등) 처리, ③ 표시 글자 규칙(폴더 경로가 보이는 라벨 약 270건), ④ 변환 커밋이 문서 66건의 `updated`를 바꾸는 점, ⑤ 기존 데드링크 "기본 경고"를 전부 실패로 올리는 정책 변경이다.

DoD 채점(내부용): 거버넌스 판단 충족 / 코드 인벤토리 충족(일부 항목은 구현 diff에서 최종 확인 필요) / 변환 시뮬레이션 충족 / 가드 연결 설계 충족 / 외부 근거 교차 충족. 루프 0회로 종료(§9).

---

## 2. 거버넌스 판단 결과 (`sas-governance-guide`, Codex 네임드 위임·읽기 전용)

위임 기록: 러너가 `sas-governance-guide` 의 `spawn_agent` 호출을 확인했다(`completed`, 재시도 없음). 근거 규칙은 저장소의 README.md·AGENTS.md·.claude/CLAUDE.md 이다. 제한: 해당 위임에서 Serena 도구가 쓰이지 않아 일반 파일 탐색으로 확인했다.

| #   | 질문                       | 판정                                                                                                                                                                                                                                                                                                    | 핵심 근거·전제                                                                                                                                                                                                                                                                                                                                                                           |
| --- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | 커밋 분리·`feed:` 접두사   | **조건부 권장**: 링크 변환·새 가드·excerpt 전환을 `chore(wiki): …` 한 커밋(또는 §6.1 절충안)으로, 독립 레거시 정리는 `refactor(...)` 후속 분리. 본문 내용 개정은 기계적 변환과 분리. 발행할 뉴스는 별도 `feed:` 커밋                                                                                    | [사실] `feed:` 만 기계가 읽는 접두사이고 저작·발행은 분리 가능하다(README 「커밋 컨벤션」). 즉 `feed:` 가 위키 변경 전체에 금지된 것은 아니며, 이번 기계적 변환은 뉴스가 아니므로 `feed:` 를 쓰지 않는다는 phase 정책이다(제약 출처는 phase 정책임을 plan 에 구분해 적을 것)                                                                                                             |
| Q2  | 변환기를 `/tmp` 일회성으로 | **권장**                                                                                                                                                                                                                                                                                                | [사실] AGENTS.md·.claude/CLAUDE.md 가 임시 스크립트를 저장소 밖 `/tmp` 에 두도록 한다. 저장소에 두면 knip·jscpd·ESLint 대상이 된다. 재사용 요구가 생기면 그때 승격. 증거로 입력 SHA·변환 건수·표 안 건수·수동 앵커 수정·전후 진단 결과를 작업 기록에 남길 것                                                                                                                             |
| Q3  | 가드 전환 원자성           | **통합 전환 권장**(분리도 가능하나 검증 공백 방지 조건부)                                                                                                                                                                                                                                               | [사실] pre-push 는 커밋별 과거 트리가 아니라 **현재 작업 트리**를 검사하고 CI 는 체크아웃한 끝 커밋을 검사한다. 따라서 "각 phase 커밋이 초록"은 pre-push 한 번으로 증명되지 않으며 커밋별로 독립 트리에서 검증해야 한다. 변환만 먼저 하면 기존 검사는 새 표준 링크의 대상·앵커를 확인하지 않아 **통과해도 무결성이 검증되지 않는다**(기존 데드링크·앵커 누락은 기본 `warn`)              |
| Q4  | 레거시 삭제 범위·순서      | **권장**: 호출을 새 가드로 전환한 뒤 마지막 호출자와 고아 코드·테스트·시드를 함께 삭제. `parse.ts`·`derive.ts`·`parseVault.ts` **파일 전체 삭제는 금지**(다른 호출자 있음)                                                                                                                              | [사실] `extractWikilinks`·`checkAnchorExists` 의 마지막 호출자가 `documentIntegrity.ts`. tsc(남은 import), knip(미사용 export·고아 파일), `lint:strict`(순환)이 반응한다. 승인표(rule-decisions·case-ids·inline.grants)는 삭제 방지 목록이 아니며, 삭제된 검사를 가리키는 항목이 남으면 저장소 검사가 실패할 수 있다. 잠금 테스트 금지 규칙에 따라 값 재기록 테스트로 삭제를 막지 않는다 |
| Q5  | 문서 id·rename·피드        | **본문만 수정하고 id·경로를 보존하면 안전**                                                                                                                                                                                                                                                             | [사실] 본문 치환은 id 줄을 바꾸지 않는다. `created` 는 유지되고 **`updated` 는 변환 커밋의 author date 로 바뀐다**(`git log --follow` 최신 항목에서 유도, 코드 직접 확인: `scripts/lib/git.ts` `getFileCommitDates`). 비-`feed:` 커밋이므로 뉴스 카드는 생기지 않는다. 주의: rename·삭제+추가·frontmatter 수정·대량 포맷팅을 섞지 않는다(`wiki/` 는 prettier 제외)                       |
| Q6  | pre-push 통과 조건         | pre-push 순서: `typecheck` → `lint:strict` → `format:check` → `knip` → `dup:report` → `secretlint` → `test:strict`. `test:strict` 는 제품 테스트(커버리지) 뒤 `harness-enforce`(실제 문서 집행) 포함. `harness-self`(수동 회귀)는 자동 경로에 **미포함** → 하네스 변경 시 `test:harness` 수동 실행 필요 | 새 8개 진단 코드를 실제 가드로 전달해 실패시켜야 하고, 기존 데드링크는 현재 `warn` 이다                                                                                                                                                                                                                                                                                                  |
| Q7  | excerpt·산출물·소비자      | **필드 계약 유지, 값 변화 확인**. 현재 코드 근거로 `schemaVersion` 증가 불필요                                                                                                                                                                                                                          | [사실] `excerpt` 는 이미 문자열 필수 필드(길이 제약은 코드의 `EXCERPT_MAX`). `updated`→ summary `generatedAt`(문서 `updated` 최댓값에서 유도)도 변환 커밋 시각으로 이동. 산출물 `sourceCommit` 도 새 SHA. [미확인] sas-webfront 의 상대경로 `.md#앵커` 렌더링·정렬 영향은 이 저장소만으로 확정 불가                                                                                      |
| Q8  | 사용자 결정 필요           | 같은 문서 `#앵커` 규칙 충돌, 커밋 편성(원자 vs 준비 선행)                                                                                                                                                                                                                                               | §8.2 에 통합                                                                                                                                                                                                                                                                                                                                                                             |

**[추론]** 마이그레이션 기준점(배포 태그) 판단은 현 시점 summary·feeds 필드 모양이 바뀌지 않으므로 필수는 아니다. 다만 소비자(sas-webfront)가 이 저장소를 gitlink 로 고정한 커밋이 배포 기준점이라면, 본문 링크 문법·`excerpt` 값이 바뀌는 이 변경이 그 소비자에게 보이는 변화이므로 소비자 쪽 검증이 필요하다(README 의 배포 기준점 설명 참조).

---

## 3. 코드 인벤토리 (위키링크·블록 id·앵커 대상 해석)

출처: Sol 코드 조사(읽기 전용, `rg`·소스 읽기). 호출 관계는 두 조사에서 교차 확인됐다. 위키링크 연관 부분과 비관련 부분을 구분했다. (조사에서 Serena 심볼 도구는 보호 훅 차단으로 쓰이지 않았고 `rg` 로 대체했다.)

### 3.1 제품 코드·하네스

| 파일                                                                                          | 심볼·단위                                                                                                                                                                     | 역할                                 | 호출자                                                                                   | 조치             | 이유                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/lib/parse.ts`                                                                        | `Wikilink`, `WIKILINK_RE`, `extractWikilinks`                                                                                                                                 | 본문에서 위키링크 분리               | `documentIntegrity.collectDocumentDeadlinks`, `parse.test`                               | **삭제**         | 변환 후 제품 사용처 소멸                                                                                                                                                                                                                                   |
| `scripts/lib/parse.ts`                                                                        | `extractBlockIds`                                                                                                                                                             | 줄 끝 `^id` 수집, 중복 시 예외       | `derive` 색인, `derive.contract.test`                                                    | **삭제**         | 새 링크 대상은 제목 id. 실제 vault 의 블록 id 0건                                                                                                                                                                                                          |
| `scripts/lib/parse.ts`                                                                        | `HeadingWithLine`, `slugifyHeading`, `withDedupSuffix`, `extractHeadingsWithLines`                                                                                            | 옛 슬러그·ATX 정규식 제목 추출       | `derive`, `checkAnchorExists`, `parse.test`, `headingIds.contract.test`                  | **삭제**         | 공개 모듈 `headingIds.slug/createSlugger` 와 규칙이 다르다(§4.5). **삭제 전에 변환기의 앵커 3단계 매칭이 쓰는 `slugifyHeading` 은 `/tmp` 변환기 안에 복제해 둘 것**(변환은 삭제보다 먼저 끝나므로 저장소 함수를 그대로 import 해 변환 완료 후 삭제하면 됨) |
| `scripts/lib/parse.ts`                                                                        | `parseMarkdownFile`, `bodyLineOffset`, `collectMarkdownFilesRecursive`, `derivePathAndBreadcrumb`, frontmatter 파서                                                           | 본문·경로·frontmatter                | `wiki`, `headState`, `git`, `feedDocIds`, ID 훅, 가드                                    | **유지**         | `bodyLineOffset` 은 새 진단의 원문 줄 번호에 필요                                                                                                                                                                                                          |
| `scripts/lib/derive.ts`                                                                       | `ResolvedDocument`, `AnchorDocument`, `TargetResolution`, `TargetResolver`, `checkAnchorExists`, `pathToDoc`, `resolveTargetPath`, `buildBasenameIndex`, `makeTargetResolver` | 위키링크 대상·앵커 해석              | `documentIntegrity`, `derive.test`, `derive.contract.test`, `parseVault.context.derived` | **삭제**         | 표준 링크는 출발 문서 기준 정확한 경로. `DerivableDocument.filePath` 도 블록 오류 메시지 전용                                                                                                                                                              |
| `scripts/lib/derive.ts`                                                                       | `derive`, `deriveExcerpt`, `stripMarkdown`, `EXCERPT_MAX`                                                                                                                     | summary 문서·트리·태그·평문          | `parseVault` → summary CLI·생성기·가드                                                   | **수정**         | 위키링크 분기를 표준 링크 표시문 추출로 교체. 날짜·UUID·`aliases`·트리·태그·disable 스텁은 유지                                                                                                                                                            |
| `scripts/lib/parseVault.ts`                                                                   | `ParsedVault.context.derived`, `parseVault`                                                                                                                                   | 문서 파생·피드 수집                  | `documentIntegrity`, `generator`, `summaryEndpoint`, 테스트                              | **수정**         | `context.derived` 소비자는 기존 데드링크 검사뿐. `context.headState` 는 `failClosed.test.ts:191` 이 직접 참조하므로 유지 확인                                                                                                                              |
| `scripts/lib/headingIds.ts`                                                                   | `slug`, `createSlugger`                                                                                                                                                       | 공개 제목 id 계약                    | `documentMarkdown`, 계약 테스트                                                          | **유지**         | 링크 판정은 접미사 없는 기본 `slug` 사용                                                                                                                                                                                                                   |
| `harness/wiki-documents/documentMarkdown.ts`                                                  | `parseDocumentMarkdown`, `inspectDocumentMarkdown`, `scanWikilinks`                                                                                                           | 제목·링크 추출, 4개 진단             | (연결 전) 자체 테스트                                                                    | **유지·연결**    | 가드에서 `body`+`bodyLineOffset` 전달                                                                                                                                                                                                                      |
| `harness/wiki-documents/documentLinks.ts`                                                     | `buildLinkIndex`, `inspectDocumentLinks`                                                                                                                                      | 링크 4개 진단                        | (연결 전) 자체 테스트                                                                    | **수정·연결**    | §8.2 의 두 경계(같은 문서 fragment, `ownDocument.status`)를 연결 전에 정리                                                                                                                                                                                 |
| `harness/wiki-documents/documentIntegrity.ts`                                                 | `inspectVault`, `collectDeadlinks`, `collectDocumentDeadlinks`, `gateDeadlinks`, `formatDeadlinks`, `InspectionStats.deadlinks`, `deadlinks` 옵션                             | 종합 검사                            | `wikiDocuments.guard.test`, 하네스 회귀                                                  | **수정·삭제**    | 새 진단 연결, 기존 수집기·출력·옵션 제거                                                                                                                                                                                                                   |
| `harness/enforce/__tests__/wikiDocuments.guard.test.ts`                                       | 작성 규칙·dev/prod 무결성·`onReport`·`stats.deadlinks` 출력                                                                                                                   | 실제 vault 자동 집행                 | `test`·`test:strict`·CI                                                                  | **수정**         | 새 진단을 환경·경로·줄·코드로 표시. 기존 `[[…]]` 재조립·경고 집계 제거                                                                                                                                                                                     |
| `documentRules.ts`·`documentState.ts`·`headState.ts`·`draft.ts`                               | `inspectDocument`, `auditHeadDocState`, `judgeDocs`, `createHeadDocState`, `isDraft`                                                                                          | 파일별 규칙·ID 감사·가시성           | 가드·`inspectVault`                                                                      | **유지**         | 본문 위반을 ID 제외 사유(`judgeDocs`)에 넣으면 제외 판정의 의미가 바뀐다                                                                                                                                                                                   |
| `documentReport.ts` + `wiki-validation-report.schema.json`                                    | `buildReport`, `writeReport`, `formatReportText`                                                                                                                              | 제외 리포트                          | `inspectVault`, 가드                                                                     | **수정(권장안)** | `diagnostics` 추가. 스키마는 추가 키를 거부(strict)하므로 스키마·픽스처·회귀 테스트와 함께 변경                                                                                                                                                            |
| `documentInvariants.ts`·`droppedFeeds.ts`                                                     | `checkCommitConventions`, `checkInvariants`, `findDroppedFeeds`                                                                                                               | Git A+D 규약·산출물 불변식·빠진 피드 | `inspectVault`                                                                           | **유지**         | 본문 링크 해석 의존 없음(불변식 6은 폐기된 피드 앵커 계약 설명)                                                                                                                                                                                            |
| `scripts/wiki.ts`·`summary.ts`·`feeds.ts`·`generator.ts`·`summaryEndpoint.ts`·`feedDocIds.ts` | 조회·생성 진입점                                                                                                                                                              |                                      |                                                                                          | **유지**         | summary 는 `generator → parseVault → derive` 로 excerpt 가 바뀌는 간접 영향만. `feeds` 는 `derive`·`parseVault` 미호출(`parse.ts` 의 frontmatter 만)                                                                                                       |

### 3.2 테스트·시드·문서·설정

| 파일                                                                                                                                          | 대상                                                                          | 조치                                                                                          | 비고                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/lib/__tests__/parse.test.ts`                                                                                                         | `slugifyHeading`·`extractHeadingsWithLines`·`extractWikilinks` 사례           | 해당 사례 삭제                                                                                | frontmatter·본문 오프셋 테스트는 유지                                                                                                                                                                                                                                 |
| `scripts/lib/__tests__/derive.test.ts`, `derive.contract.test.ts`                                                                             | excerpt 의 `[[…]]`·미종료 `[[a`, `^roadmap-1`·`^dup`, `pathToDoc` 폴백        | excerpt 사례는 **표준 링크로 교체**, 색인·블록 사례는 삭제                                    | 불릿·강조·각주·160자·파일명·disable 스텁은 독립 계약으로 유지. 256자·미종료 입력 비용 테스트는 표준 링크의 긴 표시문·목적지·미종료 입력으로 교체                                                                                                                      |
| `scripts/lib/__tests__/headingIds.contract.test.ts`, `scripts/test-utils/headingIdsModule.ts`                                                 | `wikiHeadings`, `MIN_DIVERGENT_FROM_LEGACY`, `loadHeadingIds`                 | 수집부 교체·옛 슬러거 차이 테스트 삭제·로더 유지                                              | `slugifyHeading` 삭제와 같은 커밋. 제품→하네스 import 금지(ESLint import zone)이므로 테스트에서 제목 평문을 직접 수집                                                                                                                                                 |
| `scripts/test-utils/seedExampleVault.ts`                                                                                                      | `DOCUMENTS` 의 `[[…]]` 리터럴, `DOC_HBM`→`DOC_HBM_MOVED`, 과거 피드 앵커 주석 | **시드 링크 교체**                                                                            | ⚠ 시드는 파일 이동(rename) 커밋을 포함한다. `[[HBM]]` 은 이동 전후 모두 해석됐지만 상대 링크는 **이동 후 끊긴다** → 이동 전 경로와 이동 후 HEAD 에서 각각 유효하도록 링크를 짜야 하고, rename 전용 커밋 계약(예제 17커밋)과 피드가 건드리는 문서 집합을 보존해야 한다 |
| `scripts/__tests__/exampleVault.build.test.ts`, `readmePayloadShape.contract.source-scan.test.ts`, `build.contract.test.ts`, `schema.test.ts` | MOC excerpt, 옛 `anchor null` 설명, `anchor`·`anchorText` 거부                | 설명·기대값 갱신. 피드 필드 거부 테스트(`case-ids.json` 의 `AN1`)는 **유지**                  | 폐기 필드 부활 방지 계약                                                                                                                                                                                                                                              |
| `harness/wiki-documents/__tests__/documentIntegrity.options.test.ts`                                                                          | `[[없는문서]]`·`[[중복]]`·`deadlinks` 정책·순서                               | 옵션·basename 충돌 사례 삭제, 유효·누락·같은 문서·우선순위는 표준 링크 사례로 교체            | basename 충돌은 정확한 상대 경로 해석에서 사라진다                                                                                                                                                                                                                    |
| `documentEnforcement.test.ts`, `documentGuidance.contract.test.ts`                                                                            | `probe` 의 `deadlinks` 스텁, README `deadlink` 출력 라벨                      | 갱신                                                                                          | **현재 `probe` 는 `inspectVault` 를 스텁으로 바꿔 새 검사까지 연결됐는지 확인할 수 없다** → 최소 한 경로는 실제 `inspectVault` 를 연결                                                                                                                                |
| `documentMarkdown.test.ts`, `documentLinks.test.ts`                                                                                           | `[[…]]` 리터럴 등                                                             | **유지**(검출력 보증)                                                                         | 정책 확정(§8.2)에 맞춰 사례 추가·조정                                                                                                                                                                                                                                 |
| `citations.guard.source-scan.test.ts`, `case-ids.json`                                                                                        | `[[note]]`, `AN1`                                                             | **유지**                                                                                      | vault 본문 검사와 별개 계약. 승인·정책 JSON 에서 이전 vault 대상 해석을 허용하는 항목은 발견되지 않음                                                                                                                                                                 |
| `README.md`, `scripts/contract.json`, `summary.schema.json`                                                                                   | 위키링크 설명                                                                 | README **수정**(317·331·344·438·512·599·636·765·795줄 주변), CLI 계약·summary 스키마 **유지** | 599줄 "prod 에서 죽는다" 서술은 현재 기본 `warn` 과 이미 불일치. README 내부 링크 `[위키링크](#위키링크)` 도 제목 변경과 함께 갱신                                                                                                                                    |
| `package.json`, `knip.config.ts`, `eslint.config.ts`                                                                                          | 스크립트·entry·import zone                                                    | **유지**                                                                                      | 변환기를 저장소에 남기지 않으므로 변경 없음. `scripts/*.ts` 는 knip entry, `headingIds` 는 공개 entry                                                                                                                                                                 |
| `scripts/__tests__/servingCostProfile.invariant*.test.ts`                                                                                     | 7개 실행의 모듈 로드 관측                                                     | **유지·재실행**                                                                               | §7                                                                                                                                                                                                                                                                    |

### 3.3 삭제 순서 제안 (각 커밋이 tsc·knip·lint:strict·테스트 초록)

[추론] 원칙 하나: **마지막 호출자를 없앤 커밋에 그 export 삭제까지 포함**해야 중간 knip 실패가 없다.

1. 가드 연결 준비 단계(§6.1)에서 새 검사기를 `inspectVault` 에 연결.
2. 본문 변환 + 시드 링크 교체 + `deriveExcerpt` 전환(+테스트). 이 커밋에서 위키링크를 읽는 제품 경로가 사라진다.
3. `documentIntegrity` 의 기존 데드링크 경로·옵션 제거와 동시에 `parseVault.context.derived`·`derive` 색인 반환 제거 → `checkAnchorExists`·`resolveTargetPath`·`extractBlockIds`·`extractHeadingsWithLines`·`slugifyHeading`·`withDedupSuffix`·`extractWikilinks` 및 테스트 삭제, `headingIds.contract.test` 의 옛 슬러거 비교 제거.
4. README 갱신, `servingCostProfile` 재관측, `harness-self` 수동 실행.

---

## 4. 변환 알고리즘과 시뮬레이션 결과

출처: Sonnet 위임(스크립트 `…/scratchpad/p3/sim/`, 저장소 밖, 위키 미수정) + Sol 조사에서의 독립 재현. 입력은 작업 트리 67문서 전체.

### 4.1 전수 스캔 [사실]

| 구분                                                                                              | 건수                                                |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| 총 위키링크(기존 `WIKILINK_RE` 기준, 본문 전체)                                                   | **289**                                             |
| 경로형 / 파일명만 / 같은 문서                                                                     | 276 / 11 / 2                                        |
| 앵커 포함 / 표시 글자 포함                                                                        | 9 / 8                                               |
| 표(`\|` 시작 줄) 행 안                                                                            | 24 (이 중 표시 글자가 있는 건 0, 이스케이프 `\|` 0) |
| 코드 구간(펜스드·인라인) 안 `[[`, `![[`, `\[[`, 각주 정의 안, 제목 줄 안, frontmatter 안, HTML 안 | 모두 0                                              |
| 블록 id `^…` 사용 / `[[#^id]]` 앵커                                                               | 0 / 0                                               |
| 한 줄에 위키링크 여럿                                                                             | 19줄(최대 4개)                                      |
| 일반 문단 / 표 셀 / 리스트 / 인용문                                                               | 87 / 24 / 176 / 2                                   |

기존 정규식 `\[\[([^\]|#]+)?(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]` 는 코드 구간을 가리지 않는다(`parse.ts`, `derive.ts` 의 `stripMarkdown` 도 같은 정규식). 현재 데이터에는 코드 구간 안 `[[` 가 없어 영향이 없다. 변환기는 검사기와 같은 방식(mdast 코드·인라인 코드 범위를 공백으로 가림)으로 제외한다.

### 4.2 대상 해석 [사실]

미해석 0건·동명 충돌 0건. 파일명만 11건은 모두 `wiki/dev/` 문서끼리의 `[[HBM]]`·`[[TSMC]]` 류로 유일하게 해석된다. 문서 전체에서 같은 파일명을 가진 쌍이 없다.

### 4.3 경로·인코딩 [사실, 일부 추론]

- 실제 파일명(67경로)에서 영숫자·`-`·`_` 외 문자는 **공백(11회), `.`(3회), `·`(U+00B7, 1회)** 뿐이며 해당 경로는 `TREND/` 3건이다. NFC 아닌 경로 0건. `( ) # % [ ] +` 는 현재 없다.
- 상대경로는 `path.posix.relative(현재 문서 폴더, 대상 + '.md')`, `./` 를 붙이지 않고 `.md` 확장자는 필수. 같은 문서는 `(#새id)`.
- 검사기는 destination 을 세그먼트 단위로 **한 번 디코딩**하고 세그먼트 안 `/`·`\` 를 거절한다. 두 인코딩 방식을 합성 22종 + 실데이터 289건으로 검증했다.
  - **minimal**: 세그먼트별로 `%`·공백·`#?[]()<>\\`"'|^{}&+*~!;:@=,$` 와 제어문자만 UTF-8 퍼센트 인코딩, 한글·`·` 는 그대로 → 22/22, 289/289 통과.
  - **full**: `encodeURIComponent` + `!'()*` → 22/22, 289/289 통과.
  - **무인코딩은 위험**: 공백이 있으면 링크로 파싱되지 않고, `%` 가 있으면 `LINK_DESTINATION_INVALID` 가 난다.
- 공식 근거: CommonMark 0.31.2 는 링크 목적지의 비-`<>` 형식이 "ASCII 제어문자·공백을 포함하지 않으며 괄호는 이스케이프되거나 균형 잡힌 쌍일 때만 포함"한다고 정하고 `<…>` 형식도 허용한다. 또 스펙은 비 ASCII 문자의 퍼센트 인코딩을 강제하지 않는다고 명시한다(§1.3). 따라서 한글을 그대로 둔 minimal 방식도 규격에 맞다. 선택은 의견 영역이다(§8.2).
- **[사실] 검사기 맹점**: 링크로 파싱되지 않은 텍스트(예: 공백 미인코딩)는 검사기가 아무 진단도 내지 않는다(음성 대조군에서 파싱된 링크가 1,287→1,278 로 줄었는데 진단 0건). → 변환기는 만든 링크를 mdast 로 다시 읽어 "링크가 정확히 1개 파싱되고 경로·fragment·표시 글자가 의도와 같은지" 자체 검사해야 한다(시뮬레이션에서 289/289 일치).

### 4.4 표시 글자·이스케이프 [사실, 의견 분리]

- 규칙: `|표시` 우선 > 대상 문자열 원문 > (같은 문서) 앵커 제목 평문. 표시 글자 안의 `\ [ ] * _ ` < ~`는`\` 이스케이프, `&이름;` 형태의 `&` 만 이스케이프, **표 셀 안에서는 `|` → `\|`**. 16개 샘플을 mdast 로 되읽어 본문·표 모두 16/16 왕복 일치.
- GFM 스펙(표 확장)은 "셀 내용에 파이프를 포함하려면 이스케이프하며, 다른 인라인 스팬 안에서도 마찬가지"라 정한다(예: ``| b `\|` az |``). 표 행의 비이스케이프 `|` 개수는 변환 전후 3,349줄에서 모두 같고 mdast 셀 수 2,761행도 동일.
- 이스케이프 없는 표 안 `[[a|b]]` 는 원본이 이미 셀 분할이 깨진 형태이므로 변환기가 경고해야 한다(현재 데이터 0건).
- [의견] 표시 글자 규칙을 과제 문언대로 구현하면 `[competition/파운드리-경쟁](…)` 처럼 **폴더 경로가 보이는 라벨이 약 270건** 생긴다. 파일명만 쓰는 대안이 가독성은 낫지만 과제 규칙과 다르다 → 사용자 결정.

### 4.5 앵커 id 계산 [사실]

기존 앵커 9건(같은 문서 2 포함):

| 출처                                | 기존 앵커                                                                | 대상 제목                                 | 새 id                                      | 판정                                 |
| ----------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------- | ------------------------------------------ | ------------------------------------ |
| ChatGpt-Ally/오픈AI-동맹 (2건)      | `교차-투자·중복-관계`                                                    | 교차 투자·중복 관계                       | `교차-투자중복-관계`                       | **다름**                             |
| GroupX/일론-머스크                  | `xAI·X-Corp-합병이-선례가-되지-못하는-이유`                              | xAI·X Corp 합병이 선례가 되지 못하는 이유 | `xaix-corp-합병이-선례가-되지-못하는-이유` | **다름**                             |
| 원화 강세 / AI 광고시장 (같은 문서) | `갱신-트리거`                                                            | 갱신 트리거                               | 동일                                       | 같음                                 |
| 원화 강세 → 환율-체제 (3건)         | `역외-ndf와-…`, `달러인덱스dxy-메커니즘`, `한국은행-통화정책-프레임워크` |                                           | 동일                                       | 같음 (**DXY 앵커는 깨져 있지 않음**) |

- 다른 3건은 모두 `·` 때문이다. 기존 `slugifyHeading` 은 `·` 를 지우고 연속 `-` 를 합치지만, github-slugger 2.0.0 은 `·` 를 지우되 `—` 양옆 공백에서 `--` 를 만든다. 제목 845개 중 227개(주로 `—`, `·`)에서 두 규칙이 다르다. 새 id 로 반드시 바꿔야 하는 값은 위 3건이다. 가드(`LINK_ANCHOR_MISSING`)는 fragment 를 **정확 비교**하므로 옛 앵커 문자열을 그대로 복사하면 3건이 실패한다(음성 대조군에서 3건 재현).
- 공식 근거: github-slugger README 는 "GitHub 가 마크다운 제목에 만드는 슬러그를 그대로 생성"하고, 입력은 마크업이 아니라 **제목의 평문**이어야 하며, 슬러거 객체는 중복에 `-1`, `-2` 접미사를 붙이고 `slug()` 단독 함수는 중복을 추적하지 않는다고 설명한다. 이 저장소의 공개 모듈과 같은 계약이다.
- **권장 앵커 매칭(3단계, 845/845 전수 점검: 모호 0·오매칭 0·제목 id 중복 0·h1 0)**: ① 대상 문서 h2~h6 의 새 id 와 정확 일치 ② `slug(anchorRaw)` 가 새 id 와 일치 ③ 기존 `slugifyHeading(anchorRaw)` 가 가리키는 제목을 줄 번호로 mdast 제목에 매핑. 모두 실패하면 변환하지 않고 오류 보고. 새 앵커 값은 항상 **대상 제목에서 계산한 id**.

### 4.6 재파싱 검증 [사실]

- 변환 후 본문을 `parseMarkdownFile` → `inspectDocumentMarkdown`+`inspectDocumentLinks`(링크 색인은 wiki 67문서 전체)로 검사: **dev 67/67, prod 61/61, 진단 0건**. `[[` 잔존 0, 변환 기록 없는 줄 변경 0, 줄 수 불변, 파싱 링크 1,287 = 기존 표준 링크 998(전부 http(s)) + 289.
- 음성 대조군(검사기 검출력): 앵커를 옛 슬러그로 되돌리면 `LINK_ANCHOR_MISSING` 3건, `../` 를 한 단계 빼면 `LINK_TARGET_MISSING` 274건, `.md` 를 빼면 287건.
- 멱등성: 재변환 시 변경 문서 0·변환 0건.
- dry-run 표 형식(문서 | 변환 | 경로형 | 파일명 | 같은문서 | 앵커 | 변경 줄 | 오류, 합계 289) 구현·샘플 확인. 변환 샘플: `[[TREND/2026-08/27. 원화 강세|원화 강세]]` → `[원화 강세](../../TREND/2026-08/27.%20원화%20강세.md)`, `[[#갱신-트리거]]` → `[갱신 트리거](#갱신-트리거)`.
- 미검증(데이터에 없어 합성 일부만): 제목 줄 안 위키링크(제목이 바뀌면 id 가 연쇄 변경되므로 변환기는 제목 줄을 먼저 변환·id 재계산하는 2단계 필요), 강조·링크 텍스트 안 위키링크.

### 4.7 변환기 최종 규칙 (plan 에 옮길 것)

1. frontmatter·펜스드/들여쓰기 코드·인라인 코드 범위를 같은 길이 공백으로 가린 뒤 기존 `WIKILINK_RE` 규칙으로 찾고 원문에서 치환한다.
2. `\[[` 로 이스케이프되었거나 `![[` 임베드이면 변환하지 않고 보고한다.
3. `\|` 는 구분자 `|` 로 읽는다. 대상·앵커·표시는 trim.
4. 대상은 wiki 기준 경로 정확 일치 → 유일한 파일명 순. 미해석·동명 충돌은 오류 보고 후 해당 링크 미변환.
5. 앵커는 §4.5 의 3단계. `^id`·disable 대상 앵커·해소 실패는 오류.
6. 표시 글자 규칙·이스케이프는 §4.4.
7. destination 은 상대경로 + 세그먼트별 퍼센트 인코딩 + `#새id`.
8. 변환 직후 각 링크를 mdast 로 재독해 자체 검사.
9. 전 문서 변환 후 dev·prod 양쪽 재검증, 2차 실행이 0건임을 확인(멱등).
10. 치환 뒤 재파싱 실패나 오류가 1건이라도 있으면 파일을 쓰지 않는다(dry-run 기본).

---

## 5. 실제 가드 연결 설계

### 5.1 현재 호출 그래프 [사실]

```text
wikiDocuments.guard.test.ts
├─ collectMarkdownFilesRecursive → 파일별 테스트 목록
├─ collectHeadDocuments → parseMarkdownFile + derivePathAndBreadcrumb → inspectDocument(제목 필드·날짜·본문 기준일)
└─ dev/prod 각각 inspectVault(snapshot, runGit, reportDir)
   ├─ auditHeadDocState (isDraft → judgeDocs → visibleDocs)
   ├─ parseVault → derive(visibleDocs): Git 날짜·summary·대상 색인(extractBlockIds+extractHeadingsWithLines) + collectFeedItems
   ├─ collectGitLog → 후보 피드
   ├─ buildReport → writeReport → onReport      (※ 리포트에는 excluded 만. 데드링크는 기록되지 않음)
   └─ checkCommitConventions → gateExcluded
      → collectDeadlinks → extractWikilinks → resolveTargetPath → checkAnchorExists → gateDeadlinks
      → findDroppedFeeds → buildSummary/buildFeedsPage → validatePayloads → checkInvariants
```

기존 데드링크 정책: 없는 문서·앵커는 기본 경고(`error` 옵션에서 실패), `ignore` 도 수집 후 비움, **동명 충돌은 세 옵션 모두 실패**. 확인 가능한 진단은 정책 실패 전에 JSON·텍스트로 먼저 쓴다.

### 5.2 연결 후보

| 후보                                                    | 위치·변경 파일                                                                                                                                                                                                                                     | 장점                                                                                 | 단점                                                                                                                                              | 리포트 스키마                                                                  |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **A. `inspectVault` 안에서 환경별 수집·집행(권장)**     | `auditHeadDocState` 이후 `visibleDocs` 본문을 `parseDocumentMarkdown(doc.body, doc.bodyLineOffset)` 로 파싱, 작성 진단+링크 진단 합산. `documentIntegrity`·`documentReport`·`wikiDocuments.guard.test`(필요 시 `documentLinks`·`documentMarkdown`) | 두 검사기가 같은 파싱 결과·같은 환경 가시 문서를 사용. 실패 전 리포트에 경로·줄 기록 | dev/prod 에서 공통 문서를 두 번 파싱. 리포트 계약 테스트 갱신                                                                                     | **변경**: 최상위 `diagnostics` 추가(선택 속성으로 선언하면 과거 리포트도 읽힘) |
| B. 파일별 작성 규칙 + 환경별 링크 검사 분리             | `documentRules`+파일별 가드에 제목·잔존 위키링크, `inspectVault` 에 색인·링크                                                                                                                                                                      | 작성 오류가 파일별 테스트에서 바로 보임                                              | 두 경로의 결과를 합치지 않으면 리포트에 새 진단이 남지 않음. 파싱 결과 공유 경계 필요                                                             | 콘솔 전달만이면 변경 없음                                                      |
| C. `documentState.judgeDocs` 에서 본문 오류 문서를 제외 | `documentState`·`documentIntegrity`·`documentReport`·가드                                                                                                                                                                                          | 기존 제외 실패 경로 재사용                                                           | `Map<Doc, DocumentIssue>` 는 문서당 사유 하나 → 한 파일의 여러 줄 진단 누락, 제외된 대상을 향한 정상 링크까지 연쇄 실패, 포함/제외 집계 의미 변화 | **변경**(제외 사유 enum 확장)                                                  |

**[의견·권장] A.** 근거: 기존 제외 사유 코드(`INVALID_FRONTMATTER`·`DUPLICATE_ID`·`ID_TAMPERED`)와 `excluded`·`summary.included/excluded` 의미를 건드리지 않고, 여러 줄 진단을 `{path, line, code, message, destination?}` 로 보존한다. 실패 판정 순서는 현재 순서(커밋 규약 → 제외 허용치 0 → 본문·링크 → 산출물) 사이에 본문·링크를 끼운다. 색인 키는 `relPath + '.md'`, 대상 상태와 h2~h6 의 비어 있지 않은 기본 id 를 전달한다.

### 5.3 dev/prod·draft·disable [사실]

- draft = `dev/` 경로 **또는** frontmatter `draft`(미지정·불리언 `false` 만 공개). prod 는 감사 후보·summary 파생·옛 링크 검사 전에 draft 를 제거. 새 검사도 환경별 `visibleDocs` 를 **출발 문서와 대상 색인 양쪽**에 써야 한다. 공개→draft 링크는 dev 통과, prod `LINK_TARGET_MISSING`.
- 실제 vault: draft 6건(`wiki/dev/` 아래 TSMC·테스트기업A·테스트기업B·온디바이스-AI·반도체(moc)·HBM, 전부 `draft: true`, 폴더 밖 draft 0). dev 67/prod 61. 링크 가시성(위키링크 기준): 공개→공개 276, draft→draft 10, draft→disable 1, **공개→draft 0, draft→공개 0**. 따라서 현재 prod 에서 끊기는 링크는 없다(기존 표준 링크 998개는 모두 외부).
- disable: summary 는 4키 스텁만 남긴다. 실제 disable 문서는 draft 인 `wiki/dev/concept/온디바이스-AI.md` 1건이고 이를 가리키는 링크 1건에 fragment 가 없다. 옛 `derive` 는 status 분기 전에 색인을 만들어 disable 대상의 앵커도 통과시켰으나, 새 검사기는 disable 대상의 fragment 를 `LINK_ANCHOR_MISSING` 으로 처리한다(더 엄격).
- **연결 전에 정리할 두 경계 [사실, 재현됨]**: (1) Phase 2 `inspectDocumentLinks` 는 `ownDocument.status` 를 `active` 로 고정 → disable 문서에서 `[글](#제목)` 은 통과하고 `[글](a.md#제목)` 은 실패. (2) 일반 HTML 은 `<a>`·`<img>`·링크·id 속성만 잡고 `<br>` 등은 통과(실제 vault 의 HTML 노드 0건). 연결 시 같은 문서 `#fragment` 허용 여부와 HTML 허용 범위를 확정해야 한다.

### 5.4 카나리(테스트) 배치 [의견, 구조 근거 병기]

- 자동 집행: `harness/enforce/__tests__/wikiDocuments.guard.test.ts` 의 실제 vault dev/prod 사례.
- 수동 회귀(`harness/wiki-documents/__tests__/documentEnforcement.test.ts`, `withProbe`): 정상 vault 가 우연히 통과해 연결 누락을 못 잡지 않도록 최소 한 경로는 **실제 `inspectVault`** 를 연결. 양성(올바른 상대경로·제목, disable 대상 문서 링크)과 음성(잔존 위키링크·금지 스킴·누락 문서·누락 앵커), 공개→draft 는 dev 성공/prod 실패를 한 입력으로 대조. 리포트: 실패 시에도 JSON·텍스트에 `path`·`line`·`code` 가 남고 `excluded` 와 섞이지 않는지.
- 근거: README 의 하네스 구조에서 `harness/enforce` 는 실제 저장소 자동 집행, `harness/wiki-documents/__tests__` 는 검사기·가드·설정 연결의 수동 회귀(`test:harness`)다.

---

## 6. 커밋 편성과 원자성

### 6.1 선택지

| 안                               | 내용                                                                                                                                                                                                                                                                                                                            | 장점                                                                        | 단점                                                                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **X. 원자 전환** (거버넌스 권장) | 변환 + 새 가드 집행(8코드) + excerpt 전환 + 이에 끊기는 구 호출 제거를 한 커밋. 독립 레거시 정리만 후속 커밋                                                                                                                                                                                                                    | 중간 커밋에 검증 공백·이중 지원 없음. "변환과 가드 동시 전환" 문언과 일치   | 변경 폭이 큼(위키 66문서 + 코드) → 리뷰 단위가 큼                                                                                                               |
| **Y. 3단계** (코드 조사 권장)    | ① 준비(경계 확정·테스트) ② 본문+시드+excerpt 변환 ③ 가드 전환+마지막 소비자 삭제                                                                                                                                                                                                                                                | 리뷰 분할                                                                   | ② 직후 구 가드는 새 표준 링크를 **검증하지 못한다**(경고 수준). 변환만 있는 중간 커밋은 초록이어도 무결성 미확인                                                |
| **Z. 절충(내 제안, 추론)**       | ① 새 검사기 연결 커밋: `WIKILINK_REMAINS` 를 제외한 7코드를 **집행**하고 `WIKILINK_REMAINS` 는 비집행(리포트만)·구 데드링크는 유지. [사실] 기준선에서 나머지 7코드의 위반은 0건이므로 현재 문서로 초록이다. ② 변환+시드+excerpt 커밋: 새 링크가 즉시 7코드로 검증됨. ③ `WIKILINK_REMAINS` 집행 활성화 + 구 데드링크·레거시 삭제 | 각 커밋이 초록이고 검증 공백이 없다. 위키 문서 커밋(②)이 코드 정리와 분리됨 | 연결 커밋에서 `WIKILINK_REMAINS` 를 임시로 비집행하는 경로를 만들고 ③에서 제거해야 한다(임시 코드 1건). 이중 excerpt 지원은 불필요(②에서 시드·문서와 동시 교체) |

- [사실] 어떤 안이든 "각 커밋의 pre-push 초록"은 push 시 한 번 검사로 증명되지 않는다. 커밋별로 독립 트리(예: 해당 커밋 체크아웃의 `test:strict`)에서 확인해야 한다(거버넌스 Q3).
- [의견] 사용자의 "동시 전환" 의도를 존중하면 X, 리뷰 분할이 중요하면 Z. Y 는 검증 공백 때문에 비권장.

### 6.2 접두사·메시지

위키 문서를 건드리는 커밋은 `feed:` 금지(phase 정책). 권장: 변환 `chore(wiki): …`, 가드·코드 `refactor(…)`/`feat(…)`, README `docs:`. 한 커밋에 문서 추가와 삭제를 동시에 담지 않는다(커밋 가드). 변환 커밋에서 rename·frontmatter 수정·prettier 대량 포맷팅 금지.

---

## 7. 조회 경로 로드(servingCostProfile) 재검증

[사실] `servingCostProfile` 관측은 경과 시간이 아니라 자식 Node 프로세스의 `NODE_V8_COVERAGE` URL 과 PATH 의 Git shim 호출 기록이다. feeds 의 `rev-parse`·`rev-list` 양성, wiki 의 Git 호출 0건, feeds·wiki 의 생성기·파생 격리, 정상 summary 의 파생 로드, summary 인자 오류의 미로드, 7개 실행에서 `headingIds` 와 허용 목록 밖 패키지 로드가 0건인지를 본다. 별도 소스 검사 TR6 는 폐기된 세 심볼의 생산 코드 잔존 여부를 검사한다.

- `wiki` 는 `parse.ts` 만 로드, `feeds` 는 Git 이력의 frontmatter id 추출로 `parse.ts` 만 닿고 `derive`·`parseVault` 미호출, `summary` 는 `generator → parseVault → derive` 로 excerpt 변환을 실제 실행.
- [추론, 설계상 주의] `deriveExcerpt` 의 표준 링크 표시문 추출이 `harness`(`documentMarkdown`)나 `headingIds` 를 import 하면 ESLint import zone(제품→하네스 금지)과 로드 계약에 걸린다. 또 mdast 같은 새 파서를 summary 경로에 로드하면 "허용 목록 밖 패키지 로드 0건" 관측이 깨질 수 있다. → 표시문 추출은 `derive.ts` 내부의 작은 상한(`EXCERPT_MAX`, 구문 인식 한도 256) 있는 추출기로 두거나, 새 패키지가 필요하면 허용 목록 변경을 plan 에서 명시 결정해야 한다.

---

## 8. 위험과 미해결 질문

### 8.1 위험 [사실/추론 병기]

| 위험                                                                                                                | 근거                                                                            | 완화                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 변환 커밋이 66개 active 문서의 `updated` 를 변환 커밋 시각으로 바꾸고, summary `generatedAt`·소비자 정렬이 영향받음 | [사실] `updated` 는 `git log --follow` 최신 항목에서 유도. 히스토리 재작성 금지 | 피할 수 없음 → 수용 여부를 사용자에게 확인, 소비자 정렬·표시 확인                                               |
| 시드 예제 vault 의 rename(이동) 커밋 뒤 상대 링크 끊김                                                              | [사실] `[[HBM]]` 은 이동 전후 해석, 상대 링크는 불가                            | 이동 전·후 경로에서 각각 유효하도록 시드 링크를 설계하고 rename 전용 커밋·피드 문서 집합 계약 보존              |
| 가드가 링크가 아닌 텍스트(미인코딩 공백 등)를 무시                                                                  | [사실] 음성 대조군                                                              | 변환기 재독해 자체 검사. 장기적으로는 검사기에 "링크처럼 보이나 파싱 안 되는 `](` 패턴" 규칙을 후속 과제로 검토 |
| 변환기를 저장소에 남기지 않아 재현 근거 상실                                                                        | Q2 판정                                                                         | 입력 SHA·건수·전후 진단을 커밋 메시지 본문 또는 후속 기록에 남김(기록 위치는 사용자와 합의)                     |
| README 서술과 실제의 불일치(599줄 "죽는다" vs 기본 `warn`)                                                          | [사실]                                                                          | README 갱신 커밋에서 정정                                                                                       |
| 소비자(sas-webfront)가 상대 `.md#앵커` 링크를 라우팅하는지 미확인                                                   | 이 저장소만으로 확인 불가                                                       | 소비자 확인 요청, `host-only 미검증` 성격으로 보고                                                              |
| `harness-self`(수동 회귀)는 자동 게이트에 없어 가드 변경의 회귀를 pre-push 가 못 잡음                               | [사실]                                                                          | 해당 phase 에서 `test:harness` 수동 실행을 완료 조건에 포함                                                     |
| 뮤테이션은 PR 직전만 실행(저장소 정책)                                                                              | 프로젝트 정책                                                                   | phase 에서 실행하지 않고 PR 단계에서 제안                                                                       |

### 8.2 사용자 확인이 필요한 사항 (선택지·권장)

1. **같은 문서 `#앵커` 링크 허용?** Phase 2 검사기는 `[글](#제목)` 허용(경로 없는 fragment 는 검사 중인 문서로 해석)이다. 이번 과제의 허용 링크 문구는 "`.md` 상대경로(+선택 `#앵커`)"다. 선택지: (a) 허용 유지 — 변환은 `[제목](#id)`, 단 disable 문서 status 전달 보정 필요(현재 active 고정). (b) `.md` 경로 필수 — 같은 문서도 `[제목](자기파일.md#id)` 로 변환하고 검사기에서 fragment-only 를 `LINK_DESTINATION_INVALID` 로 거절. 시뮬레이션은 (a) 로 변환했고 Sol 은 `.md#id` 형식으로도 미리보기했다. **권장: (a)** (이미 Phase 2 에서 확정·구현됨, 변환 대상 2건뿐, 자기 파일명 하드코딩을 피함).
2. **일반 HTML(`<br>` 등) 처리**: 현재 `<a>`·`<img>`·id/링크 속성만 위반. 실제 vault HTML 0건. 선택지: 전부 거절 / 링크·id 관련만 거절(현재). **권장: 현재 유지**(위반 범위를 링크 계약에 한정, 범위 확대 금지) — 단 과제 문언이 "HTML `<a>`/`<img>`" 로 한정돼 있다면 문서화만.
3. **표시 글자**: 대상 원문(폴더 경로 포함, 약 270건) vs 파일명만. **권장: 과제 규칙 그대로**(재현성·검증 단순) 후 필요 시 후속 개선. 이미 `|표시` 8건은 보존.
4. **인코딩**: minimal(한글 유지) vs full(`encodeURIComponent`). 둘 다 289/289 통과·규격 적합. **권장: minimal**(가독성·diff 크기).
5. **`updated` 변경 수용**: 66문서의 `updated` 와 summary `generatedAt` 이 변환 커밋 시각이 된다. 히스토리 재작성이 금지이므로 완화 수단이 없다. 수용 여부 확인.
6. **정책 강화**: 기존 위키링크 데드링크(기본 `warn`)와 달리 새 `LINK_TARGET_MISSING`·`LINK_ANCHOR_MISSING` 을 **실패**로 집행해도 되는가(저장소 가드 성격 변경). **권장: 실패**(표준 링크는 상대경로라 오류가 즉시 깨진 링크이므로).
7. **커밋 편성**: §6.1 X/Y/Z. **권장: Z, 대안 X.**
8. **리포트 스키마 변경 허용**: `wiki-validation-report.schema.json` 에 `diagnostics` 추가(내부용 스키마, 상류 계약 아님). **권장: 허용**(후보 A).

부가(plan 에서 결정): 변환 결과·dry-run 증거의 기록 위치, `deriveExcerpt` 표시문 추출기의 상한·구현(§7), 제목 줄 위키링크 처리(현재 0건이라 변환기 구현은 선택), 시드 이동 커밋 처리 방식.

### 8.3 이번 조사의 한계

- 실제 가드(Git 이력 감사·리포트 쓰기 포함)·전체 Vitest·tsc·knip·ESLint 는 실행하지 않았다(읽기 전용 조사 + 순수 검사기 실행만). 따라서 "커밋별 pre-push 초록"은 plan·task 단계에서 실제로 확인해야 한다.
- Codex 위임에서 Serena 도구는 쓰이지 않았다(`rg`·소스 읽기로 대체). 호출자 목록은 두 조사에서 교차 확인했으나 구현 단계에서 tsc·knip 으로 최종 확인한다.
- 소비자(sas-webfront)의 렌더링·정렬 영향, 시각 QA, 호스트 전용 검증은 범위 밖(미검증).
- 거버넌스 보고의 "파일:줄" 인용 일부는 위임 시점 작업 트리 기준이며 줄 번호는 편집으로 이동할 수 있다.

---

## 9. 신뢰도와 종결

- 신뢰도: 변환 가능성·건수·통과 결과 **높음**(두 독립 조사 일치, 직접 재확인한 DXY·`updated` 도출 포함). 가드 연결 설계 **중~높음**(코드 호출 그래프 확인, 구현 미실행). 커밋 편성·소비자 영향 **중**(실행 전 미확정).
- 충돌 지점: 커밋 편성 권장이 두 페르소나 사이에서 갈렸다(원자 vs 3단계). 판정은 뒤집지 않고 §6.1 에 병기하고 절충안 Z 를 별도 표시했다.
- 루프 횟수 0회, 종결 사유: 종료(추가 검토 필요 항목은 plan·task 단계의 실행 검증과 사용자 결정 사항으로 분리).

### 후속 과제

- 검사기의 "링크처럼 보이나 파싱되지 않는 텍스트" 탐지(맹점 보완) — 이번 phase 범위 밖.
- 소비자(sas-webfront) 상대 `.md#앵커` 링크 처리 확인.

---

## 10. 출처

외부(공식·유지보수 저장소):

- CommonMark Spec 0.31.2, §6.3 Links(link destination 정의), §1.3 About this document(URL 퍼센트 인코딩 비강제): https://spec.commonmark.org/0.31.2/
- GitHub Flavored Markdown Spec, §4.10 Tables (extension)(셀 안 파이프 이스케이프): https://github.github.com/gfm/
- github-slugger README(유지보수 저장소 Flet/github-slugger): https://github.com/Flet/github-slugger/blob/main/README.md

저장소 내부(직접 확인): README.md, AGENTS.md, .claude/CLAUDE.md, `scripts/lib/{parse,derive,parseVault,headingIds,git}.ts`, `harness/wiki-documents/{documentMarkdown,documentLinks,documentIntegrity,documentReport,documentState}.ts`, `harness/enforce/__tests__/wikiDocuments.guard.test.ts`, `wiki/nations/currency/환율-체제.md`, `wiki/TREND/2026-08/27. 원화 강세.md`.

위임 기록(페르소나): 거버넌스 — `sas-governance-guide`(Codex, Sol/high, 읽기 전용). 코드 인벤토리·가드 연결 — Codex Sol/high(읽기 전용). 변환 시뮬레이션 — Claude Sonnet(스크래치 `/tmp` 한정; 임시 스크립트를 작성·실행해야 해 스크래치 쓰기가 가능한 Claude 소넷 폴백 경로 사용(Codex 읽기 전용 프로필에서 쓰기 가능 여부는 확인하지 않음)).
