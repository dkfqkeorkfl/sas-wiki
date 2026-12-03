---
title: Windows 호스트 직접 실행 검증
tags: [follow-up, windows, harness]
status: waiting
trigger: 사용자가 호스트 검증을 하기로 정할 때
updated: 2026-12-03
---

# Windows 호스트 직접 실행 검증

2026-12-03 공용 하네스 도입 작업에서도 사용자 결정으로 호스트 검증을 생략했다. Windows 호스트에서의 직접 실행과 OS 통합은 미검증이다. 현재 실행 기준은 컨테이너와 Linux CI다. [README](../../../README.md)

## 검증 요청 항목

- `node --version`과 `pnpm --version`으로 도구 버전을 확인하고 `pnpm install`의 성공 여부를 기록한다.
- 작업 트리의 파일시스템과 마운트 종류를 확인한다. GNU `stat`을 쓰는 환경에서는 `stat -f -c %T .`로 확인한다.
- `pnpm run typecheck`와 `pnpm run lint`의 실행 시간을 측정한다.
- Windows 호스트에서 `pnpm test`와 `pnpm test:harness`를 실행하고 성공 여부와 시간을 기록한다.
- 빈 커밋과 로컬 bare 원격으로의 push로 pre-commit·pre-push 훅 실행 시간을 측정한다.

## 알려진 위험

- 도구 체인 테스트는 `GIT_CONFIG_GLOBAL=/dev/null`을 단언한다. 훅을 `sh`로 실행하는 테스트도 POSIX 셸의 가용성에 의존한다. [도구 체인 계약 테스트](../../../scripts/__tests__/toolchain.contract.test.ts), [훅 계약 테스트](../../../harness/wiki-documents/__tests__/gitHooks.contract.test.ts)
- 문서 ID 생성에 쓰는 `uuid`의 Windows 호스트 동작은 미검증이다. [문서 ID 생성](../../../scripts/lib/newDocId.ts)
- Windows에서 pnpm이 만든 `.cmd` 실행 파일을 셸 없이 직접 시작하지 못해 `replica sync`나 사본 실행 래퍼가 실패할 수 있다. Windows에서 이 실행 경로의 동작은 미검증이다. [패키지 스크립트](../../../package.json), [사본 실행 계약](../../../harness/common-ts/docs/checks/replica.md)
