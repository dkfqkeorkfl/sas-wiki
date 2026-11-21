---
title: 공개 계약 파일이 아직 지키지 못하는 것
tags: [follow-up, contract, cli]
status: open
trigger: 항목별 조건
decided: 2026-11-22
---

# 공개 계약 파일이 아직 지키지 못하는 것

`scripts/contract.json` 은 상류 개발 서버에 공개하는 호출 계약이다. `scripts/__tests__/publicContract.contract.test.ts` 와 `publicContract.options.test.ts` 가 계약과 코드의 일치를 확인하지만, 아래 두 가지는 아직 확인하지 못한다.

## 계약에서 뺀 옵션을 CLI 가 계속 받는 경우

선언하지 않은 옵션 검사는 다른 엔드포인트가 선언한 옵션과 가상의 옵션 하나만 넣어 본다. 그래서 한 엔드포인트의 옵션을 계약에서 지웠는데 CLI 가 여전히 그 옵션을 받아도 테스트는 통과한다.

- 메우는 방법: 각 CLI 가 받는 옵션 표를 export 하고 계약의 옵션 목록과 양방향으로 대조한다. `feeds.ts`·`wiki.ts` 는 `node:util` 의 `parseArgs` 설정을 내보내면 되지만, `summary.ts` 는 인자를 직접 해석하므로 파서부터 리팩터링해야 한다.
- 다시 볼 조건: 계약에서 옵션을 빼거나 `summary.ts` 의 인자 해석을 손볼 때. 그 전에 옵션을 빼면 CLI 에서도 지웠는지 직접 확인한다.

## wiki 응답 스키마가 없다

계약의 `wiki` 엔드포인트는 `stdout` 이 `null` 이다. wiki 응답(정상 문서의 3키, 머리말이 없을 때의 `null`)을 정의한 스키마 파일이 없기 때문이다.

- 메우는 방법: `scripts/schema/` 에 wiki 응답 스키마를 둔다. 스키마 수가 바뀌므로 README 「산출물」 절의 스키마 표, 문서화된 스키마 목록과 실제 파일을 대조하는 `scripts/__tests__/readme.contract.source-scan.test.ts`(지금 6종), 계약의 `schemas` 목록을 함께 고친다.
- 다시 볼 조건: 상류가 wiki 응답을 스키마로 검증하려 하거나 wiki 응답 모양을 바꿀 때.
