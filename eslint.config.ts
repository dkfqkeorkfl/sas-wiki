// 측정·도입 단계의 타입 인식 설정이다. 아직 git 훅·CI 게이트에 연결하지 않으며 개별 규칙은 추후 규칙 결정표로 정한다.
import { defineConfig, globalIgnores, includeIgnoreFile } from 'eslint/config'
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import unicorn from 'eslint-plugin-unicorn'
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments/configs'
import importX from 'eslint-plugin-import-x'
import vitest from '@vitest/eslint-plugin'

export const typed = defineConfig([
  includeIgnoreFile(`${import.meta.dirname}/.gitignore`),
  globalIgnores([
    'wiki/',
    'sas-devc/',
    'docs/',
    '.claude/',
    '.codex/',
    '.agents/',
    '.devcontainer/',
    '.serena/',
    '.cc-suite/',
  ]),
  {
    files: ['**/*.{js,mjs,ts}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.strictTypeChecked,
      ...tseslint.configs.stylisticTypeChecked,
      unicorn.configs.recommended,
      eslintComments.recommended,
      importX.flatConfigs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-undef': 'off',
      '@typescript-eslint/no-unsafe-type-assertion': 'error',
    },
  },
  {
    files: ['**/__tests__/**/*.{js,mjs,ts}', '**/*.test.{js,mjs,ts}'],
    extends: [vitest.configs.recommended],
  },
])

export default typed
