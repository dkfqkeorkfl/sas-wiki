import { emptyResult } from './result.js';
import { createValidator, schemaDiagnostics } from './validation.js';
const hasFactStructure = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['file', 'module', 'method'],
    properties: {
        file: { type: 'string', minLength: 1, pattern: '^[^\\u0000]+$' },
        module: { enum: ['fs', 'fs/promises', 'glob', 'fast-glob', 'tinyglobby'] },
        method: { type: 'string', minLength: 1 },
    },
});
const nodeEnumerators = new Set([
    'readdir',
    'readdirSync',
    'opendir',
    'opendirSync',
    'glob',
    'globSync',
]);
const enumerators = {
    fs: nodeEnumerators,
    'fs/promises': new Set(['readdir', 'opendir', 'glob']),
    glob: new Set([
        'glob',
        'globSync',
        'globIterate',
        'globIterateSync',
        'globStream',
        'globStreamSync',
        'Glob.walk',
        'Glob.walkSync',
        'Glob.stream',
        'Glob.streamSync',
        'Glob.iterate',
        'Glob.iterateSync',
        'Glob.iterator',
        'Glob.asyncIterator',
    ]),
    'fast-glob': new Set(['glob', 'globSync', 'globStream']),
    tinyglobby: new Set(['glob', 'globSync']),
};
export function checkRepositoryEnumeration(input) {
    if (!hasFactStructure(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasFactStructure.errors, 'common-ts/no-repository-enumeration').map((diagnostic) => ({
                ...diagnostic,
                code: 'common-ts/no-repository-enumeration/configuration',
            })),
        };
    if (!enumerators[input.module].has(input.method))
        return emptyResult();
    return {
        ok: false,
        diagnostics: [
            {
                code: 'common-ts/no-repository-enumeration/enumeration',
                path: input.file,
                message: `Use tracked repository paths instead of ${input.module}.${input.method} enumeration.`,
            },
        ],
    };
}
