# Plan: P4 가시성·env 책임 이동 (피드는 id 만 싣는다)

## Summary

P3 로 `feeds` 는 경로별 마지막 존재 커밋에서 문서 id 를 읽는다. 그러나 id 를 읽은 **뒤에** 여전히 HEAD 문서 상태(`headState`)로 draft·invalid 를 걷어내고(`draft-excluded`·`invalid-excluded`), 삭제·id 없음을 사유로 참조를 세며, `--env` 에 따라 결과가 갈린다. P4 는 이 책임을 피드에서 뺀다. 피드는 **읽은 id 를 그대로 싣고**, 문서가 0건이면 피드를 드랍하며(모든 중요도), `feeds` 는 환경을 모른다(`--env`·응답 `env` 제거). 판정을 걷으면 쓸모가 없어지는 것들 — `feedSurvival.ts`, 통계 필드 4종, `DELETED_ID_REUSE` 게이트와 삭제 이력 함수, `checkFeedResolution` — 을 하네스·스키마·테스트와 한 묶음으로 제거한다. 변경 규모가 크므로 한 phase 안에서 **작업 A(판정·통계 제거)** 와 **작업 B(env 제거)** 를 순서대로 RED→GREEN 으로 진행한다(분할 검토 결과 D28).

## User Story

As a 이 저장소의 피드 소비자(sas-webfront 개발 서버·미래 실서버)와 유지보수자, I want `feeds` 가 환경·가시성을 모르고 "어느 문서 id 에 대한 뉴스인가"만 알려주기를, so that 문서 상태의 소유자가 summary 한 곳으로 모이고(D02) 피드 결과가 환경과 무관한 하나의 JSON 이 된다.

## Problem → Solution

- 현재(P3 직후): `gitWalk.ts` 의 `buildResolveContext` 가 `headState` 를 로드해 `headIds`·`allHeadIds`·`invalidIds` 로 참조를 걷는다. `judgeFeedSurvival` 이 4개 사유(`deleted`·`draft-excluded`·`invalid-excluded`·`unresolved`)와 `fix`·기사 전용 예외로 생존을 정한다. `feeds` 는 `--env`(기본 prod)를 받아 응답·아티팩트에 `env` 를 싣고, 빌드·CI·스키마·`readArtifact` 가 그 `env` 에 기댄다. 하네스는 `prunedFeeds`·`invalidExcludedRefs`·`unresolvedPaths` 를 리포트에 싣고 `checkFeedResolution`·`DELETED_ID_REUSE` 로 집행한다. 이 저장소 이력에서 `--env prod` 는 0건, `--env dev` 는 4건이다.
- 변경 후: 피드 해석은 git 이력만 읽고(HEAD 문서 파싱 없음) 읽은 id 를 중복 없이 싣는다. 문서 0건이면 피드를 드랍한다. `feeds` 의 `--env`·`env` 가 없고(넘기면 exit 2), 두 환경의 산출 파일은 같은 내용이다. 통계는 `unpublishedFeedCommits`·`warnings`(+하네스의 `droppedFeeds`·`excluded`)만 남는다. 이 저장소 이력의 `feeds --count 200` 은 환경과 무관하게 **4건**(P3 의 dev 결과와 같다 — 계약 §6).

## Metadata

- **Complexity**: XL (분할 검토 결과 한 phase 유지 — D28). 제품 코드 약 14파일 + 하네스 4파일 + 스키마·계약·빌드·CI 5파일 + 테스트 수정 약 40·삭제 약 3·신규 약 6 + 문서 5
- **Source PRD**: `docs/prds/feed-doc-id-resolution/prd.md`
- **PRD Phase**: 4. 가시성·env 책임 이동
- **Estimated Files**: 제품(수정 `gitWalk.ts`·`headState.ts`·`git.ts`·`parseVault.ts`·`generator.ts`·`payloads.ts`·`artifact.ts`·`cliEnv.ts`·`feeds.ts`·`feedDocIds.ts`, 삭제 `feedSurvival.ts`) + 하네스(수정 `documentState.ts`·`documentInvariants.ts`·`documentIntegrity.ts`·`documentReport.ts`) + 스키마 2(`feeds.schema.json`·`wiki-validation-report.schema.json`) + `contract.json`·`package.json`·`ci.yml` + 테스트 지원(`walkFeeds.ts`·`prebuildArtifacts.ts`·`payloadBuilders.ts`) + 문서(`README.md`·`decisions.md`·`contract.md`·`prd.md`)

---

## UX Design

N/A — 내부 변경이지만 소비자가 보는 계약이 바뀐다. 관측 변화:

```text
feeds --count 200 (이 저장소 HEAD 이력)

 변경 전(P3)                              변경 후(P4)
 ┌────────────────────────────────┐      ┌────────────────────────────────┐
 │ --env dev  → 4건 (draft id 포함) │      │ (환경 구분 없음) → 4건          │
 │ --env prod → 0건 (draft 걷힘)    │ ──▶  │  draft 문서 id 도 그대로 실림    │
 │ 응답·파일에 "env" 키             │      │ "env" 키 없음, --env 는 exit 2  │
 │ 삭제·draft·invalid 사유로 참조 걷기│      │ 읽은 id 는 전부 싣고 0건이면 드랍 │
 └────────────────────────────────┘      └────────────────────────────────┘
```

### Interaction Changes

| Touchpoint                           | Before                                                | After                                                            | Notes                                    |
| ------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------- |
| `node scripts/feeds.ts --env prod …` | 받는다                                                | `Unknown option` exit 2                                          | `summary` 는 `--env` 유지                |
| `feeds()` 함수 시그니처              | `feeds(vault, env, window)`                           | `feeds(vault, window)`                                           | 호출부 약 43곳                           |
| 응답·`cache/feeds.<env>.json`        | `env` 키 있음                                         | 없음. 파일 경로는 `--out` 으로 호출자가 준다(변경 없음, D23)     | 두 환경 파일의 내용이 같다               |
| draft 문서에 걸린 피드               | prod 에서 걷힘                                        | id 를 싣는다. 숨기는 일은 소비자가 summary 와 대조해서 한다(D03) | 산출물에 draft 피드의 제목·본문이 담긴다 |
| `generatedAt` (feeds)                | `max(doc.updated)`(summary 와 같은 값)                | 응답에 실린(억제 후) item `ts` 의 최댓값(D26, D31)               | summary 의 값은 그대로                   |
| 하네스 리포트                        | `prunedFeeds`·`invalidExcludedRefs`·`unresolvedPaths` | 3필드 없음. `[wiki] dropped-feed`(P2)는 그대로                   | `DELETED_ID_REUSE` 사유 코드도 없음      |

---

## Mandatory Reading

| Priority      | File                                                                                                                                                         | Lines                                                | Why                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| P0 (critical) | `scripts/lib/gitWalk.ts`                                                                                                                                     | 전체                                                 | `buildResolveContext`·`resolveDocRef`·`resolveFeedItems` 의 판정 구조와 통계. 이 phase 의 본체 |
| P0            | `scripts/lib/feedSurvival.ts`                                                                                                                                | 전체                                                 | 삭제 대상. 4개 사유와 `fix`·기사 전용 예외가 사라지는 규칙                                     |
| P0            | `scripts/lib/parseVault.ts`, `scripts/lib/generator.ts`                                                                                                      | 전체                                                 | `parseVault(env)` 가 summary 와 피드를 함께 만든다. 피드를 env 와 분리해야 한다(D30)           |
| P0            | `scripts/feeds.ts`                                                                                                                                           | 60-250                                               | `feeds()` 시그니처·`--env` 검증·`latestItemTimestamp`·`parseArgs`                              |
| P0            | `harness/wiki-documents/documentIntegrity.ts`, `documentInvariants.ts`, `documentState.ts`, `documentReport.ts`                                              | 전체                                                 | 통계·`checkFeedResolution`·`DELETED_ID_REUSE`·리포트 필드. 보호가 풀려 직접 수정한다           |
| P1            | `scripts/lib/payloads.ts`, `scripts/lib/artifact.ts`, `scripts/lib/cliEnv.ts`                                                                                | 전체                                                 | `buildFeeds({env})`·`readArtifact` 의 env 강제·`feedsArtifactPath`                             |
| P1            | `scripts/lib/headState.ts`                                                                                                                                   | 전체                                                 | `invalidRefs`(소비자가 사라진다)·`strayDocPaths`(하네스가 쓴다, 유지)                          |
| P1            | `scripts/contract.json`, `scripts/schema/feeds.schema.json`, `scripts/schema/wiki-validation-report.schema.json`, `package.json`, `.github/workflows/ci.yml` | 해당 줄                                              | `--env`·`env`·`DELETED_ID_REUSE`·리포트 필수 필드·빌드 호출·CI 산출물 검증                     |
| P1            | `docs/prds/feed-doc-id-resolution/P1.baseline-freeze/scope.md` §2~§3                                                                                         | 전체                                                 | 하네스·테스트 의존 범위(P3 이전 줄 번호 — Task 1 이 현재 줄로 다시 확정한다)                   |
| P2            | `docs/prds/feed-doc-id-resolution/P3.id-resolution/plan.md`                                                                                                  | Notes                                                | P3 결과와 이월 항목, 테스트 위치·이름 규칙, 결속 테스트 유형                                   |
| P2            | `docs/prds/feed-doc-id-resolution/contract.md`, `decisions.md`                                                                                               | §2·§5·§7·§8, D02·D03·D10·D12·D14·D21·D23·D25·D26·D27 | 이 phase 가 만족해야 할 계약과 결정                                                            |

## External Documentation

신규 외부 의존·버전 호환 판단이 없다. 내부 동작(git 이력 읽기, JSON 스키마, Node `parseArgs`)만 다룬다. `node:util` `parseArgs` 의 strict 동작(알 수 없는 옵션이면 던진다)은 `scripts/lib/cliEntry.ts` 의 `parseCliInvocation` 이 exit 2 로 바꾸는 기존 경로(던지면 `process.exitCode = 2`)를 Task 1 에서 `--env` 로 직접 확인한다.

