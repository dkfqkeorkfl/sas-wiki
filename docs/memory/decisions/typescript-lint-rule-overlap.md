---
title: TypeScript 검사에서 겹치는 린트 규칙의 선택 기준
tags: [decision, typescript, eslint]
decided: 2026-11-06
---

# TypeScript 검사에서 겹치는 린트 규칙의 선택 기준

## 결정

각 도구와 패키지의 공식 배포판 규칙을 정본으로 삼고 공용 정책은 common-ts와 sas-devc 설정을 기준으로 적용한다. TypeScript 컴파일러와 ESLint가 같은 조건을 검사하면 컴파일러 판정을 기본으로 삼는다. TypeScript 전용 린트 판정은 typescript-eslint를 우선한다.

SonarJS·Unicorn 같은 보조 규칙이 정본과 겹치면 정본의 검사 범위가 더 좁을 때만 켠다. 보조 플러그인끼리 겹치면 실제로 더 넓은 위반을 잡거나 자동 수정할 수 있는 쪽을 남긴다. 두 기준이 같은 SonarJS·Unicorn 규칙은 SonarJS를 우선한다.

[ESLint 설정](../../../eslint.config.ts)에서 `strictTypeChecked`는 typescript-eslint에만 적용한다. 나머지 린트 플러그인은 권장 프리셋을 적용하고 불필요한 규칙을 끈다. 규칙별 사유는 [규칙 판정 일지](../../../harness/enforce/rule-decisions.json)에 둔다. Knip·jscpd와 pre-commit·pre-push 훅도 sas-devc 설정을 참조해 저장소에 맞게 적용한다. [README](../../../README.md)

## 예외와 이유

- 미사용 변수는 ESLint 쪽이 예외 대상을 세밀하게 정할 수 있어 typescript-eslint를 쓴다.
- 타입 전용 import에는 `verbatimModuleSyntax`와 `@typescript-eslint/consistent-type-imports`를 함께 쓴다. 컴파일러가 잘못된 import를 거부하고 ESLint가 수정안을 적용할 수 있다.
