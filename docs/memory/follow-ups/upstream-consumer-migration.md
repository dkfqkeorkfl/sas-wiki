---
title: 상류 개발 서버의 호출과 계약 이전
tags: [follow-up, upstream, cli, contract]
status: waiting
trigger: sas-webfront가 TypeScript 진입점과 환경 없는 피드 계약을 쓰는 sas-wiki 리비전으로 서브모듈을 갱신할 때
decided: 2026-11-22
updated: 2026-12-05
---

# 상류 개발 서버의 호출과 계약 이전

## 지금 상태

확인한 sas-webfront 커밋 `01b0661` 의 sas-wiki 포인터는 세 `.mjs` 진입점이 있는 `97f207c` 다. 개발 서버 `scripts/wiki-dev-server/plugin.ts` 는 `feeds.mjs`·`wiki.mjs` 를 호출하고 summary 는 캐시에서 읽는다. 테스트 지원 코드 `scripts/test-utils/tmpVault.ts` 는 `summary.mjs`·`feeds.mjs` 를 호출한다. 기존 호출을 둔 채 `.mjs` 진입점이 제거된 sas-wiki 로 포인터를 올리면 해당 실행 경로가 깨진다.

## 상류가 할 일

- 호출부와 테스트 도우미를 `node scripts/<name>.ts` 로 옮기고, 자식 프로세스 경로를 고정한 테스트의 모의 응답과 단언을 함께 바꾼다. `plugin.ts` 의 `IGNORE_FEEDS_FILE` 설명은 `scripts/contract.json` 의 `paths.ignoreFeeds` 를 가리키게 한다.
- `wikiSetup.contract.source-scan.test.ts` 의 `validate` 단언을 자동 문서 가드와 `test` 소유 확인으로 바꾼다. 교체 기준은 sas-wiki README 「부모 workspace 연결 시 별도 조치」에 있다.
- `schemas.devApi.contract.test.ts` 는 `lib/summary-endpoint.mjs`·`feeds.mjs` 를 직접 import 하고 summary·feeds 스키마 파일명을 고정한다. 테스트 입력을 CLI stdout 에서 얻고, `scripts/contract.json` 의 `endpoints.<name>.stdout` 으로 응답 스키마를 찾도록 연결한다. wiki 응답도 같은 경계에서 대조할 수 있다.
- 확인한 개발 서버와 테스트에서 `body.schema.json`, 옛 내부 스키마(`wiki-doc.schema.json`·`report.schema.json`), 옛 보고서 경로(`logs/summary.report.<env>.{json,txt}`) 참조는 발견되지 않았다. 포인터를 올리기 전에 상류 저장소 전체에서 이 이름을 검색한다. 응답 검증에서 발견한 참조는 `endpoints.<name>.stdout` 으로 옮기고, 내부 문서 검사·보고서 도구의 참조는 실제 쓰임을 확인해 현재 경로에 맞춘다.

### 피드 소비부 전환

- `summary --env prod`의 문서 id로 `feeds`의 `docs[].id`를 대조한다. 일치하는 id가 0개면 카드를 숨기고, 1개 이상이면 카드를 표시하고 일치한 문서만 연결한다. 피드 제목과 본문은 환경과 무관하게 응답과 산출물에 실린다. 문서 대조는 카드 표시와 링크를 정하므로, 공개 문서와 초안 문서를 함께 가리키는 카드의 제목·본문은 그대로 보인다. [README 「피드의 문서 참조 규칙」](../../../README.md)
- 피드 호출에서 환경 옵션을 빼고 응답·캐시 타입과 파서에서 피드의 `env` 처리를 걷어낸다. 기존 환경 옵션을 넘기면 종료 코드는 `2`다. 문서 공개 여부에는 summary의 환경을 사용한다. [README 「feeds」와 「feeds 반환값」](../../../README.md)
- 소비 로직에서 `docs[]`는 1개 이상이라는 점과 summary에 없는 id가 섞일 수 있다는 점을 확인한다. 두 응답의 세대는 `sourceCommit`으로 판별한다. `generatedAt`은 응답마다 별도로 계산되므로 달라도 된다. [README 「feeds 반환값」](../../../README.md)
- 포인터를 올린 뒤 계약 문서에 지정된 환경별 빌드로 피드 캐시를 다시 만든다. `schemaVersion`은 `1`이므로 번호 비교만으로 옛 캐시를 식별할 수 없다. 빌드 명령과 출력 스키마를 검사하는 위치는 계약 문서에서 확인한다. [README 「계약 버전의 의미」](../../../README.md)
- 이미 삭제한 문서의 id를 새 공개 문서에 쓰면 경로와 관계없이 그 id를 가리키는 과거 피드가 새 문서에 연결된다. 그동안 숨겨졌던 카드도 다시 보일 수 있다. 근거는 [[feed-document-resolution]]에 있다.

## sas-wiki 쪽 후속

상류가 `pnpm run <name>` 형태만 쓰게 되면 다음을 한다.

- `scripts/contract.json` 의 `invocation.forms` 상태를 뒤집는다. 지금은 `node scripts/<name>.ts` 가 `current`, `pnpm run <name>` 이 `planned` 다. README 「빠른 시작」의 `contract:invocation` 블록도 함께 고친다.
- `package.json` 스크립트의 고정 인자를 뺄지 정한다. `feeds` 스크립트는 `--count 40`, `wiki` 스크립트는 `--file wiki/KOSPI/삼성전자/삼성전자.md` 를 싣고 있다. 같은 옵션을 다시 주면 마지막 값이 적용되어 동작에는 문제가 없지만, 계약은 두 옵션을 필수로 선언하므로 스크립트가 기본값을 미리 채워 두는 것과 어긋난다.

CLI 옵션을 계약에 빠뜨리지 않도록 [[contract-option-sync-by-convention]] 의 갱신 관례를 따른다.

## 확인 방법

- 상류에서 `git grep -nE '\b(summary|feeds|wiki|ignore|summary-endpoint|validate)\.mjs\b|\b(body|wiki-doc|report)\.schema\.json\b|\bsummary\.report\.' -- . ':!sas-wiki'` 로 포인터 갱신에 영향을 받는 참조를 찾는다. 옮긴 포인터에서 개발 서버의 호출과 계약 테스트를 확인한다.
- prod summary와 id가 모두 일치하는 카드, 일부만 일치하는 카드, 하나도 일치하지 않는 카드를 대조한다. 일부가 일치하면 해당 문서 링크만 보이고, 일치하는 문서가 없으면 카드 제목과 본문도 화면에 나오지 않아야 한다. 새 빌드의 summary와 feeds는 `sourceCommit`이 같은지 확인한다.