---

## Patterns to Mirror

### 판정 없는 id 싣기와 0건 드랍 (새 규칙, 기존 `resolveFeedItems` 의 자리)

기존 구조를 유지하고 판정 줄만 걷는다. 참조는 `id` 만 보고, 중복은 한 번만 싣고, 문서가 없으면 피드를 건너뛴다.

```ts
// SOURCE: scripts/lib/gitWalk.ts resolveFeedItems (P3 직후) — 이 틀에서 resolveDocRef·judgeFeedSurvival 호출과 통계 합산을 걷어낸다
const refsByCommit = context.resolveFeedDocIds(feedCommits.map(({ commit }) => commit.hash))
for (const { commit, post } of feedCommits) {
  const docs = uniqueDocIds(refsByCommit.get(commit.hash) ?? [])
  if (docs.length === 0) continue // 연결 없음 → 0건 드랍 (D21, 모든 중요도)
  items.push({ body: post.articleBody, docs, id: commit.hash.slice(0, 12) /* … */ })
}
```

### 단일 해석 경로 공유 (커서·전량 · 변경 없음)

```ts
// SOURCE: scripts/lib/gitWalk.ts makeFeedItemResolver / collectFeedItems
// 컨텍스트는 첫 호출에서 한 번만 만들어 커서 경로와 전량 경로가 공유한다.
```

### 환경을 아는 쪽과 모르는 쪽의 분리 (D30)

```ts
// SOURCE: scripts/lib/parseVault.ts parseVault — summary 는 env 로 draft 를 가르고, 피드는 env 를 모른다.
// parseVault 가 git 가용성·이력 무결성·sourceCommit 확인과 피드 해석(env 없음)을 공용 함수로 위임한다.
```

### 오류 분류·git 옵션 고정 (변경 없음)

```ts
// SOURCE: scripts/lib/feedDocIds.ts — 정상 부재만 "id 없음", 나머지 git 실패는 throw. 옵션 고정(-c log.follow=false, --no-renames, --literal-pathspecs …).
```

### 테스트 구조·저장소 도우미

```ts
// SOURCE: scripts/test-utils/tmpGitVault.ts, scripts/test-utils/feedDocIdScenarios.ts
// 테스트 이름: <대상>.<종류>.test.ts(종류: invariant·contract·build·visibility·options …). 같은 이름 소스가 있으면 그 폴더의 __tests__ 에 둔다.
// 가까운 import 는 #scripts/lib/... 별칭. 임시 저장소는 initVault·writeDoc·commit·feedCommit.
// Git 자식 프로세스 격리: GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/workspace
```

---

## Files to Change

### 제품 코드

| File                          | Action | Justification                                                                                                                                |
| ----------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/lib/gitWalk.ts`      | UPDATE | `env`·`headState`·`headIds`·`invalidIds`·통계 합산·`resolveDocRef` 제거. id 를 싣고 0건이면 건너뛴다. `FeedWalkStats` 는 `FeedParseStats` 로 |
| `scripts/lib/feedSurvival.ts` | DELETE | 4개 사유·`fix` 예외가 모두 사라진다(D33)                                                                                                     |
| `scripts/lib/headState.ts`    | UPDATE | `invalidRefs` 제거(소비자였던 gitWalk 가 읽지 않는다). `strayDocPaths` 는 하네스가 쓰므로 유지                                               |
| `scripts/lib/git.ts`          | UPDATE | 소비자가 없어지는 `collectEverDeletedDocPaths`·`collectDeletedDocEvents`·`readIdAtDeletion` 제거(Task 1 에서 소비자 0 확인)                  |
| `scripts/lib/feedDocIds.ts`   | UPDATE | P3 이월: blob 일괄 읽기를 상한 단위로 나눈다(D34)                                                                                            |
| `scripts/lib/parseVault.ts`   | UPDATE | git 확인·`sourceCommit`·피드 해석을 env 없는 공용 함수로 분리하고 `parseVault` 가 그것을 쓴다(D30)                                           |
| `scripts/lib/generator.ts`    | UPDATE | `runFeedsGenerator` 가 `parseVault(env)` 대신 env 없는 피드 경로를 쓴다. `generatedAt` 은 응답 item `ts` 최댓값(D31)                         |
| `scripts/lib/payloads.ts`     | UPDATE | `FeedsPayload`·`buildFeeds` 에서 `env` 제거(`buildSummary` 는 유지). `latestItemTimestamp` 를 여기로 옮겨 두 호출처가 공유                   |
| `scripts/lib/artifact.ts`     | UPDATE | `readArtifact` 의 `expect.env` 를 선택으로(summary 만 기대). `feedsArtifactPath` 는 유지한다(Task 1 결정, Task 7.5)                          |
| `scripts/lib/feedCursor.ts`   | UPDATE | 주석의 `judgeFeedSurvival` 언급 정정. `resolveItems` 의 0건 드랍 위치가 R12(페이지 채움)를 만족하는지 Task 1.4 에서 확인                     |
| `scripts/lib/cliEnv.ts`       | UPDATE | 주석의 "두 CLI" 를 `summary.ts` 하나로. 로직 변경 없음                                                                                       |
| `scripts/feeds.ts`            | UPDATE | `feeds(vault, window)`, `--env` 옵션·검증 제거, `latestItemTimestamp` 이전, 헤더 주석 갱신                                                   |

### 하네스 (보호가 풀려 직접 수정)

| File                                           | Action | Justification                                                                                                             |
| ---------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| `harness/wiki-documents/documentState.ts`      | UPDATE | `DELETED_ID_REUSE` 게이트·`checkDeletedDocIdReuse`·`REASON_CODES` 항목 제거. `DUPLICATE_ID`·`ID_TAMPERED` 는 유지(D14)    |
| `harness/wiki-documents/documentInvariants.ts` | UPDATE | `checkFeedResolution`·`FeedResolutionStats` 제거(헤더 주석은 번호 재사용 금지 문구 유지)                                  |
| `harness/wiki-documents/documentIntegrity.ts`  | UPDATE | `buildReport` 입력·`gateExcluded` 메시지·`checkFeedResolution` 호출에서 3개 통계 제거. 피드는 env 없이 조립(`buildFeeds`) |
| `harness/wiki-documents/documentReport.ts`     | UPDATE | 리포트 필드·TXT 줄에서 `prunedFeeds`·`invalidExcludedRefs`·`unresolvedPaths` 제거                                         |

### 스키마·계약·빌드·CI (env 제거와 같이 움직여야 해서 P5 에서 당겨온다 — D29)

| File                                                | Action | Justification                                                                                                    |
| --------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------- |
| `scripts/schema/feeds.schema.json`                  | UPDATE | `env` 키·`required` 제거, 설명의 `cache/feeds.<env>.json` 문구 정리. `minItems` 는 P5                            |
| `scripts/schema/wiki-validation-report.schema.json` | UPDATE | `DELETED_ID_REUSE` enum 값, 3개 필드의 `properties`·`required` 제거                                              |
| `scripts/contract.json`                             | UPDATE | `feeds` 의 `--env` 옵션 삭제. `envs`·`artifacts` 경로 서술은 summary 기준으로 유지                               |
| `package.json`                                      | UPDATE | `build`·`build-dev` 의 `feeds --env …` 에서 `--env` 만 뺀다(`--out` 경로는 유지)                                 |
| `.github/workflows/ci.yml`                          | UPDATE | `Verify prod artifact pair`: feeds 는 `env` 기대 없이 읽고, `generatedAt` 일치 검사를 `sourceCommit` 일치로 대체 |

### 테스트 (Task 1 이 현재 줄·케이스로 확정)

| File                                                                                                                                                                                                                                                                                                                                                                    | Action          | Justification                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/lib/__tests__/feedSurvival.test.ts`, `feedSurvival.invariant.test.ts`                                                                                                                                                                                                                                                                                          | DELETE          | 대상 모듈이 사라진다. 새 규칙은 `gitWalk` 쪽 테스트가 고정한다                                                                                  |
| `scripts/lib/__tests__/gitWalk.invariant.test.ts`(RR1~RR6)                                                                                                                                                                                                                                                                                                              | REWRITE         | 환경·사유 구분이 사라진다                                                                                                                       |
| `scripts/__tests__/feedDraftLeakage.visibility.test.ts`, `feedVisibility.visibility.test.ts`, `vaultEnvParity.visibility.test.ts`                                                                                                                                                                                                                                       | REWRITE         | "prod 에서 draft 피드가 걷힌다"가 "id 를 싣는다·summary(prod)에 없다"로                                                                         |
| `scripts/__tests__/vaultVisibility.visibility.test.ts`(피드 구간 약 3건)                                                                                                                                                                                                                                                                                                | UPDATE          | summary·문서 가시성 단언은 유지                                                                                                                 |
| `scripts/__tests__/feedPathReuse.invariant.test.ts`, `feedLifecycle.invariant.test.ts`, `feedReferenceScope.invariant.test.ts`                                                                                                                                                                                                                                          | UPDATE          | 통계 단언 제거, 새 규칙의 id·드랍 단언 유지                                                                                                     |
| `scripts/__tests__/exampleVault.build.test.ts`, `payloadAssembly.build.test.ts`, `vaultRoot.migration.test.ts`, `feeds.flow.test.ts`(JS1·JS2)                                                                                                                                                                                                                           | UPDATE          | 통계 필드·`env` 기대 제거                                                                                                                       |
| `scripts/__tests__/feeds.contract.test.ts`, `feedsDocAxis.contract.test.ts`, `feeds.test.ts`, `feedsCount.options.test.ts`, `feeds.suppression.test.ts`, `summaryArtifactSet.build.test.ts`, `feedsGitTimeout.contract.test.ts`, `runtimeSeparation.test.ts`(feeds CLI 를 `--env dev` 로 호출, 79·111행)                                                                | UPDATE          | `feeds(vault, 'dev'\|'prod', …)` 위치 인자 약 43곳 → `feeds(vault, window)`, CLI `--env` 인자 제거                                              |
| `scripts/lib/__tests__/gitWalk.integration.test.ts`, `parseVault.invariant.test.ts` (실제 위치는 `lib/__tests__`)                                                                                                                                                                                                                                                       | UPDATE          | 위와 같은 위치 인자 수정                                                                                                                        |
| `scripts/lib/__tests__/payloads.test.ts`(`buildFeeds` 5키 단언 `['env','generatedAt',…]`·`env` 스탬프 단언 133~159행), `artifact.test.ts`(`buildFeeds({ env … })` 79행), `artifact.build.test.ts`(FA1, 경로 탈출 방어), `artifact.source-scan.test.ts`, `scripts/__tests__/artifactPaths.build.test.ts`(PL9)                                                            | UPDATE          | `env` 키·`feedsArtifactPath` 결정(Task 7.5)에 따른 개정. `artifact.*` 중 `artifactPaths.build` 만 `scripts/__tests__`, 나머지는 `lib/__tests__` |
| `scripts/__tests__/publicContract.contract.test.ts`(`contract.json` 결속: feeds `--env` 선언 151행·환경별 빌드 명령 338~350행·`feedsArtifactPath` 대조 394행·옵션별 `--env` 인자 464행), `scripts/__tests__/cli.*.test.ts`(contract·integration·options), `schemaValidator.test.ts`, `deadValues.guard.test.ts`                                                         | UPDATE          | `--env` CLI·`contract.json`·스키마 결속·리포트 샘플 필드                                                                                        |
| `scripts/__tests__/readmePayloadShape.contract.source-scan.test.ts`(FP1 389행: README feeds 봉투 예시 키 ↔ `feeds.schema.json` required 양방향, LZ8 628행: README 플래그표 ↔ `parseArgs`), `readme.contract.source-scan.test.ts`(213행 `feedsArtifactPath`·feeds 봉투 샘플 `env: 'dev'`)                                                                                | UPDATE          | README `env` 서술 제거와 **같은 커밋에서** 개정(Task 7.10). FP1 은 스키마의 `env` 를 빼는 순간 실패한다                                         |
| `scripts/lib/__tests__/feed.test.ts`(통계 샘플 `prunedDocRefs`·`prunedFeeds`·`unresolvedPaths` 30~33행), `feed.commits.test.ts`, `scripts/test-utils/feedSubjects.ts`, `scripts/test-utils/cursorVault.ts`(125행 `judgeFeedSurvival` 주석)                                                                                                                              | UPDATE          | 통계 샘플 필드·낡은 주석 정리                                                                                                                   |
| `scripts/lib/__tests__/git*.test.ts`, `atomicGit.errors.test.ts`, `gitWalk*.test.ts`, `headState.test.ts`, `failClosed.test.ts`                                                                                                                                                                                                                                         | UPDATE / DELETE | 제거되는 함수·필드 관련 케이스                                                                                                                  |
| `harness/wiki-documents/__tests__/documentReport*.test.ts`, `documentState*.test.ts`, `documentEnforcement.test.ts`, `documentInvariants.test.ts`, `documentGuidance.contract.test.ts`, `documentIntegrity.errors.test.ts`(통계·제거 대상 키워드 4건), `documentIntegrityConventionScope.commits.test.ts`(1건); `harness/enforce/__tests__/wikiDocuments.guard.test.ts` | UPDATE          | 리포트·사유 코드·통계 출력 줄·README 결속                                                                                                       |
| `harness/wiki-documents/__tests__/ciArtifacts.contract.test.ts`(`ci.yml` 검증 블록 결속: feeds 봉투 `env: 'prod'` 69행, `payloads.feeds.env = 'dev'` 훼손 케이스 154행, `generatedAt` 불일치 케이스 186~189행)                                                                                                                                                          | UPDATE          | Task 7.8 의 `ci.yml` 변경과 **같은 커밋에서** 개정(`sourceCommit` 불일치 케이스로 대체)                                                         |
| 신규 `scripts/__tests__/feedVerdictFree.invariant.test.ts`(이름은 구현 때 확정), `scripts/__tests__/feedsEnvFree.contract.test.ts`, 억제 R11 ①·③ 케이스                                                                                                                                                                                                                 | CREATE          | 새 규칙·`--env` 제거·`generatedAt`·억제 조합을 고정                                                                                             |

