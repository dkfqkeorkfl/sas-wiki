import { featureDefinitions, testFilenameOptionsSchema } from './featureSchemas.js';
import { parseTestFilename } from './naming.js';
import { validateTestFilenameOptions } from './namingValidation.js';
import { selectPaths } from './paths.js';
import { emptyResult } from './result.js';
import { createValidator, schemaDiagnostics } from './validation.js';
import { isExactRepositoryPath, repositoryDiagnostic, repositoryResult, stringListSchema, validateRepositoryPatterns, } from './repositoryValidation.js';
export const testTargetOptionsSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['tests', 'sourceExtensions', 'exclude', 'excludeKinds', 'e2ePatterns'],
    properties: {
        tests: testFilenameOptionsSchema,
        sourceExtensions: { ...stringListSchema, minItems: 1, uniqueItems: true },
        exclude: stringListSchema,
        excludeKinds: stringListSchema,
        e2ePatterns: stringListSchema,
        mirrorRoots: {
            type: 'array',
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['testRoot', 'sourceRoot'],
                properties: { testRoot: { type: 'string' }, sourceRoot: { type: 'string' } },
            },
        },
        targetOverrides: {
            type: 'array',
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['test', 'targets', 'reason'],
                properties: {
                    test: { type: 'string' },
                    targets: { ...stringListSchema, minItems: 1, uniqueItems: true },
                    reason: { type: 'string' },
                },
            },
        },
    },
};
const hasStructure = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['testPaths', 'sourcePaths', 'options'],
    properties: {
        testPaths: stringListSchema,
        sourcePaths: stringListSchema,
        options: testTargetOptionsSchema,
    },
    definitions: featureDefinitions,
});
const diagnostic = (kind, file, message) => repositoryDiagnostic('test-targets', kind, file, message);
export function isTargetSource(file, options) {
    return (!/\.(?:test|spec)\.[cm]?[jt]sx?$/iu.test(file) &&
        !/\.d\.[cm]?tsx?$/iu.test(file) &&
        options.sourceExtensions.some((extension) => file.endsWith(`.${extension}`)));
}
function defaultTargets(file, options) {
    if (selectPaths({ paths: [file], include: [...options.exclude, ...options.e2ePatterns] }).length > 0)
        return emptyResult();
    const parsed = parseTestFilename({ path: file, options: options.tests });
    if (!parsed.ok)
        return parsed;
    if (!parsed.value || parsed.value.kinds.some((kind) => options.excludeKinds.includes(kind)))
        return emptyResult();
    const { targetStem } = parsed.value;
    let directory = file.split('/').slice(0, -1).join('/');
    if (options.tests.placement === 'testsDir')
        directory = directory.split('/').slice(0, -1).join('/');
    else {
        const mapping = options.mirrorRoots?.find((row) => file.startsWith(`${row.testRoot}/`));
        if (!mapping)
            return {
                ok: false,
                diagnostics: [diagnostic('mirror', file, 'A mirror test needs an explicit root mapping.')],
            };
        directory = mapping.sourceRoot + directory.slice(mapping.testRoot.length);
    }
    const prefix = directory ? directory + '/' : '';
    return {
        ok: true,
        value: options.sourceExtensions.map((extension) => `${prefix}${targetStem}.${extension}`),
    };
}
function mirrorDiagnostics(options) {
    const diagnostics = [];
    const mappings = options.mirrorRoots ?? [];
    if (options.tests.placement === 'mirror' && mappings.length === 0)
        diagnostics.push(diagnostic('mirror', '/options/mirrorRoots', 'Mirror placement requires explicit root mappings.'));
    for (const [index, row] of mappings.entries()) {
        if (![row.testRoot, row.sourceRoot].every(isExactRepositoryPath) ||
            mappings.some((other, otherIndex) => index !== otherIndex &&
                (row.testRoot === other.testRoot ||
                    row.testRoot.startsWith(`${other.testRoot}/`) ||
                    row.sourceRoot === other.sourceRoot ||
                    row.sourceRoot.startsWith(`${other.sourceRoot}/`))))
            diagnostics.push(diagnostic('mirror', row.testRoot, 'Mirror roots must be exact, unique, and nonoverlapping.'));
    }
    return diagnostics;
}
function hasInvalidOverride(row, seen) {
    return (!isExactRepositoryPath(row.test) ||
        !row.targets.every(isExactRepositoryPath) ||
        !row.reason.trim() ||
        /[\r\n\u{2028}\u{2029}]/u.test(row.reason) ||
        seen.has(row.test));
}
function overrideDiagnostics(input) {
    const { options } = input;
    const diagnostics = [];
    const seen = new Set();
    const overrides = options.targetOverrides ?? [];
    for (const row of overrides) {
        if (hasInvalidOverride(row, seen))
            diagnostics.push(diagnostic('override', row.test, 'Overrides need unique exact paths and a nonblank single-line reason.'));
        seen.add(row.test);
        const defaults = defaultTargets(row.test, options);
        if (!defaults.ok)
            diagnostics.push(...defaults.diagnostics);
        else if (!input.testPaths.includes(row.test) || defaults.value === null)
            diagnostics.push(diagnostic('override', row.test, 'An override must name a selected eligible test.'));
        else if (row.targets.every((target) => defaults.value?.includes(target)))
            diagnostics.push(diagnostic('override', row.test, 'An override must differ from the default target.'));
        for (const target of row.targets)
            if (!input.sourcePaths.includes(target) || !isTargetSource(target, options))
                diagnostics.push(diagnostic('override-target', target, 'Every override target must be a selected source.'));
    }
    return diagnostics;
}
export function validateTestTargetFacts(input) {
    if (!hasStructure(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasStructure.errors, 'common-ts/test-targets'),
        };
    const diagnostics = validateRepositoryPatterns({
        exclude: input.options.exclude,
        e2ePatterns: input.options.e2ePatterns,
    });
    const tests = {
        ...input.options.tests,
        forbiddenPatterns: input.options.tests.forbiddenPatterns ?? [],
    };
    const naming = validateTestFilenameOptions(tests);
    if (!naming.ok)
        return naming;
    const options = { ...input.options, tests: naming.value };
    const paths = [...input.testPaths, ...input.sourcePaths];
    for (const file of paths)
        if (!isExactRepositoryPath(file))
            diagnostics.push(diagnostic('path', file, 'Use an exact canonical relative POSIX path.'));
    if (options.sourceExtensions.some((extension) => !/^[a-z][a-z0-9]*$/u.test(extension)))
        diagnostics.push(diagnostic('extensions', '/options/sourceExtensions', 'Use source extensions without dots or separators.'));
    diagnostics.push(...mirrorDiagnostics(options), ...overrideDiagnostics({ ...input, options }));
    return repositoryResult({ ...input, options }, diagnostics);
}
export function checkTestTargets(input) {
    const validated = validateTestTargetFacts(input);
    if (!validated.ok)
        return validated;
    const facts = validated.value;
    const diagnostics = [];
    const overrides = facts.options.targetOverrides ?? [];
    for (const file of facts.testPaths) {
        const targets = defaultTargets(file, facts.options);
        if (!targets.ok)
            diagnostics.push(...targets.diagnostics);
        else if (targets.value &&
            overrides.every((row) => row.test !== file) &&
            targets.value.every((target) => !facts.sourcePaths.includes(target) || !isTargetSource(target, facts.options)))
            diagnostics.push(diagnostic('missing-target', file, 'The test has no same-name source target.'));
    }
    return repositoryResult(emptyResult().value, diagnostics);
}
