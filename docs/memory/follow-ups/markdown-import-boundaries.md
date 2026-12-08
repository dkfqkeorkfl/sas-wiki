---
title: 마크다운 검사기와 제목 ID 모듈의 import 경계
tags: [follow-up, markdown, eslint, harness]
status: waiting
trigger: 문서 검사기와 제목 ID 공개 모듈의 import 경계를 ESLint로 옮길 때
decided: 2026-12-08
---

# 마크다운 검사기와 제목 ID 모듈의 import 경계

## 문서 검사기의 임시 소스 스캔

`temporary(condition)`으로 표시된 소스 스캔 테스트 블록 네 개가 다음 import 경계를 확인한다. 첫 블록은 두 파일에 각각 실행되므로 실행 사례는 다섯 개다. [소스 스캔 테스트](../../../harness/wiki-documents/__tests__/documentMarkdown.source-scan.test.ts)

- `documentMarkdown.ts`·`documentLinks.ts`는 파일·프로세스·네트워크 I/O 계열의 모듈을 가져올 수 없다.
- `documentMarkdown.ts`는 Node 내장 모듈을 가져올 수 없다.
- `documentLinks.ts`는 Node 내장 모듈 중 경로 문자열 계산에 쓰는 `path` 계열만 가져올 수 있다.
- `scripts/**` 제품 소스는 `mdast-util-*`, `micromark*`, `unist-util-*`, `remark*`를 가져올 수 없다. 테스트와 테스트 지원 코드는 이 제한에서 제외한다.

모듈 지정자와 경로에 관한 제한은 ESLint에서 바로 집행한다. 패키지 지정자에는 `no-restricted-imports`, 파일 간 경계에는 기존 import zone을 검토한다. 기존 테스트가 다루는 정적 import, 재내보내기, 타입 전용 import와 타입 위치의 `import()`, 동적 `import()`, `require()`를 실제 설정으로 대조한다. 해석할 수 없는 지정자와 `node:` 접두사·하위 경로도 확인한다. 린트 규칙이 해당 범위를 집행하는 것을 확인한 뒤 네 블록을 삭제한다. [ESLint 설정](../../../eslint.config.ts)

## 제목 ID 공개 모듈

기존 `import-x/no-restricted-paths` zone은 `scripts/*.ts`와 `scripts/lib/*.ts`에서 `headingIds.ts`로 향하는 직접 import를 금지한다. `headingIds.ts` 자체가 `github-slugger`만 가져오도록 하는 제한은 현재 소스 스캔이 확인하므로 ESLint 이전 대상으로 둔다. 제품 조회 경로의 전이 의존 검사와 실제 로드 관측은 별도 검증이다. [ESLint 설정](../../../eslint.config.ts), [제목 ID 소스 스캔](../../../scripts/lib/__tests__/headingIds.source-scan.test.ts), [조회 CLI 로드 관측](../../../scripts/__tests__/servingCostProfile.invariant.test.ts)

`headingIds.ts`의 `process`·`require`·`globalThis` 전역 참조는 ESLint의 `no-restricted-globals`로 금지한다. 설정 가드는 실제 린트 설정이 전역 참조를 거부하고 같은 이름의 지역 인자를 허용하는지 확인한다. [ESLint 설정](../../../eslint.config.ts), [제목 ID 린트 설정 가드](../../../scripts/lib/__tests__/headingIdsZone.guard.source-scan.test.ts)
