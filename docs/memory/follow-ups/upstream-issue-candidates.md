---
title: 보류한 sas-devc 상류 이슈 후보
tags: [follow-up, sas-devc, upstream]
status: waiting
trigger: 항목별 조건
decided: 2026-11-20
---

# 보류한 sas-devc 상류 이슈 후보

## 승인 파일 검사를 공용 ESLint 규칙으로 옮기기

승인 파일의 이름과 첫 키 `$schema` 는 `harness/enforce/__tests__/approvalFiles.guard.source-scan.test.ts` 가 검사한다. 이 검사를 다른 소비자도 쓰게 되거나 상류가 승인 파일 검사를 손볼 때 공용 ESLint JSON 규칙을 제안한다.

## 설치본에 출처 기록하기

`harness/common-ts/package.json` 의 버전 `0.0.0` 으로는 설치본이 어느 sas-devc 커밋에서 왔는지 알 수 없다. 재설치 때 설치기의 「설치본 외 파일」 안내와 diff 로 옛 파일을 찾는다. CI 에서 설치본과 서브모듈 SHA 를 대조할 구체적인 사용 사례가 생기면 「계획 없음」으로 닫힌 sas-devc #6 의 파일 목록·해시 제안을 재논의한다.
