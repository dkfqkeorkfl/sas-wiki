import type { KnipConfig } from 'knip'

export default {
  // scripts/ 최상위 .ts 는 모두 CLI 진입점이다(공개 엔드포인트 summary·feeds·wiki 와 훅이 부르는 checkDocIds.ts).
  // husky 플러그인은 .husky/pre-commit 이 부르는 checkDocIds.ts 를 entry 로 잡지 못해 명시한다.
  // scripts/lib/headingIds.ts 는 소비자가 import 하는 공개 모듈(contract.json 의 modules)이라 저장소 안
  // 사용처가 없어도 미사용으로 보고하지 않도록 진입점으로 선언한다.
  entry: ['scripts/*.ts', 'scripts/lib/headingIds.ts'],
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
  vitest: {
    config: [
      'vitest.config.ts',
      'vitest.config.strict.ts',
      'vitest.config.strict-harness.ts',
      'vitest.config.mutation.ts',
      'vitest.config.mutation-harness.ts',
      'vitest.config.mutation-all.ts',
    ],
    entry: [],
  },
  // Stryker 는 test:mutation 에서 common-ts replica sync 뒤에 실행돼 플러그인이 스크립트로 찾지 못하고,
  // 설정 파일 이름(.ts)도 플러그인 기본 탐색 이름이 아니어서 명시한다.
  stryker: { config: ['stryker.config.ts', 'stryker.config.harness.ts', 'stryker.config.all.ts'] },
  // 이 패키지는 .secretlintrc.json 의 룰 id 로만 쓰이는데 Knip 이 그 id 를 의존성 사용으로 읽지 못해,
  // 예외로 두지 않으면 미사용 devDependency 로 보고한다(sas-devc 의 knip 설정과 같은 처리).
  ignoreDependencies: ['@secretlint/secretlint-rule-preset-recommend'],
  treatConfigHintsAsErrors: true,
  treatTagHintsAsErrors: true,
} satisfies KnipConfig
