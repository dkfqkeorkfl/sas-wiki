import { featureDefinitions, filenameTokensSchema, namingOptionsSchema, testFilenameLayoutOptionsSchema, } from '../core/pure/featureSchemas.js';
import { normalizedPatterns } from '../core/pure/paths.js';
import { filenameTokenDiagnostics } from '../core/pure/filenameTokens.js';
import { folderCaseEntries, folderCaseDiagnostics, validateFolderCaseEntries, } from '../core/pure/folderFilenameCase.js';
import { createValidator, jsonPointerPath, schemaDiagnostics, sortDiagnostics, } from '../core/pure/validation.js';
const scopeProperties = {
    basePath: { type: 'string', minLength: 1 },
    files: { $ref: '#/definitions/pathPatterns' },
    ignores: { $ref: '#/definitions/pathPatterns' },
};
const hostSchema = { type: 'object' };
const scopes = {
    vitest: {
        globals: { type: 'boolean' },
        restrictedMethods: {
            type: 'object',
            propertyNames: { minLength: 1, pattern: '^[^\0]+$' },
            additionalProperties: { type: ['string', 'null'] },
        },
        vitestPlugin: hostSchema,
    },
    comments: {
        patterns: { $ref: '#/definitions/referencePatterns' },
        titlePatterns: { $ref: '#/definitions/referencePatterns' },
        code: { type: 'boolean' },
        testFiles: { $ref: '#/definitions/pathPatterns' },
        vitestPlugin: hostSchema,
    },
    naming: {
        productFiles: { $ref: '#/definitions/pathPatterns' },
        folderFilenameCase: { $ref: '#/definitions/folderFilenameCase' },
        tests: testFilenameLayoutOptionsSchema,
        filenameTokens: filenameTokensSchema,
        naming: namingOptionsSchema,
        unicornPlugin: hostSchema,
    },
    paths: {
        productFiles: { $ref: '#/definitions/pathPatterns' },
        testFiles: { $ref: '#/definitions/pathPatterns' },
        testSupportFiles: { $ref: '#/definitions/pathPatterns' },
        imports: { $ref: '#/definitions/imports' },
        repoRoot: { type: 'string' },
        aliasSource: {
            type: 'object',
            additionalProperties: false,
            required: ['kind', 'file', 'aliases', 'declarationFiles'],
            properties: {
                kind: { enum: ['tsconfig', 'packageImports'] },
                file: { type: 'string', minLength: 1 },
                aliases: { type: 'object' },
                declarationFiles: {
                    type: 'array',
                    minItems: 1,
                    uniqueItems: true,
                    items: { type: 'string', minLength: 1 },
                },
            },
        },
    },
};
function scopeValidator(kind) {
    return createValidator({
        type: 'object',
        additionalProperties: false,
        required: [
            'basePath',
            'files',
            ...(kind === 'comments' ? ['patterns'] : []),
            ...(kind === 'naming' ? ['folderFilenameCase'] : []),
        ],
        properties: { ...scopeProperties, ...scopes[kind] },
        definitions: featureDefinitions,
    });
}
const validators = {
    vitest: scopeValidator('vitest'),
    comments: scopeValidator('comments'),
    naming: scopeValidator('naming'),
    paths: scopeValidator('paths'),
};
const hasSuppressionOptions = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['basePath', 'files', 'grants'],
    properties: {
        ...scopeProperties,
        grants: { type: 'array', items: { type: 'object' } },
        projectKind: { enum: ['app', 'library'] },
        testFiles: { $ref: '#/definitions/pathPatterns' },
        customTags: { type: 'array', items: { type: 'string', minLength: 1 } },
        coreRules: { type: 'array', items: { type: 'string', minLength: 1 } },
        eslintCommentsNamespace: {
            type: 'string',
            pattern: '^(?:@?[\\w.-]+|@[\\w.-]+/[\\w.-]+)$',
            not: { const: 'common-ts' },
        },
        eslintCommentsPlugin: hostSchema,
    },
    definitions: featureDefinitions,
});
export function validateSuppressionFactoryOptions(input) {
    if (!hasSuppressionOptions(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasSuppressionOptions.errors, 'common-ts/config/options'),
        };
    const diagnostics = [];
    const files = normalizedPatterns(input.files, '/files', diagnostics);
    const ignores = normalizedPatterns(input.ignores, '/ignores', diagnostics);
    const testFiles = normalizedPatterns(input.testFiles, '/testFiles', diagnostics);
    return diagnostics.length > 0
        ? { ok: false, diagnostics: sortDiagnostics(diagnostics) }
        : { ok: true, value: { ...input, files, ignores, testFiles } };
}
function testNameCaseDiagnostics(input) {
    if (input.tests === undefined)
        return [];
    const diagnostics = [];
    const cases = input.naming?.filenameCase?.cases ?? [];
    for (const [index, format] of cases.entries())
        if (format === 'snakeCase')
            diagnostics.push({
                code: 'common-ts/config/options',
                path: `/naming/filenameCase/cases/${String(index)}`,
                message: 'Test filename targets support camelCase, pascalCase, or kebabCase; snakeCase is incompatible.',
            });
    return diagnostics;
}
function folderFilenameCaseDiagnostics(input) {
    const diagnostics = [];
    for (const entry of folderCaseEntries(input)) {
        const checked = validateFolderCaseEntries([entry]);
        if (!checked.ok)
            diagnostics.push(...checked.diagnostics.map((diagnostic) => ({
                ...diagnostic,
                code: 'common-ts/config/options',
                path: jsonPointerPath('/folderFilenameCase', entry.folder),
            })));
    }
    if (diagnostics.length > 0)
        return diagnostics;
    return folderCaseDiagnostics(input).map((diagnostic) => ({
        ...diagnostic,
        code: 'common-ts/config/options',
        path: `/folderFilenameCase${diagnostic.path}`,
    }));
}
export function validateFactoryOptions(input, kind) {
    const validator = validators[kind];
    if (!validator(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(validator.errors, 'common-ts/config/options'),
        };
    const diagnostics = [];
    if (kind === 'naming')
        diagnostics.push(...testNameCaseDiagnostics(input));
    if (kind === 'naming' && input.folderFilenameCase !== undefined)
        diagnostics.push(...folderFilenameCaseDiagnostics(input.folderFilenameCase));
    if (kind === 'naming' &&
        (input.tests !== undefined || input.naming?.filenameRoles !== undefined) &&
        input.filenameTokens === undefined)
        diagnostics.push({
            code: 'common-ts/config/options',
            path: '/filenameTokens',
            message: 'Provide filenameTokens when configuring tests or filename roles.',
        });
    if (kind === 'naming' && input.filenameTokens !== undefined)
        diagnostics.push(...filenameTokenDiagnostics(input.filenameTokens).map((diagnostic) => ({
            ...diagnostic,
            code: 'common-ts/config/options',
            path: `/filenameTokens${diagnostic.path}`,
        })));
    const value = {
        basePath: input.basePath,
        files: normalizedPatterns(input.files, '/files', diagnostics),
        ignores: normalizedPatterns(input.ignores, '/ignores', diagnostics),
        filenameCaseAllowFiles: normalizedPatterns(input.naming?.filenameCase?.allowFiles, '/naming/filenameCase/allowFiles', diagnostics),
    };
    for (const field of ['productFiles', 'testFiles', 'testSupportFiles'])
        if (input[field] !== undefined)
            value[field] = normalizedPatterns(input[field], `/${field}`, diagnostics);
    return diagnostics.length > 0
        ? { ok: false, diagnostics: sortDiagnostics(diagnostics) }
        : { ok: true, value };
}