### 문서

| File                                                     | Action | Justification                                                                                                                               |
| -------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `README.md`                                              | UPDATE | 코드와 직접 대조되는 서술(사유 표·`--env`·`env` 필드·생존 규칙·사유 코드 표)만. 나머지 문서 정합은 P5                                       |
| `docs/prds/feed-doc-id-resolution/decisions.md`          | CHECK  | D28~D34 와 D24 정정은 plan 작성 단계에서 이미 반영했다(커밋만 남음). 이 phase 에서 새로 생기는 결정만 추가                                  |
| `docs/prds/feed-doc-id-resolution/contract.md`, `prd.md` | UPDATE | contract §8 의 "`feedSurvival.ts` — 판정 단순화"와 R4 문구를 "삭제" 기준으로 정정, §9 의 P4 결과. PRD Phase 4 표·본문의 "단순화"를 "삭제"로 |

## NOT Building

- `schemaVersion` 변경·마이그레이션(D13). `docs` 의 `minItems: 1` 과 `schemaValidator.ts` 의 `minItems` 지원은 P5(R15).
- `summary` 의 `--env`·`env`·`generatedAt` 정의 변경. summary 는 환경을 계속 안다.
- README 의 전체 문서 정합(커서 예시, `schemaVersion` 상시 규칙, gitlink 조건, "id 정정은 메인 줄기에서 직접 커밋한다" 운영 규칙 등)과 소비자 전달 문서 — P5·P6.
- `--doc` 의 `--count` 채우기, 2배치 구조 변경(D01, D15).
- 사이드 브랜치의 피드 이후 삭제·재생성, 리터럴 pathspec 이 디렉터리였던 경로와 맞는 경계: 알려진 한계로 유지한다(D24 기록, 이 저장소 이력에서는 발생하지 않는다).
- 문서 내용 수정, 히스토리 재작성. sas-webfront 코드 수정.

---

## Step-by-Step Tasks

작업 단위는 둘이다. **작업 A**(Task 2·3·4·5)를 먼저 끝내고 **작업 B**(Task 6·7·8)로 간다. 두 작업은 같은 테스트 파일을 일부 공유하므로 병렬로 하지 않는다. 각 작업은 RED → GREEN → 개정 순서로 커밋한다.

### Task 1: 조사 확정 (코드 변경 없음, 결과는 이 plan 의 Notes 에 반영)

- **ACTION**: P1 `scope.md` 의 줄 번호는 P3 이전이므로 현재 트리에서 다시 확정한다. 탐색은 폴더를 좁혀 수행한다(보호 훅의 재귀 검색 한도).
- **IMPLEMENT**: 다음을 조사해 Notes 에 표로 남긴다.
  1. 제거 대상의 소비자: `collectEverDeletedDocPaths`·`collectDeletedDocEvents`·`readIdAtDeletion`·`feedsArtifactPath`·`invalidRefs`·`FEED_REF_REASONS`·`checkFeedResolution`·`FeedWalkStats` 4필드의 모든 사용처(제품·테스트·하네스·`harness/enforce` 정책 JSON). 소비자가 테스트뿐이면 함수와 그 테스트를 함께 제거한다(knip 이 미사용 export 를 잡는다).
  2. **결속 테스트**(P3 에서 놓쳤던 유형): (a) README 와 코드를 직접 대조하는 테스트(`readme.contract.source-scan`·`readmePayloadShape.contract.source-scan`·하네스 `documentGuidance.contract`) 중 이 phase 가 바꾸는 항목, (b) 임시 저장소 복사 목록(`prePushHook.integration.test.ts` 등)이 이 phase 에서 삭제·추가하는 파일을 가리키는지, (c) 새 파일의 `git add` 등록 필요 여부, (d) `contract.json`·스키마를 읽는 결속 테스트(스키마가 쓰는 키워드, 경로 목록, 옵션 선언) — 이미 확인된 것: `publicContract.contract`, `readmePayloadShape.contract.source-scan` FP1·LZ8, `readme.contract.source-scan`, `payloads.test`, 하네스 `ciArtifacts.contract`. 그 밖에 더 있는지 폴더별 검색으로 전수 확정한다, (e) `harness/enforce/*.json`(text-requirements·case-ids·rule-decisions 등)이 `feeds --env`·`cache/feeds.<env>.json`·`DELETED_ID_REUSE`·`prunedFeeds` 를 요구하는지.
  3. `feeds --env x` 가 `parseCliInvocation` 을 거쳐 exit 2 가 되는지(알 수 없는 옵션 → `parseArgs` 가 던짐 → `process.exitCode = 2`)를 코드와 실행으로 확인한다.
  4. R12 의 현재 상태: `walkCursorPage` 의 배치 루프가 0건 드랍 뒤에도 페이지를 채우는지(`resolveItems` 가 생존자만 돌려주는 구조), 기존 `feeds.flow.test.ts`·`feedCursor` 테스트 중 이를 고정한 것.
  5. 억제 R11 ①(해석 결과와 무관하게 피드 id 로 빠진다, `docs` 가 비었든 아니든)·③(커서 조회 ↔ 전량 워크 일치) 중 이미 고정된 것과 새로 써야 할 것. ②는 `feeds.flow` WA7·WA8 이 고정한다.
  6. 테스트 개정 분류표: 파일·케이스마다 (a) 새 규칙으로 개정, (b) 삭제(대상 소멸), (c) 시그니처만 기계 수정, (d) 변경 없음. P3 에서 이미 개정한 케이스는 "P3 개정분 → 통계·env 만 재개정"으로 표시한다.
  7. `scripts/test-utils/payloadBuilders.ts`·`walkFeeds.ts`·`prebuildArtifacts.ts` 의 `env` 줄과 옛 불변식 1 주석 위치.
  8. 하네스 `strayDocPaths`·`headDocs` 사용처(`documentState.ts`·`documentIntegrity.ts`)가 `headState` 에서 계속 필요한지(필요하다면 `HeadDocState` 에서 무엇을 남기는가).
