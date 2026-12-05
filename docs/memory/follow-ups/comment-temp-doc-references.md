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

주석과 테스트 이름에 작업이 끝나면 보관하는 문서의 결정·절·사례 표기가 남아 있다. 주석을 읽는 자리에서 코드가 필요한 이유를 알 수 있도록 배경을 문장으로 풀어 쓴 뒤, 그 문서를 찾는 데 쓰던 표기를 뺀다.

## 알려진 위치

| 위치                                                                                                                                  | 주석이나 테스트가 설명하는 내용                                   |
| ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `scripts/lib/feedCursor.ts`                                                                                                           | 커서 형식과 해석, 배치 크기, 워크 상한, 끝 판정                   |
| `scripts/lib/gitWalk.ts`, `scripts/lib/ignore.ts`                                                                                     | 피드 워크의 순서와 보조 코드, 억제 목록의 적용 범위               |
| `scripts/lib/payloads.ts`                                                                                                             | `SCHEMA_VERSION`의 계약 버전 주석                                 |
| `harness/wiki-documents/droppedFeeds.ts`                                                                                              | 산출물에서 빠진 피드를 보고하는 `findDroppedFeeds`의 책임         |
| `harness/wiki-documents/documentInvariants.ts`                                                                                        | 커밋 접두어와 관계없이 변경 경로를 확인하는 규칙                  |
| `scripts/__tests__/feeds.contract.test.ts`, `scripts/__tests__/feeds.flow.test.ts`                                                    | 라이브와 산출물의 항목 대조, 빈 페이지 커서와 병합 순회 사례      |
| `scripts/__tests__/feedsDocAxis.contract.test.ts`, `scripts/__tests__/packageScripts.build.test.ts`                                   | 페이지 크기 인자와 summary 다음에 feeds를 만드는 빌드 순서        |
| `scripts/test-utils/driftedVault.ts`, `scripts/__tests__/legacySweep.source-scan.test.ts`, `scripts/__tests__/summary.errors.test.ts` | 테스트 저장소 상태, 정적 검사 예외의 범위, summary 출력 오류 사례 |

작업을 시작할 때 `scripts/`와 `harness/wiki-documents/`에서 결정·사례 표기를 다시 검색한다. 표는 주제를 확인한 위치를 담고 있다.

## 주의

- `feedsDocAxis.contract.test.ts`의 테스트 이름과 주석에서는 사례 ID 원장에 등록된 항목을 유지한다.
