---
title: Git 훅과 CI 구성의 기준 저장소
tags: [decision, git, ci, harness]
decided: 2026-11-14
updated: 2026-12-26
---

# Git 훅과 CI 구성의 기준 저장소

## 결정

Git 훅(`pre-commit`, `commit-msg`, `pre-push`)과 CI의 잡 구성은 sas-devc를 기준으로 삼는다. 훅은 Lefthook으로 실행한다. CI는 정적 검사(`static`)와 테스트(`test`)를 병렬로 실행하고 `verify`에서 두 잡의 성공을 확인하는 구조를 채택한다. [Lefthook 훅 설정](../../../lefthook.yml), [pre-push 검증 스크립트](../../../.lefthook/pre-push/verify.sh), [패키지 매니페스트](../../../package.json)

## 이유와 적용 범위

2026-11-14에는 sas-memo를 CI의 기준으로 삼았다. sas-devc가 2026-12-08(한국 시간)에 CI를 도입한 뒤 2026-12-09에 CI 잡 구성의 기준을 sas-devc로 바꿨다. [sas-devc CI 도입 커밋](https://github.com/dkfqkeorkfl/sas-devc/commit/1a293988abfb2eb6c22e0f7db7f039b57f601d0b)

Git 훅은 로컬에서 도는 공용 검사 구성과 맞춘다. `pre-push`는 현재 작업 트리를 검사하고, CI는 체크아웃한 커밋을 다시 검사한다. 두 검사 잡을 병렬로 실행하면 서로의 완료를 기다릴 필요가 없고, `verify`가 머지 판단에 쓸 결과를 한 곳에 모은다. [README 「git 훅과 CI」](../../../README.md)

문서 ID 검사와 피드 생성에 필요한 전체 Git 이력 체크아웃, 워크플로 액션의 전체 커밋 SHA 고정, PR의 이전 실행만 취소하는 정책은 sas-wiki 워크플로에서 관리한다. `verify`는 두 잡이 모두 성공한 뒤 같은 커밋의 prod 산출물을 빌드·검증·저장하도록 구성한다. [sas-wiki CI 워크플로](../../../.github/workflows/ci.yml)

## 훅 실행 도구를 Lefthook으로 전환

훅은 기준 저장소를 따라 Husky와 lint-staged로 실행해 왔다. sas-devc가 2026-12-14에 훅 실행 도구를 Lefthook 하나로 바꿨고, 이 저장소도 서브모듈을 갱신하면서 Lefthook으로 전환했다. 상류의 설정을 따른다는 [sas-devc 갱신 범위 결정](sas-devc-harness-baseline.md)을 적용한 것이다. [상류 전환 커밋](https://github.com/dkfqkeorkfl/sas-devc/commit/e5ab4d51f4ce752d4afbb6319c6d2ae0cd44e06d)

- `pre-commit`은 문서 ID 검사 뒤 스테이징 파일의 린트 자동 수정, 포맷, 린트 재검사, Secretlint를 차례로 실행한다. secretlint 억제 표지 검사는 포매터의 수정이 인덱스에 반영된 뒤 `commit-msg` 단계에서 실행한다.
- Lefthook은 lint-staged와 달리 실패 뒤 자동 복구를 하지 않는다. 커밋이 거부된 뒤에도 포매터가 고친 내용이 작업 트리와 인덱스에 남을 수 있다. 상류에서 사용자가 이 차이를 수용했다. [상류 Git 훅 결정](https://github.com/dkfqkeorkfl/sas-devc/blob/3d368bbbe18cc635122ef9b08b9f7d1b52d69280/docs/memory/workflow/git-hooks-decisions.md)
- CI 워크플로의 Husky용 `HUSKY: 0` 설정은 전환하면서 제거했다.
