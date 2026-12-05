---
title: 임시 문서 식별자가 남은 주석 정리
tags: [follow-up, comments, refactoring]
status: open
trigger: 없음(다음 리팩토링 때)
decided: 2026-11-20
updated: 2026-12-05
---

# 임시 문서 식별자가 남은 주석 정리

## 할 일

주석과 테스트 이름에 작업이 끝나면 보관하는 문서의 결정·절·작업 번호가 남아 있다. 주석을 읽는 자리에서 코드가 필요한 이유를 알 수 있도록 배경을 문장으로 풀어 쓴 뒤, 그 문서를 찾는 데 쓰던 표기를 뺀다.

남은 표기는 대부분 특정 작업 단계에 묶인 서술이다. 고치려면 보관 문서에서 당시 배경을 복원해 지금 코드에 맞는지 확인한 뒤 직접 적어야 한다. 확인 없이 표기만 지우거나 짐작으로 바꿔 쓰면 잘못된 설명이 생긴다.

프로젝트 주석 금지 패턴이 이미 막는 임시 문서 표기는 넷이다. 문서 이름 `plan.md`·`research.md`·`prd.md`, 단어 `PRD`, `tdd`·`tdd.md` 뒤에 `§`가 오는 절 표기, `규범` 뒤에 대문자 한 글자가 오는 규범 식별자다. 아래 검색이 찾는 일반 결정 번호(`D` 뒤 두 자리), 그 밖의 `§` 절 번호, `Task` 번호 형태를 막는 포괄 규칙은 없다. 그래서 남은 표기가 집행을 통과한다. [주석 금지 패턴](../../../harness/enforce/comment-restrictions.project.json)

## 남은 위치

2026-12-05 `git diff main...HEAD --name-only`의 파일(`docs/prds/` 제외)에서 `\bD[0-9]{2}\b`, `§[0-9]`, `PRD`, `plan\.md`, `Task [0-9]`를 검색해 셌다. 사례 ID, JSON Schema·RFC 절 번호, README 본문은 뺐다. 주석과 테스트 이름에 39줄(19개 파일), 테스트 실패 메시지에 2줄(`artifact.test.ts`, `documentState.exclusion.test.ts`)이 남았다. 아래 표의 줄 수는 두 경우를 합한 41줄이다.

| 위치                                                                                | 줄 수 |
| ----------------------------------------------------------------------------------- | ----: |
| `scripts/lib/gitWalk.ts`                                                            |     2 |
| `scripts/lib/payloads.ts`                                                           |     1 |
| `harness/wiki-documents/documentInvariants.ts`                                      |     1 |
| `scripts/test-utils/cursorVault.ts`                                                 |     3 |
| `harness/wiki-documents/__tests__/documentInvariants.test.ts`                       |     3 |
| `harness/wiki-documents/__tests__/documentIntegrityConventionScope.commits.test.ts` |     1 |
| `harness/wiki-documents/__tests__/documentState.exclusion.test.ts`                  |     2 |
| `scripts/lib/__tests__/artifact.test.ts`                                            |     1 |
| `scripts/lib/__tests__/git.contract.test.ts`                                        |     2 |
| `scripts/__tests__/concurrentWriters.build.test.ts`                                 |     2 |
| `scripts/__tests__/deadValues.guard.test.ts`                                        |     2 |
| `scripts/__tests__/feeds.contract.test.ts`                                          |     1 |
| `scripts/__tests__/feeds.options.test.ts`                                           |     1 |
| `scripts/__tests__/feeds.test.ts`                                                   |     1 |
| `scripts/__tests__/feedsDocAxis.contract.test.ts`                                   |     1 |
| `scripts/__tests__/feedVisibility.visibility.test.ts`                               |     2 |
| `scripts/__tests__/readmePayloadShape.contract.source-scan.test.ts`                 |     4 |
| `scripts/__tests__/servingCostProfile.invariant.test.ts`                            |     4 |
| `scripts/__tests__/summary.suppression.test.ts`                                     |     4 |
| `scripts/__tests__/summaryArtifactSet.build.test.ts`                                |     3 |

브랜치 diff 밖에도 같은 표기가 있다. 이전 표에 있던 `scripts/__tests__/legacySweep.source-scan.test.ts`(3줄)와 `scripts/__tests__/summary.errors.test.ts`(5줄)가 그 예다. `scripts/lib/feedCursor.ts`, `scripts/lib/ignore.ts`, `harness/wiki-documents/droppedFeeds.ts`, `scripts/__tests__/feeds.flow.test.ts`, `scripts/test-utils/driftedVault.ts`, `scripts/__tests__/packageScripts.build.test.ts`에는 같은 검색으로 남은 표기가 없다.

작업을 시작할 때 `scripts/`와 `harness/`에서 같은 정규식으로 다시 검색한다. 표는 위 범위에서 센 결과다.

## 주의

- `feedsDocAxis.contract.test.ts`의 테스트 이름과 주석에서는 사례 ID 원장에 등록된 항목을 유지한다.
