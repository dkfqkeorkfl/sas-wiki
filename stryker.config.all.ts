import base, { mutationTargets } from './stryker.config.ts'

export default {
  ...base,
  vitest: { configFile: 'vitest.config.mutation-all.ts' },
  mutate: mutationTargets(['scripts', 'harness/wiki-documents']),
  jsonReporter: { fileName: 'logs/mutation-all/mutation-report.json' },
  htmlReporter: { fileName: 'logs/mutation-all/index.html' },
  tempDirName: 'logs/stryker-all-tmp',
}
