---
title: 의존성 버전 정확 고정과 강제 검사 범위
tags: [decision, dependencies, pnpm]
decided: 2026-11-18
---

# 의존성 버전 정확 고정과 강제 검사 범위

## 결정

레지스트리 의존성은 정확한 버전 하나로 고정한다. `pnpm add`가 범위 대신 정확한 버전을 기록하도록 `saveExact: true`를 유지한다. 직접 편집한 버전 범위를 거부하는 린트 규칙과 집행 테스트는 두지 않는다. [패키지 매니페스트](../../../package.json), [pnpm 설정](../../../pnpm-workspace.yaml), [ESLint 설정](../../../eslint.config.ts)

## 이유와 기각한 안

범위 표기를 허용하면 매니페스트에 적은 버전보다 넓은 선택을 허용한다. 정확 고정은 매니페스트 자체에 선택한 버전을 드러내고, `saveExact`는 일반적인 추가 절차에서 이 표기를 기본으로 적용한다. 이 관례를 지키기 위해 별도 린트 규칙과 테스트로 수동 편집까지 막는 안은 채택하지 않았다. 핫픽스를 범위 안에서 받을 수 있도록 `~` 표기로 바꾸는 안은 보류했다. Dependabot이 이 관례를 따르는지는 [dependabot-adoption](../follow-ups/dependabot-adoption.md)에서 추적한다.
