// 규칙을 끄거나 옵션을 바꾼 이유는 harness/enforce/rule-decisions.json 에 둔다.
import { defineConfig, globalIgnores, includeIgnoreFile } from 'eslint/config'
import { readFileSync } from 'node:fs'
import js from '@eslint/js'
import eslintCommentsPlugin from '@eslint-community/eslint-plugin-eslint-comments'
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments/configs'
import vitest from '@vitest/eslint-plugin'
import prettier from 'eslint-config-prettier/flat'
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript'
import { importX } from 'eslint-plugin-import-x'
import regexp from 'eslint-plugin-regexp'
import sonarjs from 'eslint-plugin-sonarjs'
import unicorn from 'eslint-plugin-unicorn'
import tseslint, { plugin as tsPlugin } from 'typescript-eslint'
import commonTs from '@sas/eslint-plugin-common-ts'
import {
  collectAliasSource,
  loadCommentPatterns,
  loadFilenameTokens,
  loadFolderFilenameCase,
} from '@sas/eslint-plugin-common-ts/core'
import { validateSuppressionGrants } from '@sas/eslint-plugin-common-ts/core/pure'
import {
  createCommentConfig,
  createNamingConfig,
  createPathConfig,
  createSuppressionConfig,
  createVitestConfig,
} from '@sas/eslint-plugin-common-ts/eslint/config'

// 공용 하네스 조각의 입력이다. 승인 파일은 harness/enforce/ 에 두고, 읽지 못하면 진단과 함께 멈춘다.
const basePath = import.meta.dirname
const enforcePolicy = (name: string): URL => new URL(`harness/enforce/${name}`, import.meta.url)
const roots = ['./scripts', './harness']
const code = ['{scripts,harness}/**/*.ts']
const tests = ['{scripts,harness}/**/*.test.ts']
const testSupport = ['{scripts,harness}/test-utils/**/*.ts']

const aliasOwner = { kind: 'packageImports', file: 'package.json' } as const
const aliasSource = await collectAliasSource({ repoRoot: basePath, basePath, source: aliasOwner })
if (!aliasSource.ok) throw new Error(JSON.stringify(aliasSource.diagnostics))
const commentPolicy = loadCommentPatterns({
  additionalFile: enforcePolicy('comment-restrictions.project.json'),
})
if (!commentPolicy.ok) throw new Error(JSON.stringify(commentPolicy.diagnostics))
const filenameTokens = loadFilenameTokens({
  additionalFile: enforcePolicy('filename-tokens.project.json'),
})
if (!filenameTokens.ok) throw new Error(JSON.stringify(filenameTokens.diagnostics))
const folderFilenameCase = loadFolderFilenameCase()
if (!folderFilenameCase.ok) throw new Error(JSON.stringify(folderFilenameCase.diagnostics))
const referencePatterns = commentPolicy.value

const basePolicyConfig = [
  createNamingConfig({
    basePath,
    files: code,
    folderFilenameCase: folderFilenameCase.value,
    filenameTokens: filenameTokens.value,
    tests: { extensions: ['ts'] },
    naming: {
      filenameCase: { cases: ['camelCase'] },
      directoryNames: {
        roots,
        allowTestUtils: ['{scripts,harness}/test-utils'],
        forbiddenNames: ['utils', 'util', 'common', 'misc'],
      },
      filenameRoles: { allowFiles: [] },
      checkExportMatch: true,
    },
    unicornPlugin: unicorn,
  }),
  createPathConfig({
    basePath,
    files: code,
    testFiles: tests,
    testSupportFiles: testSupport,
    repoRoot: basePath,
    aliasSource: aliasSource.value,
    imports: {
      boundaries: { zones: roots, aliasHint: 'a package import such as #scripts/lib/parse' },
      near: {
        zones: roots,
        exclude: [],
        runtime: { kind: 'rawNodeTS', conditions: [], preserveSymlinks: false },
      },
      noTestUtils: true,
      aliases: { source: aliasOwner, tools: [{ kind: 'node', file: 'package.json' }] },
    },
  }),
  createCommentConfig({
    basePath,
    files: code,
    patterns: referencePatterns,
    testFiles: tests,
    titlePatterns: [
      ...referencePatterns,
      {
        id: 'unresolved-title-format',
        regex: '%p',
        message: 'Use a resolved descriptive test title.',
      },
    ],
    vitestPlugin: vitest,
  }),
  createVitestConfig({ basePath, files: tests, globals: false, vitestPlugin: vitest }),
].flatMap((result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
  return result.value
})

