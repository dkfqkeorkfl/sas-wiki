---
title: Git 훅과 CI 구성의 기준 저장소
tags: [decision, git, ci, harness]
decided: 2026-11-14
---

# Git 훅과 CI 구성의 기준 저장소

## 결정

Git 훅(`pre-commit`, `pre-push`, `lint-staged` 설정)은 sas-devc를, CI 워크플로는 sas-memo를 모범답안으로 삼는다. [pre-commit 훅](../../../.husky/pre-commit), [pre-push 훅](../../../.husky/pre-push), [패키지 매니페스트](../../../package.json), [CI 워크플로](../../../.github/workflows/ci.yml)

## 이유와 기각한 안

Git 훅은 로컬에서 도는 공용 검사 구성과 맞춘다. `pre-push`는 현재 작업 트리를 검사하고, CI는 체크아웃한 커밋을 다시 검사한다. 두 환경에 한 저장소의 구성을 일괄 적용하는 안은 채택하지 않았다. 실제 실행 단계는 이 저장소의 훅과 워크플로에서 확인한다. [README 「git 훅과 CI」](../../../README.md)
