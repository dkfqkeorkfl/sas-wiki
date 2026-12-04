# Plan: P1 기준선 고정

## Summary

`feeds` 의 id 해석을 바꾸기 전에, (1) 바뀌기 전의 결과·시간·git 호출 수를 저장하고 (2) 새 방식(계약 §3)을 Node 프로토타입으로 만들어 같은 입력에서 결과와 시간을 비교하고 (3) PRD 의 미확인 항목(하네스·CI·`headIds` 사용처, id 정정·병합·반복 삭제 시나리오)을 사실로 바꾼다. **저장소의 제품 코드는 바꾸지 않는다.** 산출물은 `docs/prds/feed-doc-id-resolution/P1.baseline-freeze/` 아래 문서와 저장본뿐이고, 프로토타입·재현 스크립트는 `/tmp` 에 둔다.

## User Story

As a 이 작업을 구현하는 개발자, I want 변경 전 결과·시간과 새 방식의 검증된 동작·범위를 먼저 확보하고, so that P2~P6 이 추정이 아니라 사실 위에서 범위를 정하고 회귀를 비교할 수 있다.

## Problem → Solution

추정에 기댄 성능 목표(0.5초)·미확인 범위(하네스 `DELETED_ID_REUSE`·통계·불변식 1, `ci.yml` 의 `env` 검사)·재현하지 못한 이력 시나리오 → 변경 전 저장본 + 시간·결과 비교표 + 시나리오 재현표 + 범위 확인표. 이후 phase 의 범위가 사실로 정해진다.

## Metadata

- **Complexity**: Medium (코드 변경 없음, 조사·측정·재현이 여럿)
- **Source PRD**: `docs/prds/feed-doc-id-resolution/prd.md`
- **PRD Phase**: 1. 기준선 고정
- **Estimated Files**: 저장소 안 신규 문서·저장본 4개 내외, 저장소 밖 스크래치 스크립트 5개 내외. 기존 파일 수정은 PRD 표의 Status 한 칸(plan 커밋)과 task 종료 시의 PRD 반영뿐.

---

## UX Design

### Before

N/A — 내부 조사 phase. 사용자 화면 변화 없음.

### After

N/A — 내부 조사 phase.

### Interaction Changes

| Touchpoint | Before | After | Notes                                |
| ---------- | ------ | ----- | ------------------------------------ |
| (없음)     | -      | -     | 제품 코드·CLI·산출물 모양은 그대로다 |

---

## Mandatory Reading

구현자는 아래를 먼저 읽는다. 줄 번호는 이 plan 작성 시점(브랜치 `feat/feed-doc-id-resolution`, PRD 커밋 `3e6fa07` 기준)이다.

| Priority | File                                                                           | Lines                                                                                                                                            | Why                                                                                                                             |
| -------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| P0       | `docs/prds/feed-doc-id-resolution/contract.md`                                 | §3(흐름·규칙), §4(시나리오), §5(소비자 규칙), §6(예제 vault 기대 결과)                                                                           | 프로토타입이 구현할 알고리즘과 비교 기준                                                                                        |
| P0       | `docs/prds/feed-doc-id-resolution/decisions.md`                                | D04·D06·D07·D16·D22·D24, §1(측정 근거)                                                                                                           | 결정·되돌리는 조건(D24 → ㄱ)                                                                                                    |
| P0       | `scripts/lib/gitWalk.ts`                                                       | 80-129, 132-182, 216-274, 289-328, 393-426                                                                                                       | 현재 해석(`collectFeedItems`, `makeFeedItemResolver`, `buildResolveContext`, `resolveFeedItems`, `resolveDocRef`, `readBlobId`) |
| P0       | `/tmp/claude-1000/s/773847112801/scratchpad/exp2-run.sh`                       | 전체                                                                                                                                             | 재현 스크립트의 원형(없으면 `contract.md` §3 의 git 명령으로 다시 쓴다)                                                         |
| P1       | `scripts/lib/git.ts`                                                           | 150(`COMMIT_RECORD_FORMAT`), 173(`buildPathIndex`), 250-274(`collectEverDeletedDocPaths`), 285-342(`collectDeletedDocEvents`·`readIdAtDeletion`) | 제거 대상 장부와 삭제 이력 조회                                                                                                 |
| P1       | `scripts/lib/feedSurvival.ts`                                                  | 1-76                                                                                                                                             | 제거 대상 생존 판정(`judgeFeedSurvival`, 생존 조건 50-52)                                                                       |
| P1       | `scripts/lib/feedCursor.ts`                                                    | 196(`resolveCursorCommit`), 239(`walkCursorPage`), 279(`resolveItems`)                                                                           | 커서 조회가 해석기를 주입받는 방식(2배치)                                                                                       |
| P1       | `scripts/feeds.ts`                                                             | 84-131(`feeds()`), 181(`env` 기본값), 196-199(env 검증), 220(CLI)                                                                                | `--env` 제거 범위                                                                                                               |
| P1       | `scripts/test-utils/tmpGitVault.ts`                                            | 55(`git`), 80(`commit`), 107(`feedCommit`), 124(`initVault`), 182(`writeDoc`)                                                                    | P3 테스트가 쓸 임시 저장소 도우미(이 phase 에서는 시그니처만 확인)                                                              |
| P1       | `scripts/__tests__/exampleVault.build.test.ts`                                 | 129-166, 284-312                                                                                                                                 | 예제 vault 기대(피드 6건, `prunedDocRefs === 1`)                                                                                |
| P2       | `scripts/__tests__/feedPathReuse.invariant.test.ts`                            | 121-128                                                                                                                                          | P3 에서 기대가 뒤집히는 단언                                                                                                    |
| P2       | `scripts/lib/__tests__/gitWalk.invariant.test.ts`                              | RR1~RR6(45-152)                                                                                                                                  | 새 방식에서 뒤집히거나 폐기될 단언                                                                                              |
| P2       | `.github/workflows/ci.yml`, `package.json`, `scripts/schema/feeds.schema.json` | ci.yml 70-100, package.json 17-20, schema 8·11                                                                                                   | `--env`·`env` 소비처                                                                                                            |

