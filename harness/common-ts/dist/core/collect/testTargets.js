import { featureDefinitions } from '../pure/featureSchemas.js';
import { isTargetSource, testTargetOptionsSchema, validateTestTargetFacts, } from '../pure/testTargets.js';
import { createValidator, schemaDiagnostics } from '../pure/validation.js';
import { stringListSchema, validateRepositoryPatterns } from '../pure/repositoryValidation.js';
import { repositoryFiles, repositorySelectionProperties, relativeRepositoryFile, } from './repositoryFiles.js';
const hasStructure = createValidator({
    type: 'object',
    additionalProperties: false,
    required: [
        'repoRoot',
        'basePath',
        'include',
        'exclude',
        'sourceInclude',
        'sourceExclude',
        'options',
    ],
    properties: {
        ...repositorySelectionProperties,
        sourceInclude: { ...stringListSchema, minItems: 1 },
        sourceExclude: stringListSchema,
        options: testTargetOptionsSchema,
    },
    definitions: featureDefinitions,
});
export async function collectTestTargets(input) {
    if (!hasStructure(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasStructure.errors, 'common-ts/test-targets'),
        };
    const optionValidation = validateTestTargetFacts({
        testPaths: [],
        sourcePaths: [],
        options: { ...input.options, targetOverrides: [] },
    });
    if (!optionValidation.ok)
        return optionValidation;
    const diagnostics = validateRepositoryPatterns({
        sourceInclude: input.sourceInclude,
        sourceExclude: input.sourceExclude,
    });
    if (diagnostics.length > 0)
        return { ok: false, diagnostics };
    const opened = await repositoryFiles(input);
    if (!opened.ok)
        return opened;
    const files = opened.value;
    const tests = files.select(input.include, input.exclude);
    if (!tests.ok)
        return tests;
    const sources = files.select(input.sourceInclude, input.sourceExclude);
    if (!sources.ok)
        return sources;
    const selectedSources = sources.value.filter((file) => isTargetSource(file, input.options));
    if (selectedSources.length === 0)
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/test-targets/empty-selection',
                    path: '',
                    message: 'Select at least one actual source file.',
                },
            ],
        };
    const selectedFiles = new Set([...tests.value, ...selectedSources]);
    for (const file of selectedFiles) {
        const read = await files.read(file);
        if (!read.ok)
            return read;
    }
    return validateTestTargetFacts({
        testPaths: tests.value.map((file) => relativeRepositoryFile(files, file)),
        sourcePaths: selectedSources.map((file) => relativeRepositoryFile(files, file)),
        options: input.options,
    });
}
