# Plan: P2 하네스 완화 (불변식 1 폐기 + `dropped-feed` 보고)

## Summary

새 id 해석(P3)은 draft·삭제된 문서의 id 도 피드에 싣는다. 그러면 하네스의 불변식 1(피드 id ⊂ summary id)이 정상 상황에서도 실패한다. P2 는 하네스를 **추가·허용 확대 방향으로만** 바꿔 둔다 — 불변식 1 을 폐기하고(사용자 결정 A), 산출물에 실리지 못한 피드를 문서 집행 테스트 콘솔에 `dropped=N` 요약과 `[wiki] dropped-feed:` 상세 줄로 보고한다. 하네스(`harness/**`)는 보호 경로라 Claude 는 변경안만 스크래치에 준비하고 **사용자가 적용·검증**한다. 제품 코드(`scripts/`)는 바꾸지 않는다.

## User Story

As a 이 저장소의 피드 작성자·유지보수자, I want 새 id 해석이 들어와도 문서 집행 테스트가 통과하고 산출물에서 빠진 피드를 콘솔에서 알 수 있기를, so that 판정 책임을 summary 로 옮기는 P3·P4 가 하네스에 막히지 않고 조용히 사라지는 피드도 보이지 않는다.

## Problem → Solution

- 현재: 불변식 1(`documentInvariants.ts:87-101`)이 summary 에 없는 피드 id 를 실패시킨다. 새 방식은 삭제된 문서의 id 를 싣고 summary 에는 삭제 문서가 없으므로 dev 에서도 깨진다(P1 확인). 피드가 산출물에서 빠져도 집행 출력에는 개수가 없다.
- 변경 후: 불변식 1 이 없다(번호 재사용 금지). 가드 테스트가 `dropped=N` 과 빠진 피드 목록을 출력한다. **변경 전 코드로도 통과한다**(완료 조건).

## Metadata

- **Complexity**: Medium (하네스 소스 2·테스트 3 수정, 신규 소스 1·신규 테스트 1. 줄 수는 적다)
- **Source PRD**: `docs/prds/feed-doc-id-resolution/prd.md`
- **PRD Phase**: 2. 하네스 완화(추가·허용 확대)
- **Estimated Files**: 하네스 7개(수정 5, 신규 2) + 문서 3개(`prd.md`·`decisions.md`·`contract.md`, 이 plan 의 커밋 또는 P2 반영 단계)

---

## UX Design

N/A — 내부 변경(문서 집행 테스트의 출력만 바뀐다). 콘솔 출력 변화:

```text
[wiki] docs=6 feeds=4 prune=0 prunedFeeds=0 unresolved=0 dropped=2 warnings=0   ← 요약 줄에 dropped 추가
[wiki] dropped-feed: 8abda5740fe0 feed: 폐기예정 메모 관련 소식                    ← 빠진 피드마다 한 줄 (console.warn)
```

### Interaction Changes

| Touchpoint      | Before                             | After                 | Notes                                        |
| --------------- | ---------------------------------- | --------------------- | -------------------------------------------- |
| 불변식 1        | 피드 id 가 summary 에 없으면 throw | 검사 없음             | id 정합은 소비자가 summary 와 대조(D03)      |
| 집행 출력       | 빠진 피드 정보 없음                | `dropped=N` + 상세 줄 | 실패하지 않는다. 결과물·소비자에는 영향 없음 |
| 리포트 JSON/TXT | 통계 필드                          | 변경 없음             | 필드 추가·제거는 P4(D25)                     |

---

## Mandatory Reading

모두 Read 로만 읽는다. 에이전트의 Grep·Glob·Bash 로는 하네스를 조회하지 못한다(훅).