## External Documentation

| Topic         | Source                                                           | Key Takeaway                                                                                                                  |
| ------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| git 명령 동작 | `docs/prds/feed-doc-id-resolution/research.md` (git 2.51.1 재현) | `log.*` 설정과 병합 이력에서 `git log -- P` 결과가 달라진다 → 옵션 고정. 경로별 호출 0.4~0.7초 vs 이력 1회 + 일괄 읽기 0.03초 |

외부 문서를 새로 조회하지 않는다.

---

## Patterns to Mirror

### GIT_ISOLATION (재현 스크립트의 환경 격리)

```bash
# SOURCE: /tmp/claude-1000/s/773847112801/scratchpad/exp2-run.sh:8-9
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
```

### RESOLVE_ALGORITHM (계약 §3 — 프로토타입이 그대로 구현한다)

```bash
# SOURCE: /tmp/claude-1000/s/773847112801/scratchpad/exp2-run.sh:20-26
OPT="-c log.follow=false --literal-pathspecs"
resolve() { # $1=피드 커밋 $2=경로
  DEL=$(git $OPT log --first-parent --no-renames --diff-filter=D --reverse --format=%H "$1..HEAD" -- "$2" | head -1)
  if [ -n "$DEL" ]; then TOP="$DEL^"; else TOP=HEAD; fi
  C=$(git $OPT log -1 --first-parent --no-renames --diff-filter=AM --format=%H "$TOP" -- "$2")
  git show "$C:$2" | sed -n 2p
}
```

### MISSING_BLOB_ERROR (정상 부재만 "id 없음", 그 밖의 실패는 멈춘다)

```typescript
// SOURCE: scripts/lib/gitWalk.ts:393-397, 399-418
function isMissingBlobRef(error: unknown) {
  const text = isGitFailure(error) && typeof error.stderr === 'string' ? error.stderr : ''
  return /does not exist in|exists on disk, but not in|invalid object name/iu.test(text)
}
// readBlobId: isMissingBlobRef 면 null, 아니면 `feed 문서 blob 을 읽지 못했습니다(<ref>)` 로 throw
```

프로토타입도 같은 구분을 지킨다. 실패를 삼키면 비교표가 틀려진다.

### FEED_CANDIDATES (피드 커밋 후보 조회)

```typescript
// SOURCE: scripts/lib/gitWalk.ts:187, scripts/lib/git.ts:150
runGit(['rev-list', '--author-date-order', 'HEAD', `--format=${COMMIT_RECORD_FORMAT}`])
// COMMIT_RECORD_FORMAT = '%H%x00%aI%x00%s%x00%b%x00'
```

### TEST_STRUCTURE

N/A — 이 phase 는 제품 코드·테스트를 만들지 않는다. P3 이 `scripts/test-utils/tmpGitVault.ts` 도우미로 시나리오 테스트를 쓴다(이 phase 의 시나리오표가 그 입력이 된다).

---

## Files to Change

| File                                                                                    | Action            | Justification                                                                                                               |
| --------------------------------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `docs/prds/feed-doc-id-resolution/P1.baseline-freeze/plan.md`                           | CREATE            | 이 문서                                                                                                                     |
| `docs/prds/feed-doc-id-resolution/P1.baseline-freeze/findings.md`                       | CREATE            | 비교표·시나리오표·범위 확인표·이후 phase 범위 제안                                                                          |
| `docs/prds/feed-doc-id-resolution/P1.baseline-freeze/baseline/feeds.dev.count200.json`  | CREATE            | 변경 전 `feeds --env dev --count 200` 항목 저장본(`generatedAt`·`sourceCommit` 제외)                                        |
| `docs/prds/feed-doc-id-resolution/P1.baseline-freeze/baseline/feeds.prod.count200.json` | CREATE            | 같은 조건의 prod 저장본                                                                                                     |
| `docs/prds/feed-doc-id-resolution/prd.md`                                               | UPDATE            | plan 커밋 시 해당 phase Status = in-progress. task 종료 시 Open Questions 와 P2~P6 범위 보정(sas-prp-task 의 PRD 반영 단계) |
| `/tmp/<작업별 디렉터리>/*`                                                              | CREATE(저장소 밖) | 프로토타입·재현·측정 스크립트와 임시 저장소. 끝나면 정리한다                                                                |

저장소의 `scripts/**`, `harness/**`, `.github/**`, `README.md`, 스키마는 **수정하지 않는다.**

## NOT Building

