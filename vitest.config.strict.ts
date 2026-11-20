import { defineConfig } from 'vitest/config'

import base from './vitest.config.ts'

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    coverage: {
      ...base.test?.coverage,
      enabled: true,
      autoAttachSubprocess: true,
      reportOnFailure: true,
    },
    sequence: {
      ...base.test?.sequence,
      shuffle: { files: true, tests: true },
    },
  },
})
