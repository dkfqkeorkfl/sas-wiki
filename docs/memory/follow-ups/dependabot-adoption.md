---
title: 의존성 업데이트에 Dependabot 도입
tags: [follow-up, dependencies, dependabot]
status: waiting
trigger: 의존성 업데이트 자동화를 설정할 때
decided: 2026-11-18
---

# 의존성 업데이트에 Dependabot 도입

의존성 버전 업데이트에 GitHub Dependabot을 쓰기로 했다. 도입할 때 sas-devc의 운용 방식을 참고한다. 이 저장소의 `.github/`에는 Dependabot 버전 업데이트 설정 파일이 없다.

설정 시점에 sas-devc가 적용한 방식을 확인하고, 이 저장소의 pnpm 워크스페이스를 대상으로 시험한다. 업데이트 PR에서 매니페스트 버전이 [[dependency-version-pinning]]의 정확 고정 관례에 맞고 락파일이 함께 갱신되는지 확인한다. [pnpm 설정](../../../pnpm-workspace.yaml), [패키지 매니페스트](../../../package.json)
