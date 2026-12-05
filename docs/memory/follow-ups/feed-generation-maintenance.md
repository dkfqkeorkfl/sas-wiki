---
title: summary의 피드 수집과 억제 목록 경로 처리 정리
tags: [follow-up, feeds, summary, refactoring]
status: waiting
trigger: summary 생성 비용을 줄이거나 feeds의 억제 목록 옵션을 손볼 때
decided: 2026-12-05
---

# summary의 피드 수집과 억제 목록 경로 처리 정리

- summary 응답과 산출물 생성에서 `parseVault`가 피드 이력을 전량 읽는다. 공개 summary가 사용하는 값은 문서, 태그, 트리, 세대 정보와 갱신 시각이다. summary 생성 비용을 줄일 때 이 경로에서 피드 수집을 분리할 수 있는지 확인한다. 문서 집행은 전체 피드를 검사하고 `dropped-feed`를 보고하므로 그 경로의 결과와 진단을 함께 대조한다. [summary 응답](../../../scripts/lib/summaryEndpoint.ts), [summary 생성](../../../scripts/lib/generator.ts), [공통 파싱](../../../scripts/lib/parseVault.ts), [문서 집행](../../../harness/wiki-documents/documentIntegrity.ts)
- 라이브 조회와 `--out`에서 억제 목록을 읽는 파일 경로를 각각 푼다. 파일 읽기와 스키마 검증은 `loadIgnoreFeedsAt`을 공유한다. 억제 옵션을 손볼 때 경로 해석도 이 모듈에서 공유할 수 있는지 확인한다. 상대 경로는 vault 기준이고 절대 경로는 그대로 사용하며, 옵션을 생략하면 억제를 적용하지 않는 동작을 양쪽에서 대조한다. [라이브 조회](../../../scripts/feeds.ts), [산출물 생성](../../../scripts/lib/generator.ts), [억제 목록 처리](../../../scripts/lib/ignore.ts)
