---
title: 부모가 쓰는 .mjs 진입점 삭제
tags: [follow-up, parent-workspace, cli]
status: waiting
trigger: 부모 개발 서버가 scripts/*.ts 경로로 옮김
decided: 2026-11-20
---

# 부모가 쓰는 .mjs 진입점 삭제

## 할 일

부모 저장소의 개발 서버가 `scripts/summary.ts`·`feeds.ts`·`wiki.ts` 를 직접 부르게 되면 `scripts/summary.mjs`·`feeds.mjs`·`wiki.mjs` 를 지운다. 각 파일은 같은 이름 `.ts` 의 `main` 을 부르기만 하는 껍데기다. 부모 쪽 `/workspace/scripts/wiki-dev-server/__tests__/wikiSetup.contract.source-scan.test.ts` 가 옛 경로를 가리키면 부모 저장소에서 함께 고친다.

## 지금 상태

부모가 옮겼는지 확인하지 않았다. 배경과 조건은 README 「git 훅과 CI」 절의 「부모가 쓰는 `.mjs` 진입점」 문단이 정본이다.

## 확인 방법

- 부모 저장소에서 `.mjs` 경로를 찾는다: `git grep -n "summary.mjs\|feeds.mjs\|wiki.mjs"`
