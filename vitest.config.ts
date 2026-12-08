import { createHarnessTestPatterns } from '@sas/eslint-plugin-common-ts/vitest'
import { configDefaults, defineConfig, type TestProjectInlineConfiguration } from 'vitest/config'

const patterns = createHarnessTestPatterns({
  selfRoots: ['harness/wiki-documents'],
  enforceRoots: ['harness/enforce'],
  extensions: ['ts'],
})
if (!patterns.ok) throw new Error(JSON.stringify(patterns.diagnostics))
export const harnessTestPatterns = patterns.value

export const scriptsProject = {
  extends: true,
  test: {
    name: 'scripts',
    include: ['scripts/**/*.test.ts'],
    // sas-devc 는 자체 검사를 가진 별도 저장소(서브모듈)라 이 저장소의 테스트 탐색에서 뺀다.
    exclude: [...configDefaults.exclude, 'sas-devc/**'], // @text-requirements vitest.exclude
  },
} satisfies TestProjectInlineConfiguration

export const harnessEnforceProject = {
  extends: true,
  test: {
    name: 'harness-enforce',
    include: harnessTestPatterns.enforce,
    exclude: [...configDefaults.exclude, 'sas-devc/**'],
    // 저장소 전체 검사는 다른 프로젝트가 자원을 해제한 뒤 워커 하나에서 순서대로 실행한다.
    sequence: { groupOrder: 1 },
    fileParallelism: false,
  },
} satisfies TestProjectInlineConfiguration

export const harnessSelfProject = {
  extends: true,
  test: {
    name: 'harness-self',
    include: harnessTestPatterns.self,
    exclude: [...configDefaults.exclude, 'sas-devc/**'],
  },
} satisfies TestProjectInlineConfiguration

export default defineConfig({
  test: {
    clearMocks: true,
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    passWithNoTests: false,
    projects: [scriptsProject, harnessEnforceProject, harnessSelfProject],
    coverage: {
      include: ['scripts/**/*.ts'],
      // 테스트와 지원 코드는 분모에서 제외해 프로덕션 코드의 커버리지를 측정한다.
      // 자식 프로세스에서 도는 테스트 드라이버도 현재 프로세스의 V8 계측 범위 밖이다.
      exclude: [
        '**/__tests__/**', // @text-requirements vitest.coverage.exclude
        '**/*.d.ts',
        'scripts/test-utils/**',
        'sas-devc/**',
      ],
      provider: 'v8',
      reporter: ['text', 'lcov', 'json-summary'],
      reportsDirectory: 'logs/coverage',
      // 네 지표의 하한을 적용해 프로덕션 코드의 커버리지 회귀를 감지한다. 집행 테스트는 커버리지에서 빼고
      // 제품 테스트만으로 잰다. 전체 하한은 Vitest 5.0.5 에서 잰 값(문장 87.4·분기 70.6·함수 85.8·줄 87.7)을
      // 정수로 내린 값이다. 5.1.2 의 측정값(문장 97.9·분기 90.4·함수 99.7·줄 99.0)은 이보다 높으며,
      // 전체 하한을 올리는 일은 따로 정한다.
      // 전체 비율만으로는 시험하지 않은 새 파일이 지나가므로 파일마다 65% 하한도 둔다.
      thresholds: {
        statements: 87, // @text-requirements vitest.strict.coverage.thresholds.statements
        branches: 70, // @text-requirements vitest.strict.coverage.thresholds.branches
        functions: 85, // @text-requirements vitest.strict.coverage.thresholds.functions
        lines: 87, // @text-requirements vitest.strict.coverage.thresholds.lines
        perFile: {
          statements: 65, // @text-requirements vitest.strict.coverage.thresholds.perFile.statements
          branches: 65, // @text-requirements vitest.strict.coverage.thresholds.perFile.branches
          functions: 65, // @text-requirements vitest.strict.coverage.thresholds.perFile.functions
          lines: 65, // @text-requirements vitest.strict.coverage.thresholds.perFile.lines
        },
      },
    },
    // 개발 환경의 Git 설정이 테스트 저장소에 섞이지 않게 한다. 커밋하는 테스트는 작성자와
    // 커미터를 명시해 Git 사용자 정보가 없는 CI 에서도 같은 조건으로 실행한다.
    env: { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
})
