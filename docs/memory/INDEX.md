---
title: docs/memory 색인
tags: [index]
updated: 2026-12-05
---

# docs/memory 색인

이 프로젝트의 사실·컨벤션·참고자료와 아직 끝나지 않은 후속 작업을 기록한다. 같은 내용은 한 파일에만 두고 다른 파일은 위키링크로 가리킨다.

## 폴더 기준

| 폴더          | 담는 것                                                                         |
| ------------- | ------------------------------------------------------------------------------- |
| `follow-ups/` | 조건이 충족되면 검토·적용할 후속 작업. 조건, 지금 상태, 확인 방법을 함께 적는다 |
| `decisions/`  | 코드·README 에 결과만 남고 이유와 기각한 안이 남지 않는 설계 결정               |

새 성격의 항목이 생기면 폴더를 추가하고 이 표에 기준을 적는다.

## 항목

### follow-ups

- 주석에 남은 임시 문서 식별자 정리 [[comment-temp-doc-references]]
- 보류한 공용 하네스 검사·확장·도구 전환을 다시 볼 조건 [[deferred-harness-adoptions]]
- 피드 누락·잘못된 문서 연결·페이지 불일치를 진단할 때 확인할 이력 경계와 Git 요건 [[feed-history-limits]]
- 피드 조회·생성의 이력 크기 비례 비용, 구현 정리 후보, 산출물에 실리는 원문 [[feed-generation-maintenance]]
- 손상된 커밋의 feeds 날짜 출력 확인 [[feeds-invalid-commit-date]]
- 수용한 사본 보고서 회수·작업자 수 검사 위험 [[accepted-harness-risks]]
- 제품 테스트 보강, 자식 프로세스 계측과 커버리지 하한 재검토 [[product-coverage-floor]]
- 커서 배치 배수·자식 Vitest 시간 제한에 묶인 테스트와 정리 후보 [[test-internal-value-coupling]]
- sas-devc 상류 이슈 후보와 다시 볼 조건 [[upstream-issue-candidates]]
- 상류 개발 서버의 CLI·피드 계약 전환과 `pnpm run` 전환 조건 [[upstream-consumer-migration]]
- Windows 호스트에서 검증할 항목과 알려진 위험 [[windows-host-verification]]

### decisions

- CLI 옵션과 공개 계약을 함께 갱신하는 관례 [[contract-option-sync-by-convention]]
- 문서별 피드 이력을 요청할 때 계산하는 이유 [[doc-feed-history-on-request]]
- 피드가 이력에서 문서 id를 읽고 소비자가 공개 여부를 결정하는 이유 [[feed-document-resolution]]
- TypeScript 검사에서 겹치는 린트 규칙의 선택 기준 [[typescript-lint-rule-overlap]]
