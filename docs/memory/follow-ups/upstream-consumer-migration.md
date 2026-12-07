---
title: 상류 개발 서버의 호출과 계약 이전
tags: [follow-up, upstream, cli, contract, markdown]
status: waiting
trigger: sas-webfront가 TypeScript 진입점과 환경 없는 피드 계약, 표준 마크다운 링크를 쓰는 sas-wiki 리비전으로 서브모듈을 갱신할 때
decided: 2026-11-22
updated: 2026-12-08
---

# 상류 개발 서버의 호출과 계약 이전

## 지금 상태

sas-webfront `main`의 `e249a61`에서 sas-wiki 포인터는 `.mjs` 진입점을 쓰는 `97f207c`다. 개발 서버는 `feeds.mjs`·`wiki.mjs`를 호출하고 summary는 캐시에서 읽는다. 테스트 지원 코드는 `summary.mjs`·`feeds.mjs`를 호출한다. 이 경로들은 sas-wiki 포인터를 올릴 때 함께 갱신해야 한다. [상류의 sas-wiki 포인터](https://github.com/dkfqkeorkfl/sas-webfront/tree/e249a61af862830a4d33ffa0c65a4a04a222f9d2/sas-wiki), [개발 서버](https://github.com/dkfqkeorkfl/sas-webfront/blob/e249a61af862830a4d33ffa0c65a4a04a222f9d2/scripts/wiki-dev-server/plugin.ts), [테스트 도우미](https://github.com/dkfqkeorkfl/sas-webfront/blob/e249a61af862830a4d33ffa0c65a4a04a222f9d2/scripts/test-utils/tmpVault.ts)

## 상류가 할 일

- 호출부와 테스트 도우미를 `node scripts/<name>.ts` 로 옮기고, 자식 프로세스 경로를 고정한 테스트의 모의 응답과 단언을 함께 바꾼다. `plugin.ts` 의 `IGNORE_FEEDS_FILE` 설명은 `scripts/contract.json` 의 `paths.ignoreFeeds` 를 가리키게 한다.
- 상류 README에 남은 `pnpm -C sas-wiki run validate`를 sas-wiki의 `test`와 자동 문서 집행 안내로 바꾼다. sas-wiki README에 적힌 `scripts/wiki-dev-server/__tests__/wikiSetup.contract.source-scan.test.ts` 경로는 확인한 상류 커밋에 없다. 같은 명령을 전제로 한 단언이 다른 위치에 남았는지 포인터를 올릴 때 찾는다. [상류 README](https://github.com/dkfqkeorkfl/sas-webfront/blob/e249a61af862830a4d33ffa0c65a4a04a222f9d2/README.md), [sas-wiki의 테스트 명령](../../../package.json)
- 상류의 `schemas.integration.test.ts`는 `lib/summary-endpoint.mjs`·`feeds.mjs`를 직접 import 하고 summary·feeds 스키마 파일명을 고정한다. 테스트 입력을 CLI stdout에서 얻고, `scripts/contract.json`의 `endpoints.<name>.stdout`으로 응답 스키마를 찾도록 연결한다. wiki 응답도 같은 경계에서 대조할 수 있다. [상류의 스키마 통합 테스트](https://github.com/dkfqkeorkfl/sas-webfront/blob/e249a61af862830a4d33ffa0c65a4a04a222f9d2/scripts/wiki-dev-server/__tests__/schemas.integration.test.ts), [공개 호출 계약](../../../scripts/contract.json)
- 상류 저장소에서 `body.schema.json`, 옛 내부 스키마(`wiki-doc.schema.json`·`report.schema.json`), 옛 보고서 경로(`logs/summary.report.<env>.{json,txt}`) 참조가 있는지 검색한다. 응답 검증에 쓰인 참조는 `endpoints.<name>.stdout`으로 옮기고, 내부 문서 검사·보고서 도구의 참조는 실제 쓰임에 맞춘다.

### 피드 소비부 전환

- `summary --env prod`의 문서 id로 `feeds`의 `docs[].id`를 대조한다. 일치하는 id가 0개면 카드를 숨기고, 1개 이상이면 카드를 표시하고 일치한 문서만 연결한다. 피드 제목과 본문은 환경과 무관하게 응답과 산출물에 실린다. 문서 대조는 카드 표시와 링크를 정하므로, 공개 문서와 초안 문서를 함께 가리키는 카드의 제목·본문은 그대로 보인다. [README 「피드의 문서 참조 규칙」](../../../README.md)
- 피드 호출에서 환경 옵션을 빼고 응답·캐시 타입과 파서에서 피드의 `env` 처리를 걷어낸다. 확인한 상류 코드에서는 `feedArgs`가 환경 옵션을 넘기고 `feedPageSchema`가 `env`를 요구한다. 현 sas-wiki에 기존 환경 옵션을 넘기면 종료 코드는 `2`다. 문서 공개 여부에는 summary의 환경을 사용한다. [상류 피드 스키마](https://github.com/dkfqkeorkfl/sas-webfront/blob/e249a61af862830a4d33ffa0c65a4a04a222f9d2/src/api/schemas/news.ts), [README의 feeds 계약](../../../README.md)
- 소비 로직에서 `docs[]`는 1개 이상이라는 점과 summary에 없는 id가 섞일 수 있다는 점을 확인한다. 두 응답의 세대는 `sourceCommit`으로 판별한다. `generatedAt`은 응답마다 별도로 계산되므로 달라도 된다. [README 「feeds 반환값」](../../../README.md)
- 포인터를 올린 뒤 계약 문서에 지정된 환경별 빌드로 피드 캐시를 다시 만든다. `schemaVersion`은 `1`이므로 번호 비교만으로 옛 캐시를 식별할 수 없다. 빌드 명령과 출력 스키마를 검사하는 위치는 계약 문서에서 확인한다. [README 「계약 버전의 의미」](../../../README.md)
- 삭제한 문서의 id를 새 공개 문서에 재사용한 경우의 카드 재노출도 함께 확인한다. 피드가 문서 id로 이어지는 규칙은 [[feed-document-resolution]]에 있다.

### 위키 렌더러 전환

작성 규칙은 [README 「문서 간 링크와 제목」](../../../README.md)에 있고, 소비자 배포 조건은 [README 「본문 링크와 제목 id」](../../../README.md)에서 확인한다. 설계 이유는 [[wiki-markdown-link-contract]]에 있다.

- 실제 `wiki` 응답의 `md`로 README의 링크 유형별 라우트와 제목 점프를 대조한다. 퍼센트 인코딩한 경로와 fragment도 포함한다. 배포 전에 옛 제목 ID가 들어간 외부 딥링크를 찾아 호환 처리가 필요한지 확인한다. [wiki 응답](../../../scripts/wiki.ts), [링크 판정](../../../harness/wiki-documents/documentLinks.ts)
- 제목 fixture에 같은 제목이 있는 두 문서를 연달아 렌더하는 경우를 넣어 본문과 목차의 ID가 일치하고 문서 간에 생성 상태가 이어지지 않는지 확인한다. 검사 전에 중복 제목을 렌더할 수 있는 미리보기에서는 첫 접미사 `-2`로 만든 링크가 공개 모듈의 `-1`로 바뀌는 영향을 확인한다. [제목 파싱 예제](../../../harness/wiki-documents/__tests__/documentMarkdown.test.ts), [공개 모듈](../../../scripts/lib/headingIds.ts), [기존 소비자 복사본](https://github.com/dkfqkeorkfl/sas-webfront/blob/e249a61af862830a4d33ffa0c65a4a04a222f9d2/src/pages/news/wiki/markdown/slug.ts)
- 엄격한 계약 판독기가 새 `modules` 키를 받는지 확인한다. 새 캐시에서 README에 적힌 `updated`, `excerpt`, summary `generatedAt` 변화가 목록 정렬과 미리보기에 미치는 영향도 확인한다. [공개 호출 계약](../../../scripts/contract.json), [문서 메타데이터 파생](../../../scripts/lib/derive.ts), [summary 시각 계산](../../../scripts/lib/parseVault.ts)
- README에 적힌 미확인 항목에 더해 내부 쿼리를 쓰는 기능이 있는지 확인한다. 참조 링크는 문서 집행을 통과한 fixture를 실제 소비자에서 렌더해 목적지로 이동하는지 확인한다. [본문과 참조 링크 파싱](../../../harness/wiki-documents/documentMarkdown.ts), [링크 판정](../../../harness/wiki-documents/documentLinks.ts)
- 새 피드 본문에 링크를 쓰기 전에 카드에서 해당 문법이 렌더되는지 확인한다. 롤백을 준비할 때도 이미 발행한 문법을 읽을 수 있는지 확인한다. [피드 본문 파싱](../../../scripts/lib/feed.ts)

Windows 호스트에서 확인할 때는 [[windows-host-verification]]의 실행 환경 점검도 따른다.

## sas-wiki 쪽 후속

상류가 `pnpm run <name>` 형태만 쓰게 되면 다음을 한다.

- `scripts/contract.json` 의 `invocation.forms` 상태를 뒤집는다. 지금은 `node scripts/<name>.ts` 가 `current`, `pnpm run <name>` 이 `planned` 다. README 「빠른 시작」의 `contract:invocation` 블록도 함께 고친다.
- `package.json` 스크립트의 고정 인자를 뺄지 정한다. `feeds` 스크립트는 `--count 40`, `wiki` 스크립트는 `--file wiki/KOSPI/삼성전자/삼성전자.md` 를 싣고 있다. 같은 옵션을 다시 주면 마지막 값이 적용되어 동작에는 문제가 없지만, 계약은 두 옵션을 필수로 선언하므로 스크립트가 기본값을 미리 채워 두는 것과 어긋난다.

CLI 옵션을 계약에 빠뜨리지 않도록 [[contract-option-sync-by-convention]] 의 갱신 관례를 따른다.

## 확인 방법

- 상류에서 `git grep -nE '\b(summary|feeds|wiki|ignore|summary-endpoint|validate)\.mjs\b|\b(body|wiki-doc|report)\.schema\.json\b|\bsummary\.report\.' -- . ':!sas-wiki'` 로 포인터 갱신에 영향을 받는 참조를 찾는다. 옮긴 포인터에서 개발 서버의 호출과 계약 테스트를 확인한다.
- prod summary와 id가 모두 일치하는 카드, 일부만 일치하는 카드, 하나도 일치하지 않는 카드를 대조한다. 일부가 일치하면 해당 문서 링크만 보이고, 일치하는 문서가 없으면 카드 제목과 본문도 화면에 나오지 않아야 한다. 새 빌드의 summary와 feeds는 `sourceCommit`이 같은지 확인한다.
