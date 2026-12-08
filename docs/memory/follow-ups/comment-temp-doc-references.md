---
title: 임시 문서 식별자가 남은 주석 정리
tags: [follow-up, comments, refactoring]
status: open
trigger: 없음(다음 리팩토링 때)
decided: 2026-11-20
updated: 2026-12-06
---

# 임시 문서 식별자가 남은 주석 정리

## 할 일

주석과 테스트 이름에 작업이 끝나면 보관하는 문서의 결정·절·작업 번호가 남아 있다. 주석을 읽는 자리에서 코드가 필요한 이유를 알 수 있도록 배경을 문장으로 풀어 쓴 뒤, 그 문서를 찾는 데 쓰던 표기를 뺀다.

남은 표기는 대부분 특정 작업 단계에 묶인 서술이다. 고치려면 보관 문서에서 당시 배경을 복원해 지금 코드에 맞는지 확인한 뒤 직접 적어야 한다. 확인 없이 표기만 지우거나 짐작으로 바꿔 쓰면 잘못된 설명이 생긴다.

프로젝트 주석 검사는 지정된 임시 문서 이름·약어와 일부 절·규범 표기를 막는다. 일반 결정 번호나 작업 번호, 다른 절 표기는 포괄해서 검사하지 않으므로 코드와 테스트의 문맥을 직접 확인한다. [주석 금지 패턴](../../../harness/enforce/comment-restrictions.project.json)

## 남은 위치

예를 들어 피드 이력·응답 조립과 문서 불변식의 설명에 결정 식별자가 남아 있다. summary 오류 테스트와 종료된 이름을 확인하는 테스트에도 임시 문서 절을 가리키는 표기가 남아 있다. [이력 수집](../../../scripts/lib/gitWalk.ts), [응답 조립](../../../scripts/lib/payloads.ts), [문서 불변식](../../../harness/wiki-documents/documentInvariants.ts), [summary 오류 테스트](../../../scripts/__tests__/summary.errors.test.ts), [이름 점검 테스트](../../../scripts/__tests__/legacySweep.source-scan.test.ts)

작업을 시작할 때 `scripts/`와 하네스의 소유 코드 전체에서 결정 식별자·절·작업 번호 표기를 다시 검색한다. 주석 외에 테스트 이름과 실패 메시지도 확인한다. 사례 ID와 JSON Schema·RFC의 유효한 절 인용은 유지한다.

## 주의

- [문서별 피드 계약 테스트](../../../scripts/__tests__/feedsDocAxis.contract.test.ts)는 테스트 제목 첫머리의 사례 ID와 산문에서 예전 결정을 가리키는 표기를 구별한다. 여러 파일에서 같은 사례 ID를 쓰는 예외는 원장에서 확인한다. [사례 ID 집행](../../../harness/enforce/__tests__/repositoryChecks.guard.source-scan.test.ts), [사례 ID 원장](../../../harness/enforce/case-ids.json)
