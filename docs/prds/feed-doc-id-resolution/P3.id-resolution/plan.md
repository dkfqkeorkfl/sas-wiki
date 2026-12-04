# Plan: P3 id 해석 교체 (경로별 마지막 존재 커밋에서 id 읽기)

## Summary

`feeds` 가 `feed:` 커밋이 건드린 **옛 경로**를 문서 id 로 바꾸는 방식을 바꾼다. HEAD 문서 67개마다 `git log --follow` 를 돌려 "옛 경로 → 현재 id" 장부(`buildPathIndex`)를 만들던 것을 없애고, **경로마다 기준 커밋 B(그 피드 이후 처음 삭제되기 직전, 없으면 HEAD)까지의 마지막 존재 커밋에서 파일 내용의 `id` 를 읽는다**(계약 §3, D22·D24). 구현은 P1 권장 V2b(첫 부모 이력을 한 번 훑어 경로별 사건 목록을 만들고, 이력 밖 피드만 경로별 호출로 대신)로 한다. 커서 조회와 전량 워크는 같은 해석기를 공유한다. 통계 필드는 지우지 않는다(D25).

## User Story

As a 이 저장소의 피드 소비자(sas-webfront 개발 서버·미래 실서버)와 유지보수자, I want `feeds` 조회가 장부 구성 없이 경로별 git 읽기만으로 끝나기를, so that `count=100` 조회가 목표 0.5초 안팎이 되고 옛 경로·삭제·재사용 상황에서도 피드가 맞는 문서 id 에 붙는다.

## Problem → Solution