- **MIRROR**: P3 plan Task 1 의 표 형식.
- **GOTCHA**: 하네스 파일은 보호가 풀려 직접 편집할 수 있다. 첫 수정마다 GateGuard 가 사실 진술(importers, 영향 API, 사용자 지시)을 요구하므로 진술하고 재시도한다.
- **VALIDATE**: 표의 모든 제거 대상에 소비자 목록이 있고, 결속 테스트 (a)~(e) 에 "해당 없음 또는 변경 필요"가 적혀 있다.

### Task 2: 작업 A RED — 새 규칙 테스트를 먼저 쓴다

- **ACTION**: 구현 전에 새 규칙을 고정하는 실패 테스트를 쓰고 실패 사유가 "미구현"인지 확인한다. 임시 저장소(`initVault`·`writeDoc`·`feedCommit`) 위주로 쓴다.
- **IMPLEMENT**: 다음 케이스를 `scripts/__tests__/feedVerdictFree.invariant.test.ts`(이름은 구현 때 확정)와 기존 `gitWalk*` 테스트에 둔다.
  1. **draft 문서**: draft 문서(frontmatter `draft: true`)를 가리킨 피드가 환경과 무관하게 그 id 를 싣는다(R3, 시나리오 7).
  2. **삭제된 문서**: 삭제 직전 id 를 싣는다(시나리오 10). 삭제된 문서만 가리키던 피드도 id 가 있으면 남는다.
  3. **invalid(제외) 문서**: `DUPLICATE_ID`·스키마 위반으로 제외된 문서의 id 도 싣는다(걷지 않는다).
  4. **읽지 못한 참조**: 그 참조만 빠지고 다른 참조가 있으면 피드는 남는다. 전부 못 읽으면 드랍.
  5. **0건 드랍(R12)**: 문서를 건드리지 않은 `feed:` 커밋(`--allow-empty`)·`fix` 피드·기사 전용 피드가 모두 드랍된다. 드랍은 `count` 계산 앞에서 일어나 페이지가 채워지고 `nextCursor` 규칙은 그대로다.
  6. **중복 id**: 같은 id 를 가리키는 경로가 여럿이면 `docs[]` 에 한 번만 실린다(기존 `judgeFeedSurvival` 의 중복 제거 보존).
  7. **통계 필드 부재**: `FeedWalkStats` 가 `unpublishedFeedCommits`·`warnings` 만 갖는다(타입·런타임 키 대조).
  8. **억제 R11 ①·③**: 억제된 피드 id 는 해석 결과와 무관하게(`docs: []` 포함) 빠지고, 억제 구간에서도 `nextCursor` 가 이어진다. ③ 의 비교는 같은 코드 경로끼리가 되지 않도록 **세 경로**를 모두 쓴다: 전량 워크(`collectFeedItems` + `applyIgnoreFeeds`, 하네스 방식) ↔ 커서 조회(`makeFeedItemResolver` 를 쓰는 `walkCursorPage`) ↔ `runFeedsGenerator` 경로(가능하면). 셋이 같은 id·순서를 내야 한다.
  9. **하네스**: `DELETED_ID_REUSE` 가 사유 코드·리포트 스키마·집행 어디에도 없고, 삭제된 문서의 id 를 다시 쓴 문서가 제외되지 않으며, `DUPLICATE_ID`·`ID_TAMPERED` 는 그대로 동작한다(R13). 리포트에 3개 필드가 없다.
- **MIRROR**: `scripts/test-utils/feedDocIdScenarios.ts`·`tmpGitVault.ts` 의 도우미, P3 의 `feedDocIdResolution.contract.test.ts` 구조.
- **GOTCHA**: P3 에서 PL11·PG7 로 보호하던 제외 진단(`invalidExcludedRefs` 의 `{path, sha}`)은 D12 에 따라 이 phase 에서 사라진다. 사라지는 보호는 지우는 것이 아니라 "필드가 없고 경로·사유 코드 진단은 남는다"로 바꿔 고정한다.
- **VALIDATE**: 새 테스트가 실패하고 사유가 모두 미구현(판정이 남아 있음·필드 존재·`DELETED_ID_REUSE` 존재)이다. 변경 전부터 통과하는 회귀 테스트는 별도로 표시한다. 새 테스트 파일은 `git add` 로 등록되어야 임시 저장소 복사 목록·사본 동기화에 잡힌다. RED 만 커밋하며 인계 사항을 커밋 본문에 싣는다.

### Task 3: 작업 A GREEN — 제품 코드에서 판정·통계 제거

- **ACTION**: `gitWalk.ts` 를 단순화하고 사라진 것들을 정리한다.
- **IMPLEMENT**:
  1. `gitWalk.ts`: `FeedWalkOptions` 를 `{ runGit? }` 로, `buildResolveContext` 에서 `headState`·`env`·`headIds`·`allHeadIds`·`invalidIds` 를 제거한다. 컨텍스트는 해석기와 통계만 든다. `resolveFeedItems` 는 id 가 있는 참조만 중복 없이 모으고 0건이면 건너뛴다. `FeedWalkStats` 는 `FeedParseStats` 로 대체한다(`prunedDocRefs`·`prunedFeeds`·`unresolvedPaths`·`invalidExcludedRefs` 제거).
  2. `feedSurvival.ts` 와 그 테스트 삭제.
  3. `headState.ts`: `invalidRefs` 제거. 소비자가 하네스뿐인 필드는 Task 1 결과에 따른다.
  4. `git.ts`: 소비자가 0 이 된 `collectEverDeletedDocPaths`·`collectDeletedDocEvents`·`readIdAtDeletion` 제거(하네스 게이트 제거 — Task 4 — 와 같은 커밋 묶음에서). `getFileHistory`(summary 의 derive)는 유지한다.
  5. `feedDocIds.ts`(P3 이월): `cat-file --batch` 요청을 상한 단위(모듈 상수)로 나눠 호출한다. 요청 수가 상한을 넘어도 결과가 같아야 한다. 러너의 출력 버퍼 상한을 코드로 확인해 상수를 정한다.
  6. `scripts/test-utils/payloadBuilders.ts` 의 옛 불변식 1 주석 정리.
- **MIRROR**: 위 「판정 없는 id 싣기」 패턴, P3 의 `feedDocIds.ts` 구조.
- **IMPORTS**: 제거된 모듈을 import 하던 곳은 `typecheck` 가 잡는다.
- **GOTCHA**: 하네스 3파일이 `FeedWalkStats` 를 타입으로 import 하므로 같은 묶음에서 Task 4 와 함께 컴파일이 맞아야 한다. 작업 A 의 GREEN 커밋은 제품과 하네스를 같이 담을 수 있다(`test:harness` 가 통과하는 단위).
- **VALIDATE**: Task 2 의 테스트 통과, `pnpm run typecheck`·`knip`(미사용 export 0)·`lint:strict`.

### Task 4: 작업 A GREEN — 하네스·스키마·리포트 정리 (D12, D14, D25)

- **ACTION**: 통계 필드와 `DELETED_ID_REUSE` 를 하네스·스키마·테스트와 한 묶음으로 제거한다(보호가 풀려 직접 수정).
- **IMPLEMENT**:
  1. `documentState.ts`: `DELETED_ID_REUSE` 게이트 호출·`checkDeletedDocIdReuse`·`REASON_CODES` 항목 제거(배열 순서가 우선순위이므로 남은 순서를 유지). `hasGitRunner` 가 다른 용도(ID_TAMPERED)로 쓰이면 유지.
  2. `documentInvariants.ts`: `checkFeedResolution`·`FeedResolutionStats` 제거.
  3. `documentIntegrity.ts`: `buildReport` 입력에서 3개 통계 제거, `gateExcluded` 의 "이 문서를 가리킨 feed 커밋" 목록 제거(제외 진단은 경로·사유 코드), `checkFeedResolution` 호출 제거. `droppedFeeds`·`excluded`·`unpublishedFeedCommits` 는 유지.
  4. `documentReport.ts`: 리포트 필드·TXT 줄 제거.
  5. `wiki-validation-report.schema.json`: `DELETED_ID_REUSE` enum 값과 3개 필드 제거(스키마가 `additionalProperties: false` 이므로 필드와 스키마를 동시에).
  6. `README.md` 중 코드와 대조되는 서술: 사유 코드 표의 `DELETED_ID_REUSE` 행, 「지운 경로에 다시 문서를 만들면 새 문서」 단락, id 정정 2번의 제약 문장, 피드 생존 규칙 표와 `FEED_REF_REASONS` 대조 부분, 검사 출력 어휘 중 사라진 줄. 결속 테스트가 요구하는 만큼만 바꾸고 나머지는 P5 에 둔다.
  7. 하네스 가드 출력 줄(`wikiDocuments.guard.test.ts`)에서 사라진 통계 제거.
- **MIRROR**: P2 가 `dropped=N` 을 추가한 방식(`droppedFeeds.ts`, 가드 출력).
- **GOTCHA**: 새 파일을 만들거나 지우면 임시 저장소 복사 목록(`prePushHook.integration.test.ts` 등)과 `git add` 등록을 확인한다(P2 에서 놓쳤던 결속). 리포트 스키마·README 표·코드 enum 을 동시에 고정하는 테스트(`documentState.contract.test.ts` PL3, `documentGuidance.contract.test.ts`)는 같은 커밋에서 함께 맞춘다.
- **VALIDATE**: `pnpm run test:harness` 통과, `harness/enforce` 집행 테스트 통과, README 결속 테스트 통과.

### Task 5: 작업 A 기존 단언 개정 (Task 1 의 분류 (a)·(b))