| Priority | File                                                                | Lines                  | Why                                                                               |
| -------- | ------------------------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------- |
| P0       | `harness/wiki-documents/documentInvariants.ts`                      | 1-12, 73-101, 176-178  | 불변식 1 본문·호출·폐기 표기 관례(1-3줄)                                          |
| P0       | `harness/wiki-documents/documentIntegrity.ts`                       | 50-58, 90-181, 189-192 | `InspectionStats`·`inspectVault`·`allFeedIds`(144-148)·`stats.warnings.push`(170) |
| P0       | `harness/enforce/__tests__/wikiDocuments.guard.test.ts`             | 59-112                 | 요약 줄·`console.warn` 출력 패턴                                                  |
| P0       | `harness/wiki-documents/__tests__/documentInvariants.test.ts`       | 1-27, 49-87            | 불변식 1 테스트·import 목록                                                       |
| P0       | `harness/wiki-documents/__tests__/documentEnforcement.test.ts`      | 15-71, 118-125         | 가드 probe stub(`stats` 모양)과 경고 출력 테스트                                  |
| P1       | `scripts/lib/gitWalk.ts`                                            | 25-35                  | `FeedWalkStats`(`prunedFeeds` 등 — P2 는 건드리지 않는다)                         |
| P1       | `harness/wiki-documents/documentReport.ts`                          | 1-68                   | 리포트 입력(변경 없음 확인용)                                                     |
| P1       | `scripts/test-utils/payloadBuilders.ts`                             | 343, 435-470           | `GHOST_ID`·정상 세계 fixture(`aWorld`)                                            |
| P2       | `README.md`                                                         | 804-828                | 불변식 표(README 는 P5 에서 정합)                                                 |
| P2       | `scripts/__tests__/readmePayloadShape.contract.source-scan.test.ts` | 567-610                | README 내부 번호 상호참조만 검사함(코드↔README 대조 아님)                         |

## External Documentation

해당 없음 — 새 외부 의존·버전 판단이 없다.

---

## Patterns to Mirror

### 폐기 표기 관례

```ts
// SOURCE: harness/wiki-documents/documentInvariants.ts:1-3
// 불변식 6종 (README · 불변식 6종) — 위반 시 문서 집행 실패.
// 2번은 본문 맵과 summary 문서 경로를 대조하던 번호, 6번은 피드의 앵커 참조 정합을 검사하던 번호다.
// 두 번호 모두 폐기했고 번호는 재사용하지 않는다.
```

1번도 같은 형식으로 파일 머리 주석에 추가하고 번호는 재사용하지 않는다.

### 경고 누적과 출력

```ts
// SOURCE: harness/wiki-documents/documentIntegrity.ts:169-171
for (const stale of reportIgnoreHygiene(ignore, allFeedIds)) {
  stats.warnings.push({ reason: 'stale ignore-feeds 억제(대응 feed 없음)', sha: stale.id })
}
```

```ts
// SOURCE: harness/enforce/__tests__/wikiDocuments.guard.test.ts:89-107
console.log(
  `[wiki] docs=${String(summary.docs.length)} feeds=${String(feeds.items.length)}` +
    ` prune=${String(stats.prunedDocRefs)} prunedFeeds=${String(stats.prunedFeeds)}` +
    ` unresolved=${String(stats.unresolvedPaths.length)}` +
    ` warnings=${String(stats.warnings.length + stats.unpublishedFeedCommits.length + stats.deadlinks.length)}`,
)
...
for (const entry of stats.unpublishedFeedCommits) {
  console.warn(`[wiki] unpublished-feed: ${entry.sha} ${entry.subject}`)
}
```

### 진행 통계의 옵션 → 필수 승격

```ts
// SOURCE: harness/wiki-documents/documentIntegrity.ts:50-58, 189-192
interface InspectionProgressStats extends FeedWalkStats {
  deadlinks?: Deadlink[] | undefined
  excluded?: readonly HeadDocExclusion[] | undefined
}
export interface InspectionStats extends InspectionProgressStats {
  deadlinks: Deadlink[]
  excluded: readonly HeadDocExclusion[]
}
function assertInspectionStats(stats: InspectionProgressStats): asserts stats is InspectionStats {
  assertExcludedStats(stats)
  if (stats.deadlinks === undefined) throw new Error('데드링크 검사 결과가 없습니다.')
}
```

`droppedFeeds` 도 같은 방식(진행 중 optional → 끝에서 필수)으로 더한다.

### 가드 probe stub 과 경고 테스트

```ts
// SOURCE: harness/wiki-documents/__tests__/documentEnforcement.test.ts:53-57, 118-125
return {
  feeds: { items: [] }, report: { error }, summary: { docs: [] },
  stats: { prunedDocRefs: 0, prunedFeeds: 0, unresolvedPaths: [], warnings: [],
    unpublishedFeedCommits: [], deadlinks: ${warning ? "[{ … }]" : '[]'} }
}
...
it('링크 경고는 출력하면서 성공을 유지한다', () => {
  const result = probe({ warning: true })
  expect(result.status, result.output).toBe(0)
  expect(result.output).toContain('warnings=1')
})
```

### 불변식 테스트 구조

```ts
// SOURCE: harness/wiki-documents/__tests__/documentInvariants.test.ts:49-73
const { feeds, summary } = worldWith((world) => {
  readFirst(readFirst(world.feeds.items).docs).id = GHOST_ID
})
```

