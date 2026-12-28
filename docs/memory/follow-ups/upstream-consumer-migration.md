---
title: 상류의 sas-wiki 계약과 위키 렌더러 전환
tags: [follow-up, upstream, cli, contract, feeds, markdown]
status: waiting
trigger: sas-webfront가 표준 마크다운 링크를 쓰는 sas-wiki 리비전으로 서브모듈을 올리고 위키 렌더러를 전환할 때
decided: 2026-11-22
updated: 2026-12-08
---

# 상류의 sas-wiki 계약과 위키 렌더러 전환

## 지금 상태

2026-12-08 확인한 sas-webfront `main`의 `873cee7`은 PR #147을 병합해 TypeScript CLI와 환경 없는 피드 계약을 사용한다. sas-wiki 포인터는 표준 마크다운 링크 전환의 분기점인 `6504d9c`다. 화면의 `WikiMarkdown`은 여전히 `remarkWikiLink`·`wikiLinkResolver`와 `rehypeSlugSas`를 쓰므로 포인터 갱신과 렌더러 전환이 남아 있다. 아래 항목에서 확인한 범위는 이 커밋의 코드·문서·테스트 소스다. [상류 PR #147](https://github.com/dkfqkeorkfl/sas-webfront/pull/147), [sas-wiki 포인터](https://github.com/dkfqkeorkfl/sas-webfront/tree/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/sas-wiki), [위키 렌더러](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/src/pages/news/wiki/markdown/WikiMarkdown.tsx)

## 상류가 할 일

- 개발 서버는 `feeds.ts`·`wiki.ts`를 실행하고 summary는 캐시에서 읽는다. 테스트 도우미는 `summary.ts`·`feeds.ts`로 발행물을 만들고, 확인한 모의 응답과 경로 단언도 `.ts`를 사용한다. `plugin.ts`의 `IGNORE_FEEDS_FILE` 주석은 여전히 구현 상수를 가리킨다. 공개 계약의 `paths.ignoreFeeds`를 가리키도록 고치는 일이 남았다. [개발 서버](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/scripts/wiki-dev-server/plugin.ts), [테스트 도우미](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/scripts/test-utils/tmpVault.ts), [호출 계약 테스트](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/scripts/wiki-dev-server/__tests__/plugin.contract.test.ts), [공개 호출 계약](../../../scripts/contract.json)
- 상류 README는 `pnpm -C sas-wiki run test`를 안내한다. `harness/enforce/__tests__/wikiSetup.contract.source-scan.test.ts`는 webfront의 검증 별칭 부재와 sas-wiki `test`의 `scripts` 프로젝트 실행을 확인한다. 문서 가드를 모으는 `harness-enforce` 프로젝트는 sas-wiki의 `test`에 연결되어 있다. 다른 파일에 옛 `validate` 호출·단언이 남았는지는 미확인이다. [상류 README](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/README.md), [상류의 설정 가드](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/harness/enforce/__tests__/wikiSetup.contract.source-scan.test.ts), [sas-wiki의 테스트 명령](../../../package.json)
- `873cee7`의 설정 가드는 sas-wiki CLI가 Node 내장 모듈만 쓴다는 전제로 서브모듈 안에서 의존성을 설치하지 않는지 검사한다. 상류는 루트의 개발 의존성에 `ajv` `^8.20.0`을 선언하고, CI의 `test`·`e2e` 잡은 위키를 쓰기 전에 루트에서 `pnpm install --frozen-lockfile`을 실행한다. 이 배치에서 억제 목록을 검증하는 `feeds --ignore`는 상위 `ajv`를 찾을 수 있다. 상류가 `ajv`를 제거하거나 개발 의존성을 빼고 설치하면 이 경로의 모듈 해석을 다시 확인해야 한다. [상류의 설정 가드](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/harness/enforce/__tests__/wikiSetup.contract.source-scan.test.ts), [상류 의존성](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/package.json), [상류 CI](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/.github/workflows/ci.yml), [README 「누가 이걸 소비하나」](../../../README.md)
- 2026-12-08에 상위 `node_modules`에 `ajv`만 둔 배치에서 제목 ID 모듈을 가져오면 `github-slugger`를 찾지 못했다. 상류 `873cee7`은 이 패키지를 선언하지 않으므로 렌더러가 공개 모듈을 쓰기 전에 위키 의존성을 설치한다. [제목 ID 모듈](../../../scripts/lib/headingIds.ts)
- 스키마 통합 테스트는 실제 CLI가 생성한 summary·feeds 발행물과 라이브 feeds·wiki stdout을 개발 서버에 통과시킨다. `schemas.ts`는 `endpoints.<name>.stdout`에서 응답 스키마를 찾고 계약의 최상위 키를 제한하지 않아 새 `modules` 키를 받을 수 있다. 다른 계약 판독기의 호환성은 미확인이다. [상류의 스키마 통합 테스트](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/scripts/wiki-dev-server/__tests__/schemas.integration.test.ts), [상류의 응답 검증기](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/scripts/wiki-dev-server/schemas.ts)
- 상류 저장소 전체의 `.mjs` 진입점, `body.schema.json`, 옛 내부 스키마(`wiki-doc.schema.json`·`report.schema.json`), 옛 보고서 경로(`logs/summary.report.<env>.{json,txt}`) 잔여 참조는 미확인이다. 응답 검증에 남은 참조는 `endpoints.<name>.stdout`으로 옮기고, 내부 문서 검사·보고서 도구의 참조는 실제 쓰임에 맞춘다.