- 제품 코드 변경, 테스트 추가, 하네스 변경안 작성(P2), README·스키마 수정(P5).
- 프로토타입을 `scripts/` 로 가져오기 — P3 이 테스트를 먼저 쓰고 새로 구현한다.
- 구현 방식(경로별 호출 / 이력 1회 훑기)의 **최종 확정** — 측정 결과와 권장만 남기고 P3 이 확정한다.
- Windows 호스트 성능 측정(미검증으로 보고), sas-webfront 수정.
- 예제 피드 추가(D11), `--doc`·`--count` 의미 변경(D01).

---

## Step-by-Step Tasks

작업 디렉터리 규칙: 모든 스크립트·임시 저장소·저장본 초안은 `/tmp/sas-wiki-p1/` 아래에 둔다. 저장소에는 마지막에 Task 9 의 산출물만 복사한다.

### Task 1: 출발점 고정과 Linux 사본 준비

- **ACTION**: 기준 커밋을 기록하고 측정용 Linux 사본을 만든다.
- **IMPLEMENT**: `git rev-parse HEAD`, `git status --short` 로 브랜치 `feat/feed-doc-id-resolution`·깨끗한 작업 트리를 확인해 `findings.md` 용 메모에 적는다. `git clone --no-hardlinks /workspace /tmp/sas-wiki-p1/clone` 후 같은 커밋을 checkout 한다. 사본에서 `pnpm install --offline --frozen-lockfile --ignore-scripts` 를 시도한다.
- **MIRROR**: README「느린 마운트의 테스트 사본」 — `/workspace` 는 느린 마운트라 시간 측정은 Linux 사본에서 한다.
- **IMPORTS**: 없음.
- **GOTCHA**: 오프라인 설치가 실패하면 측정 스크립트를 사본이 아닌 `/workspace` 에서 돌리되, 표에 "호스트 마운트 기준, 사본 측정 아님" 을 적는다(조용히 섞지 않는다). `git clone` 은 작업 트리의 미커밋 변경을 가져가지 않는다.
- **VALIDATE**: 사본에서 `git log -1 --format=%H` 가 기록한 해시와 같고 `git status --short` 가 비어 있다.

### Task 2: 변경 전 결과·시간·호출 수 저장

- **ACTION**: 현재 코드의 `feeds` 출력과 비용을 저장한다.
- **IMPLEMENT**:
  1. 사본에서 `node scripts/feeds.ts --vault <사본> --env dev --count 200` 과 `--env prod` 를 실행해 stdout JSON 을 저장한다. 비교용으로 `generatedAt`·`sourceCommit` 을 뺀 `items`·`nextCursor` 만 `feeds.{dev,prod}.count200.json` 초안으로 만든다(키 순서·들여쓰기 고정, `JSON.stringify(..., null, 2)`).
  2. `--env dev --count 100` 을 3회 이상 실행해 벽시계 시간(`process.hrtime`)을 표로 남긴다(최솟값·중앙값).
  3. 한 번을 `GIT_TRACE=/tmp/sas-wiki-p1/trace.log` 로 실행하고 `git log` 호출 중 `--follow` 가 든 줄 수와 전체 git 호출 수를 센다(변경 후 "문서 수에 비례하는 호출 0" 의 비교 기준).
  4. 같은 입력을 in-process 로 보려면 `scripts/test-utils/seedExampleVault.ts:419` 의 `createExampleVault()` 와 `scripts/test-utils/vaultPayloads.ts:20` 의 `parsePayloads({ vault })` 를 쓰는 스크래치 스크립트를 만들어 `feeds`·`stats`(`prunedDocRefs`, `prunedFeeds`, `unresolvedPaths`, `unpublishedFeedCommits`)를 JSON 으로 저장한다. `SOURCE_DATE_EPOCH=1700000000` 으로 고정한다(`exampleVault.build.test.ts:39,152`).
- **MIRROR**: `exampleVault.build.test.ts:129-166`(시드 저장소 준비·고정 날짜).
- **IMPORTS**: 스크래치 스크립트는 `node` 로 직접 실행한다(Node 24 타입 제거). 저장소 모듈은 절대 경로로 import 한다.
- **GOTCHA**: 변경 전 prod 는 1건, dev 는 6건이어야 한다(PRD Evidence) — 다르면 멈추고 보고한다(전제가 달라졌다는 뜻이다). `generatedAt` 은 비교에서 뺀다.
- **VALIDATE**: 같은 명령을 두 번 돌려 `items` 가 byte 단위로 같다(결정성). dev 6건·prod 1건.

### Task 3: 새 방식 프로토타입 (두 변형)

- **ACTION**: 계약 §3 알고리즘을 Node 로 구현해 같은 피드 입력의 결과·시간을 비교한다.
- **IMPLEMENT**: `/tmp/sas-wiki-p1/proto/resolve.mjs` 에 두 변형을 만든다.
  - **V1 경로별 호출**: 피드 커밋이 건드린 경로(현재 `getCommitDocStatuses` 와 같은 결과여야 함, first-parent 기준)마다 RESOLVE_ALGORITHM 의 세 호출을 하고, 같은 `(피드 커밋, 경로)` 는 메모한다. 모든 git 호출은 `-c log.follow=false`, `--literal-pathspecs`, `--no-renames`, `--first-parent` 를 붙인다.
  - **V2 이력 1회 훑기**: `git log --first-parent --no-renames --diff-filter=AMD --name-status --format=…` 를 한 번 돌려 경로별 이벤트 목록을 만들고, 필요한 blob 을 `git cat-file --batch` 한 프로세스로 읽는다.
  - 두 변형 모두 id 는 `extractFrontmatterField` 와 같은 규칙(`scripts/lib/parse.ts`)으로 읽는다. 못 읽으면 그 참조를 생략하고, `docs` 가 0건이면 피드를 뺀다(D21).
  - 출력: 피드별 `docs[].id` 목록. Task 2 저장본과 피드 id 단위로 비교하는 diff 스크립트도 만든다.
