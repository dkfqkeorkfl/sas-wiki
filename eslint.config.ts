// 규칙을 끄거나 옵션을 바꾼 이유는 harness/enforce/rule-decisions.json 에 둔다.
import { defineConfig, globalIgnores, includeIgnoreFile } from 'eslint/config'
import js from '@eslint/js'
import markdown from '@eslint/markdown'
import eslintCommentsPlugin from '@eslint-community/eslint-plugin-eslint-comments'
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments/configs'
import vitest from '@vitest/eslint-plugin'
import prettier from 'eslint-config-prettier/flat'
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript'
import { importX } from 'eslint-plugin-import-x'
import jsonc from 'eslint-plugin-jsonc'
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
// 아래 named export 는 harness/enforce/__tests__ 의 집행 테스트가 같은 범위·이름 규칙으로 공용 check 를 돌리려고 읽는다.
export const code = ['{scripts,harness}/**/*.ts']
export const tests = ['{scripts,harness}/**/*.test.ts']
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
export const testFilenameRules = {
  extensions: ['ts' as const],
  nameCases: ['camelCase' as const],
  roleSuffixes: filenameTokens.value.names,
  forbiddenPatterns: filenameTokens.value.restricted,
}
const folderFilenameCase = loadFolderFilenameCase()
if (!folderFilenameCase.ok) throw new Error(JSON.stringify(folderFilenameCase.diagnostics))
const referencePatterns = commentPolicy.value