- **ACTION**: 판정·통계를 고정하던 기존 테스트를 새 규칙으로 바꾼다. 단언을 지우거나 완화하지 않고 **어떤 id 를 싣는지**까지 같은 보호력을 유지한다.
- **IMPLEMENT**: 위 「Files to Change」 테스트 표의 REWRITE·UPDATE 행. `feedDraftLeakage`·`feedVisibility`·`vaultEnvParity` 는 "prod 에서 걷힌다"를 "id 를 싣는다, summary(prod)에 없다"로 바꾼다. `vaultVisibility` 의 summary·문서 가시성 단언은 그대로 둔다. `exampleVault.build` 는 환경과 무관하게 4건과 각 `docs[].id` 를 고정한다.
- **GOTCHA**: 통계 단언만 지우고 남은 단언이 비어 있으면 공허하다. 지운 통계가 보호하던 것(걷힌 참조가 조용히 사라지지 않는다)은 `dropped-feed` 보고와 id 단언으로 대체되는지 케이스마다 적는다. `feeds(vault, 'prod', …)` 위치 인자를 쓰는 곳은 작업 B 에서 기계 수정한다(작업 A 에서는 인자를 유지).
- **VALIDATE**: 개정한 파일을 `pnpm exec vitest run --project scripts <파일들>` 로 실행해 통과. 작업 A 종료 시 `pnpm run test`·`test:harness` 전체가 통과한다. 작업 A 의 GREEN 커밋(type=feat, scope=P4) 뒤 mini 감사(`--regression none`).

### Task 6: 작업 B RED — env 제거 테스트를 먼저 쓴다

- **ACTION**: `feeds` 가 환경을 모른다는 계약을 실패 테스트로 먼저 고정한다.
- **IMPLEMENT**: `scripts/__tests__/feedsEnvFree.contract.test.ts`(이름은 구현 때 확정).
  1. `node scripts/feeds.ts --env prod --count 1` 이 exit 2(stderr 에 `Unknown option`)이고 stdout 이 비어 있다(R8).
  2. 응답과 `--out` 파일에 `env` 키가 없고 `feeds.schema.json` 검증을 통과한다. `additionalProperties: false` 로 `env` 가 있으면 실패한다.
  3. `feeds(vault, window)` 시그니처. 두 환경(`dev`·`prod`)의 `build`/`build-dev` 산출 파일 내용이 같다(경로는 `cache/feeds.<env>.json` 유지).
  4. `generatedAt` = 응답에 실린(억제 후) item `ts` 의 최댓값. 라이브 응답과 `--out` 아티팩트가 같은 정의다. 억제된 피드의 `ts` 는 어디에도 남지 않는다(CWE-204, FC7).
  5. `readArtifact({ expect: { schemaVersion }, path })` 가 `env` 없는 feeds 를 읽는다. summary 는 `env` 기대를 유지하고 `env-mismatch` 를 계속 거른다.
  6. `contract.json` 의 `feeds` 옵션에 `--env` 가 없고 `summary` 에는 있다.
  7. 두 산출물의 `sourceCommit` 이 같다(불변식 7 유지).
- **MIRROR**: `scripts/__tests__/cli.contract.test.ts` 의 종료 코드·스트림 단언 방식.
- **VALIDATE**: 새 테스트가 미구현 사유로 실패한다. 새 파일은 `git add` 로 등록한다. RED 커밋(type=test, scope=P4)에 인계 사항을 싣는다.

### Task 7: 작업 B GREEN — `feeds` 에서 env 제거 (D23, D29, D30, D31)

- **ACTION**: 환경을 아는 경로(summary)와 모르는 경로(feeds)를 분리하고 `env` 를 걷는다.
- **IMPLEMENT**:
  1. `parseVault.ts`: git 가용성·이력 무결성·`sourceCommit`·피드 해석(`collectFeedItems`, env 없음)을 하나의 공용 함수(이름은 구현 때 확정. 예: `parseFeedHistory`)로 빼고, `parseVault(vaultDir, env, …)` 는 그 함수와 summary 도출(`loadHeadDocState`·`derive`)을 합친다.
  2. `generator.ts`: `runFeedsGenerator` 가 `parseVaultAt(vault, env, …)` 대신 위 함수를 쓴다. `FeedsGeneratorInput.env` 제거. `generatedAt` 은 `walkCursorPage` 가 돌려준(억제 후) items 의 `latestItemTimestamp`. `runSummaryGenerator` 는 변경 없음.
  3. `payloads.ts`: `FeedsPayload.env`·`FeedsInput.env`·`buildFeeds({env})` 제거. `latestItemTimestamp` 와 `EPOCH` 를 `feeds.ts` 에서 옮겨 두 호출처가 공유한다. `buildSummary` 는 `env` 를 유지한다.
  4. `feeds.ts`: `feeds(vault, window)`, `computeFeeds` 에서 `isEnv` 검증 제거, `parseArgs` 의 `env` 옵션·`main` 의 `--env` 검증·`runFeedsGenerator({env})`·`feeds(vault, values.env, …)` 제거, 헤더 주석 갱신. `makeFeedItemResolver(vaultDir, { runGit })`.
  5. `artifact.ts`: `readArtifact` 의 `expect.env` 를 선택으로(`expected.env !== undefined && payload.env !== expected.env`). `feedsArtifactPath` 는 **유지한다(Task 1 결정 — 아래 근거)**. 소비자는 `prebuildArtifacts.ts` 하나가 아니라 6곳이다: `artifactPaths.build`(PL9), `lib/__tests__/artifact.build`(FA1, 경로 탈출 방어 케이스 포함), `lib/__tests__/artifact.test`(AR), `artifact.source-scan`, `publicContract.contract`(394행), `readme.contract.source-scan`(213행). `--out` 경로 틀 `cache/feeds.<env>.json` 은 D23 에 따라 그대로이므로 함수 유지가 기본이다. 제거하려면 위 테스트를 개정하되 **경로 탈출 방어(FA1)의 보호가 약해지지 않아야** 한다. 어느 쪽이든 knip 이 미사용 export 를 잡는다.
  6. `cliEnv.ts` 주석, `walkFeeds.ts`·`prebuildArtifacts.ts` 의 `env`.
  7. `feeds.schema.json`: `env` 제거. `contract.json`: `feeds` 의 `--env` 삭제. `package.json`: `build`·`build-dev` 에서 `feeds` 의 `--env …` 만 삭제.
  8. `ci.yml`: `Verify prod artifact pair` 에서 feeds 는 `readArtifact` 에 `env` 를 기대하지 않고, summary 와 feeds 의 `generatedAt` 일치 검사를 삭제한다(두 산출물의 같은 세대 판별은 `sourceCommit` 일치가 맡는다 — D26). 블록을 로컬에서 그대로 실행해 사전 확인한다(CI 변경은 push 뒤에만 검증되므로).
  9. 하네스 `documentIntegrity.ts` 의 `buildFeeds({ env, … })` 호출에서 `env` 제거.
  10. **README 와 결속 테스트(같은 커밋, P5 로 미루지 않는다)**: README `### feeds` 절의 사용법 코드블록·플래그 서술에서 `--env` 를 빼고, 「공통 계약」·「dev / prod」 의 feeds 관련 서술과 `### feeds 반환값` 의 봉투 예시·`env` 키 설명을 제거하며 `generatedAt` 정의를 item `ts` 최댓값으로 바로잡는다(빠른 시작의 `feeds --env dev` 예시 포함). 같은 커밋에서 `readmePayloadShape.contract.source-scan` FP1 의 required 기대값에서 `env` 를 빼고 `readme.contract.source-scan` 의 feeds 봉투 샘플(`env: 'dev'`)을 고친다. 스키마에서 `env` 를 빼는 순간 FP1 이 실패하므로 분리할 수 없다. LZ8(플래그표 ↔ `parseArgs`)은 `COMMON_FLAGS` 가 `env` 를 제외하는 구조라 사용법 코드블록 문구가 바뀌지 않는 한 유지되지만 README 서술 수정은 필요하다.
- **MIRROR**: 위 「환경을 아는 쪽과 모르는 쪽의 분리」 패턴, P3 의 `makeFeedItemResolver`.
- **GOTCHA**: ① `generator.ts` 의 정적 import 그래프에 파싱·파생 툴체인을 넣지 않는다(헤더 주석의 제약). 새 공용 함수는 기존처럼 동적 import 로 연다. ② `runFeedsGenerator` 는 캐시와 라이브 응답이 같은 페이지를 내야 하므로 페이지 계산(`walkCursorPage`)을 그대로 쓴다. ③ `generatedAt` 이 summary 와 달라지므로 FA12 와 `ci.yml` 일치 검사를 같은 커밋에서 바꾼다.
- **VALIDATE**: Task 6 의 테스트 통과, `typecheck`·`knip`·`lint:strict`, `pnpm run build`·`pnpm run build-dev` 를 사본에서 실행해 산출 파일 형태 확인.

### Task 8: 작업 B 기존 테스트 호출부 개정

- **ACTION**: `feeds(vault, 'dev'|'prod', window)` 위치 인자 호출 약 43곳과 `--env` CLI 테스트를 새 시그니처로 바꾼다. 의미 단언은 건드리지 않는다.
- **IMPLEMENT**: `scripts/__tests__/` 의 `feeds.contract`·`feedsDocAxis.contract`·`feeds.test`·`feedsCount.options`·`feeds.suppression`·`summaryArtifactSet.build`(FA12 의 `generatedAt` 동치를 `sourceCommit` 동치로)·`feedsGitTimeout.contract`·`runtimeSeparation`(feeds CLI `--env dev` 호출), `lib/__tests__/` 의 `gitWalk.integration`·`parseVault.invariant`·`payloads.test`(`buildFeeds` 키 단언·`env` 스탬프)·`artifact.test`·`artifact.build`, `artifactPaths.build`, `publicContract.contract`(feeds `--env` 선언·환경별 빌드 명령·옵션별 `--env` 인자), `cli.*` 3파일(feeds 쪽 `--env` 줄), `feed.test`·`feed.commits`·`feedSubjects` 의 통계 샘플, `feeds.options.test.ts` 의 `generatedAt` 단언, 하네스 `ciArtifacts.contract`(Task 7.8 과 같은 커밋). `servingCostProfile.invariant` 등 `feeds` 를 부르는 다른 테스트는 Task 1 목록을 따른다.
- **GOTCHA**: 기계 수정이라도 `env` 별 기대(`dev` 3건·`prod` 0건)가 남은 곳은 새 규칙(4건·id 실림)으로 의미가 바뀐다. 호출부만 바꾸고 단언을 두면 실패하므로 Task 5 에서 끝낸 곳과 겹치지 않는지 확인한다.
- **VALIDATE**: `pnpm run test` 전체 통과(작업 B 종료). 작업 B GREEN 커밋(type=feat, scope=P4) 뒤 mini 감사(`--regression none`).