### 피드 소비부 전환

- 개발 서버는 요청 환경의 summary에 있는 문서 id와 피드의 `docs[].id`를 대조한다. 피드 캐시·라이브 응답·위키 본문의 피드 이력에서 일치하는 문서만 연결하고, 하나도 없으면 카드를 숨긴다. 공개·초안 문서를 함께 가리키는 카드는 제목·본문과 공개 문서 링크를 유지한다. 명부에 없는 id와 빈 `docs[]`를 다루는 계약 테스트가 있다. 새 포인터에서 실제 카드 화면은 다시 확인한다. [피드 공개 범위 계약 테스트](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/scripts/wiki-dev-server/__tests__/pluginFeedVisibility.contract.test.ts), [README 「피드의 문서 참조 규칙」](../../../README.md)
- `feedArgs`와 브라우저의 `feedPageSchema`에서 피드 `env` 사용을 없앴다. 캐시의 `env` 잔재는 개발 서버의 출력 스키마 검사에서 거부한다. 환경 판정은 summary의 `env`로 한다. [개발 서버](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/scripts/wiki-dev-server/plugin.ts), [상류의 브라우저 피드 스키마](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/src/api/schemas/news.ts), [옛 캐시 거부 테스트](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/scripts/wiki-dev-server/__tests__/plugin.errors.test.ts)
- 새 포인터의 환경별 빌드로 summary·feeds 캐시를 다시 만들고 두 산출물의 `sourceCommit`을 대조한다. `schemaVersion`은 `1`이므로 번호만으로 구세대 캐시를 가를 수 없다. `generatedAt`은 응답마다 따로 계산한다. 상류 테스트는 라이브 폴백과 캐시의 `sourceCommit`이 달라질 수 있음을 확인한다. 새 포인터로 빌드한 캐시와 라이브 응답은 미검증이다. [README 「계약 버전의 의미」](../../../README.md), [상류의 캐시·라이브 통합 테스트](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/scripts/wiki-dev-server/__tests__/plugin.integration.test.ts)
- 삭제한 문서의 id를 새 공개 문서에 재사용했을 때 카드가 다시 보이는지는 소비자에서 미확인이다. 피드가 문서 id로 이어지는 규칙은 [feed-document-resolution](../decisions/feed-document-resolution.md)에 있다.

### 위키 렌더러 전환

작성 규칙은 [README 「문서 간 링크와 제목」](../../../README.md)에 있고, 소비자 배포 조건은 [README 「본문 링크와 제목 id」](../../../README.md)에서 확인한다. 설계 이유는 [wiki-markdown-link-contract](../decisions/wiki-markdown-link-contract.md)에 있다.