- **MIRROR**: RESOLVE_ALGORITHM, MISSING_BLOB_ERROR, FEED_CANDIDATES.
- **IMPORTS**: `node:child_process` `execFileSync`(인자 배열로 호출, 셸 문자열 금지), `node:fs`.
- **GOTCHA**: 시간은 두 가지로 나눠 적는다 — (a) 해석 단계만(프로토타입 단독), (b) 변경 전 `count=100` 총시간에서 장부 단계를 뺀 값(0.37초, decisions §1.3)에 (a)를 더한 **추정 총시간**. (b)는 추정이며 실제 총시간은 P6 이 잰다고 표에 명시한다. V2 의 `git cat-file --batch` 입력은 `<커밋>:<경로>` 이다.
- **VALIDATE**: 두 변형의 결과가 서로 같고, 예제 vault 에서 `contract.md` §6 의 기대(dev 6건 → 4건, 남는 4건의 id·순서·칩 불변, 0192a9222428 의 칩 소실로 인한 드랍 포함)와 일치한다. 일치하지 않으면 원인을 `findings.md` 에 적고 멈춘다.

### Task 4: 규모 측정 (합성 저장소)

- **ACTION**: 예제 vault 는 피드가 6건뿐이라, 정상 상태(id 가 모두 있는 피드)와 큰 규모에서 V1·V2 를 비교한다.
- **IMPLEMENT**: `/tmp/sas-wiki-p1/synth/make.sh` 로 임시 저장소를 만든다 — 문서 67개(frontmatter id 포함), 문서 수정 커밋과 `feed:` 커밋을 섞어 총 500커밋, `feed:` 100건·200건 두 구성, 피드마다 1~3개 경로. 삭제·이동은 소량 섞는다. 날짜는 결정적으로 고정한다. 각 구성에서 V1·V2 를 3회 이상 돌려 시간표를 만든다.
- **MIRROR**: GIT_ISOLATION. 커밋 방식은 `tmpGitVault.ts:80` 의 `commit` 처럼 결정적 날짜를 쓴다.
- **IMPORTS**: 없음(bash + Task 3 의 resolve.mjs).
- **GOTCHA**: 합성 데이터는 실데이터가 아니다. 표에 "합성, 실데이터 규모 미확인" 을 적는다. 구현 방식 권장 기준: 두 구성 모두에서 V1 의 추정 총시간(Task 3 의 (b))이 0.5초 이하이면 V1(코드가 단순), 넘으면 V2 를 권장한다. P1 은 측정으로 권장을 정하고, 최종 확정은 P3 가 한다(PRD P3 Scope).
- **VALIDATE**: 두 변형의 결과가 같다(같은 입력 → 같은 `docs[].id`). 시간표에 3회 이상 값이 있다.

### Task 5: 이력 시나리오 재현 (임시 저장소)

- **ACTION**: PRD Open Questions 의 이력 시나리오를 프로토타입 V1 로 재현해 기대와 대조한다.
- **IMPLEMENT**: 시나리오마다 `/tmp/sas-wiki-p1/scenarios/<이름>.sh` 로 저장소를 만들고 결과를 표로 남긴다.
  - **S1 경로 재사용 반복**: 삭제 → 재생성을 2회 이상 하고 각 시대에 피드를 둔다. 기대: 각 피드가 자기 시대 문서의 id(D24). `exp2-run.sh` 의 확장.
  - **S2 id 정정 1번 방법**: id 줄을 지우는 커밋 → 새 id 를 넣는 커밋, 사이·이후에 피드. 기대: 마지막 존재 커밋의 새 id 를 읽어 과거 피드 연결이 유지된다(`contract.md` §4 시나리오 5). id 줄이 없는 중간 시점의 피드는 "관측만" 적는다.
  - **S3 id 정정 2번 방법**: 파일 삭제 → `id:` 없이 재추가(훅이 새 id 를 채운 상태를 흉내). 기대(D14·D24): 삭제 전 피드는 옛 문서 id, 재추가 뒤 피드는 새 문서 id.
  - **S4 병합 이력**: 두 갈래 — 한쪽은 문서에 id 추가, 다른 쪽은 id 없이 본문만 수정 — 병합 후 `F..HEAD`(first-parent) 로 삭제·존재 판정. 병합 커밋을 피드가 가리키는 경우도 포함. 기대: first-parent 기준에서 삭제 판정이 이력의 실제 삭제와 일치하고, 병합 갈래의 id 를 읽는지는 "관측"으로 적는다(research.md 가 한계로 적은 경우 — 한 갈래가 id 없이 본문만 고치면 못 읽을 수 있음). 판정 기준은 D24 의 "복잡하거나 병합 이력에서 문제가 생기면 ㄱ 로 복귀"이다.
  - **S5 개인 git 설정 민감성**: `log.follow=true`, `diff.relative=true`, `log.showRoot=false`, `core.quotepath` 기본값에서 옵션 고정 호출의 결과가 고정 없는 호출과 달라지는지, 고정 호출은 설정과 무관하게 같은지. 한글 경로 포함.
  - **S6 한 PR 브랜치 안 생성+이동**: 읽지 못하는 경우(D22 수용)가 실제로 "연결 없음" 으로 떨어지는지.
  - **S7 id 부여 이전 피드 + 이동(D07)**: 예제 vault 의 `HBM4` 경우와 같은 구조를 합성해 "연결 없음 → 0건 → 드랍" 이 되는지.