---

## Files to Change

변경 대상은 모두 보호 경로(`harness/**`)다. Claude 는 쓰지 못하고 변경안(전체 파일 본문)을 스크래치에 준비한다(`blocked-edit-fallback`). 스크래치 경로에 `harness` 가 들어가면 안 된다(훅이 막는다).

| File                                                           | Action | Justification                                                                                |
| -------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------- |
| `harness/wiki-documents/documentInvariants.ts`                 | UPDATE | `checkFeedDocRefs`·호출 삭제, 머리 주석에 1번 폐기 기록, "6종" → "5종"                       |
| `harness/wiki-documents/documentIntegrity.ts`                  | UPDATE | `droppedFeeds` 계산·`InspectionStats` 필드·`feedCommits` 한 번만 필터                        |
| `harness/wiki-documents/droppedFeeds.ts`                       | CREATE | 순수 함수 `findDroppedFeeds` 와 타입 `DroppedFeed`                                           |
| `harness/enforce/__tests__/wikiDocuments.guard.test.ts`        | UPDATE | 요약 줄에 `dropped=` 추가, 상세 `console.warn` 출력                                          |
| `harness/wiki-documents/__tests__/documentInvariants.test.ts`  | UPDATE | 불변식 1 테스트 2개를 "summary 에 없는 id 도 통과" 가드 1개로 교체, 안 쓰게 되는 import 정리 |
| `harness/wiki-documents/__tests__/documentEnforcement.test.ts` | UPDATE | probe stub 의 `stats` 에 `droppedFeeds`, 출력 검증 테스트 추가                               |
| `harness/wiki-documents/__tests__/droppedFeeds.test.ts`        | CREATE | `findDroppedFeeds` 단위 테스트                                                               |

문서(이 phase 의 커밋·P2 반영): `prd.md`(표·Open Questions·Phase 2 Scope·구현 단계 표 설명), `decisions.md`(D17 불변식 1 결정, D12 보고 방식, §3 열린 위험·§4 미검증 목록의 해당 행), `contract.md`(R16 문구, §8 하네스 표, §9 도식·P2/P4 행). 문서 갱신 방향은 D25(P2 는 추가·허용 확대만, 제거는 P4)로 맞춘다 — contract §8·§9 가 아직 `DELETED_ID_REUSE` 제거·통계 필드 폐기를 P2 몫으로 적고 있어 PRD·D25 와 어긋난다(스티클러 검수 G1).

## NOT Building

- `DELETED_ID_REUSE` 게이트, `collectDeletedDocEvents`·`readIdAtDeletion` 소비, 리포트 필드(`prunedFeeds`·`unresolvedPaths`·`invalidExcludedRefs`)·`REASON_CODES`·리포트 스키마의 제거 — P4(D25).
- `dropped` 를 리포트 JSON/TXT 나 스키마에 싣는 일 — 리포트 스키마는 P4·P5 에서 정리한다.
- 대체 id 정합 검사(예: "알려진 id 면 허용") — 사용자가 A(폐기)로 정했다. id 를 잘못 읽는 버그는 P3 시나리오 테스트가 잡는다.
- `feeds` CLI stdout·결과물 변경 — 계약상 stdout 은 JSON 한 줄이다.
- README 의 불변식 표·"불변식 6종" 제목 수정 — P5(아래 Notes 의 일시적 불일치 참고).
- `scripts/` 제품 코드 수정, `checkFeedResolution` 제거(새 방식에서 `unresolvedPaths` 가 비는 것은 P3·P4 몫).
- README 「문서 검사」의 출력 예시·`[wiki] …` 어휘 목록에 `dropped=N`·`dropped-feed` 를 더하는 일 — P5(PRD P5 Scope 의 "검사 출력"). P2 에서 콘솔 출력만 먼저 추가되므로 README 가 잠시 뒤처진다(Notes 참고).

**`checkFeedResolution` 확인 결과 (PRD Phase 2 Scope "plan 때 확인한다")**: P2 에서는 **영향 없음, 그대로 둔다.** 이 검사는 `unresolvedPaths` 가 1건이라도 있으면 중단하는데, P2 는 제품 코드를 바꾸지 않으므로 값이 변하지 않는다(변경 전 코드에서 통과하던 그대로 통과). 새 방식(P3)에서 이 목록이 비는 것은 허용 쪽 변화라 실패 방향이 아니다. 제거·정리는 P4(D25). 단 Task 1 검색에서 이 이름을 쓰는 다른 하네스 파일이 나오면 이 판정을 보정한다.

