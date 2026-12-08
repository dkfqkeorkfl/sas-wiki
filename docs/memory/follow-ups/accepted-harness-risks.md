---
title: 수용한 공용 하네스 잔여 위험
tags: [follow-up, sas-devc, harness]
status: waiting
trigger: 항목별 조건
decided: 2026-12-03
---

# 수용한 공용 하네스 잔여 위험

## 사본 밖에서 회수하는 보고서

테스트와 뮤테이션에서 보고서를 회수하는 스크립트는 `common-ts replica sync --run`이 성공한 뒤 원본 `logs/`로 보고서를 복사한다. 사본 잠금은 사본 실행기 안에서 해제되므로, 같은 목적지를 사용하는 다른 실행이 드물게 회수 단계와 겹쳐 보고서를 덮거나 바꿀 수 있다. 상류 안내도 사본에 남은 보고서를 보존하려면 별도 명령으로 복사하도록 설명한다. 이 저장소에서는 `sync --run … && cp …` 형태로 이어서 실행한다. [패키지 스크립트](../../../package.json), [저장소 실행 안내](../../../README.md), [사본 실행 계약](../../../harness/common-ts/docs/checks/replica.md)

같은 사본을 병렬로 쓰거나 보고서가 불일치하면 사본 실행 종료·잠금 해제·원본 복사·다음 실행 시각을 대조한다.

## 설정 파일의 작업자 수 검사

`textRequirements` 가드는 Vitest의 `maxWorkers`와 Stryker의 `concurrency` 설정을 줄 단위 정규식으로 읽어 공용 정책에 넘긴다. 한 줄 객체 내부의 활성 값을 놓치거나, 여러 줄 블록 주석에서 `*` 없이 값처럼 보이는 줄을 오탐할 수 있다. 상류 판정도 줄 단위이며, 현재 상류는 한 줄 객체와 `*`로 시작하는 주석 줄을 추가로 처리한다. [저장소 집행 가드](../../../harness/enforce/__tests__/textRequirements.guard.source-scan.test.ts), [상류 집행 가드](https://github.com/dkfqkeorkfl/sas-devc/blob/7ff4c1ef5417227796986a150b165c80e8a78908/src/harness/__tests__/textRequirements.guard.source-scan.test.ts#L183-L198)

설정 표기가 바뀌거나 오탐·누락이 나오면 한 줄 객체와 블록 주석 사례를 공용 정책에 넘기는 수집 범위와 대조한다.

## CI 워크플로의 Action 참조와 권한 검사

이 저장소의 CI 계약 테스트는 체크아웃의 이력 깊이 등 일부 조건에 파싱한 YAML을 쓴다. Action의 전체 SHA 지정과 읽기 전용 토큰 권한은 워크플로 원문에 대한 줄 단위 검사로 확인한다. 워크플로 표기가 바뀌거나 전용 분석기를 검토할 때, YAML 구조와 실제로 적용되는 참조·권한을 확인하는 범위를 함께 대조한다. [CI 계약 테스트](../../../harness/wiki-documents/__tests__/ciPipeline.contract.test.ts), [CI 워크플로](../../../.github/workflows/ci.yml)