- **MIRROR**: GIT_ISOLATION, RESOLVE_ALGORITHM.
- **IMPORTS**: 없음.
- **GOTCHA**: 각 스크립트는 `set -euo pipefail`, 임시 디렉터리를 새로 만들고 시작 시 지운다(`exp2-run.sh` 에서 `git rm` 이 빈 디렉터리를 지우는 문제를 겪었다 — 재생성 전 `mkdir -p`). 병합 시나리오는 `git merge --no-ff` 로 병합 커밋을 보장한다. **S1·S4(그리고 S6)에서 D24 가 의도와 다르게 나오면 멈추고 사용자에게 보고한다** — 되돌리는 조건(D22 만 쓰는 안 ㄱ)은 사용자 결정이다. 보고에는 ㄱ 로 복귀했을 때의 영향(옛 피드가 새 문서에 붙는 경우)을 함께 적는다.
- **VALIDATE**: 시나리오마다 `기대 / 관측 / 일치 여부` 행이 있고, 같은 스크립트를 두 번 돌려 결과가 같다.

### Task 6: 하네스 사용 범위 확인 (읽기 전용)

- **ACTION**: 하네스가 피드 통계·`DELETED_ID_REUSE`·불변식 1·`checkFeedResolution` 에 기대는 범위를 파악한다.
- **IMPLEMENT**: `harness/**` 는 보호 경로다. **Bash 로 접근하지 않는다**(`harness` 문자열이 든 Bash 호출은 protect-paths 훅이 차단하며, 이를 우회하지 않는다). `Read`·`Glob`·`Grep`·Serena 심볼 도구만 쓴다. 출발점:
  - `harness/enforce/__tests__/wikiDocuments.guard.test.ts` (README「문서 집행 테스트」)와 `harness/wiki-documents/` 의 검사기(`inspectVault`, `checkFeedResolution`, 이력 게이트 — 이름은 `gitWalk.ts:92-95,318-320` 주석과 README 가 가리킨다. 실제 이름은 코드로 확인).
  - 찾을 것: `DELETED_ID_REUSE`·`collectEverDeletedDocPaths` 사용처(정의·게이트·회귀 테스트·README·스키마 enum 구분), 통계 필드 5종(`prunedFeeds`, `prunedDocRefs`, `unresolvedPaths`, `invalidExcludedRefs`, `unpublishedFeedCommits`)을 읽는 곳, 불변식 1 검사와 회귀 테스트, `unpublished-feed` 경고의 의미, 리포트 스키마(`scripts/schema/wiki-validation-report.schema.json`)의 enum.
  - 위에 더해: (i) `harness/wiki-documents/__tests__/` 와 `harness/enforce/__tests__/` 안에서 통계 필드·불변식 1·`checkFeedResolution`·`unresolvedPaths`·`unpublished-feed` 에 기대는 테스트 목록(파일:줄), (ii) 하네스가 feeds 의 `env` 값·`--env` 에 기대는 곳과 문서 집행 테스트가 `docs` 0건 피드에 기대는지, (iii) 하네스의 `inspectVault` 가 `headIds` 등 HEAD 문서 목록을 id 해석 외 용도로 쓰는지, (iv) 하네스가 억제(`ignore`)를 적용하는 곳(조사 에이전트가 `documentIntegrity.ts:162,169` 를 언급했다 — Read 로 확인).
  - `harness/common-ts/**` 는 sas-devc 설치본이다(읽기만, 수정 대상 아님).
  - 보호 훅 설정(`.claude/settings.json` 의 PreToolUse 훅, `harness/common-hooks/protectPaths.mjs`)을 **읽어서** `.github/workflows/ci.yml` 이 보호 경로인지 확인한다. 설정은 수정하지 않는다.
  - 도구가 없거나 차단돼 못 읽은 항목은 "미확인" 으로 적고 사유를 남긴다(추측으로 채우지 않는다).
- **MIRROR**: AGENTS.md「보호 경로」— 차단 경로는 다른 수단으로 우회하지 않는다.
- **IMPORTS**: 없음.
- **GOTCHA**: 이 plan 작성 중 조사 에이전트가 Glob·Grep 도구 부재로 harness 안을 목록화하지 못했다. 같은 일이 생기면 Read 로 알려진 파일부터 따라가고, 끝내 못 찾으면 사용자에게 검색을 요청한다고 `findings.md` 에 적는다.
- **VALIDATE**: 위 "찾을 것" 각각에 `파일:줄` 또는 "미확인(사유)" 가 있다.

### Task 7: 제품 코드·CI 쪽 범위 확인

