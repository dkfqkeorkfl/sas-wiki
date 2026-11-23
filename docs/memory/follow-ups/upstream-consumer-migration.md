---
title: 상류 개발 서버의 호출과 계약 이전
tags: [follow-up, upstream, cli, contract]
status: waiting
trigger: sas-webfront 가 `.mjs` 진입점이 제거된 리비전으로 sas-wiki 서브모듈을 갱신할 때
decided: 2026-11-22
---

# 상류 개발 서버의 호출과 계약 이전

## 지금 상태

확인한 sas-webfront 커밋 `01b0661` 의 sas-wiki 포인터는 세 `.mjs` 진입점이 있는 `97f207c` 다. 개발 서버 `scripts/wiki-dev-server/plugin.ts` 는 `feeds.mjs`·`wiki.mjs` 를 호출하고 summary 는 캐시에서 읽는다. 테스트 지원 코드 `scripts/test-utils/tmpVault.ts` 는 `summary.mjs`·`feeds.mjs` 를 호출한다. 기존 호출을 둔 채 `.mjs` 진입점이 제거된 sas-wiki 로 포인터를 올리면 해당 실행 경로가 깨진다.

## 상류가 할 일

- 호출부와 테스트 도우미를 `node scripts/<name>.ts` 로 옮기고, 자식 프로세스 경로를 고정한 테스트의 모의 응답과 단언을 함께 바꾼다. `plugin.ts` 의 `IGNORE_FEEDS_FILE` 설명은 `scripts/contract.json` 의 `paths.ignoreFeeds` 를 가리키게 한다.
- `wikiSetup.contract.source-scan.test.ts` 의 `validate` 단언을 자동 문서 가드와 `test` 소유 확인으로 바꾼다. 교체 기준은 sas-wiki README 「부모 workspace 연결 시 별도 조치」에 있다.
- `schemas.devApi.contract.test.ts` 는 `lib/summary-endpoint.mjs`·`feeds.mjs` 를 직접 import 하고 summary·feeds 스키마 파일명을 고정한다. 테스트 입력을 CLI stdout 에서 얻고, `scripts/contract.json` 의 `endpoints.<name>.stdout` 으로 응답 스키마를 찾도록 연결한다. wiki 응답도 같은 경계에서 대조할 수 있다.
- 확인한 개발 서버와 테스트에서 `body.schema.json`, 옛 내부 스키마(`wiki-doc.schema.json`·`report.schema.json`), 옛 보고서 경로(`logs/summary.report.<env>.{json,txt}`) 참조는 발견되지 않았다. 포인터를 올리기 전에 상류 저장소 전체에서 이 이름을 검색한다. 응답 검증에서 발견한 참조는 `endpoints.<name>.stdout` 으로 옮기고, 내부 문서 검사·보고서 도구의 참조는 실제 쓰임을 확인해 현재 경로에 맞춘다.

## sas-wiki 쪽 후속

상류가 `pnpm run <name>` 형태만 쓰게 되면 다음을 한다.

- `scripts/contract.json` 의 `invocation.forms` 상태를 뒤집는다. 지금은 `node scripts/<name>.ts` 가 `current`, `pnpm run <name>` 이 `planned` 다. README 「빠른 시작」의 `contract:invocation` 블록도 함께 고친다.
- `package.json` 스크립트의 고정 인자를 뺄지 정한다. `feeds` 스크립트는 `--count 40`, `wiki` 스크립트는 `--file wiki/KOSPI/삼성전자/삼성전자.md` 를 싣고 있다. 같은 옵션을 다시 주면 마지막 값이 적용되어 동작에는 문제가 없지만, 계약은 두 옵션을 필수로 선언하므로 스크립트가 기본값을 미리 채워 두는 것과 어긋난다.

CLI 옵션을 계약에 빠뜨리지 않도록 [[contract-option-sync-by-convention]] 의 갱신 관례를 따른다.

## 확인 방법

- 상류에서 `git grep -nE '\b(summary|feeds|wiki|ignore|summary-endpoint|validate)\.mjs\b|\b(body|wiki-doc|report)\.schema\.json\b|\bsummary\.report\.' -- . ':!sas-wiki'` 로 포인터 갱신에 영향을 받는 참조를 찾는다. 옮긴 포인터에서 개발 서버의 호출과 계약 테스트를 확인한다.
