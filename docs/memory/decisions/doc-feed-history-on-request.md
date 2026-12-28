---
title: 문서별 피드 이력은 요청할 때 계산한다
tags: [decision, feeds, build]
decided: 2026-11-22
---

# 문서별 피드 이력은 요청할 때 계산한다

## 결정

빌드는 `feeds --count 200`으로 최근 뉴스 페이지를 `cache/feeds.<env>.json`에 쓴다. 문서별 피드 이력은 별도 산출물로 만들지 않는다. 소비자는 필요할 때 `node scripts/feeds.ts --doc <docId> --count <페이지 크기>`로 Git 이력을 조회한다. CLI에서 `--count`는 필수다. [빌드 명령](../../../package.json), [README의 feeds 옵션](../../../README.md)

## 이유

문서마다 별도 이력을 만들어 저장하는 비용을 피한다. 빌드는 페이지를 만들기 전에 피드 이력을 전량 해석하지만, 산출물에는 최근 페이지 한 건만 쓴다. 입력 이력이 늘면 해석 비용은 늘 수 있다. 비용과 확인 방법은 [feed-generation-maintenance](../follow-ups/feed-generation-maintenance.md)에 있다. [산출물 생성](../../../scripts/lib/generator.ts)

## 기각한 안

빌드 때 문서마다 피드 이력을 계산해 산출물에 담는 안. 위 이유로 채택하지 않았다.