- **ACTION**: 이 plan 작성 중 확인한 사실을 코드로 재확인하고 빠진 곳을 채운다.
- **IMPLEMENT**: `Read`/`rg`(`harness/` 밖, 폴더를 좁혀서) 로 다음을 확인해 표로 적는다.
  - `headIds`·`allHeadIds`·`headDocs` 의 id 해석 외 사용: 확인된 것은 `gitWalk.ts:141-152, 337, 358, 381` 로 모두 id 해석용(`feeds.ts`·`feedCursor.ts` 는 직접 안 씀). 미확인: `scripts/lib/derive.ts`. 이것을 확인한다. harness 의 `inspectVault` 는 Task 6 에서 Read 로 확인한다(harness 안이라 이 Task 의 `rg` 로는 못 본다).
  - **억제(D20) 적용 지점과 기존 테스트의 범위**: `scripts/feeds.ts:150`(`--ignore` 를 명시한 호출만 로드), `scripts/lib/feedCursor.ts:279` 부근(`applyIgnoreFeeds` 가 어디서 적용되는지), `scripts/lib/ignore.ts:125`(피드 id 만 비교), 빌드 `--out` 경로가 억제를 어디서 적용하는지(`scripts/lib/generator.ts`). `scripts/__tests__`·`scripts/lib/__tests__` 에서 `ignore` 를 다루는 기존 테스트(`feedSuppression*.test.ts`, `feeds.suppression.test.ts`, `summary.suppression.test.ts` 등)를 폴더를 좁혀 찾아, R11 의 세 요건(① 해석 결과와 무관하게 피드 id 가 빠진다 ② 억제가 밀집한 구간에서도 `nextCursor` 가 유지된다 ③ 커서 조회와 전량 워크의 결과가 같다) 중 무엇을 덮는지 표로 적는다. 현재 `ignore-feeds.json` 이 비어 있어 억제 동작을 실제로 걸어 보는 테스트가 부족한지가 P4 의 "억제 고정 테스트" 범위를 정한다.
  - `--env` 소비처: `package.json:19-20`(build·build-dev 가 `feeds --env` 를 넘김), `ci.yml:81-86`(`readArtifact({ expect: { env: 'prod', … } })`, `feeds.schema.json` 검증), `feeds.schema.json:8,11`(`env` required·enum), `scripts/contract.json`, `scripts/feeds.ts:6-7,24,86,93,125,131,181,196-199,230,237`, `scripts/lib/generator.ts:36,116,146`, `scripts/lib/payloads.ts:46,69,120-139`, `scripts/lib/gitWalk.ts:23,82,118,139-142`, `scripts/test-utils/walkFeeds.ts:19-21`. `scripts/lib/artifact.ts` 의 `readArtifact` 가 `env` 를 어떻게 강제하는지(summary 는 `env` 유지이므로 feeds 만 분기하는 방법)를 읽어 적는다.
  - 뒤집히는 기존 단언: `feedPathReuse.invariant.test.ts:121-128`, `gitWalk.invariant.test.ts` RR1~RR6, `exampleVault.build.test.ts:284-312` 외에 `feedSurvival*.test.ts`, `feedLifecycle.invariant.test.ts`, `feedDraftLeakage.visibility.test.ts`, `feedVisibility.visibility.test.ts`, `feedReferenceScope.invariant.test.ts`, `feeds.flow.test.ts`, `vaultEnvParity.visibility.test.ts`, `vaultVisibility.visibility.test.ts`, `readme.*.source-scan.test.ts` 가 `env`·생존 사유·통계에 기대는 줄을 센다(P4 의 "약 20개" 를 실측으로 바꾼다).
- **MIRROR**: —
- **IMPORTS**: 없음.
- **GOTCHA**: Bash 의 재귀 `grep -r` 는 `.claude/settings.json` deny 규칙에 걸린다. `rg` 는 폴더를 좁혀(`scripts/lib`, `scripts/__tests__` 등) 쓴다. 넓은 범위는 protect-paths 훅의 "재귀 보호 경로 검사 한도 초과" 로 막힐 수 있다.
- **VALIDATE**: 표의 모든 행에 `파일:줄`. PRD Open Questions 9개 각각이 "확인됨/미확인" 상태로 대응된다.

### Task 8: 변경 전 테스트 상태 기록 (가능한 범위)

- **ACTION**: 피드 관련 테스트가 지금 통과하는지 사본에서 기록한다.
- **IMPLEMENT**: Task 1 사본에서 `pnpm exec vitest run --project scripts <Task 7 의 피드 관련 테스트 파일들>` 을 실행하고 통과·실패 수를 적는다. 사본 설치가 불가능했으면 이 Task 는 "미검증(사유)" 로 남긴다.
- **MIRROR**: README「느린 마운트의 테스트 사본」.
- **IMPORTS**: 없음.
- **GOTCHA**: 전체 테스트(`pnpm run test`)는 직접 돌리지 않는다 — 훅·CI 게이트의 몫이다. 실패가 있으면 변경 전부터 있던 실패로 기록하고 고치지 않는다. **문서 집행 테스트(`harness-enforce`)의 변경 전 상태는 이 Task 에서 기록하지 않는다** — 실행 명령에 `harness` 가 들어가 Bash 가 protect-paths 훅에 막힐 수 있고 우회하지 않는다. `findings.md` 에 "미검증(사유)" 로 적고, P2 에서 사용자 실행 또는 CI 결과를 근거로 삼는다.
- **VALIDATE**: 실행 명령·결과 줄 수·실패 목록(있으면)이 `findings.md` 에 있다.

### Task 9: 산출물 정리와 저장소 반영

