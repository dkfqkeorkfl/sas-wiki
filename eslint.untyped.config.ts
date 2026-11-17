// 비타입 파생 설정이다. 커밋 단계처럼 타입 정보 없이 빠르게 돌릴 때 쓴다.
import { defineConfig } from 'eslint/config'
import tseslint from 'typescript-eslint'

import typed from './eslint.config.ts'

export default defineConfig([
  ...typed,
  {
    name: 'sas-wiki/untyped',
    files: ['**/*.{js,mjs,ts}'],
    extends: [tseslint.configs.disableTypeChecked],
    // disableTypeChecked 는 typescript-eslint 규칙만 끈다. 아래는 타입 정보가 없으면 판정이 달라지는
    // 다른 플러그인 규칙이다. 타입 인식 설정에서는 그대로 켜져 있다.
    rules: {
      'common-ts/filename-export-match': 'off',
      'common-ts/relative-near-import': 'off',
      'sonarjs/no-redundant-optional': 'off',
      'unicorn/no-non-function-verb-prefix': 'off',
      'unicorn/no-useless-boolean-cast': 'off',
      'unicorn/prefer-array-flat': 'off',
      'unicorn/prefer-includes-over-repeated-comparisons': 'off',
      'unicorn/prefer-string-raw': 'off',
    },
  },
])