const basePolicyConfig = [
  createNamingConfig({
    basePath,
    files: code,
    folderFilenameCase: folderFilenameCase.value,
    filenameTokens: filenameTokens.value,
    tests: { extensions: testFilenameRules.extensions },
    naming: {
      filenameCase: { cases: testFilenameRules.nameCases },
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

const suppressionPolicy = createSuppressionConfig({
  basePath,
  files: code,
  eslintCommentsPlugin,
})
if (!suppressionPolicy.ok) throw new Error(JSON.stringify(suppressionPolicy.diagnostics))
export const commonPolicyConfig = [...basePolicyConfig, ...suppressionPolicy.value]

const nativeTypeScriptOptions = {
  minimumDescriptionLength: 10,
  'ts-ignore': true,
  'ts-nocheck': true,
  'ts-check': false,
  'ts-expect-error': 'allow-with-description',
}

// 같은 규칙을 여러 설정 블록이 겹쳐 켜면 뒤 블록이 앞 블록의 옵션을 통째로 덮는다. 병합이 필요한 규칙의
// 항목은 상수로 두고 해당하는 모든 블록이 이 상수를 함께 쓴다.
const mountDetectionPaths = [
  {
    name: 'node:fs',
    importNames: ['statfs', 'statfsSync'],
    message:
      '테스트 사본 동기화는 common-ts replica sync 를 사용하고 사본 안에서 pnpm exec 로 도구를 실행한다.',
  },
  {
    name: 'node:fs/promises',
    importNames: ['statfs'],
    message:
      '테스트 사본 동기화는 common-ts replica sync 를 사용하고 사본 안에서 pnpm exec 로 도구를 실행한다.',
  },
]
const removedBuiltinMessage =
  '삭제한 계산 모듈이 쓰던 내장 모듈이다. 제품 코드와 테스트에서 다시 쓰지 않는다.'
const removedBuiltinDynamicImport = {
  selector: "ImportExpression[source.value='node:crypto']",
  message: removedBuiltinMessage,
}

export default defineConfig(
  includeIgnoreFile(`${import.meta.dirname}/.gitignore`),
  globalIgnores([
    'wiki/',
    'sas-devc/',
    // 끝난 작업의 기획 문서를 모아 둔 보관 폴더라 검사하지 않는다.
    'docs/prds/_archive/',
    // 리서치 프롬프트 원고라 .prettierignore 와 같이 검사에서 뺀다. 문서 하나가 H1 을 여러 번 쓰는 구성이다.
    'docs/금융 리서치/',
    // 읽기 실패를 보려고 일부러 닫지 않은 입력이다(.prettierignore 와 같은 이유).
    'scripts/lib/__fixtures__/artifact/truncated.json',
    '.claude/',
    '.codex/',
    '.agents/',
    '.devcontainer/',
    '.serena/',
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
      // 순환 import 는 lint:strict 게이트에서만 --rule 로 켠다. 평소 lint 에 넣으면 그래프 탐색 비용이 매번 든다.
      'import-x/no-cycle': ['off', { ignoreExternal: true }],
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
    name: 'sas-wiki/heading-ids-globals',
    files: ['scripts/lib/headingIds.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'process', message: '제목 ID는 호출자가 넘긴 제목 평문으로 계산한다.' },
        { name: 'require', message: '허용된 모듈은 ESM import로 불러온다.' },
        {
          name: 'globalThis',
          message: '제목 처리에 필요한 상태는 함수 인자나 slugger 인스턴스에 둔다.',
        },
      ],
    },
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
              target: ['./scripts/*.ts', './scripts/lib/*.ts'],
              from: './scripts/lib/headingIds.ts',
              message:
                '제목 id 공개 모듈은 소비자·검사용이다. 조회 경로(CLI·parse·derive·parseVault)에서 import 하지 않는다',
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
    ignores: ['scripts/checkDocIds.ts', 'scripts/lib/parseVault.ts'],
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
    name: 'sas-wiki/mount-detection',
    files: ['{scripts,harness}/**/*.ts'],
    // 테스트 스크립트는 common-ts replica sync 로 항상 사본에서 실행한다. 저장소 코드가
    // 따로 판정하면 실행 경로가 둘로 갈린다.
    rules: {
      'no-restricted-imports': ['error', { paths: mountDetectionPaths }],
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
        removedBuiltinDynamicImport,
      ],
    },
  },
  {
    // 하네스(harness/)는 이 내장 모듈을 쓰므로 scripts/ 로 범위를 좁힌다. 위 두 블록과 규칙이 겹쳐 뒤 블록의
    // 옵션이 앞 블록을 덮으므로 마운트 판정 항목을 함께 싣는다(선택자는 아래 동적 import 블록과 parseVault 블록이 싣는다).
    name: 'sas-wiki/removed-builtin-module',
    files: ['scripts/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [...mountDetectionPaths, { name: 'node:crypto', message: removedBuiltinMessage }],
        },
      ],
    },
  },
  {
    name: 'sas-wiki/removed-builtin-module-dynamic',
    files: ['scripts/**/*.ts'],
    // parseVault.ts 는 위 generated-at-arity 블록이 같은 선택자를 이미 싣는다.
    ignores: ['scripts/lib/parseVault.ts'],
    rules: { 'no-restricted-syntax': ['error', removedBuiltinDynamicImport] },
  },
  { ...prettier, name: 'sas-wiki/prettier', files: ['**/*.{js,mjs,ts}'] },
  {
    name: 'sas-wiki/prettier-tail',
    files: ['**/*.{js,mjs,ts}'],
    rules: { 'no-unexpected-multiline': 'error' },
  },
  ...commonPolicyConfig,
  {
    name: 'sas-wiki/native-comments',
    files: code,
    rules: {
      '@eslint-community/eslint-comments/no-use': [
        'error',
        { allow: ['eslint-disable-next-line', 'eslint-disable', 'eslint-enable'] },
      ],
      // 공용 억제 조각이 같은 규칙을 eslint-comments 이름으로 켠다. 같은 주석이 두 번 보고되지 않게
      // 공용 범위에서는 프리셋 쪽을 끈다. 범위 밖 파일에는 프리셋 규칙이 그대로 남는다. 공용 조각이
      // 이름 충돌을 풀면(sas-devc #84) 이 다섯 줄과 주석을 지운다.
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
            descriptionFormat: String.raw`^\s*(?::\s*)?--[ \t]+[A-Za-z0-9_-]+;[ \t]+(?=\S.{9,}$)\S(?:.*\S)?$`,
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
  {
    name: 'sas-wiki/json-duplicate-keys',
    files: ['{scripts,harness}/**/*.json', '*.json'],
    // lint:strict 는 CLI 에서 모든 검사 대상 파일에 import-x/no-cycle 을 켜므로 JSON 에도 이 플러그인이 필요하다.
    plugins: { jsonc, 'import-x': importX },
    language: 'jsonc/x',
    // JSON.parse 는 같은 키의 마지막 값만 남겨, 키가 겹치면 데이터가 조용히 사라진다.
    // JSON 에는 import 가 없지만 명시적 규칙 결정 검사는 이 플러그인의 설정을 요구한다.
    rules: { 'jsonc/no-dupe-keys': 'error', 'import-x/no-nodejs-modules': 'off' },
  },
  {
    name: 'sas-wiki/markdown',
    files: ['**/*.md'],
    // 권장 규칙 no-missing-label-refs 는 GitHub 이 열지 못하는 [[위키링크]] 도 잡는다.
    extends: [markdown.configs.recommended],
    // lint:strict 는 CLI 에서 모든 검사 대상 파일에 import-x/no-cycle 을 켜므로 Markdown 에도 이 플러그인이 필요하다.
    plugins: { 'import-x': importX },
    language: 'markdown/gfm',
    languageOptions: { frontmatter: 'yaml' },
    rules: { 'import-x/no-nodejs-modules': 'off' },
  },
  {
    name: 'sas-wiki/memory-markdown',
    files: ['docs/memory/**/*.md'],
    // 메모리 문서는 frontmatter 에 제목을 두고 본문에 같은 H1 을 둔다.
    rules: { 'markdown/no-multiple-h1': ['error', { frontmatterTitle: '' }] },
  },
)