---

## Step-by-Step Tasks

**순서 원칙**: 제품 코드는 바뀌지 않으므로 Claude 쪽 일은 변경안 작성이고, 하네스 적용·검증은 사용자 일이다. 에이전트는 하네스를 수정하는 어떤 수단(Bash 리다이렉션·서브에이전트·Codex·MCP)도 쓰지 않는다. 테스트를 먼저 쓴다(RED 의 대용): T3 의 테스트 변경안을 T4 의 소스 변경안보다 먼저 만든다.

### Task 1: 사용자 확인 — 하네스 전체 검색과 변경 전 기준 통과 상태 (사용자, 읽기)

- **ACTION**: Grep·Glob 이 있는 환경에서 하네스를 검색하고 변경 전 상태의 테스트를 한 번 돌려 결과를 알려 준다.
- **IMPLEMENT**: (a) 파일 목록: `harness/wiki-documents/**`, `harness/enforce/**`, `harness/test-utils/**`. (b) 검색어(하네스 3개 폴더): `불변식 1`, `checkFeedDocRefs`, `GHOST_ID`, `inspectVault(`, `InspectionStats`, `droppedFeeds`, `dropped-feed`, `[wiki] warning`, `DELETED_ID_REUSE`, `collectEverDeletedDocPaths`, `collectDeletedDocEvents`, `readIdAtDeletion`, `prunedFeeds`, `unresolvedPaths`, `unpublished-feed`, `checkFeedResolution`, `reasonCode`·`REASON_CODES`, `ignore-feeds`, `feeds --env`·`cache/feeds.<env>.json`·`--env`(특히 `harness/enforce/*.json` 의 text-requirements·case-ids·rule-decisions). 아래는 P1 `scope.md` §6 항목 2 의 나머지 검색어다 — `prunedDocRefs`, `invalidExcludedRefs`, `unpublishedFeedCommits`, `applyIgnoreFeeds`, `loadIgnoreFeeds`, `reportIgnoreHygiene`, `buildFeeds`, `feeds.schema`, `wiki-validation-report`, `headIds`, `headDocs`, `parseVault`, `collectFeedItems`, `walkFeeds`. (c) README 출력 어휘 대조: `README.md` 의 `[wiki] deadlink:`·`[wiki] unpublished-feed:` 같은 출력 어휘(README 「문서 검사」)를 코드·테스트와 대조하는 곳이 있는지(`[wiki] ` 문자열과 `문서 검사` 를 README 에서 읽는 테스트) — 있으면 P2 에서 깨질 수 있으므로 plan 을 보정한다. (d) 변경 전 통과: 사본(느린 마운트 회피)에서 `pnpm run test:harness`(집행+자체 회귀) 결과의 통과·실패와 실패 케이스 이름.
- **MIRROR**: P1 `scope.md` §6 의 검색 목록.
- **GOTCHA**: `inspectVault` 를 `wikiDocuments.guard.test.ts` 밖에서 부르는 곳이 있으면(`stats` 를 직접 구성하는 stub 포함) T3·T5 의 수정 범위가 넓어진다. 불변식 1 을 이름으로 인용하는 정책 파일(`rule-decisions.json` 등)이 있으면 T4 변경안에 포함한다.
- **VALIDATE**: 검색 결과와 `test:harness` 변경 전 결과가 plan 의 가정(불변식 1 은 `documentInvariants.ts` 와 그 테스트에만 있고 `inspectVault` 소비자는 가드 테스트와 probe stub 뿐이다)과 맞는지 Claude 가 대조해 이 plan 의 Files to Change 를 보정한다.

### Task 2: 변경안 작업 폴더 준비 (Claude)

- **ACTION**: 스크래치패드에 `p2-proposal/` 를 만들고 `blocked-edit-fallback` 스킬의 절차를 따른다(경로에 `harness` 문자열 금지, 파일마다 대상 경로를 적은 안내 `APPLY.md` 포함).
- **IMPLEMENT**: 변경안은 파일 전체 본문으로 둔다(사용자가 덮어쓰기 쉽다). 각 파일 위에 한 줄 주석을 달지 않고 `APPLY.md` 표에 `제안 파일 → 적용 경로`를 적는다.
- **VALIDATE**: 폴더에 `harness` 가 안 들어가는지, 적용 표의 7개 파일과 폴더의 파일이 일치하는지.

### Task 3: 테스트 변경안 작성 (Claude, RED 의 대용)