const grantTable: unknown = JSON.parse(readFileSync(enforcePolicy('inline.grants.json'), 'utf8'))
const validatedGrants = validateSuppressionGrants(grantTable)
if (!validatedGrants.ok) throw new Error(JSON.stringify(validatedGrants.diagnostics))
const suppressionPolicy = createSuppressionConfig({
  basePath,
  files: code,
  testFiles: tests,
  grants: validatedGrants.value.items,
  projectKind: 'app',
  coreRules: [
    ...new Set([
      ...basePolicyConfig.flatMap((fragment) => Object.keys(fragment.rules ?? {})),
      '@eslint-community/eslint-comments/no-use',
    ]),
  ],
  eslintCommentsPlugin,
})
if (!suppressionPolicy.ok) throw new Error(JSON.stringify(suppressionPolicy.diagnostics))

const nativeTypeScriptOptions = {
  minimumDescriptionLength: 10,
  'ts-ignore': true,
  'ts-nocheck': true,
  'ts-check': false,
  'ts-expect-error': 'allow-with-description',
}

export default defineConfig(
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
    'harness/common-ts/',
    'harness/common-hooks/',
    'harness/common-scripts/',
  ]),
  {
    name: 'sas-wiki/base',
    files: ['**/*.{js,mjs,ts}'],
    extends: [
      js.configs.recommended,
      unicorn.configs.recommended,
      sonarjs.configs.recommended,
      regexp.configs['flat/recommended'],
      importX.flatConfigs.recommended,
      eslintComments.recommended,
    ],
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
      reportUnusedInlineConfigs: 'error',
    },
    rules: {
      'no-undef': 'off',
      'import-x/default': 'off',
      'import-x/export': 'off',
      'import-x/namespace': 'off',
      'import-x/no-named-as-default-member': 'off',
      'unicorn/consistent-boolean-name': 'off',
      'unicorn/expiring-todo-comments': 'off',
      'unicorn/filename-case': [
        'error',
        { cases: { camelCase: true }, checkDirectories: false, multipleFileExtensions: true },
      ],
      'unicorn/name-replacements': [
        'error',
        {
          replacements: {
            arg: false,
            args: false,
            ctx: false,
            dev: false,
            dir: false,
            dirs: false,
            doc: false,
            docs: false,
            env: false,
            envs: false,
            i: false,
            idx: false,
            opts: false,
            pkg: false,
            prod: false,
            ref: false,
            refs: false,
            rel: false,
            repo: false,
            temp: false,
            tmp: false,
            util: false,
            utils: false,
          },
        },
      ],
      'unicorn/no-abusive-eslint-disable': 'off',
      'unicorn/no-asterisk-prefix-in-documentation-comments': 'off',
      'unicorn/no-barrel-files': 'error',
      'unicorn/no-duplicate-logical-operands': 'off',
      'unicorn/no-exports-in-scripts': 'off',
      'unicorn/no-negated-comparison': 'off',
      'unicorn/no-null': 'off',
      'unicorn/prefer-number-is-safe-integer': 'off',
      'unicorn/single-line-block-comment-style': ['error', 'single-line'],
      'sonarjs/concise-regex': 'off',
      'sonarjs/duplicates-in-character-class': 'off',
      'sonarjs/generator-without-yield': 'off',
      'sonarjs/no-alphabetical-sort': 'off',
      'sonarjs/no-collection-size-mischeck': 'off',
      'sonarjs/no-control-regex': 'off',
      'sonarjs/no-delete-var': 'off',
      'sonarjs/no-empty-alternatives': 'off',
      'sonarjs/no-empty-character-class': 'off',
      'sonarjs/no-empty-group': 'off',
      'sonarjs/no-extra-arguments': 'off',
      'sonarjs/no-fallthrough': 'off',
      'sonarjs/no-invalid-regexp': 'off',
      'sonarjs/no-misleading-array-reverse': 'off',
      'sonarjs/no-misleading-character-class': 'off',
      'sonarjs/no-primitive-wrappers': 'off',
      'sonarjs/no-regex-spaces': 'off',
      'sonarjs/no-unused-vars': 'off',
      'sonarjs/no-useless-catch': 'off',
      'sonarjs/prefer-regexp-exec': 'off',
      'sonarjs/prefer-single-boolean-return': 'off',
      'sonarjs/single-char-in-character-classes': 'off',
      'sonarjs/single-character-alternation': 'off',
      'sonarjs/slow-regex': 'off',
      'sonarjs/super-linear-regex': 'off',
      'sonarjs/unused-import': 'off',
    },
  },
  {
    name: 'sas-wiki/typescript',
    files: ['**/*.ts'],
    extends: [
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      importX.flatConfigs.typescript,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { '@typescript-eslint': tsPlugin },
    settings: {
      'import-x/resolver-next': [
        createTypeScriptImportResolver({
          project: './tsconfig.json',
          extensionAlias: { '.js': ['.js'], '.ts': ['.ts'] },
          fullySpecified: true,
        }),
      ],
    },
    rules: {
      'no-fallthrough': 'off',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { fixStyle: 'separate-type-imports' },
      ],
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'default', format: ['camelCase'], leadingUnderscore: 'allow' },
        { selector: 'import', format: null },
        {
          selector: 'variable',
          format: ['camelCase', 'UPPER_CASE', 'PascalCase'],
          leadingUnderscore: 'allow',
        },
        { selector: 'typeLike', format: ['PascalCase'] },
        {
          selector: ['objectLiteralProperty', 'objectLiteralMethod', 'typeProperty', 'typeMethod'],
          format: null,
        },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-unsafe-type-assertion': 'error',
      '@typescript-eslint/only-throw-error': 'error',
      '@typescript-eslint/require-array-sort-compare': 'error',
      'sonarjs/deprecation': 'off',
      'sonarjs/no-array-delete': 'off',
      'sonarjs/no-duplicate-in-composite': 'off',
      'sonarjs/no-gratuitous-expressions': 'off',
      'sonarjs/no-useless-intersection': 'off',
      'unicorn/no-for-loop': 'off',
      'unicorn/no-static-only-class': 'off',
      'unicorn/no-this-assignment': 'off',
      'unicorn/no-unnecessary-await': 'off',
      'unicorn/no-unnecessary-boolean-comparison': 'off',
      'unicorn/no-useless-coercion': 'off',
      'unicorn/no-useless-template-literals': 'off',
      'unicorn/prefer-logical-operator-over-ternary': 'off',
      'unicorn/prefer-string-starts-ends-with': 'off',
      'unicorn/require-array-sort-compare': 'off',
    },
  },
  {
    name: 'sas-wiki/legacy-shells',
    files: ['scripts/*.mjs'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { parserOptions: { projectService: false } },
  },
  {
    name: 'sas-wiki/tests',
    files: ['**/__tests__/**/*.ts'],
    extends: [vitest.configs.recommended],
    rules: {
      'vitest/expect-expect': ['error', { assertFunctionNames: ['expect', 'expectSeamPresent'] }],
      'vitest/no-disabled-tests': 'error',
      'vitest/valid-expect': ['error', { maxArgs: 2 }],
      'vitest/warn-todo': 'error',
      'sonarjs/assertions-in-tests': 'off',
      'sonarjs/no-duplicate-test-title': 'off',
      'sonarjs/no-empty-test-title': 'off',
      'sonarjs/no-exclusive-tests': 'off',
      'sonarjs/no-interpolation-in-inline-snapshots': 'off',
      'sonarjs/no-skipped-tests': 'off',
      'sonarjs/synchronous-suite-callback': 'off',
    },
  },
  {
    name: 'sas-wiki/test-support',
    files: ['{scripts,harness}/**/__tests__/**/*.ts', '{scripts,harness}/test-utils/**/*.ts'],
    rules: {
      'sonarjs/no-os-command-from-path': 'off',
      'unicorn/no-top-level-assignment-in-function': 'off',
    },
  },
  {
    name: 'sas-wiki/schema-keywords',
    files: ['scripts/lib/__tests__/schemaValidator.test.ts'],
    rules: { 'unicorn/no-thenable': 'off' },
  },
  {
    name: 'sas-wiki/temp-file-names',
    files: ['scripts/lib/atomic.ts'],
    rules: { 'sonarjs/pseudo-random': 'off' },
  },
  {
    name: 'sas-wiki/git-runner',
    files: ['scripts/lib/git.ts'],
    rules: { 'sonarjs/no-os-command-from-path': 'off' },
  },
  {
    name: 'sas-wiki/import-zones',
    files: ['{scripts,harness}/**/*.ts'],
    rules: {
      'import-x/no-restricted-paths': [
        'error',
        {
          basePath: import.meta.dirname,
          zones: [
            {
              target: './scripts',
              from: './harness',
              message: '기능·기능 테스트는 하네스를 import 하지 않는다',
            },
            {
              target: ['./scripts/*.ts', './scripts/lib/*.ts'],
              from: [
                './scripts/__tests__',
                './scripts/lib/__tests__',
                './scripts/lib/__fixtures__',
              ],
              message: '제품 코드에서 테스트 자산을 import 하지 않는다',
            },
            {
              target: './harness/!(test-utils)/*.ts',
              from: './harness/*/__tests__/**',
              message: '하네스 제품 코드에서 테스트 자산을 import 하지 않는다',
            },
            {
              target: ['./scripts/test-utils/**', './harness/test-utils/**'],
              from: ['./**/__tests__/**'],
              message: 'test-utils 는 테스트를 import 하지 않는다',
            },
            {
              target: './**/__tests__/**',
              from: './**/*.test.ts',
              message: '테스트끼리 import 하지 않는다. 공유는 test-utils',
            },
          ],
        },
      ],
    },
  },
  {
    name: 'sas-wiki/env-boundary',
    files: ['scripts/*.ts', 'scripts/lib/*.ts', 'harness/wiki-documents/*.ts'],
    // CLI 진입점은 환경을 읽는 경계다. 읽은 값은 main 의 옵션으로 넘긴다.
    ignores: [
      'scripts/checkDocIds.ts',
      'scripts/lib/parseVault.ts',
      'scripts/prePushSandbox.ts',
      'scripts/testSandbox.ts',
    ],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message: 'process.env 는 경계 모듈에서만 읽고 타입이 있는 값으로 넘긴다.',
        },
      ],
    },
  },
  {
    name: 'sas-wiki/generated-at-arity',
    files: ['scripts/lib/parseVault.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "FunctionDeclaration[id.name='deriveGeneratedAt'][params.length!=1]",
          message:
            'generatedAt 은 문서만 입력으로 받는다. items 를 다시 받으면 억제된 항목의 시각이 새어 나간다.',
        },
        {
          selector: "CallExpression[callee.name='deriveGeneratedAt'][arguments.length!=1]",
          message: 'generatedAt 은 문서만 입력으로 받는다. items 를 다시 넘기지 않는다.',
        },
      ],
    },
  },
  { ...prettier, name: 'sas-wiki/prettier', files: ['**/*.{js,mjs,ts}'] },
  {
    name: 'sas-wiki/prettier-tail',
    files: ['**/*.{js,mjs,ts}'],
    rules: { 'no-unexpected-multiline': 'error' },
  },
  ...basePolicyConfig,
  ...suppressionPolicy.value,
  {
    name: 'sas-wiki/native-comments',
    files: code,
    rules: {
      '@eslint-community/eslint-comments/no-use': [
        'error',
        { allow: ['eslint-disable-next-line'] },
      ],
      // 공용 억제 조각이 같은 규칙을 eslint-comments 이름으로 켠다. 같은 주석이 두 번 보고되지 않게
      // 공용 범위에서는 프리셋 쪽을 끈다. 범위 밖 파일에는 프리셋 규칙이 그대로 남는다.
      '@eslint-community/eslint-comments/disable-enable-pair': 'off',
      '@eslint-community/eslint-comments/no-aggregating-enable': 'off',
      '@eslint-community/eslint-comments/no-duplicate-disable': 'off',
      '@eslint-community/eslint-comments/no-unlimited-disable': 'off',
      '@eslint-community/eslint-comments/no-unused-enable': 'off',
    },
  },
  {
    name: 'sas-wiki/native-typescript-product',
    files: code,
    ignores: tests,
    rules: {
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          ...nativeTypeScriptOptions,
          'ts-expect-error': {
            descriptionFormat: String.raw`^\s*(?::\s*)?\[approval:[^\s\[\]]+\][ \t]+(?=\S.{9,}$)\S(?:.*\S)?$`,
          },
        },
      ],
    },
  },
  {
    name: 'sas-wiki/native-typescript-tests',
    files: tests,
    rules: { '@typescript-eslint/ban-ts-comment': ['error', nativeTypeScriptOptions] },
  },
  {
    name: 'sas-wiki/explicit-common',
    files: ['**/*.{js,mjs,ts}'],
    plugins: { 'common-ts': commonTs },
    rules: {
      'common-ts/prefer-package-imports': 'off',
      'import-x/no-nodejs-modules': 'off',
    },
  },
  {
    // tsconfig paths 대신 package.json imports 를 쓰는지 본다. 저장소 설정을 한 번만 검사하도록 설정 파일에만 건다.
    name: 'sas-wiki/alias-preference',
    files: ['eslint.config.ts'],
    rules: { 'common-ts/prefer-package-imports': 'error' },
  },
  // 아래 sas-wiki/adoption-pending-* 블록은 공용 규칙을 켤 때 이미 있던 위반만 그 파일에서 끈다.
  // 위반을 고친 파일은 목록에서 빼고, 목록이 비면 블록을 지운다.
  {
    name: 'sas-wiki/adoption-pending-reference-patterns',
    files: [
      'scripts/__tests__/build.artifactPaths.test.ts',
      'scripts/__tests__/build.chain.test.ts',
      'scripts/__tests__/build.contract.test.ts',
      'scripts/__tests__/build.conventionScope.test.ts',
      'scripts/__tests__/build.envFilter.test.ts',
      'scripts/__tests__/build.feedSurvival.test.ts',
      'scripts/__tests__/build.frontmatterId.test.ts',
      'scripts/__tests__/build.ignoreFeeds.test.ts',
      'scripts/__tests__/build.ignoreMediation.test.ts',
      'scripts/__tests__/build.payloads.test.ts',
      'scripts/__tests__/build.summaryOutput.test.ts',
      'scripts/__tests__/build.uuidv7.test.ts',
      'scripts/__tests__/build.vault.test.ts',
      'scripts/__tests__/build.vaultRoot.test.ts',
      'scripts/__tests__/cli.contract.test.ts',
      'scripts/__tests__/cli.entrypoints.test.ts',
      'scripts/__tests__/cli.envEnum.test.ts',
      'scripts/__tests__/cursor.cli.contract.test.ts',
      'scripts/__tests__/deadValues.guard.test.ts',
    ],
    rules: { 'common-ts/no-reference-patterns': 'off' },
  },
  {
    name: 'sas-wiki/adoption-pending-test-titles',
    files: [
      'scripts/__tests__/build.chain.test.ts',
      'scripts/__tests__/build.contract.test.ts',
      'scripts/__tests__/build.envFilter.test.ts',
      'scripts/__tests__/build.feedSurvival.test.ts',
      'scripts/__tests__/build.ignoreMediation.test.ts',
      'scripts/__tests__/build.summaryOutput.test.ts',
      'scripts/__tests__/cli.contract.test.ts',
      'scripts/__tests__/cursor.cli.contract.test.ts',
      'scripts/__tests__/deadValues.guard.test.ts',
    ],
    rules: { 'vitest/valid-title': ['error', {}] },
  },
  {
    name: 'sas-wiki/adoption-pending-test-filenames',
    files: [
      'harness/wiki-documents/__tests__/documentIntegrity.schema.contract.test.ts',
      'scripts/__tests__/cursor.cli.contract.test.ts',
      'scripts/lib/__tests__/derive.render.seam.test.ts',
    ],
    rules: { 'common-ts/test-filename': 'off' },
  },
  {
    name: 'sas-wiki/adoption-pending-test-kinds',
    files: tests,
    rules: { 'common-ts/test-filename-kind': 'off' },
  },
  {
    name: 'sas-wiki/adoption-pending-vitest-lifecycle',
    files: ['scripts/__tests__/cli.entrypoints.test.ts'],
    rules: { 'common-ts/vitest-fake-lifecycle': 'off' },
  },
)
