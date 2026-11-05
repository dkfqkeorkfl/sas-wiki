import { defineConfig } from 'vitest/config'

import productConfig, { documentGuardTests } from './vitest.config.ts'

const { test: productTest = {} } = productConfig

export default defineConfig({
  ...productConfig,
  test: {
    ...productTest,
    include: ['harness/wiki-documents/__tests__/*.test.ts'],
    exclude: [...(productTest.exclude ?? []), ...documentGuardTests],
    passWithNoTests: false,
    coverage: { ...productTest.coverage, enabled: false },
  },
})
