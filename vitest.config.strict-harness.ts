import { defineConfig } from 'vitest/config'

import base from './vitest.config.strict.ts'
import { harnessSelfProject } from './vitest.config.ts'

// 커버리지는 루트 설정이므로 프로젝트와 측정 대상을 함께 바꾼다.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    projects: [harnessSelfProject],
    coverage: {
      ...base.test?.coverage,
      include: ['harness/**/*.ts'],
      exclude: ['harness/common-*/**', '**/__tests__/**', 'harness/test-utils/**', '**/*.d.ts'],
      reportsDirectory: 'logs/coverage-harness',
      // 커버리지 하한은 sas-devc 처럼 제품 설정(vitest.config.ts)을 그대로 물려받는다.
    },
  },
})