### Task 9: 변경 전 저장본(`baseline/`) 비교와 성능 측정

- **ACTION**: P1 `baseline/` 저장본과 P3 결과를 기준으로 최종 결과를 대조한다.
- **IMPLEMENT**: 이 저장소 HEAD 이력의 `feeds --count 200` 이 4건(`bd8bf74279b0`·`4eb6ee1c9d6b`·`eca3be1e87bd`·`fdabfe65a127`, P3 의 dev 결과와 같은 순서·id·`docs[].id`)이고 `nextCursor: null` 인지 확인한다. `--env` 를 주면 exit 2. `build`·`build-dev` 의 두 feeds 파일 내용이 같다. `count=100` 시간(HEAD 문서 파싱이 빠졌으므로 P3 의 0.25초 이하)을 3회 측정해 표로 남긴다. 사본에서 `pnpm run build` 후 `ci.yml` 의 검증 블록을 그대로 실행한다.
- **VALIDATE**: 표와 대조 결과가 Notes 에 있다.

### Task 10: 문서·결정 기록과 최종 검증

- **ACTION**: 결정 기록·계약·PRD 를 이 phase 결과에 맞추고 전체 검증을 돌린다.
- **IMPLEMENT**: `decisions.md` 의 D28~D34 와 D24 정정은 plan 단계에서 이미 반영했으므로 이 phase 에서 새로 생긴 결정만 추가한다. `contract.md`: §8 의 "`feedSurvival.ts` — 판정 단순화"와 R4 문구를 "삭제" 기준으로 정정하고(R4 는 모듈 부재와 R3 행동 테스트로 고정), §9 에 P4 결과를 적는다. `prd.md`: Phase 4 표·본문의 "단순화"를 "삭제"로, Phase 4 결과 기록. Task 1 결과를 Notes 에 채운다.
- **VALIDATE**: `pnpm exec prettier --check .`, `typecheck`, `lint:strict`, `knip`, `dup:report`, `pnpm run test`, `pnpm run test:harness` 통과.

---

## Testing Strategy

### Unit / Integration Tests

| Test                        | Input                                        | Expected Output                                               | Edge Case? |
| --------------------------- | -------------------------------------------- | ------------------------------------------------------------- | ---------- |
| draft 문서 피드             | draft 문서를 건드린 `feed:`                  | 그 id 를 싣는다(환경 무관)                                    | 예         |
| 삭제된 문서 피드            | 문서 삭제 뒤 피드                            | 삭제 직전 id 를 싣는다                                        | 예         |
| 제외(invalid) 문서 피드     | `DUPLICATE_ID`·스키마 위반 문서              | id 를 싣는다                                                  | 예         |
| 0건 피드                    | 위키 밖 파일·`--allow-empty` `feed:`, `fix`  | 드랍(모든 중요도)                                             | 예         |
| 일부만 읽힘                 | id 있는 경로 + 없는 경로                     | 있는 id 만 싣는다                                             | 예         |
| 같은 id 중복                | 한 피드가 같은 문서의 두 경로를 건드림(이동) | `docs[]` 에 한 번                                             | 예         |
| 페이지 채움                 | 드랍이 섞인 이력, `count=N`                  | N 건을 채우고 `nextCursor` 규칙 유지                          | 예         |
| 억제 조합                   | `--ignore` 에 `docs: []` 피드 포함           | 해석과 무관하게 빠지고 커서가 이어진다. 커서 조회 = 전량 워크 | 예         |
| `--env` 거부                | `feeds.ts --env prod`                        | exit 2                                                        | 예         |
| 응답·파일 `env` 부재        | 응답·`--out`                                 | `env` 키 없음, 스키마 통과                                    |            |
| `generatedAt`               | 억제된 피드가 가장 최근인 이력               | 억제 후 응답 item `ts` 의 최댓값. 억제 피드 `ts` 누출 없음    | 예         |
| `readArtifact`              | summary(prod)·feeds(`env` 없음)              | 둘 다 fresh. summary 의 env 불일치는 stale                    |            |
| `DELETED_ID_REUSE` 부재     | 삭제 문서의 id 를 다시 쓴 문서               | 제외되지 않는다. `DUPLICATE_ID`·`ID_TAMPERED` 는 동작         | 예         |
| blob 읽기 분할              | 상한을 넘는 경로 수                          | 호출이 나뉘어도 결과가 같다                                   | 예         |
| 개인 git 설정·하위 폴더 cwd | `log.follow=true` 등                         | 결과가 같다(P3 보호 유지)                                     | 예         |

### Edge Cases Checklist

- [ ] 빈 저장소·`feed:` 커밋 0건·피드가 전부 드랍되는 저장소
- [ ] 같은 문서의 이동(rename)으로 한 피드가 두 경로를 건드린 경우
- [ ] draft 와 공개 문서를 함께 건드린 피드(둘 다 싣는다)
- [ ] 억제 밀집 구간에서 `items` 0건이어도 `nextCursor` 가 이어진다
- [ ] `SOURCE_DATE_EPOCH` 가 있어도 feeds `generatedAt` 은 item `ts` 최댓값(summary 에만 적용되는지 Task 1 확인)
- [ ] summary 의 `--env`·`env`·prod 에서 draft 제외가 그대로다
- [ ] 두 환경 산출 파일 내용 동일(경로만 다름)

---

## Validation Commands

### Static Analysis

```bash
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0=/workspace
pnpm run typecheck
pnpm run lint:strict
pnpm run knip
pnpm run dup:report
pnpm exec prettier --check .
```

EXPECT: 모두 통과(미사용 export·미사용 파일 0).

### Unit Tests (영향 범위)

```bash
pnpm exec vitest run --project scripts scripts/lib scripts/__tests__ scripts/test-utils
pnpm exec vitest run --project harness-self harness/wiki-documents/__tests__
```

EXPECT: 통과(작업 A·B 개정 파일 포함).

### Full Test Suite (phase 마지막 감사의 회귀)

```bash
pnpm run test
pnpm run test:harness
```

EXPECT: 회귀 없음. 뮤테이션은 PR 직전에만 돌린다(메모리 방침).

### Manual Validation

- [ ] 사본에서 `pnpm run build`·`build-dev` → 두 feeds 파일 내용 동일, `env` 키 없음
- [ ] `ci.yml` 의 `Verify prod artifact pair` 블록을 로컬에서 그대로 실행해 통과
- [ ] `node scripts/feeds.ts --env prod --count 1` → exit 2
- [ ] 이 저장소 `feeds --count 200` 이 4건이고 P3 결과와 같다

---

## Acceptance Criteria

- [ ] 수용 기준 R3·R4·R8·R11·R12·R13 이 테스트로 고정되어 통과한다(PRD Phase 4 Success signal). 기준별 고정 위치:

| 기준 | 내용                                                                                      | 고정하는 Task·테스트                                                                                           |
| ---- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| R3   | draft·삭제 문서 id 를 그대로 싣고, 못 읽으면 그 참조만 생략                               | Task 2.1~2.4 (`feedVerdictFree.invariant`), Task 5 의 개정 단언                                                |
| R4   | 피드 생존 판정에 draft·삭제 판정이 없다                                                   | Task 3.2 (`feedSurvival.ts` 삭제 — 모듈 부재가 곧 증거) + R3 행동 테스트. 문구를 "삭제" 기준으로 정정(Task 10) |
| R8   | `feeds --env` 는 exit 2, 응답·파일에 `env` 없음, 이 저장소 6건→4건                        | Task 6.1·6.2 (`feedsEnvFree.contract`), Task 5 (`exampleVault.build` 4건), Task 9                              |
| R11  | 억제 id 가 해석과 무관하게 빠지고 `nextCursor` 가 이어짐                                  | Task 2.8 (전량 워크·커서 조회·`runFeedsGenerator` 세 경로 비교), `feeds.flow` WA7·WA8 (②)                      |
| R12  | 중요도와 무관한 0건 드랍, 삭제 문서 id 유지, 페이지 채움                                  | Task 2.2·2.5, Task 1.4 (`walkCursorPage` 배치 확인)                                                            |
| R13  | `DELETED_ID_REUSE` 가 코드·스키마·README 어디에도 없음, `DUPLICATE_ID`·`ID_TAMPERED` 동작 | Task 2.9, Task 4.1·4.5·4.6                                                                                     |

- [ ] `feeds` 에 `--env`·응답 `env` 가 없고 summary 는 그대로다
- [ ] `feedSurvival.ts`·`FeedWalkStats` 4필드·`DELETED_ID_REUSE`·`checkFeedResolution` 이 코드·스키마·README 어디에도 없다
- [ ] 전체 단위·통합·하네스 테스트와 정적 검사가 통과한다

## Completion Checklist

- [ ] 기존 패턴(오류 분류·옵션 고정·테스트 이름 규칙)을 따른다
- [ ] 지운 통계 단언이 보호하던 것이 `dropped-feed` 보고·id 단언으로 대체되었다고 케이스마다 적었다
- [ ] 결속 테스트(README↔코드, 복사 목록, git 등록, 스키마·계약, harness/enforce 정책)를 확인했다
- [ ] 코드·주석에 plan·PRD 같은 임시 문서 참조가 없다
- [ ] 범위 밖 추가가 없다

## Risks