- **ACTION**: 소스 변경안보다 먼저 테스트 변경안을 만든다.
- **IMPLEMENT**:
  1. `droppedFeeds.test.ts`(신규): `findDroppedFeeds(feedCommits, emittedIds)` — (a) 전부 실렸으면 빈 목록, (b) 일부가 실리지 않았으면 그 커밋의 `{sha(12자리), subject}` 를 입력 순서대로 반환, (c) 입력이 비어 있으면 빈 목록, (d) 같은 12자리 id 를 중복해 넣어도 한 건씩 정확히 센다.
  2. `documentInvariants.test.ts`: `불변식 1` describe 의 두 테스트를 지우고 `[허용 확대 가드] summary 에 없는 doc id(삭제·draft 문서)를 가리키는 피드도 통과한다` 한 개를 둔다(`readFirst(readFirst(world.feeds.items).docs).id = GHOST_ID` 후 `not.toThrow`). 이로써 쓰이지 않게 되는 `aFeedItem`·`aFeeds`·`assertFeedsFixture` import 를 제거하고, `GHOST_ID`·`DOC_D`·`readFirst`·`assertString`·`assertStringArray` 등 다른 테스트에서 쓰는 것은 남긴다. 파일 머리 주석의 불변식 목록(있으면)에서 1번을 폐기로 적는다.
  3. `documentEnforcement.test.ts`: probe 인자에 `dropped = false` 를 더하고 stub 의 `stats` 에 `droppedFeeds: [${dropped ? "{ sha: 'abc123abc123', subject: 'feed: fixture drop' }" : ''}]` 를 넣는다. 새 테스트 — 빠진 피드는 출력하면서 성공을 유지한다: `status 0`, 출력에 `dropped=1` 과 `dropped-feed: abc123abc123 feed: fixture drop`. 기존 테스트의 기대 문자열은 바뀌지 않는다.
- **MIRROR**: Patterns to Mirror 의 "가드 probe stub 과 경고 테스트", "불변식 테스트 구조".
- **IMPORTS**: 신규 테스트는 `vitest`(`describe`·`expect`·`it`)와 `../droppedFeeds.ts` — 기존 `.ts` 확장자 import 스타일(`../documentInvariants.ts`)을 따른다.
- **GOTCHA**: 테스트 파일명은 `testFilenameRules`·테스트 수집 계약을 따른다(`droppedFeeds.test.ts`, 기존 `documentState.test.ts` 와 같은 모양). 새 테스트가 잠금 테스트로 읽히지 않게 "허용되어야 한다"는 계약(D02)을 이름에 적는다(`.claude/skills/sas-tdd-implement/references/lock-tests.md`).
- **VALIDATE**: 변경 전 소스에서는 (1) `droppedFeeds.test.ts` 는 모듈이 없어 실패, (2) 허용 확대 가드는 불변식 1 때문에 실패, (3) 새 가드 출력 테스트는 가드가 `dropped` 를 출력하지 않아 실패 — 이 세 RED 가 맞는지 T6 에서 확인한다.

### Task 4: 소스 변경안 작성 (Claude)

- **ACTION**: 소스 3개의 변경안을 만든다.
- **IMPLEMENT**:
  1. `droppedFeeds.ts`(신규): `export interface DroppedFeed { sha: string; subject: string }`, `export function findDroppedFeeds(feedCommits: readonly Pick<GitCommitRecord, 'hash' | 'subject'>[], emittedIds: ReadonlySet<string>): DroppedFeed[]` — `hash.slice(0, 12)` 가 `emittedIds` 에 없으면 `{ sha, subject }`. 파일 머리 주석에 "산출물에서 빠진 피드를 보고용으로 센다. 판정은 하지 않는다(D02·D21)"를 적는다.
  2. `documentInvariants.ts`: `checkFeedDocRefs` 와 `checkInvariants` 안의 호출, `docById` 가 이제 `checkTreePaths` 에서만 쓰이는지 확인해 유지, 머리 주석 "불변식 6종" → "5종", 폐기 설명에 1번 추가(1번 = 피드 문서 id 의 summary 포함 검사, 판정이 summary 로 옮겨가 폐기 — 피드 id 는 소비자가 summary 와 대조한다). 번호는 재사용하지 않는다.
  3. `documentIntegrity.ts`: `import { findDroppedFeeds } from './droppedFeeds.ts'` 와 타입, `InspectionProgressStats` 에 `droppedFeeds?: readonly DroppedFeed[] | undefined`, `InspectionStats` 에 필수 필드, `assertInspectionStats` 에 부재 검사. `parseVault` 직후에 `const feedCommits = commits.filter((commit) => parseCommitForFeed(commit) !== null)` 를 구하고 `allFeedIds` 를 거기서 만든다(중복 필터 방지). `stats.droppedFeeds = findDroppedFeeds(feedCommits, new Set(wire.items.map((item) => item.id)))` — **억제(`applyIgnoreFeeds`) 이전의 `wire.items` 를 쓴다**(억제한 피드는 빠진 것이 아니다).
  4. `wikiDocuments.guard.test.ts`: 요약 줄에 `` ` dropped=${String(stats.droppedFeeds.length)}` `` 를 `unresolved` 뒤에 추가하고, `unpublishedFeedCommits` 출력 다음에 `for (const entry of stats.droppedFeeds) console.warn(`[wiki] dropped-feed: ${entry.sha} ${entry.subject}`)`. `warnings=` 합계에는 더하지 않는다(별도 `dropped=`).
