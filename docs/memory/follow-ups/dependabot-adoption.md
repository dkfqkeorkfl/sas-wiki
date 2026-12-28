---
title: Dependabot의 pnpm 업데이트 검증
tags: [follow-up, dependencies, dependabot]
status: waiting
trigger: Dependabot의 첫 pnpm 의존성 업데이트 PR 검토를 재개할 때
decided: 2026-11-18
updated: 2026-12-09
---

# Dependabot의 pnpm 업데이트 검증

Dependabot은 sas-devc `7abce43`의 설정을 따라 pnpm 워크스페이스와 GitHub Actions를 갱신한다. 도입할 때 CI의 `pnpm/action-setup`과 `actions/setup-node`도 같은 상류 커밋의 버전과 커밋 SHA에 맞췄다. [저장소 Dependabot 설정](../../../.github/dependabot.yml), [상류 Dependabot 설정](https://github.com/dkfqkeorkfl/sas-devc/blob/7abce43527f8477798b1165fba304b23435b5f45/.github/dependabot.yml), [상류 CI 워크플로](https://github.com/dkfqkeorkfl/sas-devc/blob/7abce43527f8477798b1165fba304b23435b5f45/.github/workflows/ci.yml)

Dependabot은 pnpm 보안 업데이트에서 락파일을 만들 때 `minimumReleaseAge`를 0분으로 낮춘다. 이 저장소의 CI는 pnpm 12의 기본값인 24시간 제한을 락파일 동결 설치에도 적용한다. 배포 후 24시간이 지나지 않은 직접·전이 의존성이 락파일에 들어간 보안 PR은 CI의 `pnpm install --frozen-lockfile` 단계에서 실패할 수 있다. [Dependabot 소스](https://github.com/dependabot/dependabot-core/blob/788a977475136853fabb768cb3638986e2746649/npm_and_yarn/lib/dependabot/npm_and_yarn/file_updater/pnpm_lockfile_updater.rb#L825-L841), [pnpm 최소 배포 경과 시간](https://pnpm.io/settings/dependency-resolution#minimumreleaseage), [pnpm 락파일 검증](https://pnpm.io/settings/dependency-resolution#trustlockfile), [CI 워크플로](../../../.github/workflows/ci.yml)

2026-12-09에 확인한 첫 업데이트 잡은 npm 2건과 GitHub Actions 2건 모두 성공했다. 개발 의존성의 minor·patch 업데이트 10건을 묶은 PR #17의 검토는 보류 중이다.

PR #17 검토를 재개하면 CI의 동결 설치 결과, 매니페스트의 [정확 버전 고정](../decisions/dependency-version-pinning.md), `pnpm-lock.yaml` 동반 갱신을 확인한다. [pnpm 설정](../../../pnpm-workspace.yaml), [패키지 매니페스트](../../../package.json)
