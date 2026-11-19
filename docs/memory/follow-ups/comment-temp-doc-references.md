---
title: 임시 문서 식별자가 남은 주석 정리
tags: [follow-up, comments, refactoring]
status: open
trigger: 없음(다음 리팩토링 때)
decided: 2026-11-20
---

# 임시 문서 식별자가 남은 주석 정리

## 할 일

주석·테스트 이름에 PRD·plan·리서치 같은 임시 문서의 식별자(결정 번호 `D48`·`(D-B)`, 사례 번호 `CX-E`·`GW12`·`B7`, 「설계 §3-3」 같은 절 번호)가 남아 있다. 그 문서들은 작업이 끝나면 보관되므로, 식별자만으로는 주석을 읽는 사람이 배경을 알 수 없다. 식별자가 가리키던 배경을 주석 문장으로 옮기고 식별자를 지운다.

## 알려진 위치

| 위치                                                                                                         | 남은 식별자                                                  |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| `scripts/test-utils/driftedVault.ts`                                                                         | `B7`·`B8`                                                    |
| `scripts/lib/generator.ts`, `scripts/lib/parseVault.ts`                                                      | `(D-B)`                                                      |
| `scripts/__tests__/feeds.contract.test.ts`                                                                   | `CX-E`, describe 제목의 `D48`                                |
| `scripts/__tests__/feeds.flow.test.ts`                                                                       | 「GW12 대체」·「GW16 대체」                                  |
| `scripts/lib/feedCursor.ts`                                                                                  | `D10`·`D12`·`D23`·`D51`, 「설계 §3-3」·「§8-②」·「§11-3」 등 |
| `scripts/schema/feeds.schema.json` 의 `description`                                                          | 「설계 §3-3」·`D7`·`D8`·`D20`·`D22`                          |
| `scripts/__tests__/feedsDocAxis.contract.test.ts`, `packageScripts.build.test.ts`                            | `D` 번호                                                     |
| `scripts/__tests__/legacySweep.source-scan.test.ts`, `deadValues.guard.test.ts`, `summary.errors.test.ts` 등 | `(D-B)`·`D48`                                                |

표는 확인된 예시이고 전수 목록이 아니다. 시작할 때 `git grep -n -E '\(D-B\)|\bD[0-9]+\b|§|\bGW[0-9]+|\bCX-[A-Z]|\bB[0-9]+\b'` 같은 검색으로 다시 모은다.

## 주의

- `feedsDocAxis.contract.test.ts` 의 「D1~D8」은 임시 문서의 결정 번호가 아니라 그 테스트의 사례 ID 다. 사례 ID 는 사례 ID 원장이 관리하므로 지우지 않는다.
- `feeds.schema.json` 의 `description` 은 공개 계약 문구다. 바꾸기 전에 사용자 확인을 받는다.
