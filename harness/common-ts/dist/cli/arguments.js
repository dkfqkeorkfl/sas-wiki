import { parseArgs } from 'node:util';
import { validateReferencePatterns } from '../core/pure/commentValidation.js';
import { validateDocumentation } from '../core/pure/citationValidation.js';
import { createValidator } from '../core/pure/validation.js';
import { validatePatterns } from '../core/pure/paths.js';
import { isStrykerCommand, parseStrykerArguments, strykerArgumentOptions, } from './strykerArguments.js';
import { isRepositoryCommand, parseRepositoryArguments, repositoryArgumentOptions, } from './repositoryArguments.js';
import { parseSuppressionArguments, suppressionArgumentOptions, } from './suppressionArguments.js';
import { isSuppressionToolCommand, parseSuppressionToolArguments, } from './suppressionToolArguments.js';
const fileSchema = { type: 'string', minLength: 1, pattern: '\\S' };
export const hasAliasOwner = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['kind', 'file'],
    properties: { kind: { enum: ['tsconfig', 'packageImports'] }, file: fileSchema },
});
export const hasAliasTool = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['kind', 'file'],
    properties: {
        kind: { enum: ['node', 'typescript', 'vite', 'vitest', 'stryker'] },
        file: fileSchema,
    },
});
function usage() {
    return {
        ok: false,
        diagnostics: [
            {
                code: 'common-ts/cli/arguments',
                path: '',
                message: 'Use aliases check --source <JSON> --tool <JSON>, declarations check --include <glob> --pattern <JSON>, or citations check --document <glob> --heading-root <dir> --pattern <JSON>. Options accept --base-path <dir> and --format json|text; list options may repeat.',
            },
        ],
    };
}
function json(text) {
    return JSON.parse(text);
}
function hasOnlyOptions(values, allowed) {
    return Object.keys(values).every((key) => ['format', 'base-path', ...allowed].includes(key));
}
function readArguments(arguments_) {
    return parseArgs({
        args: arguments_,
        allowPositionals: true,
        strict: true,
        tokens: true,
        options: {
            ...repositoryArgumentOptions,
            ...strykerArgumentOptions,
            ...suppressionArgumentOptions,
            format: { type: 'string', default: 'text' },
            'base-path': { type: 'string' },
            source: { type: 'string' },
            tool: { type: 'string', multiple: true },
            include: { type: 'string', multiple: true },
            exclude: { type: 'string', multiple: true },
            pattern: { type: 'string', multiple: true },
            document: { type: 'string', multiple: true },
            'config-comment': { type: 'string', multiple: true },
            'heading-root': { type: 'string', multiple: true },
            'historical-marker': { type: 'string', multiple: true },
            'historical-prefix-length': { type: 'string' },
        },
    });
}
function aliasArguments(common, values) {
    if (!hasOnlyOptions(values, ['source', 'tool']) || !values.source || !values.tool?.length)
        return usage();
    const source = json(values.source);
    const tools = values.tool.map((value) => json(value));
    return hasAliasOwner(source) && tools.every((tool) => hasAliasTool(tool))
        ? { ok: true, value: { ...common, command: 'aliases', source, tools } }
        : usage();
}
function declarationArguments(common, values, patterns) {
    if (!hasOnlyOptions(values, ['include', 'exclude', 'pattern']) || !values.include?.length)
        return usage();
    const include = validatePatterns(values.include);
    if (!include.ok)
        return include;
    const exclude = validatePatterns(values.exclude ?? []);
    if (!exclude.ok)
        return exclude;
    return {
        ok: true,
        value: {
            ...common,
            command: 'declarations',
            include: include.value,
            exclude: exclude.value,
            patterns: patterns,
        },
    };
}
function citationArguments(common, values, patterns) {
    if (!hasOnlyOptions(values, [
        'document',
        'config-comment',
        'exclude',
        'heading-root',
        'historical-marker',
        'historical-prefix-length',
        'pattern',
    ]))
        return usage();
    const prefix = values['historical-prefix-length'] ?? '0';
    if (!/^(?:0|[1-9]\d*)$/u.test(prefix))
        return usage();
    const historicalPrefixLength = Number(prefix);
    if (!Number.isSafeInteger(historicalPrefixLength) || historicalPrefixLength < 0)
        return usage();
    const documentation = validateDocumentation({
        documents: values.document ?? [],
        configComments: values['config-comment'] ?? [],
        exclude: values.exclude ?? [],
        headingRoots: values['heading-root'] ?? ['.'],
        patternIds: patterns.map((pattern) => pattern.id),
        historicalMarkers: values['historical-marker'] ?? [],
        historicalPrefixLength,
    }, patterns);
    return documentation.ok
        ? {
            ok: true,
            value: {
                ...common,
                command: 'citations',
                documentation: documentation.value,
                patterns: patterns,
            },
        }
        : documentation;
}
function hasDuplicateScalarOptions({ values, tokens }) {
    const seen = new Set();
    for (const token of tokens) {
        if (token.kind !== 'option' || Array.isArray(values[token.name]))
            continue;
        if (seen.has(token.name))
            return true;
        seen.add(token.name);
    }
    return false;
}
function parseSuppressionCommand(command, common, values) {
    if (command === 'suppression-grants')
        return parseSuppressionArguments(common, values);
    if (isSuppressionToolCommand(command))
        return parseSuppressionToolArguments(command, common, values);
    return undefined;
}
export function parseCliArguments(arguments_) {
    try {
        const parsed = readArguments(arguments_);
        if (hasDuplicateScalarOptions(parsed))
            return usage();
        const { values, positionals } = parsed;
        if (positionals.length !== 2 ||
            (values.format !== 'json' && values.format !== 'text') ||
            (values['base-path'] !== undefined && !values['base-path'].trim()))
            return usage();
        const common = {
            format: values.format,
            ...(values['base-path'] !== undefined && { basePath: values['base-path'] }),
        };
        if (isStrykerCommand(positionals[0]))
            return parseStrykerArguments(positionals[0], positionals[1], common, values);
        if (positionals[1] !== 'check')
            return usage();
        const suppression = parseSuppressionCommand(positionals[0], common, values);
        if (suppression)
            return suppression;
        if (isRepositoryCommand(positionals[0]))
            return parseRepositoryArguments(positionals[0], common, values);
        if (positionals[0] === 'aliases')
            return aliasArguments(common, values);
        if (positionals[0] !== 'declarations' && positionals[0] !== 'citations')
            return usage();
        const patterns = validateReferencePatterns((values.pattern ?? []).map((value) => json(value)));
        if (!patterns.ok)
            return patterns;
        return positionals[0] === 'declarations'
            ? declarationArguments(common, values, patterns.value)
            : citationArguments(common, values, patterns.value);
    }
    catch {
        // Argument failures use the same result envelope as check failures.
        return usage();
    }
}
