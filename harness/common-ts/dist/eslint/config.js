import path from 'node:path';
import { validateImports } from '../core/pure/importValidation.js';
import { validateDirectoryNameOptions, validateFilenameRoleOptions, validateTestFilenameOptions, } from '../core/pure/namingValidation.js';
import { validateFactoryOptions, validateSuppressionFactoryOptions } from './configValidation.js';
import { projectTitlePatterns } from '../core/pure/commentPatterns.js';
import { validateReferencePatterns } from '../core/pure/commentValidation.js';
import { compareText } from '../core/pure/validation.js';
import plugin from './index.js';
import { validateSuppressionGrants } from '../core/pure/grants.js';
function basePathError() {
    return {
        ok: false,
        diagnostics: [
            {
                code: 'common-ts/config/basePath',
                path: '/basePath',
                message: 'basePath must be an absolute configuration directory.',
            },
        ],
    };
}
function vitestConfigError(path, message) {
    return {
        ok: false,
        diagnostics: [{ code: 'common-ts/vitest/configuration', path, message }],
    };
}
function vitestEnvironmentGlobals(environments) {
    return environments?.env?.globals;
}
export function createSuppressionConfig(input) {
    const checked = validateSuppressionFactoryOptions(input);
    if (!checked.ok)
        return checked;
    const options = checked.value;
    if (!path.isAbsolute(options.basePath))
        return basePathError();
    if (options.files.length === 0)
        return { ok: true, value: [] };
    const commentRules = options.eslintCommentsPlugin?.rules;
    if (!options.eslintCommentsPlugin ||
        [
            'no-restricted-disable',
            'require-description',
            'no-duplicate-disable',
            'no-unlimited-disable',
        ].some((name) => !Object.hasOwn(commentRules ?? {}, name)))
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/suppression/host',
                    path: '/plugins',
                    message: 'The professional ESLint comments plugin must be supplied.',
                },
            ],
        };
    const validated = validateSuppressionGrants({
        $schema: 'https://json-schema.org/draft-07/schema#',
        items: options.grants,
    });
    if (!validated.ok)
        return validated;
    const basePath = options.basePath;
    const files = [...options.files];
    const testFiles = [...options.testFiles];
    const coreRules = [
        ...new Set([
            ...(options.coreRules ?? []),
            'common-ts/no-unapproved-suppressions',
            'eslint-comments/no-use',
            'eslint-comments/no-restricted-disable',
            'eslint-comments/require-description',
            'eslint-comments/no-duplicate-disable',
            'eslint-comments/no-unlimited-disable',
            'eslint-comments/disable-enable-pair',
            'eslint-comments/no-aggregating-enable',
            'eslint-comments/no-unused-enable',
            '@typescript-eslint/ban-ts-comment',
        ]),
    ].toSorted((left, right) => left.localeCompare(right));
    const grants = validated.value.items;
    const common = {
        name: 'common-ts/suppression',
        basePath,
        files,
        ignores: [...options.ignores],
        plugins: { 'common-ts': plugin, 'eslint-comments': options.eslintCommentsPlugin },
        linterOptions: { reportUnusedDisableDirectives: 'error', reportUnusedInlineConfigs: 'error' },
        rules: {
            'common-ts/no-unapproved-suppressions': [
                'error',
                {
                    basePath,
                    grants,
                    projectKind: options.projectKind ?? 'app',
                    testFiles,
                    customTags: options.customTags ?? [],
                    coreRules,
                },
            ],
            'eslint-comments/no-unlimited-disable': 'error',
            'eslint-comments/no-restricted-disable': ['error', ...coreRules],
            'eslint-comments/require-description': ['error', { ignore: ['eslint-enable'] }],
            'eslint-comments/no-duplicate-disable': 'error',
            'eslint-comments/disable-enable-pair': ['error', { allowWholeFile: false }],
            'eslint-comments/no-aggregating-enable': 'error',
            'eslint-comments/no-unused-enable': 'error',
        },
    };
    return { ok: true, value: [common] };
}
export function createVitestConfig(input) {
    const valid = validateFactoryOptions(input, 'vitest');
    if (!valid.ok)
        return valid;
    if (!path.isAbsolute(input.basePath))
        return basePathError();
    const scope = valid.value;
    if (scope.files.length === 0)
        return { ok: true, value: [] };
    const host = input.vitestPlugin;
    if (!host?.rules?.['no-restricted-vi-methods'])
        return vitestConfigError('/vitest', 'The Vitest profile requires a supplied plugin with no-restricted-vi-methods.');
    const isGlobalsEnabled = input.globals ?? false;
    const globals = isGlobalsEnabled ? vitestEnvironmentGlobals(host.environments) : undefined;
    if (!globals && isGlobalsEnabled)
        return vitestConfigError('/vitest/globals', 'Vitest globals require the supplied public environment globals.');
    const { basePath } = scope;
    const restrictedMethods = {
        restoreAllMocks: 'Use the configured automatic mock restoration.',
        unstubAllEnvs: 'Use the configured automatic environment cleanup.',
        unstubAllGlobals: 'Use the configured automatic global cleanup.',
        ...input.restrictedMethods,
    };
    return {
        ok: true,
        value: [
            {
                name: 'common-ts/vitest/profile',
                basePath,
                files: [...scope.files],
                ignores: [...scope.ignores],
                plugins: { 'common-ts': plugin, vitest: host },
                ...(globals && { languageOptions: { globals: { ...globals } } }),
                rules: {
                    'common-ts/vitest-no-hoisted-imports': ['error', { globals: isGlobalsEnabled }],
                    'common-ts/vitest-fake-lifecycle': [
                        'error',
                        { globals: isGlobalsEnabled, globalRestoreOwner: 'vitest' },
                    ],
                    'vitest/no-restricted-vi-methods': ['error', restrictedMethods],
                },
            },
        ],
    };
}
export function createRepositoryScanConfig(input) {
    const valid = validateFactoryOptions(input, 'repositoryScan');
    if (!valid.ok)
        return valid;
    if (!path.isAbsolute(input.basePath))
        return basePathError();
    const scope = valid.value;
    if (scope.files.length === 0)
        return { ok: true, value: [] };
    return {
        ok: true,
        value: [
            {
                name: 'common-ts/repository-scan',
                basePath: scope.basePath,
                files: [...scope.files],
                ignores: [...scope.ignores],
                plugins: { 'common-ts': plugin },
                rules: { 'common-ts/no-repository-enumeration': 'error' },
            },
        ],
    };
}
export function createCommentConfig(input) {
    const valid = validateFactoryOptions(input, 'comments');
    if (!valid.ok)
        return valid;
    if (!path.isAbsolute(input.basePath))
        return basePathError();
    const patterns = validateReferencePatterns(input.patterns);
    if (!patterns.ok)
        return patterns;
    const scope = valid.value;
    const { basePath } = scope;
    const fragments = [];
    if (input.code !== false && scope.files.length > 0)
        fragments.push({
            name: 'common-ts/comments/code',
            basePath,
            files: [...scope.files],
            ignores: [...scope.ignores],
            plugins: { 'common-ts': plugin },
            rules: { 'common-ts/no-reference-patterns': ['error', { patterns: patterns.value }] },
        });
    if (input.titlePatterns) {
        if (!input.vitestPlugin?.rules?.['valid-title'])
            return {
                ok: false,
                diagnostics: [
                    {
                        code: 'common-ts/comments/configuration',
                        path: '/titlePatterns',
                        message: 'Title patterns require a supplied Vitest plugin with the valid-title rule.',
                    },
                ],
            };
        const projected = projectTitlePatterns(input.titlePatterns);
        if (!projected.ok)
            return projected;
        if ((scope.testFiles ?? []).length > 0)
            fragments.push({
                name: 'common-ts/comments/titles',
                basePath,
                files: [...(scope.testFiles ?? [])],
                ignores: [...scope.ignores],
                plugins: { vitest: input.vitestPlugin },
                rules: { 'vitest/valid-title': ['error', projected.value] },
            });
    }
    return { ok: true, value: fragments };
}
function normalizeNamingFeatures(input) {
    const checkedTests = input.tests
        ? validateTestFilenameOptions({
            ...input.tests,
            forbiddenPatterns: input.tests.forbiddenPatterns ?? [],
        })
        : undefined;
    if (checkedTests && !checkedTests.ok)
        return checkedTests;
    const checkedDirectories = input.naming?.directoryNames
        ? validateDirectoryNameOptions({
            ...input.naming.directoryNames,
            allowTestUtils: input.naming.directoryNames.allowTestUtils ?? [],
            forbiddenNames: input.naming.directoryNames.forbiddenNames ?? [],
        })
        : undefined;
    if (checkedDirectories && !checkedDirectories.ok)
        return checkedDirectories;
    const checkedRoles = input.naming?.filenameRoles
        ? validateFilenameRoleOptions({
            ...input.naming.filenameRoles,
            allowFiles: input.naming.filenameRoles.allowFiles ?? [],
        })
        : undefined;
    if (checkedRoles && !checkedRoles.ok)
        return checkedRoles;
    return {
        ok: true,
        value: {
            ...(checkedTests && { tests: checkedTests.value }),
            naming: {
                filenameCase: input.naming?.filenameCase,
                checkExportMatch: input.naming?.checkExportMatch,
                ...(checkedDirectories && { directoryNames: checkedDirectories.value }),
                ...(checkedRoles && { filenameRoles: checkedRoles.value }),
            },
        },
    };
}
export function createNamingConfig(input) {
    const valid = validateFactoryOptions(input, 'naming');
    if (!valid.ok)
        return valid;
    if (!path.isAbsolute(input.basePath))
        return basePathError();
    const features = normalizeNamingFeatures(input);
    if (!features.ok)
        return features;
    const scope = valid.value;
    const { basePath } = scope;
    const { tests, naming } = features.value;
    const fragments = [];
    const allFiles = [...scope.files];
    const productFiles = [...new Set(scope.productFiles ?? scope.files)];
    const codeIgnores = ['**/*.{test,spec}.{js,mjs,cjs,jsx,ts,mts,cts,tsx}', '**/*.d.{ts,mts,cts}'];
    function add(name, files, rules, ignores = []) {
        if (files.length === 0)
            return;
        fragments.push({
            name: `common-ts/naming/${name}`,
            basePath,
            files,
            ignores: [...scope.ignores, ...ignores],
            plugins: { 'common-ts': plugin },
            rules,
        });
    }
    if (tests)
        add('tests', allFiles, {
            'common-ts/test-filename': [
                'error',
                {
                    ...tests,
                    basePath,
                },
            ],
        });
    if (naming.directoryNames)
        add('directories', allFiles, {
            'common-ts/directory-name-case': ['error', { ...naming.directoryNames, basePath }],
        });
    if (naming.filenameRoles)
        add('roles', productFiles, {
            'common-ts/filename-role-suffix': ['error', { ...naming.filenameRoles, basePath }],
        }, codeIgnores);
    if (naming.checkExportMatch)
        add('exports', productFiles, { 'common-ts/filename-export-match': 'error' }, codeIgnores);
    if (naming.filenameCase && productFiles.length > 0) {
        if (!input.unicornPlugin?.rules?.['filename-case'])
            return {
                ok: false,
                diagnostics: [
                    {
                        code: 'common-ts/config/unicorn',
                        path: '/naming/filenameCase',
                        message: 'Filename casing requires the supplied Unicorn filename-case plugin.',
                    },
                ],
            };
        const cases = Object.fromEntries(naming.filenameCase.cases.map((name) => [name, true]));
        fragments.push({
            name: 'common-ts/naming/filename-case',
            basePath,
            files: productFiles,
            ignores: [...scope.ignores, ...codeIgnores, ...scope.filenameCaseAllowFiles],
            plugins: { unicorn: input.unicornPlugin },
            rules: {
                'unicorn/filename-case': [
                    'error',
                    { cases, checkDirectories: false, multipleFileExtensions: true },
                ],
            },
        });
    }
    return { ok: true, value: fragments };
}
export function createPathConfig(input) {
    const valid = validateFactoryOptions(input, 'paths');
    if (!valid.ok)
        return valid;
    if (!path.isAbsolute(input.basePath))
        return basePathError();
    const checkedImports = input.imports ? validateImports(input.imports) : undefined;
    if (checkedImports && !checkedImports.ok)
        return checkedImports;
    const scope = valid.value;
    const { basePath } = scope;
    const imports = checkedImports?.value;
    const fragments = [];
    const allFiles = [...scope.files];
    if (imports?.near) {
        const source = imports.aliases?.source;
        const facts = input.aliasSource;
        const aliasKeys = Object.keys(facts?.aliases ?? {});
        if (!facts ||
            !source ||
            !input.repoRoot ||
            aliasKeys.length === 0 ||
            !path.isAbsolute(input.repoRoot) ||
            source.kind !== facts.kind ||
            path.resolve(basePath, source.file) !== path.resolve(input.repoRoot, facts.file) ||
            facts.declarationFiles.length === 0 ||
            facts.declarationFiles.some((file) => !file.trim()))
            return {
                ok: false,
                diagnostics: [
                    {
                        code: 'common-ts/config/near-source',
                        path: '/imports/near',
                        message: 'Near imports require an absolute repoRoot and nonempty facts from the configured alias owner.',
                    },
                ],
            };
        if (allFiles.length > 0)
            fragments.push({
                name: 'common-ts/paths/near',
                basePath,
                files: allFiles,
                ignores: [...scope.ignores, ...imports.near.exclude],
                plugins: { 'common-ts': plugin },
                rules: {
                    'common-ts/relative-near-import': [
                        'error',
                        {
                            basePath,
                            repoRoot: input.repoRoot,
                            zones: [...imports.near.zones],
                            exclude: [...imports.near.exclude],
                            aliasKeys: aliasKeys.toSorted(compareText),
                            runtime: {
                                ...imports.near.runtime,
                                conditions: [...imports.near.runtime.conditions],
                            },
                        },
                    ],
                },
            });
    }
    if (imports?.boundaries && allFiles.length > 0)
        fragments.push({
            name: 'common-ts/paths/boundaries',
            basePath,
            files: allFiles,
            ignores: [...scope.ignores],
            plugins: { 'common-ts': plugin },
            rules: {
                'common-ts/no-far-relative-import': ['error', { ...imports.boundaries, basePath }],
            },
        });
    if (imports?.noTestUtils && (scope.productFiles ?? scope.files).length > 0)
        fragments.push({
            name: 'common-ts/paths/product',
            basePath,
            files: [...(scope.productFiles ?? scope.files)],
            ignores: [...scope.ignores, ...(scope.testFiles ?? []), ...(scope.testSupportFiles ?? [])],
            plugins: { 'common-ts': plugin },
            rules: { 'common-ts/no-test-utilities-import': ['error', { basePath }] },
        });
    return { ok: true, value: fragments };
}
