---
title: docs/memory 색인
tags: [index]
updated: 2026-12-28
---

# docs/memory 색인

이 프로젝트의 사실·컨벤션·참고자료와 아직 끝나지 않은 후속 작업을 기록한다. 같은 내용은 한 파일에만 두고 다른 파일은 표준 마크다운 상대 링크로 가리킨다.

## 폴더 기준

| 폴더          | 담는 것                                                                         |
| ------------- | ------------------------------------------------------------------------------- |
| `follow-ups/` | 조건이 충족되면 검토·적용할 후속 작업. 조건, 지금 상태, 확인 방법을 함께 적는다 |
| `decisions/`  | 코드·README 에 결과만 남고 이유와 기각한 안이 남지 않는 설계 결정               |

새 성격의 항목이 생기면 폴더를 추가하고 이 표에 기준을 적는다.

## 항목

### follow-ups

- 주석에 남은 임시 문서 식별자 정리 [comment-temp-doc-references](follow-ups/comment-temp-doc-references.md)
- 보류한 공용 하네스 검사·확장·도구 전환을 다시 볼 조건 [deferred-harness-adoptions](follow-ups/deferred-harness-adoptions.md)
- Dependabot의 상류 기준과 보류한 첫 pnpm 업데이트 PR 검증 [dependabot-adoption](follow-ups/dependabot-adoption.md)
- 피드 누락·문서 연결·페이지 불일치·날짜 오류를 진단할 때 확인할 항목 [feed-history-limits](follow-ups/feed-history-limits.md)
- 피드 조회·생성 비용, 구현 정리 후보, 산출물에 실리는 원문 [feed-generation-maintenance](follow-ups/feed-generation-maintenance.md)
- 사본 보고서 회수와 작업자 수·CI 워크플로 검사 한계 [accepted-harness-risks](follow-ups/accepted-harness-risks.md)
- 제목·링크 검사기와 제목 ID 공개 모듈의 import 제한을 ESLint로 집행 [markdown-import-boundaries](follow-ups/markdown-import-boundaries.md)
- 커서 배치 배수·자식 Vitest 시간 제한에 묶인 테스트와 정리 후보 [test-internal-value-coupling](follow-ups/test-internal-value-coupling.md)
- sas-devc 상류 이슈 후보와 다시 볼 조건 [upstream-issue-candidates](follow-ups/upstream-issue-candidates.md)
- 상류의 CLI·피드 계약 전환 상태와 위키 렌더러 배포 확인 항목 [upstream-consumer-migration](follow-ups/upstream-consumer-migration.md)
- Windows 호스트에서 검증할 항목과 알려진 위험 [windows-host-verification](follow-ups/windows-host-verification.md)

### decisions

- CLI 옵션과 공개 계약을 함께 갱신하는 관례 [contract-option-sync-by-convention](decisions/contract-option-sync-by-convention.md)
- 의존성 버전 정확 고정과 강제 검사 범위 [dependency-version-pinning](decisions/dependency-version-pinning.md)
- 문서별 피드 이력을 요청할 때 계산하는 이유 [doc-feed-history-on-request](decisions/doc-feed-history-on-request.md)
- 피드가 이력에서 문서 id를 읽고 소비자가 공개 여부를 결정하는 이유 [feed-document-resolution](decisions/feed-document-resolution.md)
- Git 훅과 CI 구성의 기준 저장소 [git-gate-role-models](decisions/git-gate-role-models.md)
- sas-devc 갱신에서 따르는 범위와 저장소 가드의 입력 경계 [sas-devc-harness-baseline](decisions/sas-devc-harness-baseline.md)
- TypeScript 검사에서 겹치는 린트 규칙의 선택 기준 [typescript-lint-rule-overlap](decisions/typescript-lint-rule-overlap.md)
- 위키 링크 형식과 제목 ID 규칙, 검사기와 조회 경로를 나눈 이유 [wiki-markdown-link-contract](decisions/wiki-markdown-link-contract.md)
