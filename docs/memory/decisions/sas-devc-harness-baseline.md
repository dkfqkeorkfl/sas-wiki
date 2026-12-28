---
title: sas-devc 갱신 범위와 저장소 가드의 입력 경계
tags: [decision, sas-devc, harness]
updated: 2026-12-26
---

# sas-devc 갱신 범위와 저장소 가드의 입력 경계

## 결정

2026-11-23에 정한 기준에 따라 sas-devc를 갱신할 때 공용 하네스의 규칙과 함께 상류의 설정, 스크립트, 훅 구성 방식도 따른다. 프로젝트 고유의 검사와 값은 이 저장소에서 관리한다. Git 훅과 CI의 기준 저장소는 [git-gate-role-models](git-gate-role-models.md)에 있다. [README 「git 훅과 CI」](../../../README.md)

이 저장소의 하네스 가드에도 정상 사용 중 만나기 어려운 의도적인 우회 입력만을 막는 별도 검사를 추가하지 않는다.

## secretlint 억제 표지 검사

secretlint 억제 표지를 금지하는 자체 전수 검사를 제거하고 sas-devc의 공용 검사를 적용하기로 했다. 커밋 훅은 포매터의 수정이 인덱스에 반영된 뒤 `commit-msg` 단계에서 스테이징한 텍스트 파일의 새 내용 전체를 검사한다. 전환 후 CI의 `static` 잡은 PR과 `main` 푸시의 변경 파일을 같은 검사에 넘기며, 수동 실행에서는 이 단계를 건너뛴다. 억제 표지 검사는 이 두 진입점에서만 실행되므로 푸시 직전과 변경되지 않은 파일은 검사 범위에서 빠진다. [공용 검사 설명](../../../harness/common-ts/docs/checks/secretlint-inline-suppression.md), [상류 CI 워크플로](https://github.com/dkfqkeorkfl/sas-devc/blob/7abce43527f8477798b1165fba304b23435b5f45/.github/workflows/ci.yml), [로컬 CI 워크플로](../../../.github/workflows/ci.yml)

## 이유와 기각한 안

- 공용 하네스의 개발과 검증은 sas-devc가 맡는다. 공용 규칙만 가져오고 설정·스크립트·훅의 모양을 자체 유지하는 안은 같은 실행 규칙을 두 곳에서 관리해야 하므로 채택하지 않았다. Husky에서 Lefthook으로 전환한 뒤에도 훅 설정과 pre-push 검증 스크립트는 상류의 같은 이름 파일을 따르고, 이 저장소의 차이(문서 ID 검사 등)는 파일 머리의 주석에 적는다. [sas-devc README 「책임 범위」](https://github.com/dkfqkeorkfl/sas-devc/blob/7ff4c1ef5417227796986a150b165c80e8a78908/README.md#책임-범위), [Lefthook 훅 설정](../../../lefthook.yml), [pre-push 검증 스크립트](../../../.lefthook/pre-push/verify.sh)
- sas-devc의 입력 정책은 정상적인 입력에서의 판정을 보증하고, 일부러 꾸민 입력까지 처리해 정상 경로를 복잡하게 만드는 비용을 피한다. 이 저장소도 그 기준을 적용해 우회 입력만을 대상으로 한 별도 가드 보강을 채택하지 않았다. [sas-devc README 「입력 가정과 책임 경계」](https://github.com/dkfqkeorkfl/sas-devc/blob/7ff4c1ef5417227796986a150b165c80e8a78908/README.md#입력-가정과-책임-경계)
