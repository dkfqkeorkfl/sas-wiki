---
title: Git 훅과 CI 구성의 기준 저장소
tags: [decision, git, ci, harness]
decided: 2026-11-14
updated: 2026-12-09
---

# Git 훅과 CI 구성의 기준 저장소

## 결정

Git 훅(`pre-commit`, `pre-push`, `lint-staged` 설정)과 CI의 잡 구성은 sas-devc를 기준으로 삼는다. CI는 정적 검사(`static`)와 테스트(`test`)를 병렬로 실행하고 `verify`에서 두 잡의 성공을 확인하는 구조를 채택한다. [pre-commit 훅](../../../.husky/pre-commit), [pre-push 훅](../../../.husky/pre-push), [패키지 매니페스트](../../../package.json)

## 이유와 적용 범위

2026-11-14에는 sas-memo를 CI의 기준으로 삼았다. sas-devc가 2026-12-08(한국 시간)에 CI를 도입한 뒤 2026-12-09에 CI 잡 구성의 기준을 sas-devc로 바꿨다. [sas-devc CI 도입 커밋](https://github.com/dkfqkeorkfl/sas-devc/commit/1a293988abfb2eb6c22e0f7db7f039b57f601d0b)

Git 훅은 로컬에서 도는 공용 검사 구성과 맞춘다. `pre-push`는 현재 작업 트리를 검사하고, CI는 체크아웃한 커밋을 다시 검사한다. 두 검사 잡을 병렬로 실행하면 서로의 완료를 기다릴 필요가 없고, `verify`가 머지 판단에 쓸 결과를 한 곳에 모은다. [README 「git 훅과 CI」](../../../README.md)

문서 ID 검사와 피드 생성에 필요한 전체 Git 이력 체크아웃, 워크플로 액션의 전체 커밋 SHA 고정, PR의 이전 실행만 취소하는 정책은 sas-wiki 워크플로에서 관리한다. `verify`는 두 잡이 모두 성공한 뒤 같은 커밋의 prod 산출물을 빌드·검증·저장하도록 구성한다. [sas-wiki CI 워크플로](../../../.github/workflows/ci.yml)
