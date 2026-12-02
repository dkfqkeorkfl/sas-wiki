import { defineConfig } from 'vitest/config'

import { harnessMutationProject } from './vitest.config.mutation-harness.ts'
import { scriptsMutationProject } from './vitest.config.mutation.ts'
import base from './vitest.config.ts'

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    projects: [scriptsMutationProject, harnessMutationProject],
    // 집행 코드는 커버리지 분모와 뮤테이션 대상에 들어가지 않는다.
    coverage: {
      ...base.test?.coverage,
      include: ['scripts/**/*.ts', 'harness/wiki-documents/**/*.ts'],
    },
  },
})