- **ACTION**: 저장본과 `findings.md` 를 저장소에 놓고 형식을 맞춘다.
- **IMPLEMENT**: Task 2 의 초안을 `docs/prds/feed-doc-id-resolution/P1.baseline-freeze/baseline/` 로 복사한다. `findings.md` 에 다음을 쓴다: (1) 기준 커밋과 환경(Linux 사본, git·Node 버전), (2) 변경 전·프로토타입 시간·호출 수 비교표(3회 이상, 최솟값·중앙값), (3) 결과 비교표(`contract.md` §6 대조), (4) 구현 방식 권장과 근거와, D24 가 어긋났을 때 ㄱ 로 복귀하면 생기는 영향, (5) 시나리오표(기대/관측/일치), (6) 범위 확인표(Task 6·7, 억제 테스트 범위표 포함), (7) PRD Open Questions 9개의 상태(아래 Notes 의 대응표 순서), (8) P2~P6 범위 보정 제안, (9) 미검증 목록(Windows 호스트, 실데이터 규모, 실데이터에서 id 부여 이전 피드가 이동된 문서를 가리키는 영향 — 합성 재현(S7)까지만 하고 "미확인 유지", 문서 집행 테스트의 변경 전 상태, 하네스에서 못 읽은 항목). `/workspace` 에서 `pnpm exec prettier --write docs/prds/feed-doc-id-resolution/P1.baseline-freeze` 를 실행한다. `/tmp/sas-wiki-p1` 은 `findings.md` 에 필요한 내용을 옮긴 뒤 정리한다(삭제 전에 목록을 확인한다).
- **MIRROR**: `docs/` 는 Prettier 대상이다(`wiki/` 만 제외).
- **IMPORTS**: 없음.
- **GOTCHA**: 저장본 JSON 에 절대 경로·사용자 이름·이메일이 들어가지 않게 확인한다. 커밋은 `sas-prp-task` 의 단계 규칙을 따른다(문서 커밋이므로 `docs(P1)`).
- **VALIDATE**: `git status --short` 에 `docs/prds/feed-doc-id-resolution/P1.baseline-freeze/` 외의 변경이 없다(PRD 반영 단계의 `prd.md` 제외). `git diff --stat -- scripts .github README.md` 가 비어 있다(코드 변경 없음).

---

## Testing Strategy

제품 코드를 만들지 않으므로 RED→GREEN→REFACTOR 와 단위 테스트는 해당 없다. 대신 아래를 검증으로 삼는다.

### Verification Checks

| 확인                  | 입력                                           | 기대                                | 경계? |
| --------------------- | ---------------------------------------------- | ----------------------------------- | ----- |
| 변경 전 저장본 결정성 | 같은 명령 2회                                  | `items` byte 동일                   | -     |
| V1 = V2               | 예제 vault, 합성 100/200 피드                  | 모든 피드의 `docs[].id` 동일        | -     |
| 예제 vault 기대       | 프로토타입 결과 vs `contract.md` §6            | dev 6 → 4, 남는 4건 id·순서·칩 불변 | 예    |
| 경로 재사용 반복      | S1                                             | 각 시대 피드가 자기 시대 id         | 예    |
| 설정 무관             | S5                                             | 고정 호출은 설정이 달라도 같은 결과 | 예    |
| 코드 무변경           | `git diff --stat -- scripts .github README.md` | 빈 출력                             | -     |

### Edge Cases Checklist

- [x] 빈 입력 — 피드가 0건인 저장소에서 프로토타입이 빈 목록을 낸다(합성 구성에 포함).
- [x] 최대 규모 — 합성 200 피드.
- [x] 한글 경로·공백 경로(`--literal-pathspecs`, `core.quotepath`).
- [x] 삭제 후 재생성 반복.
- [x] 병합 커밋을 가리키는 피드.
- [ ] 동시 접근 — 해당 없음.
- [ ] 네트워크 실패 — 해당 없음.
- [ ] 권한 거부 — 하네스 읽기 차단은 "미확인" 으로 기록한다.

---

## Validation Commands

### Static Analysis

```bash
cd /workspace && pnpm exec prettier --check docs/prds/feed-doc-id-resolution/P1.baseline-freeze
```

EXPECT: 모든 파일이 형식에 맞다(코드 변경이 없으므로 타입 검사·린트는 대상이 없다).

### Unit Tests

코드 변경이 없어 새 테스트는 없다. Task 8 에서 변경 전 상태만 기록한다.

EXPECT: 변경 전 통과·실패 상태가 `findings.md` 에 기록됨.

### Full Test Suite

실행하지 않는다 — 코드 변경이 없고, 전체 검증은 pre-push·CI 게이트의 몫이다.

### Manual Validation

- [ ] `git diff --stat -- scripts .github README.md harness` 가 비어 있다.
- [ ] `findings.md` 의 모든 표 행에 근거(`파일:줄` 또는 측정 횟수)가 있다.
- [ ] 미확인 항목이 "확인됨" 으로 오기되지 않았다(Windows 호스트 성능, 실데이터 규모, 못 읽은 하네스 항목).

---

## Acceptance Criteria

- [ ] 변경 전 `feeds` 저장본(dev·prod, count 200)과 `count=100` 시간(3회 이상)·git 호출 수가 있다.
- [ ] 프로토타입 두 변형의 결과·시간 비교표와 구현 방식 권장이 있다.
- [ ] 이력 시나리오 S1~S7 의 기대/관측 표가 있고, D24 가 의도와 다르면 사용자 보고가 되어 있다.
- [ ] 하네스·`ci.yml`·`headIds`·`--env` 소비처의 범위 확인표가 있고, PRD Open Questions 9개가 상태와 연결되어 있다.
- [ ] 제품 코드·하네스·CI·README·스키마 변경이 없다.
- [ ] 미검증 범위가 보고에 명시되어 있다.

