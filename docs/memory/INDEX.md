---
title: docs/memory 색인
tags: [index]
updated: 2026-11-22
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

- [[comment-temp-doc-references]]: 주석에 남은 임시 문서 식별자와 지금 동작과 어긋난 주석 정리
- [[deferred-harness-adoptions]]: 들이지 않은 공용 하네스 선택 기능 넷과 다시 볼 조건
- [[upstream-issue-candidates]]: 올리지 않은 sas-devc 상류 이슈 후보와 다시 볼 조건
- [[upstream-consumer-migration]]: 상류 개발 서버의 `.mjs` → `.ts` 호출 이전과 `pnpm run` 전환 때 sas-wiki 가 할 일

### decisions

- [[contract-option-sync-by-convention]]: CLI 옵션과 공개 계약의 일치는 테스트가 아니라 관례로 지킨다
- [[doc-feed-history-on-request]]: 문서별 피드 이력은 빌드가 아니라 요청할 때 계산한다
