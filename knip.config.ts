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
  // test:harness 는 testSandbox.ts 로 감싸 부르므로 플러그인이 하네스 설정을 찾지 못한다.
  vitest: { config: ['vitest.config.ts', 'vitest.harness.config.ts'] },
  // Knip 은 .secretlintrc.json 의 룰 id 로 쓰인 패키지를 해석하지 못한다.
  ignoreDependencies: ['@secretlint/secretlint-rule-preset-recommend'],
  treatConfigHintsAsErrors: true,
} satisfies KnipConfig