- **MIRROR**: "경고 누적과 출력", "진행 통계의 옵션 → 필수 승격", "폐기 표기 관례".
- **GOTCHA**: (a) `dropped` 는 **판정이 아니라 보고**다 — 새 방식에서는 문서 0건 피드, 변경 전 코드의 prod 에서는 draft 로 걸러진 피드가 포함된다. 문구를 "문서 0건"으로 쓰면 변경 전 코드에서 틀린 설명이 된다(중립 어휘 `dropped-feed`). (b) 실제 HEAD 이력에서는 새 방식 뒤 예제 피드 2건(`8abda5740fe0`, `0192a9222428`)이 매 실행 상세 줄로 나온다 — 알려진 영구 출력이며 사용자가 감수하기로 했다. (c) `InspectionStats` 를 구성하는 다른 곳이 있으면(T1 검색) 같이 고친다.
- **VALIDATE**: 타입이 맞는지(`pnpm run typecheck`), `findDroppedFeeds` 가 `wire.items` 의 `id` 와 같은 12자리 접두 규칙을 쓰는지(`documentIntegrity.ts:144-148` 의 기존 `slice(0, 12)`).

### Task 5: 변경안 적용 (사용자)

- **ACTION**: `APPLY.md` 의 표대로 7개 파일을 적용한다(이 plan 의 소스 3개 + 테스트 3개 + 신규 테스트 1개).
- **VALIDATE**: `git status` 로 하네스 7개 파일만 바뀌었는지.

### Task 6: 검증 (사용자 실행, Claude 가 결과 대조)

- **ACTION**: 적용 상태에서 아래 Validation Commands 를 사본에서 실행해 출력을 전달한다.
- **VALIDATE**: (a) 자체 회귀(`test:harness:self`)와 집행(`test:harness:enforce`)이 통과, (b) 가드 출력에 `dropped=` 요약과(해당 시) 상세 줄, (c) 변경 전 코드(현재 HEAD 의 제품 코드)로도 통과한다 — **P2 완료 조건**, (d) T3 의 세 RED 가 소스 변경안 적용 전에 실제로 실패했는지는 사용자가 원하면 소스 3개를 적용하기 전에 한 번 돌려 확인한다(선택).

### Task 7: 문서 반영 (Claude)

- **ACTION**: 결과를 PRD·결정 기록·계약에 반영하고 P2 를 마친다(`sas-prp-task` 의 PRD 반영 단계).
- **IMPLEMENT**: D17 에 "불변식 1 은 A(폐기)로 결정, 대체 검사 없음" 기록, D12 에 "보고는 콘솔 요약 `dropped=N` + 상세 줄, 결과물·리포트 JSON 에는 싣지 않는다" 기록, 계약 R16 문구에 요약 줄 형태 반영, PRD Open Questions 의 불변식 1·하네스 전체 검색·`harness-enforce` 기준 통과 항목을 갱신. 아울러 D25 에 맞춰 `contract.md` §8 하네스 표(행 분리: 불변식 1 폐기·`dropped-feed` 추가는 P2, `DELETED_ID_REUSE`·통계 필드·`checkFeedResolution` 정리는 P4)와 §9 도식·P2/P4 행은 plan 커밋 시점에 선반영했으므로 실제 결과와 어긋나지 않는지만 확인하고, `decisions.md` §3 열린 위험 표("불변식 1 완화 방식 미정"·"하네스 변경 범위")와 §4 미검증 목록의 해당 행을 결정·검색 결과로 갱신한다. Task 1 검색에서 새 사실이 나오면 같은 문서에 함께 반영한다.

---

## Testing Strategy

