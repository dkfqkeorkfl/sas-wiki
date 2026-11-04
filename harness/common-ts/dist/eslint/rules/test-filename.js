import { parseTestFilename } from '#common-ts/core/pure/naming';
import { validateTestFilenameOptions } from '#common-ts/core/pure/namingValidation';
import { basePathSchema, documentationUrl, relativeFilename, reportDiagnostics, ruleOptionsError, stringArraySchema, } from '../rulePaths.js';
const rule = {
    meta: {
        type: 'suggestion',
        docs: {
            description: 'Require the configured test filename grammar.',
            url: documentationUrl('test-filename'),
        },
        schema: [
            {
                type: 'object',
                additionalProperties: false,
                required: ['basePath', 'roots', 'placement', 'kinds', 'roleSuffixes'],
                properties: {
                    basePath: basePathSchema,
                    roots: {
                        type: 'array',
                        description: 'Directory patterns and their test filename grammar.',
                        minItems: 1,
                        items: {
                            type: 'object',
                            additionalProperties: false,
                            required: ['pattern', 'extensions', 'targetCase', 'selfTail', 'sourceScanTail'],
                            properties: {
                                pattern: { type: 'string', minLength: 1 },
                                extensions: {
                                    type: 'array',
                                    description: 'Supported test source extensions for this root.',
                                    minItems: 1,
                                    uniqueItems: true,
                                    items: { enum: ['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx'] },
                                },
                                targetCase: { enum: ['identifier', 'kebabCase', 'mixed'] },
                                selfTail: { type: 'boolean' },
                                sourceScanTail: { type: 'boolean' },
                            },
                        },
                    },
                    placement: {
                        enum: ['testsDir', 'mirror'],
                        description: 'Whether tests live in __tests__ or beside their target source.',
                    },
                    kinds: stringArraySchema,
                    roleSuffixes: stringArraySchema,
                    forbiddenPatterns: stringArraySchema,
                },
            },
        ],
        defaultOptions: [
            {
                basePath: '',
                roots: [],
                placement: 'testsDir',
                kinds: [],
                roleSuffixes: [],
                forbiddenPatterns: [],
            },
        ],
        messages: {
            rootConflict: '{{detail}}',
            placement: '{{detail}}',
            extension: '{{detail}}',
            filename: '{{detail}}',
            target: '{{detail}}',
            topic: '{{detail}}',
            order: '{{detail}}',
            marker: '{{detail}}',
            duplicateKind: '{{detail}}',
            forbiddenFragment: '{{detail}}',
            role: '{{detail}}',
        },
    },
    create(context) {
        const { basePath, ...input } = context.options[0];
        const validated = validateTestFilenameOptions(input);
        if (!validated.ok)
            throw ruleOptionsError('test-filename', validated.diagnostics);
        const options = validated.value;
        return {
            Program(node) {
                const filename = relativeFilename(context, basePath);
                if (filename === undefined)
                    return;
                const result = parseTestFilename({ path: filename, options });
                if (!result.ok)
                    reportDiagnostics(context, node, result.diagnostics, 'filename');
            },
        };
    },
};
export default rule;
