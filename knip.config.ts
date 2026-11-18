import type { KnipConfig } from 'knip'

export default {
  // scripts/ 최상위는 모두 CLI 진입점이다(.mjs 는 부모 저장소가 띄우는 껍데기).
  // husky 플러그인은 .husky/pre-commit 이 부르는 checkDocIds.ts 를 entry 로 잡지 못해 명시한다.
  entry: ['scripts/*.{ts,mjs}'],
  // sas-devc install.sh 가 둔 파일과 서브모듈은 이 저장소 소유 코드가 아니다(.prettierignore 와 같은 묶음).
  project: [
    '**/*.{js,mjs,ts}',
    '!harness/common-{ts,hooks,scripts}/**',
    '!sas-devc/**',
    '!{.claude,.codex,.devcontainer}/**',
  ],
  // 래퍼를 거치는 테스트도 단일 설정의 projects 에 정의되어 있다. 플러그인은 각 project 의 include 를
  // 진입점으로 읽는다. 루트에는 include 가 없어 기본 진입점(**/*.test.*)이 서브모듈 테스트까지 잡으므로
  // 기본값을 비운다.
  vitest: { config: ['vitest.config.ts', 'vitest.config.mutation.ts'], entry: [] },
  // Knip 은 .secretlintrc.json 의 룰 id 로 쓰인 패키지를 해석하지 못한다.
  ignoreDependencies: ['@secretlint/secretlint-rule-preset-recommend'],
  treatConfigHintsAsErrors: true,
  treatTagHintsAsErrors: true,
} satisfies KnipConfig
