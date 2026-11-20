import base from './stryker.config.ts'

export default {
  ...base,
  vitest: { configFile: 'vitest.config.mutation-harness.ts' },
  // 하네스 제품 코드(harness/wiki-documents)만 바꾼다. 테스트와 선언 파일은 대상에서 뺀다.
  mutate: ['harness/wiki-documents/**/*.ts', '!harness/**/__tests__/**', '!**/*.d.ts'],
  jsonReporter: { fileName: 'logs/mutation-harness/mutation-report.json' },
  htmlReporter: { fileName: 'logs/mutation-harness/index.html' },
  tempDirName: 'logs/stryker-harness-tmp',
}
