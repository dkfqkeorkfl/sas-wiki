---
title: 보류한 공용 하네스 선택 기능
tags: [follow-up, sas-devc, harness]
status: waiting
trigger: 항목별 조건
decided: 2026-11-20
updated: 2026-12-08
---

# 보류한 공용 하네스 선택 기능

| 기능                             | 현재 상태와 보류 이유                                                                                                                                                               | 다시 볼 조건                                                                                                                                     |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `wiki/` 링크 검사(citations)     | `wiki/`는 `교차-투자중복-관계` 같은 제목 ID로 링크를 검사한다. 공용 인용 검사는 `docs/memory` 링크를 제목 원문과 대조한다.                                                          | 공용 검사가 같은 제목 ID와 환경별 문서 가시성 규칙을 지원하고 기존 검사와 진단을 대조할 수 있을 때                                               |
| 공용 source-scan 검사            | `harness/test-utils/repositoryPolicy.ts` 의 작업 트리 파일 도우미(무시되지 않는 미추적 파일 포함)에는 `@sourceScan` 태그가 있고 공용 검사 연결은 보류 중이다.                       | 공용 검사를 도입하면서 `scripts/test-utils/trackedScan.ts`·`sourceSyntax.ts` 의 태그 대상 함수와 `*.source-scan.test.ts` 파일명을 함께 대조할 때 |
| Vitest 테스트 프로젝트 소유 검사 | `repositoryChecks.guard.source-scan.test.ts` 는 테스트와 이름이 같은 소스의 위치를 확인한다. 테스트가 Vitest 프로젝트 한 곳에 속하는지는 별도 검사이며 현재 위반 여부는 미확인이다. | 테스트 수집 구성을 바꿀 때 `vitest list --filesOnly --json` 결과를 `checkTestProjectOwnership` 에 전달해 확인                                    |
| explicit-rules 프로젝트 확장     | `explicitRules.guard.source-scan.test.ts` 에서 공용 목록으로 집행한다.                                                                                                              | 공용 목록 밖에서 명시할 규칙이 생길 때                                                                                                           |

링크 검사 범위는 [위키 문서 집행](../../../harness/wiki-documents/documentIntegrity.ts)과 [공용 인용 검사](../../../harness/enforce/__tests__/citations.guard.source-scan.test.ts)에서 확인한다. 가운뎃점을 제거한 결과는 [제목 ID 예제](../../../scripts/lib/__tests__/headingIds.test.ts)에서 확인할 수 있다.

## 공용 도구 전환

- **Vitest**와 `@vitest/coverage-v8`은 5.0.5를 쓴다. 5.1.0에는 모듈 캐시 동시 정리 수정이 있다. 같은 캐시 오류가 재현되거나 sas-devc가 버전을 올릴 때 두 패키지를 함께 검토한다. [패키지 버전](../../../package.json), [Vitest 5.1.0 변경 내역](https://github.com/vitest-dev/vitest/releases/tag/v5.1.0)
- **Secretlint**는 13.1.0과 별도 권장 프리셋을 쓴다. sas-devc가 권장 규칙을 내장한 14 계열로 올릴 때 프리셋 의존성과 설정을 함께 검토한다. 이전 후 스테이징 검사와 전체 검사가 같은 입력을 계속 검출하는지 확인한다. [패키지 버전](../../../package.json), [Secretlint 14.0.0 변경 내역](https://github.com/secretlint/secretlint/releases/tag/v14.0.0)
