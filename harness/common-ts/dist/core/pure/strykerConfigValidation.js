import { validatePatterns } from './paths.js';
import { isExactRepositoryPath, repositoryDiagnostic, repositoryResult, } from './repositoryValidation.js';
import { createValidator, schemaDiagnostics } from './validation.js';
export const strykerValueProperties = {
    rawStryker: {
        type: 'object',
        required: ['mutate'],
        properties: { mutate: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } } },
    },
    coverage: {
        type: 'object',
        additionalProperties: false,
        required: ['include', 'exclude'],
        properties: {
            include: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } },
            exclude: { type: 'array', items: { type: 'string', minLength: 1 } },
        },
    },
    mutationRoot: { type: 'string' },
    coverageRoot: { type: 'string' },
};
const hasStructure = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['rawStryker', 'coverage', 'trackedPaths'],
    properties: {
        ...strykerValueProperties,
        trackedPaths: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } },
    },
});
function validateRoots(input, diagnostics) {
    for (const root of [input.mutationRoot, input.coverageRoot])
        if (root !== undefined && root !== '' && root !== '.' && !isExactRepositoryPath(root))
            diagnostics.push(repositoryDiagnostic('stryker-config', 'root', root, 'Configuration roots must stay inside the selected base path.'));
}
export function validateStrykerConfigFacts(input) {
    if (!hasStructure(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasStructure.errors, 'common-ts/stryker-config/input'),
        };
    const diagnostics = [];
    const seen = new Set();
    for (const file of input.trackedPaths) {
        if (!isExactRepositoryPath(file) || seen.has(file))
            diagnostics.push(repositoryDiagnostic('stryker-config', 'path', file, 'Tracked paths must be unique exact relative POSIX file paths.'));
        seen.add(file);
    }
    validateRoots(input, diagnostics);
    const groups = {
        mutate: input.rawStryker.mutate.map((pattern) => pattern.startsWith('!') ? pattern.slice(1) : pattern),
        include: input.coverage.include,
        exclude: input.coverage.exclude,
    };
    for (const [name, patterns] of Object.entries(groups)) {
        const checked = validatePatterns(patterns);
        if (!checked.ok)
            diagnostics.push(...checked.diagnostics.map((item) => ({ ...item, path: `/${name}${item.path}` })));
        for (const pattern of patterns)
            if (pattern.includes(':'))
                diagnostics.push(repositoryDiagnostic('stryker-config', 'range', pattern, 'Mutation ranges and colon path syntax are unsupported.'));
    }
    return repositoryResult(input, diagnostics);
}
