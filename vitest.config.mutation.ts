// 뮤테이션 실행용 Vitest 설정. 기본 설정의 scripts project 만 돈다. 뮤테이션 대상(scripts 제품 코드)을
// 시험하는 테스트가 그 project 에 있다. 집행·하네스 테스트는 저장소 파일을 직접 읽어 뮤턴트를 보지 않는다.
import { defineConfig, type TestProjectInlineConfiguration } from 'vitest/config'

import base from './vitest.config.ts'

export const scriptsMutationProject = {
  extends: true,
  test: {
    name: 'scripts',
    include: ['scripts/**/*.test.ts'],
    // 소스 파일을 직접 읽는 검사는 Stryker 가 바꾼 모듈을 보지 못한다(sas-devc 와 같음).
    exclude: ['**/node_modules/**', 'scripts/**/*.source-scan.test.ts'],
  },
} satisfies TestProjectInlineConfiguration

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    projects: [scriptsMutationProject],
  },
})
