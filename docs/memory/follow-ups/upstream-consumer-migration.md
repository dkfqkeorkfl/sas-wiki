---
title: 상류 개발 서버의 호출 경로 이전
tags: [follow-up, upstream, cli, contract]
status: waiting
trigger: 상류(sas-webfront)가 서브모듈 포인터를 `.mjs` 껍데기를 지운 커밋 이후로 올릴 때
decided: 2026-11-22
---

# 상류 개발 서버의 호출 경로 이전

## 지금 상태

sas-wiki 는 `scripts/summary.mjs`·`feeds.mjs`·`wiki.mjs` 껍데기를 지웠다. 정식 호출 형태는 `node scripts/<name>.ts` 이고, 공개 계약 파일 `scripts/contract.json` 이 호출 형태·옵션·종료 코드·산출물 경로·스키마 목록의 정본이다.

상류 개발 서버는 아직 `.mjs` 경로를 부른다. 상류는 sas-wiki 를 git 서브모듈로 쓰므로, 껍데기를 지운 커밋 이후로 포인터를 올리는 순간 호출이 깨진다(서브모듈 구조에서 나온 추론이다). 상류 저장소는 이 환경에 없어 직접 확인하지 못했다.

## 상류가 할 일

- 세 엔드포인트 호출을 `node scripts/<name>.ts` 로 바꾼다.
- `scripts/wiki-dev-server/__tests__/wikiSetup.contract.source-scan.test.ts` 가 `.mjs` 경로를 가리키면 함께 고친다. 같은 파일의 `validate` 단언은 README 「git 훅과 CI」 절의 「부모 workspace 연결 시 별도 조치」 문단이 정본이다.
- 개발 서버 `plugin.ts` 의 `IGNORE_FEEDS_FILE` 주석이 이미 없는 `sas-wiki/scripts/lib/ignore.mjs` 를 가리킨다. 지금 경로로 고친다.
- `scripts/contract.json` 을 읽거나 대조해, sas-wiki 의 호출 계약이 바뀌면 상류가 알아채도록 연결한다. 세 엔드포인트 모두 `endpoints.<name>.stdout` 에 응답 스키마 경로가 있으므로 응답 검증에도 쓸 수 있다.

## sas-wiki 쪽 후속

상류가 `pnpm run <name>` 형태만 쓰게 되면 다음을 한다.

- `scripts/contract.json` 의 `invocation.forms` 상태를 뒤집는다. 지금은 `node scripts/<name>.ts` 가 `current`, `pnpm run <name>` 이 `planned` 다. README 「빠른 시작」의 `contract:invocation` 블록도 함께 고친다.
- `package.json` 스크립트의 고정 인자를 뺄지 정한다. `feeds` 스크립트는 `--count 40`, `wiki` 스크립트는 `--file wiki/KOSPI/삼성전자/삼성전자.md` 를 싣고 있다. 같은 옵션을 다시 주면 마지막 값이 적용되어 동작에는 문제가 없지만, 계약은 두 옵션을 필수로 선언하므로 스크립트가 기본값을 미리 채워 두는 것과 어긋난다.

계약에 CLI 옵션이 빠지는 쪽의 어긋남은 테스트가 아니라 관례로 지킨다: [[contract-option-sync-by-convention]]

## 확인 방법

- 상류 저장소에서 옛 경로를 찾는다: `git grep -n "summary.mjs\|feeds.mjs\|wiki.mjs\|ignore.mjs"`
