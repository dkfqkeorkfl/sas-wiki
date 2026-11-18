---
title: prePushSandbox 를 common-ts copy run 으로 통일
tags: [follow-up, pre-push, v9fs, sas-devc]
status: waiting
trigger: sas-devc 이슈 #65 해결
decided: 2026-11-18
---

# prePushSandbox 를 common-ts copy run 으로 통일

## 할 일

sas-devc 이슈 #65가 해결되면 push 직전 검사 래퍼 `scripts/prePushSandbox.ts`를 공용 `common-ts copy run`으로 바꿀지 검토하고, 바꾸기로 하면 적용한다. 그 전까지는 `prePushSandbox.ts`를 유지한다(사용자 결정, 2026-11-18).

## 배경

- 저장소가 WSL 9p(`v9fs`) 마운트 위에 있으면 파일 I/O가 느려 검사가 시간 초과로 실패할 수 있다. 이 저장소는 두 래퍼로 대응한다.
  - `scripts/prePushSandbox.ts`: push 대상 커밋을 Linux 임시 클론에 받아 같은 pre-push 게이트를 돈다.
  - `scripts/testSandbox.ts`: `test`·`test:harness`를 작업 트리의 Linux 임시 사본에서 돈다.
- 공용 `common-ts copy run`도 같은 목적의 도구다. 서브모듈이 있는 저장소에서의 문제(#65)를 사용자가 먼저 해결하기로 해서 아직 쓰지 않는다.
- 현재 `.husky/pre-push`는 `stat -f -c %T .`의 결과가 `v9fs`이면 `prePushSandbox.ts`로 임시 클론에서 같은 훅을 돌고, 아니면 제자리에서 다음 7단계를 차례로 돈다.

  `typecheck` → `lint:strict` → `format:check` → `knip` → `jscpd` → `secretlint` → `test:coverage`

## 남은 제약 (추론, 재현하지 않음)

- `v9fs` 위인데 셸의 `stat` 판별이 실패하면(오류 출력은 버려진다) 제자리 체인으로 간다.
- 제자리 체인의 `test:coverage`는 `vitest`를 바로 부른다. 예전 pre-push가 쓰던 `test`는 `testSandbox.ts`를 거쳐 따로 `v9fs`를 판별했지만, `test:coverage`에는 그 두 번째 판별이 없다. 위 판별이 실패하면 느린 마운트에서 테스트가 그대로 돈다.

`copy run`으로 통일할 때 이 두 경로도 함께 정리할지 검토한다.

## 확인 방법

- GitHub `dkfqkeorkfl/sas-devc` 이슈 #65의 상태
- `copy` 명령 문서: `harness/common-ts/docs/checks/copy.md`