### 하네스 테스트 (Task 3)

| Test                            | Input                       | Expected                                               | Edge? |
| ------------------------------- | --------------------------- | ------------------------------------------------------ | ----- |
| `findDroppedFeeds` 전부 실림    | 피드 커밋 3, emitted 3      | `[]`                                                   |       |
| 일부 빠짐                       | 커밋 3, emitted 2           | 빠진 1건의 `{sha, subject}`                            |       |
| 입력 순서 유지                  | 커밋 4, emitted 2           | 커밋 순서대로                                          | ✔     |
| 빈 입력                         | 커밋 0                      | `[]`                                                   | ✔     |
| 불변식: summary 에 없는 id 허용 | 피드 `docs[].id = GHOST_ID` | `not.toThrow`                                          | ✔     |
| 가드: 빠진 피드 출력            | stub `droppedFeeds` 1건     | status 0, `dropped=1`, `dropped-feed: <sha> <subject>` |       |
| 가드: 기존 경고 테스트          | stub `droppedFeeds: []`     | 기존 기대 그대로                                       | 회귀  |

### Edge Cases Checklist

- [x] 빈 입력(피드 없음) — 단위 테스트
- [ ] 억제된 피드는 `dropped` 에 안 센다 — 단위로는 `emittedIds` 에 억제 전 목록을 넣는 호출 규약(T4 GOTCHA)으로 보장하고, 실제 억제 시나리오는 가드가 실제 vault 로 확인한다(현재 `ignore-feeds.json` 은 비어 있어 실효 검증 불가 — 미검증으로 보고)
- [x] 12자리 id 의 접두 규칙 — 단위 테스트 (d)

### 이 phase 가 하지 않는 검증

변경 전 코드 대비 `dropped` 값의 정확성을 합성 이력으로 검증하는 통합 테스트는 만들지 않는다(보고용이고 판정이 아니며, 새 해석이 들어오는 P3 이후 실제 vault 출력으로 확인한다).

---

## Validation Commands

사용자 실행(사본, 느린 마운트 회피). 하네스 변경 뒤에는 자체 회귀를 수동 실행하는 것이 README 의 규칙이다.

### 정적 분석

```bash
pnpm run typecheck
pnpm run lint:strict
pnpm run knip
pnpm run dup:report
```

EXPECT: 오류 0. `knip` 은 `findDroppedFeeds`·`DroppedFeed` 가 쓰이므로 미사용 export 가 없어야 한다. 불변식 1 삭제로 안 쓰는 import 가 남지 않아야 한다.

### 하네스 자체 회귀 + 집행

```bash
pnpm run test:harness
```

EXPECT: 통과. 가드 출력에 `[wiki] docs=… dropped=N …` 요약 줄.

### 일반 테스트 (회귀)

```bash
pnpm run test
```

EXPECT: 통과 — 제품 코드는 바뀌지 않았으므로 변경 전과 같아야 한다(P1 기준 `scripts/` 38파일 317건).

### Manual Validation

- [ ] 변경 전 코드(현재 제품 코드)에서 위 명령이 통과한다
- [ ] 가드 출력에 `dropped=` 와 상세 줄이 나온다(변경 전 코드의 prod 에서는 draft 로 걸러진 피드가 나올 수 있다 — 정상)

## Acceptance Criteria

- [ ] 불변식 1 이 하네스에 없고, summary 에 없는 피드 id 가 `checkInvariants` 를 통과한다
- [ ] 가드 출력에 `dropped=N` 요약과 빠진 피드 상세 줄이 나오고, 이 출력이 테스트를 실패시키지 않는다
- [ ] 하네스 변경안이 적용된 상태에서 **변경 전 코드로도** 문서 집행 테스트(dev·prod)와 자체 회귀가 통과한다
- [ ] 불변식 번호가 재사용되지 않았고 머리 주석에 폐기가 기록됐다
- [ ] `DELETED_ID_REUSE`·통계 필드·리포트 스키마·`scripts/` 는 바뀌지 않았다

## Completion Checklist

- [ ] 변경안은 파일 전체 본문이며 적용 경로 표(`APPLY.md`)가 있다
- [ ] 하네스 파일을 Claude 가 직접 쓰지 않았다
- [ ] 보고 어휘가 기존 `[wiki] …` 형식과 맞는다
- [ ] 새 테스트가 잠금 테스트가 아니다(허용 계약을 이름에 적었다)
- [ ] 사용자가 확인할 미검증 항목이 보고에 남았다

## Risks

