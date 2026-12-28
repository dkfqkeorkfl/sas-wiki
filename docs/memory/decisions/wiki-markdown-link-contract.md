---
title: 위키 링크 형식과 제목 ID 규칙
tags: [decision, markdown, links, contract]
decided: 2026-12-08
---

# 위키 링크 형식과 제목 ID 규칙

## 내부 링크와 제목 ID

내부 링크에 문서 기준 상대경로와 `.md`를 쓰면 GitHub 미리보기와 일반 마크다운 도구에서도 대상 파일을 열 수 있다. 위키 루트 기준 경로와 `.md` 생략은 이 호환성을 깨뜨려 기각했다. [README 「문서 간 링크와 제목」](../../../README.md), [실제 문서 간 링크](../../../wiki/ChatGpt-Ally/오픈AI-동맹.md), [링크 검사기](../../../harness/wiki-documents/documentLinks.ts)

사용자는 GitHub 미리보기와의 호환성을 위해 제목 ID에 `github-slugger`를 택했다. 기존 자체 규칙 유지안과 기호 보존안은 기각했다. 공개 모듈을 소비자와 검사기가 함께 써서 ID 계산이 따로 바뀌는 문제를 막는다. 계약 테스트는 실제 위키 제목에서 공개 모듈과 패키지의 출력을 대조한다. [공개 모듈](../../../scripts/lib/headingIds.ts), [제목 검사기](../../../harness/wiki-documents/documentMarkdown.ts), [제목 ID 계약 테스트](../../../scripts/lib/__tests__/headingIds.contract.test.ts)

공개 모듈은 평문을 받아 ID를 계산한다. 검사기와 소비자 렌더러가 HTML이 섞인 제목에서도 같은 평문을 뽑아야 검사에서 인정한 `#` 값이 화면의 제목으로 이어진다. [README 「본문 링크와 제목 id」](../../../README.md)

블록 ID(`^`)는 사용 사례가 없었고 마크다운 표준에 없는 표기여서 폐지했다. 위키링크 폐지는 `wiki/` 본문과 `docs/memory`에 모두 적용한다. `docs/memory`도 문서 간 연결에 표준 상대 링크를 쓰고, `@eslint/markdown`의 `markdown/no-missing-label-refs` 규칙이 위키링크를 막으며 공용 인용 검사가 링크 대상을 확인한다. [실제 문서 집행](../../../harness/wiki-documents/documentIntegrity.ts), [메모리 링크 검사](../../../harness/enforce/__tests__/citations.guard.source-scan.test.ts), [ESLint 설정](../../../eslint.config.ts)

## 검사기와 조회 경로의 의존성

mdast 파서는 본문 집행에서만 쓰므로 `devDependencies`에 둔다. `github-slugger`는 소비자가 가져오는 공개 제목 ID 모듈이 실행할 때 필요하므로 `dependencies`에 둔다. 조회 비용은 CLI가 실행 중에 무엇을 로드하는지에 달려 있다. ESLint import 금지 구역이 공개 모듈로 향하는 직접 import를 막고, 로드 관측 테스트가 실제 조회 CLI 실행에서 제목 ID 모듈과 허용 목록 밖 패키지를 로드하는지 확인한다. [패키지 매니페스트](../../../package.json), [ESLint 설정](../../../eslint.config.ts), [실행 로드 관측](../../../scripts/__tests__/servingCostProfile.invariant.test.ts)

검사기 import 제한의 ESLint 이전은 [markdown-import-boundaries](../follow-ups/markdown-import-boundaries.md)에서 추적한다.
