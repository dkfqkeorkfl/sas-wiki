---
title: 의존성 업데이트에 Dependabot 도입
tags: [follow-up, dependencies, dependabot]
status: waiting
trigger: Dependabot 설정 머지 직후 첫 업데이트 잡과 첫 pnpm 의존성 업데이트 PR 확인
decided: 2026-11-18
updated: 2026-12-09
---

# 의존성 업데이트에 Dependabot 도입

Dependabot은 sas-devc `7abce43`의 설정을 그대로 도입하기로 했다. 업데이트 대상은 pnpm 워크스페이스와 GitHub Actions다. 도입 시 CI의 `pnpm/action-setup`과 `actions/setup-node`도 같은 상류 커밋의 버전과 커밋 SHA에 맞춘다. [상류 Dependabot 설정](https://github.com/dkfqkeorkfl/sas-devc/blob/7abce43527f8477798b1165fba304b23435b5f45/.github/dependabot.yml), [상류 CI 워크플로](https://github.com/dkfqkeorkfl/sas-devc/blob/7abce43527f8477798b1165fba304b23435b5f45/.github/workflows/ci.yml)

Dependabot은 pnpm 보안 업데이트에서 락파일을 만들 때 `minimumReleaseAge`를 0분으로 낮춘다. 이 저장소의 CI는 pnpm 12의 기본값인 24시간 제한을 락파일 동결 설치에도 적용한다. 배포 후 24시간이 지나지 않은 직접·전이 의존성이 락파일에 들어간 보안 PR은 CI의 `pnpm install --frozen-lockfile` 단계에서 실패할 수 있다. [Dependabot 소스](https://github.com/dependabot/dependabot-core/blob/788a977475136853fabb768cb3638986e2746649/npm_and_yarn/lib/dependabot/npm_and_yarn/file_updater/pnpm_lockfile_updater.rb#L825-L841), [pnpm 최소 배포 경과 시간](https://pnpm.io/settings/dependency-resolution#minimumreleaseage), [pnpm 락파일 검증](https://pnpm.io/settings/dependency-resolution#trustlockfile), [CI 워크플로](../../../.github/workflows/ci.yml)

- 설정을 머지하면 PR 생성 여부와 관계없이 첫 Dependabot 업데이트 잡 로그를 확인한다. 잡이 실패했다면 로그에서 원인을 찾는다.
- 첫 pnpm 의존성 업데이트 PR에서는 CI의 동결 설치 결과를 확인한다. 매니페스트 버전이 [[dependency-version-pinning]]의 정확 고정 관례를 지켰는지, `pnpm-lock.yaml`이 함께 갱신됐는지도 본다. [pnpm 설정](../../../pnpm-workspace.yaml), [패키지 매니페스트](../../../package.json)