| Risk                                                                | Likelihood | Impact | Mitigation                                                                                                          |
| ------------------------------------------------------------------- | ---------- | ------ | ------------------------------------------------------------------------------------------------------------------- |
| 변경량이 커서 감사·리뷰가 두꺼워진다                                | 높음       | 중     | 작업 A·B 를 독립 커밋 묶음으로 두고 GREEN 마다 mini 감사. 문제가 커지면 B 를 별도 phase 로 떼도 재작업이 없다 (D28) |
| 하네스·스키마·README 가 서로 결속되어 한쪽만 바꾸면 테스트가 깨진다 | 중         | 중     | Task 1 에서 결속 테스트를 먼저 목록화하고 같은 커밋에서 함께 맞춘다                                                 |
| `env` 제거로 draft 피드의 제목·본문이 산출물에 담긴다               | 확정       | 중     | D03·D23 의 사용자 결정. 소비자가 summary(prod)와 대조해 숨긴다. P6 의 소비자 전달 문서에 명시                       |
| CI 변경은 push 뒤에야 검증된다                                      | 중         | 중     | `ci.yml` 검증 블록을 로컬에서 그대로 실행한다                                                                       |
| 통계 단언 제거로 보호가 약해진다                                    | 중         | 중     | 지운 단언마다 대체 보호(id 단언·`dropped-feed`)를 plan Notes 표에 적고 리뷰한다                                     |
| `generatedAt` 을 소비자가 두 산출물의 세대 판별에 쓴다              | 낮음       | 중     | 세대 판별은 `sourceCommit`. 소비자 코드는 저장소 밖이라 P6 전달 문서에 변경을 알린다(D26 되돌리는 조건)             |

## Notes

- **SAS Research: 생략 — 신규 외부 의존·버전 호환성 판단이 없고 기존에 확립된 내부 패턴(git 이력 읽기·JSON 스키마·`parseArgs`)만 쓴다. 근거가 되는 조사(PRD `research.md`)는 PRD 단계에서 끝났다.**
- **Open Questions → Task 대응표**

| Open Question                                                                          | 결정·대응                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P4 를 두 plan 으로 나눌지 (PRD 분할 검토)                                              | **나누지 않는다 (D28)**. 한 phase 안에서 작업 A·B 를 순차 진행. Task 2·3·4·5 = 작업 A, Task 6·7·8 = 작업 B                                                                                         |
| 스키마·계약·빌드·CI 의 `env` 제거 시점 (PRD 는 P5)                                     | **P4 로 당긴다 (D29)**. 응답에서 `env` 를 빼는 순간 strict 스키마·`readArtifact`·CI 검증이 같은 커밋에서 맞아야 build 가 깨지지 않는다. Task 7                                                     |
| `runFeedsGenerator` 가 `parseVault(env)` 를 계속 쓰는가                                | **쓰지 않는다 (D30)**. 피드 경로를 env 없는 공용 함수로 분리. Task 7                                                                                                                               |
| feeds `generatedAt` 정의·CI 일치 검사 (D26 의 P4 구현)                                 | 응답 item `ts` 최댓값(억제 후). CI 는 `generatedAt` 일치 대신 `sourceCommit` 일치. summary 정의는 불변 (D31). Task 6·7·8                                                                           |
| 통계 필드 제거 범위·제외 진단의 `{path, sha}` (P3 PL11 보호)                           | 4필드 + `invalidRefs` 제거, `unpublishedFeedCommits`·`warnings`·`droppedFeeds`·`excluded` 유지 (D32). Task 2·4·5                                                                                   |
| `feedSurvival.ts` 를 단순화할지 삭제할지                                               | **삭제 (D33)**. 남는 규칙이 "id 가 있는 참조만, 중복 없이, 0건이면 드랍" 한 줄이다. Task 3                                                                                                         |
| P3 이월 항목(blob 분할, 삭제 이력 함수, `invalidRefs`, 주석)                           | blob 분할 구현, 소비자 0 인 함수 제거, 주석 정리 (D34). 사이드 브랜치·리터럴 pathspec 경계는 알려진 한계로 유지. Task 3                                                                            |
| README 범위                                                                            | 코드와 직접 대조되는 서술만 P4(작업 A 는 Task 4.6, 작업 B 의 `--env`·`env`·`generatedAt` 는 Task 7.10), 나머지(커서 예시·`schemaVersion` 상시 규칙·gitlink 조건·`minItems`·id 정정 운영 규칙)는 P5 |
| `DELETED_ID_REUSE` 게이트와 회귀 테스트가 하네스 어디에 얼마나 걸려 있는가 (PRD `[~]`) | Task 1.1·1.2(e) 에서 소비자·결속 테스트를 전수 확정해 Notes 의 Task 1 결과 표에 채운다. 제거는 Task 4                                                                                              |
| 하네스 회귀·집행 테스트가 피드 통계·`env` 에 기대는 범위 (PRD `[~]`)                   | Task 1.2·1.6 에서 확정(이미 확인된 파일은 Files 표에 있음). 개정은 Task 4·5·7·8                                                                                                                    |

