// 측정·도입 단계의 비타입 설정이다. 아직 git 훅·CI 게이트에 연결하지 않으며 개별 규칙은 추후 규칙 결정표로 정한다.
import { defineConfig } from 'eslint/config'
import tseslint from 'typescript-eslint'

import { typed } from './eslint.config.ts'

export default defineConfig([
  ...typed,
  {
    files: ['**/*.{js,mjs,ts}'],
    extends: [tseslint.configs.disableTypeChecked],
    // 다른 플러그인 중 타입 정보가 필요한 활성 규칙은 이것뿐이다. vitest unbound-method 는
    // recommended 에서 꺼져 있고, import-x·eslint-comments 에는 그런 규칙이 없다.
    rules: {
      'unicorn/no-non-function-verb-prefix': 'off',
    },
  },
])