## Completion Checklist

- [ ] 재현 스크립트가 격리 환경(`GIT_CONFIG_GLOBAL=/dev/null`)에서 결정적으로 돈다.
- [ ] 정상 부재와 실패를 구분한다(실패를 삼키지 않는다).
- [ ] 추정과 실측을 표에서 구분한다(추정 총시간 ≠ 실제 `count=100`).
- [ ] 저장본에 개인정보·절대 경로가 없다.
- [ ] 보호 경로(`harness/**`)를 우회해 읽거나 쓰지 않았다.
- [ ] 범위 밖 변경이 없다.
- [ ] 이 plan 만으로 구현할 수 있다(추가 질문 불필요).

## Risks

| Risk                                                        | Likelihood | Impact                                              | Mitigation                                                                       |
| ----------------------------------------------------------- | ---------- | --------------------------------------------------- | -------------------------------------------------------------------------------- |
| 하네스 안을 목록화하지 못한다(Glob·Grep 부재, Bash 차단)    | M          | 하네스 범위가 "미확인" 으로 남아 P2 범위가 흔들린다 | Read 로 알려진 파일부터 따라가고, 못 찾으면 사용자에게 검색을 요청한다           |
| 사본 설치 실패로 시간 측정이 느린 마운트에서 이뤄진다       | M          | 시간이 과대 측정된다                                | 표에 측정 위치를 적고 사본과 섞지 않는다                                         |
| D24 가 반복 삭제·병합에서 의도와 다르게 읽힌다              | M          | 알고리즘 결정이 바뀐다                              | S1·S4 를 먼저 돌리고, 어긋나면 멈추고 사용자에게 보고한다(ㄱ 복귀는 사용자 결정) |
| 합성 규모가 실데이터를 대변하지 못한다                      | H          | 구현 방식 권장이 틀릴 수 있다                       | "합성" 으로 표기하고 P3·P6 에서 다시 잰다                                        |
| 저장본이 기준 커밋에 묶여 이후 피드 추가 시 비교가 어긋난다 | L          | 비교 혼동                                           | 저장본에 기준 커밋을 적고, 피드 id 단위로 비교한다                               |

## Notes

SAS Research: 생략 — 신규 외부 의존·버전 호환성 판단이 없고, `research.md` 로 이미 확인된 git 동작(옵션 민감성·병합 한계·성능)을 재현·측정하는 phase 이다(생략 허용 조건: 기존 확립된 패턴만 사용). 거버넌스 검토도 이 phase 는 규칙을 새로 정하지 않으므로 생략한다.

PRD Open Questions 와 담당 Task 의 대응(`findings.md` 도 이 순서로 상태를 적는다):

| #   | Open Question (PRD 순서)                                           | 담당                                                   |
| --- | ------------------------------------------------------------------ | ------------------------------------------------------ |
| 1   | sas-webfront 의 draft 카드 숨김                                    | 해당없음(저장소 밖, 사용자 소관) — "미확인(저장소 밖)" |
| 2   | `headIds` 등 HEAD 문서 목록의 다른 사용처                          | Task 7(`derive.ts`·scripts), Task 6(`inspectVault`)    |
| 3   | `ci.yml` 보호 경로 여부와 `env` 검사                               | Task 6(보호 여부), Task 7(`ci.yml:81-86`)              |
| 4   | `DELETED_ID_REUSE`·`collectEverDeletedDocPaths` 사용처             | Task 6                                                 |
| 5   | id 정정·병합 `F..HEAD`·반복 삭제·재생성                            | Task 5 (S1~S4)                                         |
| 6   | 구현 방식(경로별 호출 vs 이력 1회 훑기)                            | Task 3·4(권장), P3 확정                                |
| 7   | 하네스 테스트가 통계·`env` 에 기대는 범위, `unpublished-feed` 의미 | Task 6                                                 |
| 8   | 실데이터에서 id 부여 이전 피드가 이동된 문서를 가리키는 영향       | Task 5 S7(합성) — 실데이터 영향은 **미확인 유지**      |
| 9   | Node 실제 시간(0.2~0.3초는 추정)                                   | Task 3·4                                               |

- 이 phase 는 코드를 바꾸지 않으므로 `sas-prp-task` 의 RED/GREEN/REFACTOR 와 감사 단계는 적용 대상이 없다. 문서·저장본 커밋(`docs(P1)`)과 PRD 반영만 남는다.
- plan 작성 중 확인된 사실(Task 7 의 재확인 대상): `ci.yml` 은 `feeds` 를 직접 호출하지 않고 `pnpm run build` 만 부르며(70-71), 결과 파일의 `env`·스키마를 81-86 에서 검증한다. 보호 경로 여부는 미확인이다. `buildPathIndex` 호출은 `gitWalk.ts:152,155` 두 곳이고 `collectEverDeletedDocPaths` 는 `gitWalk.ts:158` 한 곳이다.
- PRD 반영(task 종료 시): Open Questions 의 확인된 항목 체크와 사실 기록, P2~P6 범위 보정, 미확인 목록 갱신. 사용자 결정이 필요한 변경(D24 복귀 등)은 반영 전에 보고한다.
- 프로토타입이 값 판단(0.5초 목표 충족 여부)을 최종 확정하지 않는다. 최종은 P6 의 전·후 측정표다.