- 실제 `wiki` 응답의 `md`로 README의 링크 유형별 라우트와 제목 점프를 대조한다. 퍼센트 인코딩한 경로와 fragment도 포함한다. 배포 전에 옛 제목 ID가 들어간 외부 딥링크를 찾아 호환 처리가 필요한지 확인한다. [wiki 응답](../../../scripts/wiki.ts), [링크 판정](../../../harness/wiki-documents/documentLinks.ts)
- 인라인 HTML이 든 제목의 링크에서 문서 검사를 통과한 `#` 값과 본문·목차의 ID가 일치하는지 확인한다. 문서 검사를 통과한 본문에도 렌더러의 HTML 살균과 URL 스킴 검사가 적용되는지 확인한다.
- 제목 fixture에 같은 제목이 있는 두 문서를 연달아 렌더하는 경우를 넣어 본문과 목차의 ID가 일치하고 문서 간에 생성 상태가 이어지지 않는지 확인한다. 검사 전에 중복 제목을 렌더할 수 있는 미리보기에서는 첫 접미사 `-2`로 만든 링크가 공개 모듈의 `-1`로 바뀌는 영향을 확인한다. [제목 파싱 예제](../../../harness/wiki-documents/__tests__/documentMarkdown.test.ts), [공개 모듈](../../../scripts/lib/headingIds.ts), [상류의 제목 ID 복사본](https://github.com/dkfqkeorkfl/sas-webfront/blob/873cee7975b5a9e1daa826e2d17378ff7ecd09d3/src/pages/news/wiki/markdown/slug.ts)
- `6504d9c`에서 새 캐시로 바꿀 때 `updated`, `excerpt`, summary `generatedAt` 변화가 목록 정렬과 미리보기에 미치는 영향을 확인한다. 변경 수치는 README에 있다. [README 「본문 링크와 제목 id」](../../../README.md)
- README에 적힌 미확인 항목에 더해 내부 쿼리를 쓰는 기능이 있는지 확인한다. 참조 링크는 문서 집행을 통과한 fixture를 실제 소비자에서 렌더해 목적지로 이동하는지 확인한다. [본문과 참조 링크 파싱](../../../harness/wiki-documents/documentMarkdown.ts), [링크 판정](../../../harness/wiki-documents/documentLinks.ts)
- 새 피드 본문에 링크를 쓰기 전에 카드에서 해당 문법이 렌더되는지 확인한다. 롤백을 준비할 때도 이미 발행한 문법을 읽을 수 있는지 확인한다. [피드 본문 파싱](../../../scripts/lib/feed.ts)

Windows 호스트에서 확인할 때는 [windows-host-verification](windows-host-verification.md)의 실행 환경 점검도 따른다.

## sas-wiki 쪽 후속

상류가 `pnpm run <name>` 형태만 쓰게 되면 다음을 한다.

- `scripts/contract.json` 의 `invocation.forms` 상태를 뒤집는다. 지금은 `node scripts/<name>.ts` 가 `current`, `pnpm run <name>` 이 `planned` 다. README 「빠른 시작」의 `contract:invocation` 블록도 함께 고친다.
- `package.json` 스크립트의 고정 인자를 뺄지 정한다. `feeds` 스크립트는 `--count 40`, `wiki` 스크립트는 `--file wiki/KOSPI/삼성전자/삼성전자.md` 를 싣고 있다. 같은 옵션을 다시 주면 마지막 값이 적용되어 동작에는 문제가 없지만, 계약은 두 옵션을 필수로 선언하므로 스크립트가 기본값을 미리 채워 두는 것과 어긋난다.

CLI 옵션을 계약에 빠뜨리지 않도록 [contract-option-sync-by-convention](../decisions/contract-option-sync-by-convention.md) 의 갱신 관례를 따른다.

## 확인 방법

- 상류 체크아웃에서 `git grep -nE '\b(summary|feeds|wiki|ignore|summary-endpoint|validate)\.mjs\b|\brun[[:space:]]+validate\b|\b(body|wiki-doc|report)\.schema\.json\b|\bsummary\.report\.|contract\.json' -- . ':!sas-wiki'`로 옛 호출과 계약 참조를 찾는다. `contract.json` 판독기마다 새 `modules` 키를 받을 수 있는지 확인한다.
- 새 포인터로 상류 실행·CI 환경에서 `summary.ts`·`feeds.ts`·`wiki.ts`를 실행한다. 서브모듈 의존성을 설치하기 전에 일반 호출과 실제 JSON 억제 목록을 넘긴 `feeds --ignore`를 나눠 실행한다. 상위 `ajv`가 없으면 일반 호출은 성공하고 억제 목록을 검증하는 호출만 실패하는지 확인한다. sas-wiki의 문서 가드 수집과 상류의 개발 서버 호출·스키마 계약 테스트도 확인한다. [CLI 로드 관측](../../../scripts/__tests__/servingCostProfile.invariant.test.ts)
- 렌더러 전환 시 위키 의존성 설치를 실행 스크립트·CI에 반영하고 기존 미설치 정책을 검사하는 가드를 함께 갱신한다. 제목 ID 모듈 import가 성공하는지 확인한다. [README 「본문 링크와 제목 id」](../../../README.md)
- 새 빌드의 summary와 feeds는 `sourceCommit`이 같은지 확인한다. 실제 화면에서 prod summary와 연결이 모두 일치하는 카드, 일부만 일치하는 카드, 하나도 일치하지 않는 카드를 대조한다. 일부가 일치하면 해당 링크만 보여야 하고, 하나도 일치하지 않으면 제목과 본문도 보이지 않아야 한다. 삭제한 문서 id를 재사용했을 때 카드가 다시 보이는지도 확인한다.
