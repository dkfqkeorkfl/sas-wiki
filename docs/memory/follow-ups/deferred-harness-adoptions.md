---
title: 보류한 공용 하네스 선택 기능
tags: [follow-up, sas-devc, harness]
status: waiting
trigger: 항목별 조건
decided: 2026-11-20
---

# 보류한 공용 하네스 선택 기능

| 기능                             | 현재 상태와 보류 이유                                                                                                                                                                                | 다시 볼 조건                                                                                                                                     |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `wiki/` 링크 검사(citations)     | `citations.guard.source-scan.test.ts` 는 `docs/memory` 를 검사한다. `wiki/` 는 `교차-투자·중복-관계` 같은 게시용 슬러그를 앵커로 쓰지만 공용 검사는 `교차 투자·중복 관계` 같은 제목 원문과 대조한다. | `wiki/` 검사 진단에서 실제 끊긴 링크와 제목 비교 규칙 차이를 확인한 뒤                                                                           |
| 공용 source-scan 검사            | `harness/test-utils/repositoryPolicy.ts` 의 작업 트리 파일 도우미(무시되지 않는 미추적 파일 포함)에는 `@sourceScan` 태그가 있고 공용 검사 연결은 보류 중이다.                                        | 공용 검사를 도입하면서 `scripts/test-utils/trackedScan.ts`·`sourceSyntax.ts` 의 태그 대상 함수와 `*.source-scan.test.ts` 파일명을 함께 대조할 때 |
| Vitest 테스트 프로젝트 소유 검사 | `repositoryChecks.guard.source-scan.test.ts` 는 테스트와 이름이 같은 소스의 위치를 확인한다. 테스트가 Vitest 프로젝트 한 곳에 속하는지는 별도 검사이며 현재 위반 여부는 미확인이다.                  | 테스트 수집 구성을 바꿀 때 `vitest list --filesOnly --json` 결과를 `checkTestProjectOwnership` 에 전달해 확인                                    |
| explicit-rules 프로젝트 확장     | `explicitRules.guard.source-scan.test.ts` 에서 공용 목록으로 집행한다.                                                                                                                               | 공용 목록 밖에서 명시할 규칙이 생길 때                                                                                                           |

## 공용 도구 전환

- **Vitest**의 파일 모듈 캐시에서 동시 삭제로 `ENOTEMPTY`가 발생하는 문제는 5.1.0에서 수정됐다. sas-devc와 함께 Vitest와 `@vitest/coverage-v8`을 올린다. 동일 증상이 간헐적으로 재현되면 전환 우선순위를 높인다.
- **Secretlint** 14 계열은 권장 규칙을 내장한다. sas-devc가 14 계열로 올릴 때 별도 권장 프리셋 패키지와 설정의 참조를 함께 검토한다. 이전 후 스테이징 검사와 전체 검사가 같은 입력을 계속 검출하는지 확인한다.
