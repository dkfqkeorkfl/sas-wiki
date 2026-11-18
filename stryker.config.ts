// 뮤테이션 테스트 설정. sas-devc 의 stryker 설정을 따르되 대상은 이 저장소의 제품 코드다.
// PR 직전에만 `pnpm run test:mutation` 으로 돌린다. 훅·CI 에는 연결하지 않는다.
import { availableParallelism } from 'node:os'

// 컨테이너의 CPU 에서 두 개를 남긴다(16개면 14개). 실행할 때 STRYKER_CONCURRENCY 로 바꾼다.
const defaultConcurrency = Math.max(1, availableParallelism() - 2)

export default {
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner'],
  vitest: { configFile: 'vitest.config.mutation.ts' },
  // 커버리지와 같은 제품 코드 범위다(vitest.config.ts 의 coverage.include·exclude).
  mutate: ['scripts/**/*.ts', '!scripts/**/__tests__/**', '!scripts/test-utils/**', '!**/*.d.ts'],
  coverageAnalysis: 'perTest',
  // 모듈을 읽을 때만 도는 정적 뮤턴트는 뮤턴트마다 전체 테스트를 다시 돌려 실행 시간 대부분을 쓴다.
  // 점수에서 빼고 Ignored 로 보고한다(sas-devc 와 같음).
  ignoreStatic: true,
  concurrency: Number(process.env.STRYKER_CONCURRENCY ?? defaultConcurrency),
  // sas-devc 의 하한(65 미만 실패, 75 권장)을 Stryker 의 기본 임계값 옵션으로 둔다.
  thresholds: { high: 75, low: 65, break: 65 },
  reporters: ['clear-text', 'progress', 'json', 'html'],
  jsonReporter: { fileName: 'logs/mutation/mutation-report.json' },
  htmlReporter: { fileName: 'logs/mutation/index.html' },
  tempDirName: 'logs/stryker-tmp',
  // Stryker 는 사본에서 .git 을 항상 빼는데, 이 저장소는 Git 이력(문서 생성일·피드)이 테스트 입력이라 되살린다.
  ignorePatterns: ['!.git', '.secret', '.serena', 'logs', 'cache', 'docs', 'sas-devc'],
}