- 현재(실측, P1): `count=100` 약 1.6–2.3초, git 89회 중 `log --follow` 67회. 장부를 뺀 총시간 약 0.32초. 삭제 뒤 같은 경로에 새 문서가 생기면 옛 피드가 새 문서에 붙는 위험(S1·S3·S8)이 있고, id 가 한 번도 없던 경로의 "연결 없음"이 `deleted`/`unresolved` 사유로 갈려 있다.
- 변경 후: 해석기는 HEAD 문서 목록·장부·`--follow` 없이 동작한다(git 호출 수가 문서 수와 무관). 다만 가시성 판정(D27)이 P4 까지 `headState` 를 유지하므로 그 로드 비용은 남는다(Task 8 이 분해해 보고). 예제 vault(dev) 6건 → 4건(`8abda5740fe0`·`0192a9222428` 드랍, 나머지 id·순서·칩은 변경 전과 같다, 계약 §6). 삭제된 문서의 id 는 삭제 직전 id 로 싣는다(계약 §4 #10).

## Metadata

- **Complexity**: Large (제품 코드 핵심 교체 + 오라클 비교 테스트 + 약 8개 기존 테스트 파일의 정책 단언 개정 + README 일부)
- **Source PRD**: `docs/prds/feed-doc-id-resolution/prd.md`
- **PRD Phase**: 3. id 해석 교체
- **Estimated Files**: 제품 4(수정 `scripts/lib/gitWalk.ts`·`git.ts`·`parseVault.ts`·`feeds.ts`) + 신규 1(`scripts/lib/feedDocIds.ts`) + 테스트 신규 3·수정 약 8 + 문서(`README.md`·`decisions.md`·`contract.md`·`prd.md`)

---

## UX Design

N/A — 내부 변경(소비자가 보는 JSON 형태는 그대로, 값만 바뀐다). 관측 변화:

```text
feeds --env dev --count 200 (이 저장소 HEAD 이력)
  변경 전 6건: bd8bf74279b0 · 8abda5740fe0 · 4eb6ee1c9d6b · 0192a9222428 · eca3be1e87bd · fdabfe65a127
  변경 후 4건: bd8bf74279b0 ·                4eb6ee1c9d6b ·                  eca3be1e87bd · fdabfe65a127   (docs[].id·순서·nextCursor 불변)
시드 저장소(createExampleVault) 는 문서가 처음부터 id 를 가져 6건 유지 — 두 기대를 섞지 않는다(findings §5)
```

### Interaction Changes

| Touchpoint                  | Before                                              | After                                             | Notes                                                                |
| --------------------------- | --------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------- |
| id 해석 비용                | 장부 구성 ≈ 1.4초, git 89회                         | 경로별 읽기, git 수 문서 수와 무관                | 목표 `count=100` 0.5초 이하(실측은 Task 8)                           |
| 삭제된 문서에 걸린 피드     | 참조를 걷어냄(`deleted`), 피드는 기사 전용으로 생존 | 삭제 직전 id 를 `docs` 에 싣는다                  | 계약 §4 #10. 삭제 판별은 summary 몫(D02)                             |
| id 를 못 읽은 참조          | `deleted`/`unresolved` 사유, 빌드 중단 가능         | 그 참조만 생략, 문서 0건이면 피드 드랍            | D10. 이 phase 에서는 기존 `unresolved` 생존 규칙으로 드랍(D21 은 P4) |
| 삭제 뒤 같은 경로 재사용    | 옛 피드가 `docs: []`                                | 옛 피드는 옛 문서 id, 새 피드는 새 문서 id        | D24. `feedPathReuse.invariant` 기대 변경                             |
| 개인 git 설정(`log.follow`) | 호출마다 설정 영향 가능                             | 옵션 고정으로 설정과 무관                         | S5, D22                                                              |
| draft 가시성(`--env prod`)  | 피드가 draft 참조를 걷어냄                          | **변경 없음**(이 phase 에서는 유지, P4 에서 제거) | Notes 의 D27                                                         |

---

## Mandatory Reading

모두 Read 로 읽는다(이 세션에는 Grep 도구가 없다 — `grep`/`rtk rg` 로 대체. 하네스 폴더는 보호가 풀려 읽기·수정이 가능하다. 다만 Bash 의 광역 검색은 보호 훅이 막을 수 있어 폴더를 좁힌다).

| Priority | File                                                                 | Lines                              | Why                                                                                                                  |
| -------- | -------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| P0       | `scripts/lib/gitWalk.ts`                                             | 전체(427)                          | 교체 대상: `resolveFeedItems`(216-274)·`resolveDocRef`(289-328)·`buildResolveContext`(132-182)·`readBlobId`(399-418) |
| P0       | `docs/prds/feed-doc-id-resolution/contract.md`                       | §3·§4·§6                           | 흐름·옵션 고정·시나리오 결과·예제 기대                                                                               |
| P0       | `docs/prds/feed-doc-id-resolution/P1.baseline-freeze/findings.md`    | §4·§5·§6                           | V2b 권장·프로토타입에서 가져가면 안 되는 것 3가지·예제 vault 결과·`--root`/`F^..HEAD`                                |
| P0       | `docs/prds/feed-doc-id-resolution/P1.baseline-freeze/scenarios.md`   | S1–S8·S5                           | 시나리오 정의와 기대 id(테스트의 직접 근거)                                                                          |
| P0       | `scripts/lib/git.ts`                                                 | 160-185, 255-340, 400-440, 797-860 | `buildPathIndex`(제거 대상)·`getCommitDocStatuses`·`tryGit`·`QUOTEPATH_OFF`·`unquoteGitPath`·`memoizeGitRunner`      |
| P1       | `scripts/lib/feedSurvival.ts`                                        | 전체(76)                           | 이 phase 에서 **그대로 쓰는** 생존 판정(P4 가 단순화)                                                                |
| P1       | `scripts/lib/feedCursor.ts`                                          | 150-330                            | `walkCursorPage` 가 해석기를 주입받는 지점(279 억제 직전)·배치 호출 관측                                             |
| P1       | `scripts/lib/parseVault.ts`·`scripts/lib/generator.ts`               | 40-80 / 95-150                     | 전량 수집 호출자(`collectFeedItems`)·생성기가 해석을 다시 돌리지 않는 구조·`generatedAt`                             |
| P1       | `scripts/feeds.ts`                                                   | 95-135                             | 조회 호출자(`makeFeedItemResolver`)와 러너 두 개(`walkGit`·`resolveGit`)                                             |
| P1       | `scripts/test-utils/tmpGitVault.ts`·`gitCountShim.ts`·`walkFeeds.ts` | 전체                               | 시나리오 저장소 도우미·git 호출 계수·전량 워크 참조 구현                                                             |
| P2       | `docs/prds/feed-doc-id-resolution/P2.harness-relaxation/plan.md`     | Notes                              | 같은 형식·P2 에서 놓친 결속 테스트 유형                                                                              |

## External Documentation

해당 없음 — 새 외부 의존이 없고 git 명령 옵션은 `git-log(1)`·`git-cat-file(1)`·`git-show(1)` 로 확인한다(Task 1 에서 `--no-relative`·`--no-show-signature`·`--diff-merges=first-parent` 의 최소 git 버전을 man page 로 대조).

---

## Patterns to Mirror

### 정상 부재만 "id 없음", 나머지 git 실패는 throw

```ts
// SOURCE: scripts/lib/gitWalk.ts:393-418 (readBlobId / isMissingBlobRef)
function isMissingBlobRef(error: unknown) {
  const text = isGitFailure(error) && typeof error.stderr === 'string' ? error.stderr : ''
  return /does not exist in|exists on disk, but not in|invalid object name/iu.test(text)
}
```

새 코드는 허용 메시지를 **호출 지점마다** 명시한다. `invalid object name` 은 "이미 선택한 존재 커밋"에는 허용하지 않는다(프로토타입이 삼킨 곳, findings §4.4-1).

### 경로 목록 파싱

```ts
// SOURCE: scripts/lib/git.ts:400-440 (getCommitDocStatuses)
const raw = tryGit(runGit, [...QUOTEPATH_OFF, 'show', '--find-renames', ..., '--name-status', '--format=',
  '--end-of-options', sha])
... unquoteGitPath(rawPath, 'git show --name-status')
```

`QUOTEPATH_OFF`·`unquoteGitPath` 를 재사용한다(`-z` 를 새로 도입하지 않고 같은 인용 해석을 공유 — 재사용 우선). 상태 문자는 A/M/D/T 를 모두 다룬다(R/C 는 `--no-renames` 로 나오지 않는다).

### 커서·전량 공통 해석기와 지연 컨텍스트

```ts
// SOURCE: scripts/lib/gitWalk.ts:116-129 (makeFeedItemResolver)
const ensure = () => (prepared ??= buildResolveContext(vaultDir, resolvedRunGit, env, headState))
return (shas) => { ...; return resolveFeedItems(vaultDir, resolvedRunGit, commits, ensure().context) }
```

컨텍스트(이 phase 에서는 HEAD 문서 id 집합과 새 해석기)는 **첫 호출에서 한 번만** 만들고 2차 배치가 재구성하지 않는다. 새 해석기의 이력 훑기 결과와 경로별 메모도 이 컨텍스트에 둔다.

### 테스트 구조·저장소 도우미

```ts
// SOURCE: scripts/__tests__/feedPathReuse.invariant.test.ts:104-125
const { vault } = makeVault(); writeDoc(vault, '옛문서'); commit(vault, 'chore: 옛문서 생성')
... commit(vault, 'feed: 옛문서 마지막 소식\n\n본문.\n\nKeywords: 퇴역')
git(vault, ['rm', '-q', 'wiki/company/x.md']) ...
const result = parsePayloads({ vault })
```

새 시나리오 테스트는 `scripts/test-utils/tmpGitVault.ts`(`initVault`·`writeDoc`·`commit`·`feedCommit`·`git`·`cleanup`)를 쓰고 git 개인 설정은 `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null` 로 격리한다(S5 프로브). git 호출 계수는 `scripts/test-utils/gitCountShim.ts` 의 `makeGitCountShim()`.

---

## Files to Change

| File                                                                                                                      | Action           | Justification                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/lib/feedDocIds.ts`                                                                                               | CREATE           | 새 해석기(이력 1회 훑기 + 경로별 마지막 존재 커밋 + 이력 밖 피드의 경로별 대체). `gitWalk.ts` 는 이미 427줄이라 새 책임은 별도 모듈(높은 응집)                                                       |
| `scripts/lib/gitWalk.ts`                                                                                                  | UPDATE           | `resolveDocRef`·`buildResolveContext` 교체, 장부·삭제 이력 지연 계산 제거, 컨텍스트 단순화(해석기 + 가시성 집합), 통계 필드는 유지                                                                   |
| `scripts/lib/git.ts`                                                                                                      | UPDATE           | `buildPathIndex`·`PathIndexDocument` 제거(피드용 사용 소멸). `collectEverDeletedDocPaths` 는 소비자 0이면 제거(Task 1 확인). `getFileHistory`·`collectDeletedDocEvents`·`readIdAtDeletion` 유지(D25) |
| `scripts/lib/parseVault.ts`·`scripts/feeds.ts`                                                                            | UPDATE (필요 시) | `collectFeedItems`·`makeFeedItemResolver` 시그니처가 바뀌면 호출부 정리(`env`·`headState` 의 사용처는 Task 1 에서 확정)                                                                              |
| `scripts/__tests__/feedDocIdResolution.<kind>.test.ts`                                                                    | CREATE           | 시나리오 S1–S8 + 병합 + 반복 삭제 + `log.showRoot=false` + 개인 설정 고정 + 오류 분류 + 호출 수. 종류 접미사는 `eslint.config.ts` `testFilenameRules` 로 Task 1 에서 확정                            |
| `scripts/__tests__/prePushHook.integration.test.ts`                                                                       | UPDATE (필요 시) | 임시 저장소 복사 목록(`installFixtureHook`)이 `scripts/lib` 를 디렉터리째 복사하면 `feedDocIds.ts` 는 자동 포함된다. Task 1 이 확인하고, 목록 방식이면 갱신한다                                      |
| `scripts/__tests__/feedDocIdOracle.<kind>.test.ts`                                                                        | CREATE           | 경로별 단순 구현(오라클)과 V2b 의 결과 동치 — 시나리오 저장소·합성 저장소·이 저장소 이력                                                                                                             |
| `scripts/test-utils/feedDocIdOracle.ts`                                                                                   | CREATE           | 오라클 참조 구현(경로별 `git log -1`·`git show`). 프로덕션 스캔 범위 밖(테스트 유틸리티) — `walkFeeds.ts` 와 같은 위치·같은 성격                                                                     |
| `scripts/__tests__/feedPathReuse.invariant.test.ts`                                                                       | UPDATE           | 기대 `docs: []` → 옛 문서 id, `prunedDocRefs ≥ 1` 제거                                                                                                                                               |
| `feedLifecycle.invariant`·`feedReferenceScope.invariant`·`exampleVault.build`·`payloadAssembly.build`·`feeds.contract` 등 | UPDATE           | 삭제·미해석 사유 정책을 고정하던 단언(Task 1 의 검색으로 확정). `feedDraftLeakage`·`feedVisibility`·`vaultVisibility`·`vaultEnvParity` 의 draft 정책 단언은 **유지**(D27)                            |
| `scripts/__tests__/servingCostProfile.invariant.test.ts`                                                                  | UPDATE (필요 시) | git 호출 프로파일 관측(PU4)이 새 호출 구성과 충돌하는지 확인                                                                                                                                         |
| `README.md`                                                                                                               | UPDATE           | P3 으로 거짓이 되는 서술만: 생존 규칙 표의 `deleted`·`unresolved` 행, id 해석 설명, 예제 피드 id·개수가 박힌 예시, 예제 데이터 규칙의 "폐기예정 메모" 주석. env 서술은 P4·P5                         |
| `docs/prds/feed-doc-id-resolution/{prd,contract,decisions}.md`                                                            | UPDATE           | D26 결정, P3 범위 경계(D27), 결과 반영(P3 complete 전이는 `sas-prp-task` 의 PRD 반영 단계)                                                                                                           |

## NOT Building

- `feeds` 의 `--env`·`env` 필드 제거, `feedSurvival`·`FEED_REF_REASONS` 단순화, 문서 0건 피드의 전 중요도 드랍(D21), draft·invalid 가시성 판정 제거 → P4.
- 하네스 통계 필드·`DELETED_ID_REUSE`·`checkFeedResolution` 정리, 리포트 스키마 변경 → P4(D25).
- feeds `generatedAt` 정의 변경과 `ci.yml:83,89`·`artifact.ts:134` 의 env 대조 변경 → P4(D26 은 이 plan 에서 결정만 한다).
- `getFileHistory`(summary 의 생성·수정 시각, `--follow`) 변경, `--doc`·`--count` 의미 변경, 2배치 구조·커서 규칙 변경.
- 실데이터 규모 측정·Windows 호스트 성능·sas-webfront 변경(P6·범위 밖).

---

## Step-by-Step Tasks

### Task 1: 조사 확정 (코드 변경 없음, 결과는 이 plan 의 Notes 에 반영)

- **ACTION**: 구현 전에 아래 항목을 코드·man page 로 확정한다. 결과가 plan 과 다르면 plan 을 먼저 고친다.
- **IMPLEMENT**:
  1. **호출부·소비자**: `env`·`headState` 를 `collectFeedItems`·`makeFeedItemResolver` 에 넘기는 곳(`parseVault.ts:69`, `feeds.ts:125`, `test-utils/walkFeeds.ts:44`)과 각 값의 쓰임. `collectEverDeletedDocPaths`·`buildPathIndex`·`PathIndexDocument` 의 비테스트·**하네스** 소비자 0 확인(`rtk rg`), 테스트 소비자 목록, **knip 이 테스트에서만 쓰이는 export 를 미사용으로 세는지**(`knip.json` 확인). **결정 규칙**: 소비자(하네스 포함)가 0 이면 이 phase 에서 제거하고 PRD Phase 3 Scope 의 "P4 까지 지우지 않는다" 목록에서 그 이름을 정정한다. 하네스 소비자가 있으면 유지하고 P4 정리 대상으로 기록한다(AC 7). `getFileHistory`·`collectDeletedDocEvents`·`readIdAtDeletion` 은 어느 쪽이든 유지한다(D25).
  2. **정책 단언 목록**: `draft-excluded`·`invalid-excluded`·`prunedFeeds`·`prunedDocRefs`·`unresolvedPaths`·`deleted`·`docs: []` 를 단언하는 테스트를 파일·케이스 단위로 목록화하고, 각각 (a) 이 phase 에서 뒤집힌다 / (b) 유지 / (c) P4 로 미룬다로 분류한다(scope.md §3·§5 대조).
  3. **결속 테스트 유형(P2 교훈)**: README↔코드 대조(`harness/wiki-documents/__tests__/documentGuidance.contract.test.ts`, `scripts/__tests__/readme.contract.source-scan.test.ts`·`readme.invariant.source-scan.test.ts`·`readmePayloadShape.contract.source-scan.test.ts`), 임시 저장소에 파일 목록을 복사하는 테스트(`scripts/__tests__/prePushHook.integration.test.ts` `installFixtureHook`, 제품 파일을 새로 만들면 목록 갱신 필요), 새 파일의 git 등록(`git add -N` 안 하면 `repositoryChecks` 추적 파일 수 테스트가 어긋난다), `retiredNames.guard`·`deadValues.guard`·`legacySweep` 류 소스 스캔이 새 이름·제거 이름을 막는지.
  4. **테스트 파일 이름 규칙**: `eslint.config.ts` 의 `testFilenameRules` 가 허용하는 종류 접미사와 제품 파일명(`feedDocIds.ts`)이 부모 workspace 의 이름 규칙에 맞는지.
  5. **git 옵션 확정**: `--no-relative`(git ≥ 2.28)·`--no-show-signature`·`--diff-merges=first-parent`·`--root` 가 `git log` 에서 쓰이는 최소 버전과 CI(ubuntu) git 버전. `git cat-file --batch` 의 stdin 입력을 `RunGit` 의 `input` 옵션(버퍼 출력)으로 줄 수 있는지, `memoizeGitRunner` 가 `input` 있는 호출을 캐시 키에 포함하는지(포함하지 않으면 잘못된 캐시 적중) 확인.
  6. **빈 저장소**: `revListFeedCandidates` 의 빈 저장소 예외(`does not have any commits yet`)가 새 이력 훑기에서도 필요한지.
  7. **`log.showRoot=false` 의 현재 코드 영향**: 변경 전 코드를 같은 설정으로 실행해 보지는 않았다(P1 미검증) — 새 코드의 회귀 테스트만 고정하고 변경 전 동작은 추정으로 둔다.
  8. `scripts/test-utils/payloadBuilders.ts` 의 옛 불변식 1 주석(P2 에서 남긴 잔여)은 P4 정리 후보로 기록.
- **MIRROR**: P2 plan 의 Task 1(검색 항목 → Notes 반영) 형식.
- **GOTCHA**: 에이전트 도구에 Grep·Glob 이 없다. `rtk rg`·`grep` 으로 하고, 하네스 폴더는 보호가 풀려 읽기·수정이 가능하지만, Bash 의 광역 검색은 보호 훅이 "재귀 보호 경로 검사 한도"로 막을 수 있으니 폴더를 좁힌다(Mandatory Reading 과 같은 전제).
- **VALIDATE**: Notes 의 「Task 1 확정 결과」 표가 채워지고 위 8개 항목에 각각 결론이 있다.

### Task 2: RED — 시나리오 테스트를 먼저 쓴다

- **ACTION**: `scripts/__tests__/feedDocIdResolution.<kind>.test.ts` 를 만들어 현재 코드에서 **실패**하게 한다. 저장소는 `tmpGitVault` 도우미로 만들고 git 설정은 격리한다.
- **IMPLEMENT**: 케이스(기대 id 는 `scenarios.md` 표 그대로):
  - S1 경로 재사용 3회: 각 시대 피드가 자기 시대 id(AAA·BBB·CCC·DDD).
  - S2 id 정정 1번(id 줄 삭제 → 새 id): 과거 피드 포함 모두 NEW. S3 id 정정 2번(삭제 → 재추가): 삭제 전 OLD·재추가 뒤 NEW, 3b 는 재추가 뒤 id 부여 NEW2.
  - S4 병합(`--no-ff`): 병합 전 피드 SIDE, 병합이 지운 문서의 피드 DID, 사이드 브랜치 위 피드 SID, 병합 커밋 자체가 피드이면 DID·SIDE·SID 세 칩.
  - S6(한 PR 안 생성+이동)·S7(id 없던 시절 + 이동): 연결 없음 → 해당 피드 드랍(문서 0건, 기존 `unresolved` 생존 규칙).
  - S8 피드 커밋 자신이 문서를 삭제하고 이후 같은 경로에 새 문서: 옛 문서 id(OLD).
  - 시나리오 10(id 가 있는 문서 삭제): 삭제 직전 id 를 싣는다. 시나리오 1·2: 마지막 존재 커밋의 id.
  - **계약 §4 #4 (S6·S7 과 구분)**: id 가 한 번도 없던 문서를 피드 이후 삭제 → 읽을 id 가 없어 연결 없음 → 그 문서만 걸린 피드는 드랍. 합성 저장소 케이스이며 실제 이력의 `8abda5740fe0` 와 섞지 않는다.
  - **경로 목록 파싱**: ① T(타입 변경: 파일↔심볼릭 링크) 항목이 사건으로 잡힌다. ② `core.quotepath=true` 개인 설정에서 한글·따옴표·탭·공백 경로가 같은 결과(`unquoteGitPath`). ③ 피드 커밋 자신이 `git mv` 로 이동한 경우: 옛 경로·새 경로 두 참조가 같은 id 로 합쳐져 칩 1개(`--no-renames` 고정 후에도).
  - 반복 삭제(삭제 → 재생성 → 삭제): 피드 이후 **첫** 삭제 직전이 기준.
  - S5: `log.follow=true`·`log.showRoot=false`·`diff.relative=true`·`diff.renames=copies`·`core.quotepath=true` 개인 설정에서 설정 없음과 같은 결과, 루트 커밋이 피드일 때 칩 유지(한글·공백 경로 포함), 하위 폴더 cwd 에서도 같은 결과(`--no-relative`).
  - 오류 분류: 주입한 러너가 "정상 부재" 메시지를 내면 id 없음, `bad revision`·`invalid object name`(이미 선택한 커밋)·권한·I/O 실패면 **throw**(조용히 드랍되지 않는다).
  - 호출 수: 예제형 저장소에서 `git log --follow` **0회**, git 호출 수가 문서 수와 무관(문서를 늘려도 같은 호출 수 상한).
  - 커서 ↔ 전량 일치: 같은 저장소에서 `walkCursorPage` 경로(커서)와 `collectFeedItems`(전량)가 같은 `docs[].id` 를 낸다.
  - 시드 저장소(`createExampleVault()`) 6건 유지를 기대로 적는다(실제 HEAD 이력 4건은 Task 7 의 비교에서 확인 — 두 기대를 한 단언에 섞지 않는다).
- **MIRROR**: `feedPathReuse.invariant.test.ts` 의 저장소 구성, `feeds.flow.test.ts` 의 커서 비교, `gitCountShim.ts` 사용처.
- **IMPORTS**: `../test-utils/tmpGitVault.ts`, `../test-utils/gitCountShim.ts`, `../lib/gitWalk.ts`(`collectFeedItems`·`makeFeedItemResolver`), `../lib/feedCursor.ts`(`walkCursorPage`).
- **GOTCHA**: 합성 시각이 결정적이어야 순서가 고정된다(`nextDate` 패턴). 한 테스트 안에서 `process.env` 의 git 설정 변수를 바꾸지 않는다(`env` 옵션으로 자식 프로세스에만 준다). 새 테스트 파일은 `git add -N`.
- **VALIDATE**: `pnpm exec vitest run --project scripts <새 파일>` 이 의도한 케이스에서 실패(RED)하고, 실패 이유가 "기대 id 불일치" 또는 "미구현"이지 설정 오류가 아니다. 변경 전 코드에서 이미 통과하는 케이스(예: S2 일부)는 **잠금 테스트**인지 구분해 이름·주석에 표시한다(`.claude/skills/sas-tdd-implement/references/lock-tests.md`).

### Task 3: GREEN — 새 해석기 `scripts/lib/feedDocIds.ts`

- **ACTION**: `resolveFeedDocIds(runGit, feedCommits)` 형태의 해석기를 만든다. 입력은 `feed:` 커밋 해시 목록(워크 순서)이고 출력은 `Map<커밋 해시, FeedDocRef[]>`(`{ path, id: string | null }`, 경로 순서는 현재 코드와 같은 git 목록 순서)다.
- **IMPLEMENT** (계약 §3·D04·D22·D24, P1 V2b):
  1. **이력 한 번 훑기**: `git log --first-parent --no-renames --root --diff-merges=first-parent --name-status --format=<구분자 + %H>` 에 옵션 고정(`-c log.follow=false -c core.quotepath=false --literal-pathspecs --no-relative --no-show-signature`). 경로가 `.md` 인 A/M/D/T 만 모은다(`anyMarkdown`, 현재 코드와 같은 범위). 결과: 첫 부모 줄의 커밋 순서(최신→과거)와 경로별 사건 목록.
  2. **피드가 건드린 경로 목록**: 피드 커밋이 첫 부모 줄에 있으면 위 훑기의 그 커밋 항목에서 얻는다(별도 호출 없음). 줄 밖 피드(사이드 브랜치 위 등)는 같은 옵션의 `git show --name-status --format= --end-of-options <sha>` 로 얻는다(`getCommitDocStatuses` 의 인용 해석 재사용, `--no-renames`·`--root`·`--no-relative` 추가). rename 은 삭제+추가 두 참조가 되고 같은 id 로 합쳐진다(Task 4 의 오라클이 확인).
  3. **기준 커밋 B** (경로 P, 피드 F): F 자신을 **포함**해 그 이후(`F^..HEAD`, F 가 루트이면 `HEAD`) P 가 처음 삭제된 커밋 D 가 있으면 B = D 직전, 없으면 B = HEAD(S8). 줄 안 피드는 사건 목록으로, 줄 밖 피드는 `git log --first-parent --diff-filter=D --reverse -1 --format=%H <F>^..HEAD -- P`(루트 F 면 `HEAD`)로 구한다.
  4. **마지막 존재 커밋**: B 까지 P 의 마지막 A/M/T 사건의 커밋(줄 안: 사건 목록, 줄 밖: `git log -1 --first-parent --diff-filter=AM B -- P`). 없으면 id 없음.
  5. **id 읽기**: 그 커밋 시점의 P 내용에서 `extractFrontmatterField(DOC_ID_FIELD)`(`docId.ts`). 읽기는 서로 다른 (커밋, 경로)만 `git cat-file --batch`(stdin 입력·버퍼 출력) **한 번**으로 모은다. `missing` 응답만 "id 없음", 그 밖의 비정상 응답·git 실패는 throw.
  6. **메모**: `(경로, 기준 커밋 또는 HEAD)` → id 를 컨텍스트에서 한 번만 계산한다(D04 "같은 경로는 한 번만").
  7. **삭제·draft 판정을 하지 않는다**: 읽은 id 는 그대로 돌려준다(D02). 가시성 판정은 호출부(`gitWalk.ts`)가 D27 에 따라 잠시 유지한다.
- **MIRROR**: 위 Patterns(`readBlobId` 오류 분류, `getCommitDocStatuses` 파싱, 지연 컨텍스트). 옵션 상수는 `git.ts` 의 `QUOTEPATH_OFF` 옆에 모아 호출부마다 반복하지 않는다(DRY).
- **IMPORTS**: `./git.ts`(`isGitFailure`·`unquoteGitPath`·`QUOTEPATH_OFF`·`anyMarkdown` 등 필요한 것만 export 추가), `./docId.ts`, `./parse.ts`(`extractFrontmatterField`).
- **GOTCHA**: ① 줄 밖 피드가 많으면 호출이 늘어난다 — 정상 저장소는 대부분 첫 부모 줄이므로 허용하되, 대체 경로의 호출 수를 테스트로 상한한다. ② `--first-parent` 훑기는 병합 커밋을 첫 부모 대비 diff 로 보인다(S4 4d). ③ 출력 인용(`core.quotepath`)·공백·한글 경로(S5). ④ `cat-file --batch` 의 크기 필드는 **바이트**라 문자열 길이로 자르면 한글 문서에서 어긋난다 — 버퍼로 읽는다. ⑤ 빈 입력이면 프로세스를 띄우지 않는다.
- **VALIDATE**: Task 2 의 케이스 중 해석기 단독으로 풀리는 것이 통과(GREEN). `pnpm run typecheck`.

### Task 4: 오라클 비교 테스트 — V2b ≡ 경로별 단순 구현

- **ACTION**: `scripts/test-utils/feedDocIdOracle.ts` 에 계약 §3 을 **그대로** 옮긴 경로별 구현(`git log -1 --diff-filter=AM B -- P` + `git show B':P`)을 두고, 같은 입력에서 V2b 의 결과와 같은지 비교한다.
- **IMPLEMENT**: 비교 대상 저장소 — Task 2 의 시나리오 저장소 전부, 합성 저장소(문서 수십 개·피드 수십 건·이동·삭제 섞음, 시각 결정적), 이 저장소의 실제 이력(작업 트리 vault 기준). 비교 단위는 피드별 `docs[].id` 배열(순서 포함). **경로 목록의 출처를 분리한다**: 오라클은 피드 커밋마다 `git show --name-status --no-renames --root`(옵션 고정)로 경로를 얻고, 변경 전 코드의 `getCommitDocStatuses`(`--find-renames`) 결과와도 따로 대조한다. 이동이 섞인 합성 저장소에서 경로 목록 산출 방식이 달라져도 `docs[].id` 가 같음(rename 은 삭제+추가 두 참조가 같은 id 로 합쳐짐)을 확인한다.
- **GOTCHA**: 오라클은 `--follow` 를 쓰지 않는다(D06). 이 구현은 프로덕션이 아니므로 knip 이 테스트 유틸리티 진입점을 인식하는지 확인(`walkFeeds.ts` 선례).
- **VALIDATE**: 비교 테스트 통과. 의도적으로 B 를 HEAD 로 고정하는 변형을 주입하면(S1 에서) 실패한다 — 오라클 비교가 공허하지 않다는 확인(변형 주입은 임시, 커밋하지 않는다).

### Task 5: GREEN — `gitWalk.ts` 연결, 장부 제거

- **ACTION**: `resolveFeedItems` 가 새 해석기를 쓰게 하고 장부 경로를 걷어낸다.
- **IMPLEMENT**:
  - `resolveDocRef` 교체. 새 흐름: 해석기의 `(경로, id | null)` → ① id 가 없으면 `{ id: null, reason: 'unresolved' }`(D10, `unresolvedPaths` 에 **기록하지 않는다** — 빌드 중단 게이트가 아니다). ② id 가 있으면 **기존 가시성 판정을 그대로**: `invalidIds` 에 있으면 `invalid-excluded`(`stats.invalidExcludedRefs` 기록은 기존과 같다), HEAD 문서이지만 `headIds`(보이는 문서)에 없으면 `draft-excluded`, 그 밖(삭제된 문서 포함)은 id 를 싣는다. 이 판정은 P4 가 제거한다(Notes D27).
  - `buildResolveContext` 에서 `resolvePathIndex`·`resolveInvalidPathIndex`·`resolveEverDeletedPaths`·`strayDocPaths` 사용을 걷어낸다(스트레이 문서 참조는 id 없음 → `unresolved`).
  - `FeedWalkStats` 필드는 유지한다. `unresolvedPaths` 는 항상 `[]`, `prunedDocRefs`·`prunedFeeds` 는 기존 생존 판정 카운터 합산 코드를 **그대로 둔다**(draft·invalid 는 여전히 걷히므로 값이 의미 있다. 이 phase 에서 `deleted` 는 더 이상 생기지 않는다).
  - `git.ts` 에서 `buildPathIndex`·`PathIndexDocument`(소비자 0이면)·`collectEverDeletedDocPaths`(소비자 0이면) 제거. `collectDeletedDocEvents`·`readIdAtDeletion`·`getFileHistory` 는 유지.
  - 커서 경로(`makeFeedItemResolver`)와 전량 경로(`collectFeedItems`)가 같은 `resolveFeedItems` 를 쓰는 구조는 유지하고, 새 해석기의 이력 훑기 결과가 컨텍스트 한 곳에 놓여 2차 배치가 재구성하지 않음을 확인한다.
- **MIRROR**: 기존 `resolveFeedItems` 의 카운터 합산·`judgeFeedSurvival` 호출 형태 변경 최소화.
- **GOTCHA**: ① `feedCursor.ts` 배치 관측 테스트(WA1–WA3·WA9)가 `rev-list` 호출을 식별한다 — 새 `git log` 호출이 배치 식별을 오염시키지 않는지. ② `resolveFeedItems` 는 이번 호출의 `feed:` 커밋만 해석기에 넘긴다(커서 배치 단위). 이력 훑기는 배치마다 다시 하지 말고 컨텍스트에서 한 번만(첫 호출 시) 한다. ③ 경로 순서·중복 id 제거(`judgeFeedSurvival` 의 `seen`)는 기존과 같다.
- **VALIDATE**: Task 2·4 의 테스트가 모두 통과(GREEN). `pnpm run typecheck`·`pnpm run knip`.

### Task 6: 기존 정책 단언 개정 (Task 1 의 분류 (a))

- **ACTION**: 이 phase 에서 실제로 뒤집히는 단언만 새 동작으로 바꾼다. draft 가시성·`--env`·생존 사유 구조를 고정한 단언은 건드리지 않는다.
- **IMPLEMENT**: `feedPathReuse.invariant`(옛 피드 → 옛 문서 id, `prunedDocRefs`·`docs: []` 제거), `feedLifecycle.invariant`(BE1·BE2: 삭제된 문서에 걸린 "폐기 소식"이 `docs: []` 로 남던 것 → 삭제 직전 id), `feedReferenceScope.invariant`(CN3: 위키 밖 삭제 `.md` 참조는 이제 id 없음 → 문서 0건이면 드랍), `exampleVault.build`·`payloadAssembly.build`·`feeds.contract` 등 시드 저장소 기대(6건 유지, 삭제 문서 피드의 `docs` 가 삭제 직전 id). 각 변경은 **어느 단언이 왜 바뀌는지**를 커밋 본문에 남긴다.
- **GOTCHA**: 단언을 지우거나 완화해 통과시키지 않는다 — 새 동작에 맞춰 같은 보호력을 유지한다(어떤 id 를 싣는지까지 단언). 억제 주석·테스트 비활성화 금지.
- **VALIDATE**: 관련 테스트 묶음 `pnpm exec vitest run --project scripts`(영향 파일) 통과. 마지막에 `pnpm run test`·`pnpm run test:harness`(Task 10).

### Task 7: 변경 전 저장본(`baseline/`)과 비교

- **ACTION**: 이 저장소 HEAD 이력에서 변경 후 결과를 만들어 `P1.baseline-freeze/baseline/feeds.{dev,prod}.count200.json` 과 **피드 id 단위**로 비교한다.
- **IMPLEMENT**: Linux 사본(`git clone --no-hardlinks <repo> /tmp/.../p3-after`, 작업 트리 변경은 사본에 복사해 적용)에서 `node scripts/feeds.ts --vault <사본> --env dev --count 200`(·prod). 기대: dev 4건(`8abda5740fe0`·`0192a9222428` 드랍, 나머지 id·순서·`docs[].id`·`nextCursor: null` 동일), prod 는 변경 전 저장본 1건(`8abda5740fe0`, `docs: []`)이 **드랍**돼 0건(나머지 4건은 draft 문서를 가리키므로 기존 가시성 판정으로 계속 숨김 — D27). 결과 비교표를 Notes 에 기록한다. 저장본은 기준 커밋 이력에 묶여 있으므로 비교는 피드 id 로 하고, 이후 커밋이 피드를 추가했다면 그 증가분을 분리해 적는다.
- **VALIDATE**: 비교표가 기대와 일치하고 불일치가 있으면 원인을 규명해 코드 또는 기대를 고친다(조용히 넘기지 않는다).

### Task 8: 성능 측정 (목표 `count=100`)

- **ACTION**: 변경 전·후를 **같은 환경·같은 조건**으로 3회 이상 측정한다(P1 교훈: 절대값 비교 금지, 부하 변동 28%).
- **IMPLEMENT**: Linux 사본에서 `node scripts/feeds.ts --vault <사본> --env dev --count 100` 을 변경 전 커밋 사본과 변경 후 사본에서 각 5회(최솟값·중앙값), 함께 `makeGitCountShim` 으로 git 호출 수와 `log --follow` 수. 합성 저장소(문서 67·500커밋 규모, 피드 100·200)에서도 변경 후 시간을 잰다(P1 §4.1 과 같은 구성).
- **VALIDATE**: 이 저장소 이력에서 중앙값이 **0.5초 이하(목표)** 이고 `log --follow` 가 0회. 목표를 넘으면 원인(경로별 대체 호출 수·cat-file 호출·헤드 상태 로드 비용)을 분해해 보고하고 임의로 목표를 바꾸지 않는다. 최종 전·후 성능표는 P6 가 만든다(이 측정은 P3 완료 판정용).

### Task 9: 정합 갱신 — README·계약·결정 기록

- **ACTION**: P3 으로 거짓이 되는 문서만 같은 작업에서 갱신한다(env·`--env` 서술은 P4·P5 로 남긴다).
- **IMPLEMENT**: `README.md` — 「피드 생존 규칙」 표(`deleted` 행 설명·`unresolved` 의 의미 갱신: 이제 id 를 못 읽은 참조), 피드가 문서를 가리킬 때의 해석 서술("그 커밋 시점의 경로를 git rename 추적으로 따라가"), 예제 피드 id 가 박힌 커서 예시, 예제 데이터 규칙의 "폐기예정 메모 관련 소식" 주석(이제 prod 에서도 드랍), 검사 출력 예시의 통계. 결속 테스트가 README 문구·표를 읽는 곳(`readme.contract.source-scan`·`readme.invariant.source-scan`·`readmePayloadShape.contract.source-scan`·`documentGuidance.contract`)을 함께 갱신. `contract.md` §9 의 P3 행 "적용됨"(§3 의 옵션 고정 목록에 `--no-relative`·`--no-show-signature` 추가는 plan 커밋에서 이미 했다), `decisions.md` D26·D27 확정(plan 커밋에서 완료. D26 절의 옛 본문 잔재도 정리했다)과 P3 결과 요약, PRD Phase 3 Scope 의 통계 필드 문구("`unresolvedPaths` 만 항상 빈 값, `prunedDocRefs`·`prunedFeeds` 는 P4 까지 유지", plan 커밋에서 정정)와 `collectEverDeletedDocPaths` 처리 결과 반영, `prd.md` 표·Open Questions 갱신(P3 complete 전이는 `sas-prp-task` 의 PRD 반영 단계).
- **VALIDATE**: `pnpm exec prettier --check .`, README 결속 테스트 통과.

### Task 10: 검증 (phase 마지막)

- **VALIDATE**: 아래 Validation Commands 를 순서대로 — typecheck → lint:strict → knip → dup:report → prettier → `pnpm run test` → `pnpm run test:harness`. 뮤테이션은 PR 직전 수동 정책이라 실행하지 않는다.

---

## Testing Strategy

### Unit Tests

| Test                                    | Input                                                   | Expected Output                                 | Edge Case? |
| --------------------------------------- | ------------------------------------------------------- | ----------------------------------------------- | ---------- |
| 마지막 존재 커밋 id                     | id 부여 뒤 수정된 문서에 걸린 피드                      | 현재 id (칩 유지)                               | N          |
| 경로 재사용 3회(S1)                     | 삭제→재생성 ×3 사이 피드 4건                            | 각 시대 id AAA·BBB·CCC·DDD                      | Y          |
| id 정정 1번/2번(S2·S3·3b)               | id 줄 삭제→새 id / 삭제→재추가                          | 1번: 모두 새 id, 2번: 삭제 전 OLD·재추가 뒤 NEW | Y          |
| 병합(S4 4a–4d)                          | `--no-ff` 병합, 병합이 문서 삭제, 병합 커밋 자체가 피드 | SIDE / DID / SID / 세 칩                        | Y          |
| 한 PR 안 생성+이동(S6)·id 이전 이동(S7) | 이동 전 경로에서 id 를 읽을 수 없는 피드                | 연결 없음 → 피드 드랍                           | Y          |
| 피드 커밋이 삭제 커밋(S8)               | F 가 문서 삭제 + 이후 같은 경로에 새 문서               | 옛 문서 id                                      | Y          |
| 반복 삭제                               | 삭제→재생성→삭제 사이의 피드                            | 피드 이후 첫 삭제 직전 기준                     | Y          |
| 개인 설정 고정(S5)                      | `log.follow`·`log.showRoot=false`·`diff.relative`·한글  | 설정 없음과 동일, 루트 피드 칩 유지             | Y          |
| 오류 분류                               | 정상 부재 / 잘못된 리비전·권한 실패 주입                | 전자만 id 없음, 후자는 throw                    | Y          |
| 호출 구성                               | 예제형 저장소 + 문서 수 증가                            | `--follow` 0회, 호출 수 문서 수와 무관          | N          |
| 오라클 동치                             | 시나리오·합성·실제 이력                                 | V2b 결과 = 경로별 구현 결과                     | Y          |
| 커서 ↔ 전량 일치                        | 같은 저장소 두 경로                                     | 같은 `docs[].id`                                | N          |
| 시드 저장소 기대                        | `createExampleVault()`                                  | 6건 유지, 삭제 문서 피드는 삭제 직전 id         | N          |

### Edge Cases Checklist

- [ ] 빈 저장소·커밋 0건(빈 결과, 던지지 않음) · 피드 0건
- [ ] 루트 커밋이 피드
- [ ] 한글·공백·따옴표 경로, 상태 T(타입 변경)
- [ ] 첫 부모 줄 밖 피드(사이드 브랜치) 대체 경로
- [ ] 같은 경로를 여러 피드가 가리킴(메모) · 같은 문서를 가리키는 rename(옛·새 경로) 중복 id 제거
- [ ] frontmatter 에 id 가 없거나 형식이 틀린 파일(id 없음) · 큰 문서(바이트 길이)
- [ ] git 실패(비정상 종료·타임아웃)는 조용히 빈 결과가 되지 않는다
- [ ] 억제 목록 적용 단계(`feedCursor.ts:279`)가 새 해석기 뒤에서 그대로 동작(R11 ②는 기존 WA7·WA8 이 고정)

---

## Validation Commands

### Static Analysis

```bash
pnpm run typecheck
pnpm run lint:strict
pnpm run knip
pnpm run dup:report
pnpm exec prettier --check .
```

EXPECT: 모두 통과(새 파일 `git add -N` 후)

### Unit Tests (영향 범위)

```bash
pnpm exec vitest run --project scripts scripts/__tests__/feedDocIdResolution.*.test.ts
pnpm exec vitest run --project scripts scripts/__tests__/feedPathReuse.invariant.test.ts
```

EXPECT: GREEN 이후 통과

### Full Test Suite

```bash
pnpm run test
pnpm run test:harness
```

EXPECT: 회귀 없음(변경 전 기준 138파일 1885건 / 하네스 57파일 832건 — 새 테스트가 더해진다). `test:harness` 는 `/tmp/sas-wiki/test` 사본에서 약 2분.

### Performance / 결과 비교 (Task 7·8)

```bash
node scripts/feeds.ts --vault <사본> --env dev --count 200
node scripts/feeds.ts --vault <사본> --env dev --count 100   # 5회, 최솟값·중앙값
```

EXPECT: 계약 §6 의 4건, `count=100` 중앙값 0.5초 이하(목표), `log --follow` 0회

### Manual Validation

- [ ] 시드 저장소 결과(6건)와 실제 이력 결과(4건)가 테스트·문서에서 섞이지 않았다.
- [ ] 제품 코드에 `git log --follow`·`git show -M`·`buildPathIndex` 가 id 해석 경로에 남아 있지 않다(`getFileHistory` 는 summary 용으로 유지).

---

## Acceptance Criteria

- [ ] 경로별 기준 커밋 B 까지의 마지막 존재 커밋에서 id 를 읽는다(D22·D24), `--root`·`--no-relative`·옵션 고정 포함
- [ ] 계약 §4 시나리오 1–6·10·11 과 P1 S1–S8·병합·반복 삭제·`log.showRoot=false` 가 테스트로 고정되어 통과
- [ ] 오류 분류(정상 부재만 id 없음)와 경로 목록 파싱(인용·A/M/D/T)이 테스트로 고정
- [ ] 계약 §6: 실제 이력 dev 4건(id·순서·칩·`nextCursor` 동일), 시드 6건 유지, `baseline/` 과 피드 id 단위 비교 완료
- [ ] `count=100` 중앙값 0.5초 이하(목표) 또는 미달 원인 분해 보고, `log --follow` 0회
- [ ] 커서 조회와 전량 워크가 같은 해석기를 쓰고 결과가 같다
- [ ] 통계 필드·`FeedWalkStats` 타입 유지(하네스 import 가 깨지지 않음), `collectDeletedDocEvents`·`readIdAtDeletion` 유지, `collectEverDeletedDocPaths` 는 Task 1 의 결정 규칙대로 제거(소비자 0) 또는 P4 정리 대상으로 기록(하네스 소비자 있음)
- [ ] README·결속 테스트·계약·결정 기록 갱신, 모든 검증 통과

## Completion Checklist

- [ ] 새 코드가 기존 패턴(오류 분류·지연 컨텍스트·QUOTEPATH 해석)을 따른다
- [ ] 허용 메시지가 호출 지점마다 명시돼 있고 조용한 삼킴이 없다
- [ ] 하드코딩 상수(옵션 목록·구분자)는 한 곳에 모았다
- [ ] 테스트가 새 파일 git 등록·복사 목록·결속 테스트를 고려했다
- [ ] 범위 밖 변경(env 제거·생존 단순화·하네스 통계·`generatedAt`)을 넣지 않았다
- [ ] 이 plan 만으로 구현 가능하다(Task 1 확정 결과를 Notes 에 채운 뒤)

## Risks

| Risk                                                                            | Likelihood | Impact | Mitigation                                                                                                              |
| ------------------------------------------------------------------------------- | ---------- | ------ | ----------------------------------------------------------------------------------------------------------------------- |
| V2b 의 경로 목록 산출(`--no-renames`)이 현재(`--find-renames`)와 달라 칩이 바뀜 | M          | H      | Task 4 오라클 동치 + 시드·실제 이력 비교(Task 7). rename 은 삭제+추가가 같은 id 로 합쳐짐을 테스트                      |
| 첫 부모 줄 밖 피드가 많은 저장소에서 대체 경로 호출이 늘어 시간 목표 미달       | L          | M      | 대체 경로 호출 수 상한 테스트, 합성 저장소 측정(Task 8). 미달이면 줄 밖 피드 일괄 조회로 개선(별도 확인)                |
| `cat-file --batch` 의 stdin·버퍼 호출이 `memoizeGitRunner` 캐시와 충돌          | M          | M      | Task 1-5 에서 캐시 키·`input` 처리 확인, 충돌하면 해석기 전용 비캐시 러너 사용                                          |
| P4 로 미룬 가시성 판정이 새 id 와 어긋나 draft/삭제 구분이 흐려짐               | M          | M      | 이 phase 는 기존 가시성 판정을 id 해석 **뒤**에 그대로 적용(삭제 문서 id 는 싣고 draft·invalid 는 걷음) — 테스트로 고정 |
| 시드 저장소와 실제 이력의 결과가 달라 기대를 잘못 섞음                          | M          | M      | 테스트 기대를 두 갈래로 분리, Notes 에 비교표(findings §5)                                                              |
| README↔코드 결속 테스트·복사 목록·추적 파일 수 테스트 누락(P2 에서 겪음)        | H          | L      | Task 1-3 검색 항목, 새 파일 `git add -N`, 영향 테스트 묶음 실행                                                         |
| 삭제된 문서 id 가 피드에 실리면서 소비자가 summary 에 없는 id 를 만남           | -          | L      | 의도된 동작(D02·D03). 소비자 규칙은 계약 §5 에 기록. 하네스 불변식 1 은 P2 에서 폐기됨                                  |

## Notes

SAS Research: 생략 — 신규 외부 의존·버전 호환 판단이 없다. 알고리즘(D04·D22·D24)과 구현 방식(V2b)은 PRD 단계 research.md 와 P1 실측이 근거이고, 사용하는 것은 이미 쓰는 git CLI 와 내부 모듈뿐이다(옵션별 최소 git 버전 확인은 Task 1 의 man page 대조로 갈음). 거버넌스 위임·research.md 는 만들지 않는다.

### Open Questions → Task 대응

| PRD/P1 의 열린 항목                                              | 처리                                                                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 구현 방식(V2b 확정은 P3, findings §4.3)                          | **확정: V2b** + 경로별 대체(줄 밖 피드) + 경로별 오라클 동치 테스트(Task 3·4)                     |
| `--no-relative` 고정 여부(N4, S5)                                | **고정한다.** 위치 독립은 환경 의존 옵션 고정의 연장이고 비용이 없다(Task 3, Task 2 의 S5 테스트) |
| 오류 분류·경로 파싱 요구(findings §4.4)                          | 반영(Task 3 IMPLEMENT 5·1, Task 2 오류 분류·인용 경로 케이스)                                     |
| feeds `generatedAt` 정의(D26)                                    | **결정**(아래 1). 구현은 P4                                                                       |
| 시드 저장소 vs 실제 이력 기대 분리(findings §5)                  | Task 2·7                                                                                          |
| `feedPathReuse.invariant` 기대 변경                              | Task 6                                                                                            |
| 불변식 1 완화·`DELETED_ID_REUSE`·통계 필드 제거                  | P2 완료 / P4(D25)                                                                                 |
| 실데이터에서 S6·S7 유형 피드 수, sas-webfront 의 draft 카드 숨김 | 미확인 유지(P6·사용자 소관)                                                                       |

### 결정 (표준·계약 목표에 근거, 사용자 질문 없이 정함 — 자율 진행 지침)

1. **D26 feeds `generatedAt`**: **(a) env 무관 값으로 바꾼다 — 응답 item `ts` 의 최댓값(억제 후)**, 서빙 응답이 이미 쓰는 `latestItemTimestamp` 와 같은 정의다. 근거: (i) D23 으로 피드 CLI 는 환경을 모르므로 `max(doc.updated)`(env 가시 문서)로는 summary 와 값이 같을 수 없다(유지하면 (b) 별도 파싱 구조가 `--env` 제거의 단순화를 없앤다). (ii) 재현 가능한 빌드의 관행은 시각을 벽시계가 아니라 **입력 이력**에서 결정적으로 도출하는 것이다(`SOURCE_DATE_EPOCH` 규약). (iii) 두 산출물의 같은 세대 판별은 `sourceCommit`(불변식 7)이 이미 맡고 있고 `ci.yml` 이 그것을 `GITHUB_SHA` 와 대조한다 — `generatedAt` 동일성은 중복 신호다. (iv) 라이브 응답과 아티팩트의 `generatedAt` 이 같은 정의가 되어 두 층의 불일치(FC7)가 사라진다. 구현은 P4 plan 에서 `ci.yml:89`·`summaryArtifactSet.build.test.ts:474-489`(FA12)·`feeds.options.test.ts:128`·`artifact.ts:134` 의 `env` 필수 읽기와 함께 한다. **이 phase 는 `generatedAt` 을 바꾸지 않는다.**
2. **D27 이 phase 의 범위 경계 — 가시성 판정은 P4 까지 유지**: id 해석은 삭제·draft 와 무관하게 읽은 id 를 돌려주지만, `--env` 가 남아 있는 동안 `feeds` 는 기존 draft·invalid 판정(`headIds`·`invalidIds`)을 id **해석 뒤**에 그대로 적용한다. 근거: PRD 의 P3/P4 분할(P4 목표 "피드가 draft·삭제·환경을 판정하지 않게"), P4 가 이미 약 45건의 정책 단언 개정을 안고 있어 P3 에서 같이 뒤집으면 한 phase 의 검증 범위가 커지고, 이 phase 의 성공 신호(`count=100` 시간, §6 결과)는 가시성과 독립이다. 이 경계의 결과: 삭제된 문서 참조는 P3 에서 이미 id 로 실린다(계약 §4 #10), draft·invalid 는 P4 까지 걷힌다. D25 의 "통계 필드는 항상 빈 값"은 **필드를 지우지 않는다**는 뜻으로 해석하고, 값은 `unresolvedPaths: []` 만 항상 비고 `prunedDocRefs`·`prunedFeeds` 는 남은 draft·invalid 걷기를 계속 센다(전부 비우면 실제 걷기가 리포트에서 사라진다). 완전한 비움은 P4(하네스 한 묶음).
3. **`unresolved` 사유 유지**: id 를 못 읽은 참조는 `{id:null, reason:'unresolved'}` 로 두고 `judgeFeedSurvival` 의 기존 규칙(문서 0건 + unresolved>0 → 드랍)으로 §6 의 두 피드를 드랍한다. 참조가 아예 없는 피드의 드랍(D21)은 P4.
4. **새 모듈 분리**: `gitWalk.ts`(427줄)에 새 책임을 더하지 않고 `feedDocIds.ts` 로 분리(높은 응집, 파일 크기 소프트 상한 이전에 분리).

### Task 1 확정 결과 (구현 착수 전에 채운다)

| #   | 항목                                                                    | 결과                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 호출부·`collectEverDeletedDocPaths` 등 소비자·knip 의 테스트 사용 판정  | `buildPathIndex`·`PathIndexDocument` 는 소비자가 없어 제거했다. `collectEverDeletedDocPaths` 는 프로덕션·하네스 소비자가 0 이고 테스트(`git.test`·`git.forms.test`·`atomicGit.errors.test`)만 쓴다. knip 은 테스트를 진입점으로 보므로 테스트에서만 쓰이는 export 를 미사용으로 세지 않았다(`pnpm run knip` 통과). 결정 규칙의 "하네스 포함 소비자 0" 은 충족하지만 테스트 소비자가 남아 **유지하고 P4 정리 후보로 기록**한다.                                                                                                                                                                              |
| 2   | 정책 단언 분류표 (a)/(b)/(c)                                            | (a) 뒤집힘(개정): `feedPathReuse`·`feedLifecycle` BE1·BE2·`feedReferenceScope` CN3·`exampleVault.*`·`payloadAssembly.build`·`feeds.flow`·`vaultRoot.migration`·`gitWalk*`·`git.test`, 하네스 PL11·PG7(stray 참조가 `unresolved` 드랍, `unresolvedPaths`·`invalidExcludedRefs` 는 비어 있음). (b) 유지: draft·`--env`·생존 사유 구조(`feedDraftLeakage`·`feedVisibility`·`vaultVisibility`·`vaultEnvParity`) — 이동 draft 는 dev 의 id 단언을 추가했다. (c) P4 로 미룸: `DELETED_ID_REUSE`·통계 필드 제거·`checkFeedResolution`·`FeedWalkOptions.headState` 의 `strayDocPaths`·`invalidRefs` 주입 타입 잔재. |
| 3   | 결속 테스트·복사 목록·소스 스캔 영향                                    | README 결속 테스트(`readme.*`·`documentGuidance`)는 README 갱신 뒤 통과. `prePushHook.integration` 복사 목록은 영향 없음(전체 테스트 통과). 새 파일은 `git add -N` 로 `repositoryChecks` 추적 수와 맞췄다.                                                                                                                                                                                                                                                                                                                                                                                                  |
| 4   | 테스트 파일 이름 규칙                                                   | 공용 `test-targets` 가 **같은 이름의 소스 옆 `__tests__`** 를 요구한다. RED 가 `feedDocIdOracle.invariant.test` 를 `scripts/__tests__` 에 둬 전체 테스트에서 실패해, 소스(`scripts/test-utils/feedDocIdOracle.ts`) 옆 `scripts/test-utils/__tests__` 로 옮기고 `#scripts/…` 별칭을 썼다.                                                                                                                                                                                                                                                                                                                    |
| 5   | git 옵션 최소 버전·`cat-file --batch` 호출·`memoizeGitRunner` 입력 처리 | `--no-relative` ≥ 2.28, `cat-file --batch -Z`(개행 경로에서만 사용) **≥ 2.42**(git 2.42 릴리스 노트, 이전 버전은 개행 없는 경로만 지원). `memoizeGitRunner` 는 `input`·`encoding` 을 캐시 키에 포함해 잘못된 적중이 없다.                                                                                                                                                                                                                                                                                                                                                                                   |
| 6   | 빈 저장소 처리                                                          | 피드 후보가 없으면 `resolveFeedDocIds` 가 이력 훑기 없이 빈 결과를 돌려주므로 `revListFeedCandidates` 의 빈 저장소 예외로 충분하다(새 예외 불필요).                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 7   | `log.showRoot=false` 의 변경 전 영향                                    | 미검증 유지(새 코드 회귀 테스트만)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 8   | `payloadBuilders.ts` 옛 불변식 1 주석                                   | P4 정리 후보                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

### Task 7·8 실측 결과 (Linux 사본 `/tmp/sas-wiki/p3`, 변경 전 = `0ee1e48`, 변경 후 = `9f9225a`)

**기준선 비교** (`feeds --count 200`, 이 저장소 HEAD 이력): dev 6건 → **4건**. 남은 `bd8bf74279b0`·`4eb6ee1c9d6b`·`eca3be1e87bd`·`fdabfe65a127` 은 id·순서·`docs[].id`·`nextCursor: null` 이 저장본과 같다. 드랍 두 건은 `8abda5740fe0`(`docs: []`, 가리킨 문서 id 를 읽을 수 없음)와 `0192a9222428`(이동 전 경로에서 id 를 읽을 수 없음)이며 기대와 일치한다. prod 는 저장본 1건(`8abda5740fe0`) → **0건**(나머지 4건은 draft 문서라 기존 가시성 판정으로 숨는다, D27). 이후 커밋은 피드를 추가하지 않았다.

**성능** (같은 사본, 교차 실행, 각 5회): `--count 100` 중앙값 변경 전 2.10·2.17초 → 변경 후 **0.24·0.27초**(최솟값 1.84→0.24). 전량 워크의 Git 호출 82회 → **3회**, `log --follow` 67회 → **0회**. 합성 저장소(문서 67개, 500커밋, 각 3회, `--count 100`): 피드 100건 5.55초 → 0.32초, 피드 200건 5.96초 → 0.29초. 합성 결과의 피드 집합은 전·후가 같고(81·157건), `docs[]` 가 달라지는 피드는 전부 후 결과가 전 결과의 상위 집합이다(삭제·이동 문서 id 가 이제 실린다). 목표(`count=100` 0.5초 이하)를 만족한다. 최종 전·후 성능표는 P6 이 만든다.

**GREEN 감사(Codex mini) 처리**: High 1건(사이드 브랜치 피드가 직접 지운 경로를 같은 브랜치에서 재생성해 병합하면 새 문서 id 를 읽음)은 피드가 지운 경로의 기준을 실제 부모로 바꿔 고치고 회귀 테스트(`feedDocIdSideBranch.invariant`)를 더했다. 이월: 한 번에 읽는 blob 합계가 러너 버퍼 상한을 넘을 수 있는 경우의 배치 분할, `invalidRefs`·`strayDocPaths` 주입 타입 잔재, 디렉터리였던 경로의 `--literal-pathspecs` 매칭(드문 이력)은 REFACTOR·P4 에서 다룬다.
