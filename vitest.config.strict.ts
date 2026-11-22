import { defineConfig } from 'vitest/config'

import base from './vitest.config.ts'

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    coverage: {
      ...base.test?.coverage,
      enabled: true, // @text-requirements vitest.strict.coverage.enabled
      autoAttachSubprocess: true,
      reportOnFailure: true,
    },
    sequence: {
      ...base.test?.sequence,
      shuffle: {
        files: true, // @text-requirements vitest.strict.sequence.shuffle.files
        tests: true, // @text-requirements vitest.strict.sequence.shuffle.tests
      },
    },
  },
})
