import { configDefaults, defineConfig, type TestProjectInlineConfiguration } from 'vitest/config'

import base, { harnessSelfProject, harnessTestPatterns } from './vitest.config.ts'

// 소스를 직접 읽는 검사는 Stryker 가 변환한 모듈을 보지 못하므로 제외한다.
// sas-devc 매니페스트 관계 검사는 하네스 코드를 실행하지 않고 서브모듈 작업 트리를 읽는데,
// Stryker 사본은 sas-devc 를 빼므로(stryker.config.ts 의 ignorePatterns) 함께 제외한다.
export const harnessMutationProject = {
  ...harnessSelfProject,
  test: {
    ...harnessSelfProject.test,
    include: harnessTestPatterns.self,
    exclude: [
      ...configDefaults.exclude,
      ...harnessTestPatterns.sourceScan,
      'harness/wiki-documents/__tests__/sasDevcManifest.guard.test.ts',
    ],
  },
} satisfies TestProjectInlineConfiguration

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    projects: [harnessMutationProject],
  },
})
