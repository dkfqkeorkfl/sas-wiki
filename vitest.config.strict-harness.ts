import { defineConfig } from 'vitest/config'

import base from './vitest.config.strict.ts'
import { harnessEnforceProject, harnessSelfProject } from './vitest.config.ts'

// 커버리지는 루트 설정이므로 프로젝트와 측정 대상을 함께 바꾼다.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    projects: [harnessEnforceProject, harnessSelfProject],
    coverage: {
      ...base.test?.coverage,
      include: ['harness/**/*.ts'],
      exclude: ['harness/common-*/**', '**/__tests__/**', 'harness/test-utils/**', '**/*.d.ts'],
      reportsDirectory: 'logs/coverage-harness',
      // 제품 커버리지 하한은 상속하지 않는다. 하네스 하한은 실측값(문장 96.2·분기 90.4·함수 98.68·줄 97.7)을
      // 정수로 내린 값이다.
      thresholds: { statements: 96, branches: 90, functions: 98, lines: 97 },
    },
  },
})