- **분할 검토 근거 (D28, 추론)**: 두 축이 같은 테스트 파일을 일부 공유한다(`feedsDocAxis`·`feeds.contract`·`feedDraftLeakage`·`vaultEnvParity` 등은 정책 단언과 `env` 위치 인자를 함께 가진다). 두 phase 로 나누면 파일마다 두 번 손대게 된다. `sas-prp-task` 는 phase 안의 여러 작업을 RED→GREEN 으로 반복하는 구조를 이미 지원하고, 분할하면 PRD 표·계약·결정 기록의 phase 번호를 모두 바꿔야 한다. 판정을 걷으면 `feeds` 에서 `env` 가 의미 없는 값이 되므로 A → B 순서가 자연스럽다.
- **이 저장소 이력에서 사이드 브랜치 한계가 발생하는가**: 병합 커밋 5건이 있지만 `feed:` 커밋 6건은 모두 첫 부모 이력 위에 있다(`git log --first-parent` 로 6건 확인). 따라서 P3 의 알려진 한계(사이드 브랜치에서 피드 이후 삭제·재생성)는 현재 발생할 수 없다. 오라클이 같은 첫 부모 방식이라 "전량 비교에서 어긋나지 않았다"는 그 자체로는 약한 근거였다.
- **훅이 그 경우를 막지 못하는 이유 (README 기준, 사이드 브랜치 blame 동작은 추론)**: 커밋 훅·`ID_TAMPERED` 는 "기존 문서의 id 를 바꾸는 것"을 막는다. 삭제 커밋과 재생성 커밋을 나누면 재생성은 "전: 없음 → 후: UUIDv7" 인 처음 등록이라 통과한다(README 도 "지운 경로에 다시 문서를 만들면 새 문서"라고 정한다). 한 커밋에서 OLD 를 NEW 로 바꾸는 경우만 막힌다. README 의 id 정정 2번 방법(파일을 지우는 커밋 → `id:` 없이 다시 추가하는 커밋)이 정확히 이 패턴이므로, 그것을 사이드 브랜치에서 하고 `--no-ff` 로 병합하는 것이 실제 발생 경로다. 대응은 훅 추가가 아니라 운영 규칙("id 정정은 메인 줄기에서 직접 커밋한다")이며 README 문구는 P5 에서 반영한다.
- **P3 이후 코드 상태(검증한 사실)**: `gitWalk.ts` 는 `FeedHeadState`(`headDocs`·`invalidDocs`)로 가시성을 판정하고, `feedSurvival.ts` 의 4개 사유와 `fix`·기사 전용 예외로 생존을 정하며, `FeedWalkStats` 4필드를 센다. `parseVault(vaultDir, env, …)` 가 summary·피드를 함께 만들고 `runFeedsGenerator` 도 그것을 거친다. 하네스는 `prunedFeeds`·`invalidExcludedRefs`·`unresolvedPaths` 로 리포트를 쓰고 `checkFeedResolution`·`DELETED_ID_REUSE` 를 집행한다. `ci.yml` 은 `readArtifact` 에 `env: 'prod'` 를 기대하고 두 산출물의 `generatedAt` 일치를 요구한다.
- **Task 1 결과 (Codex 솔 high 읽기 전용 조사 + 직접 실행 확인, 줄 번호는 조사 시점)**:
  - **제거 대상 소비자**: `collectEverDeletedDocPaths` 는 제품·하네스 실행 소비자 0(테스트만: `git.test`·`git.forms`·`atomicGit.errors`·`git.contract` PR5b 앵커) → 제거. `collectDeletedDocEvents`·`readIdAtDeletion` 의 실행 소비자는 `documentState.ts` 의 `DELETED_ID_REUSE` 게이트뿐 → 게이트와 함께 제거(`DeletedDocEvent` 타입 포함, `getFileHistory` 유지). `judgeFeedSurvival`·`FEED_REF_REASONS` → 모듈·전용 테스트 삭제, README 결속(`readme.contract.source-scan` EN4·사유표 마커) 제거. `checkFeedResolution`·`FeedResolutionStats` 제거(`unresolvedPaths` 는 이미 채우는 경로가 없다). `invalidRefs`·`headDocs`(그리고 `invalidDocs`) 제거, **`strayDocPaths` 는 유지**(`NO_FRONTMATTER` 판단에 쓰인다). `hasGitRunner` 는 `ID_TAMPERED` 에도 필요해 유지.
  - **`feedsArtifactPath` 는 유지한다(결정)**: 소비자는 지원 헬퍼 1곳과 테스트 6곳이고, `env` 는 파일 경로 슬롯 선택에 쓰이며 FA1 이 경로 경계를 검증한다. 빌드·CI 의 `cache/feeds.<env>.json` 경로는 봉투의 `env` 제거와 독립이다. 이에 따라 Task 7.5 의 "소비자를 직접 조립으로 바꾸고 제거"는 하지 않는다.
  - **`env` 호출 전수**: 모듈 API 위치 인자 호출 **47곳**(제품 `feeds.ts:237` 1 + 테스트 46, `Reflect.apply` 1 포함. 파일별 `feeds.contract` 10·`feedsDocAxis.contract` 16·`feeds.test` 5·`feedsCount.options` 5·`feeds.suppression` 3·`gitWalk.integration` 2·`serving.contract`·`cli.contract` 등 각 1). CLI `--env` 구성 위치 약 28곳 + 공용 argv 헬퍼 `cursorVault.ts:181-189`(기본 `dev` 를 붙인다) + 계약에서 동적 생성 3곳 + `package.json` 2곳·README 예시. **주의**: `runtimeSeparation.test.ts:111` 의 `--env` 는 summary 호출이라 유지, `:79` 만 feeds. `U/prebuildArtifacts.ts`·`cursorVault.ts` 는 `env` 를 summary 생성·파일 경로 슬롯에 유지하고 feeds 로의 전달만 제거.
  - **결속 테스트**: (a) README: `readme.contract.source-scan`(EN0·EN4·PT1·EN7), `readmePayloadShape` FP1·LZ8, `readme.invariant.source-scan` AC1·AC2(생존 규칙 제목을 바꾸면 앵커도), 하네스 `documentGuidance.contract`(사유 코드 6종·제거되는 상세 라벨·성공 통계 키). (b) 임시 저장소 복사 목록: `prePushHook.integration` 은 `scripts/lib`·`scripts/schema` 를 재귀 복사하고 하네스 6파일만 이름 지정 → `feedSurvival.ts` 삭제로 **목록 변경 없음**. 새 테스트 파일은 `git add` 등록이 필요하다. (c) `publicContract.contract` 는 빌드의 feeds 환경 슬롯을 **`--out` 경로**에서 대조하도록 개정해야 한다(`--env` 기본값 추론에 기대면 dev 슬롯을 잃는다), `publicContract.options` 는 summary 의 `--env` 를 feeds 가 거부하는지 자동 검증. (d) `harness/enforce/*.json` 7개 정책에는 `feeds --env`·`cache/feeds.<env>.json`·`DELETED_ID_REUSE`·`prunedFeeds` 요구가 **0건** — 정책 JSON 변경 없음. 단 새 테스트 제목에 PRD 번호 `R3` 를 사례 ID 로 쓰면 `case-ids.json` 의 기존 `R3` 와 충돌할 수 있어 쓰지 않는다.
  - **CI**: `ci.yml` 은 이미 두 파일 각각의 `sourceCommit` 을 `GITHUB_SHA` 와 대조한다. `generatedAt` 동치 검사만 삭제하면 된다. `ciArtifacts.contract` 의 `:186-189`(`generatedAt` 불일치 → 실패)는 "다른 유효 `generatedAt` 도 성공"으로, `:154`(feeds `env` 훼손)는 summary env 불일치 또는 feeds 의 여분 `env` 거부로 옮긴다.
  - **`--env` exit 2**: 정적 확인(옵션 선언을 빼면 strict `parseArgs` 오류 → `parseCliInvocation` 의 stderr·exit 2, stdout 도달 없음). 현재 동작은 직접 실행으로 확인했다 — `feeds --env prod --count 1` 은 exit 0 에 items 0건(`nextCursor` 있음), `--count 200` 기본은 `env: "prod"`·items 0건. 변경 후 실제 exit 2 는 Task 6·7 에서 실행으로 확인한다.
  - **R12 현재 구조**: `walkCursorPage` 는 첫 배치 `2×count`, 둘째 `4×count`, 최대 2회이고 해석 → 억제 → 중복·문서 축 필터 → `count` 순이다. 해석 결과 0건이어도 커밋을 걸었다면 `skip` 을 전진시켜 다음 배치를 시도한다. **배치 구조는 유지**하고 `docs.length === 0` 드랍만 resolver 에서 적용한다. 새로 필요한 테스트: 첫 배치의 0건 피드가 빠지고 둘째 배치로 `count` 가 채워지는 경우 / 두 배치가 비어도 이력이 남아 커서가 이어지는 경우. 기존 보호: `feedCursor` WA2·WA3, `feeds.flow` WA7·WA8·IW6·IW7, `feeds.suppression` V3. `feedsDocAxis` D2(기사 전용 피드의 **생존**)는 새 극성(드랍)으로 개정.
  - **R11**: ① 단위 보호는 `ignore.test`(`docs: []` 항목 억제)에 있다. 다만 P4 에서는 0건 피드가 resolver 에서 이미 빠지므로 "그 id 가 출력에 없다"만으로 억제 적용을 입증할 수 없다 → 해석 성공 id 의 억제 전후 대조군을 함께 둔다. ② 는 WA7·WA8 이 고정. ③ 은 `feedDocIdResolution.contract` 가 억제 없는 전량↔커서 비교만 하므로 세 경로(전량 워크+`applyIgnoreFeeds`·`walkCursorPage`+`makeFeedItemResolver`·`runFeedsGenerator`)를 같은 픽스처에서 비교하는 새 테스트가 필요하다. `U/walkFeeds.ts` 는 별도 시각 정렬을 하므로 전량 비교에는 `collectFeedItems` 결과를 직접 쓴다.
  - **`generatedAt`(정정)**: 라이브 `feeds` 는 이미 응답 item `ts` 최댓값(빈 페이지는 epoch)이고 `SOURCE_DATE_EPOCH` 를 읽지 않는다. 그러나 **`--out` 아티팩트**는 `parseVault` 의 `wire.generatedAt`(`SOURCE_DATE_EPOCH` 우선, 없으면 `max(doc.updated)`)을 써서 라이브와 다르다. D31 은 이 아티팩트 경로를 라이브와 같은 정의로 맞추는 일이다. 개정 지점: `summaryArtifactSet.build` FA12·SG1~4, `payloadAssembly.build:295-297` 의 epoch 동치, `feeds.options:83-172` 의 시각 제외 비교, `generatorRace.ts:116-121`(MW2). `SOURCE_DATE_EPOCH`·억제된 최신 item `ts`·응답 item 최댓값을 서로 다른 값으로 둔 픽스처로 세 값을 구분한다.
  - **테스트 개정 분류**: (b) 삭제 — `feedSurvival.test`·`feedSurvival.invariant`, `gitWalk.invariant` RR5(잘못된 env 폴백), `feedLifecycle` BE3(빈 `unresolvedPaths` 전용), `exampleVault.build:295-298`(통계 전용), `feeds.flow` JS1 의 모듈 로드 양성(조회 성공·파생 툴체인 미로드는 유지 가치), `feedsCount:84`(env 열거 검증), `cli.options` EV5, `buildFeeds` env 스탬프, `documentState.exclusion` PG6·PG9, `headState`·`git*`·`failClosed` 의 삭제 전용 케이스. (a) 새 규칙 개정 — `gitWalk.invariant` RR2~~4·6, `gitWalk.test` GW17, `feedDraftLeakage` FDL1~~3·`feedVisibility` LK1~~2·`vaultEnvParity` EP1~~3(읽은 id 를 싣고 summary(prod)에서 draft id 가 빠지는 계약), `vaultVisibility` 피드 구간, `feedsDocAxis` D2, `feedLifecycle` IM4, `feeds.test` E-F1(봉투 5키), 하네스 `documentIntegrity.errors` H7(다른 경로·같은 경로 재사용 거부 → 허용)·`documentState` 사유 코드 순서·`documentReport` 제외 메시지·TXT 집계. (c) 시그니처만 — 위 `env` 호출부 대부분. P3 에서 이미 개정한 케이스(`feedPathReuse`·`feedLifecycle` BE1·BE2·`feedReferenceScope` CN3·`exampleVault.build`·`payloadAssembly.build`·`vaultRoot.migration`·`gitWalk.errors` RX1~5·`feedDocIdResolution.contract`)는 통계·env 만 재개정한다.
  - **지원 헬퍼**: `payloadBuilders.ts` 의 feeds 샘플 `env`·6키 주석 제거(summary 샘플 `env` 유지), 옛 "불변식 1" 언급은 `:343`(유령 id)·`:462`(disable 문서)에 있다. `walkFeeds.ts` 의 `env`·`headState` 제거.
  - **사라지는 보호의 대체**: 통계 단언이 보호하던 "걷힌 참조가 조용히 사라지지 않는다"는 정확한 `docs[].id` 단언과 `dropped-feed` 보고로 옮긴다. `invalidExcludedRefs` 의 `{path, sha}` 진단은 소멸하고 문서 제외의 경로·사유 코드는 남는다.
  - 전체 조사 원문(줄 번호 표)은 세션 스크래치패드 `p4_task1_result.md` 에 있다(저장소에 두지 않는다).
- **Task 9 결과 (측정·확인)**: `feeds --count 200` 은 4건(`bd8bf74279b0`·`4eb6ee1c9d6b`·`eca3be1e87bd`·`fdabfe65a127`, `nextCursor: null`)이며 변경 전 저장본과 남은 4건의 `docs[].id` 가 같다. 드랍된 2건은 `8abda5740fe0`(문서 0건)과 `0192a9222428` 이다. `feeds --env prod --count 1` 은 exit 2, `Unknown option '--env'`. `count=100` 은 Linux 디스크 복제본에서 5회 0.189~0.206초(중앙값 0.197초, P3 0.25초, 목표 0.5초). `/workspace` 직접 측정 약 5초는 Windows 마운트 I/O 지연이다. 두 환경의 feeds 파일 내용이 같고 `env` 키가 없으며, `ci.yml` 의 `Verify prod artifact pair` 블록을 사본에서 그대로 실행해 정상 통과와 SHA 불일치 실패를 모두 확인했다.
- **phase 마지막 감사 (Task 9 이후)**: 변경 범위가 제품·하네스·스키마·`contract.json`·CI·README 와 공용 조립 함수에 걸쳐 full 을 골랐다(104파일). 고친 것: blob 조회 바이트 한도 반분 재시도·`uncached` 로 원본 응답 비누적, `--after` 페이지 `generatedAt`·`--out` 모듈 로드 단언, 쓰지 않는 `invalidDocs`, 절 번호 참조 제거(커밋 `4b3ddb4`). 이월·기록: decisions.md D36.