| Risk                                                                    | Likelihood | Impact | Mitigation                                                                        |
| ----------------------------------------------------------------------- | ---------- | ------ | --------------------------------------------------------------------------------- |
| 하네스 전체 검색 전이라 `inspectVault`·불변식 1 의 다른 소비자를 놓친다 | M          | M      | Task 1 로 검색 결과를 먼저 받고 Files to Change 를 보정한다                       |
| 예제 피드 2건이 매 실행 `dropped-feed` 줄로 영구히 찍힌다               | H          | L      | 사용자가 감수하기로 함. 요약 줄 `dropped=N` 으로 읽히게 했고 실패로 만들지 않는다 |
| 변경안을 Claude 가 실행해 검증할 수 없다(보호 경로)                     | H          | M      | 사용자 실행 결과를 받아 대조한다. 적용 전 RED 확인은 선택으로 안내                |
| `dropped` 문구가 새 방식과 변경 전 코드 양쪽에서 맞아야 한다            | M          | L      | 판정이 아닌 중립 어휘로 쓰고 P4 에서 새 방식 기준 문구로 다듬는다                 |

## Notes

- **README 일시 불일치**: 코드에서 불변식 1 을 폐기하지만 `README.md:804-824` 의 표·"불변식 6종" 제목은 P5 에서 고친다. README 계약 테스트는 README 안 번호 상호참조만 보고 코드와 대조하지 않아(`readmePayloadShape.contract.source-scan.test.ts:567-610`) P2 에서 깨지지 않는다. P5 가 제목·링크 5건(`readme.invariant.source-scan.test.ts`)을 함께 바꿔야 한다. 같은 이유로 README 「문서 검사」의 출력 예시·어휘 목록에 `dropped=N`·`[wiki] dropped-feed:` 를 더하는 일도 P5 다. README 출력 어휘를 코드와 대조하는 테스트가 없다는 전제는 Task 1(c) 에서 사용자가 확인한다.
- **결정 기록**: 불변식 1 은 사용자가 "A. 검사를 없앤다"로 정했다(대체 검사 없음, 근거: 계약이 최종 목표이고 summary 대조가 소비자 몫). `dropped-feed` 는 사용자가 "경고 콘솔로 남겨받는다 — count/success/drop 같은 CLI 요약 형태"로 정했다. 형태는 가드 테스트 콘솔 요약 줄 + 상세 줄이며 결과물·`feeds` CLI stdout·리포트 JSON 에는 싣지 않는다.
- SAS Research: 생략 — 신규 외부 의존·버전 호환성 판단이 없고 기존 하네스 패턴(불변식 폐기 표기, `[wiki] …` 출력 어휘, `stats` 옵션→필수 승격)만 쓴다.

### Open Questions → Task 대응

| #   | 질문 (PRD Open Questions)                                | 처리                                                                                                         |
| --- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 1   | sas-webfront 가 summary 와 대조해 draft 카드를 숨기는가  | 이 저장소 밖 — 해당 없음                                                                                     |
| 2   | HEAD 문서 목록의 다른 사용처                             | 제품 코드는 P1 에서 확인 완료. 하네스는 읽은 범위 한정이라 Task 1(b) 의 `headIds`·`headDocs` 검색으로 마무리 |
| 3   | `ci.yml` 보호 여부·`env` 검사                            | P5 — 해당 없음                                                                                               |
| 4   | `DELETED_ID_REUSE` 게이트·회귀 테스트 범위               | P4 로 미룸. 전용 케이스 검색은 Task 1                                                                        |
| 5   | id 정정·병합·반복 삭제                                   | P1 확인 완료                                                                                                 |
| 6   | 구현 방식                                                | P3                                                                                                           |
| 7   | 하네스 테스트의 통계·`env` 의존, `unpublished-feed` 의미 | Task 1 검색으로 확정                                                                                         |
| 8   | 실데이터 id 부여 이전+이동 영향                          | 미확인 유지                                                                                                  |
| 9   | Node 실제 시간                                           | P6                                                                                                           |
| 10  | 불변식 1 완화 방식                                       | 결정됨(A 폐기) — Task 3·4·7                                                                                  |
| 11  | `generatedAt` 정의                                       | P3·P4 plan 전 — 해당 없음                                                                                    |
| 12  | P4 분할                                                  | P4 plan — 해당 없음                                                                                          |
| 13  | `--no-relative`·오류 분류                                | P3 plan — 해당 없음                                                                                          |
| -   | `harness-enforce` 변경 전 통과 상태                      | Task 1(d)                                                                                                    |
