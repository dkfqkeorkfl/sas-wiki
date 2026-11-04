import { checkDirectoryName } from '#common-ts/core/pure/naming';
import { validateDirectoryNameOptions } from '#common-ts/core/pure/namingValidation';
import { basePathSchema, documentationUrl, relativeFilename, reportDiagnostics, ruleOptionsError, stringArraySchema, } from '../rulePaths.js';
const rule = {
    meta: {
        type: 'suggestion',
        docs: {
            description: 'Require directory names and test-support placement.',
            url: documentationUrl('directory-name-case'),
        },
        schema: [
            {
                type: 'object',
                additionalProperties: false,
                required: ['basePath', 'roots'],
                properties: {
                    basePath: basePathSchema,
                    roots: {
                        ...stringArraySchema,
                        minItems: 1,
                        description: 'Directory patterns below which names are checked.',
                    },
                    allowTestUtils: stringArraySchema,
                    forbiddenNames: stringArraySchema,
                },
            },
        ],
        defaultOptions: [{ basePath: '', roots: [], allowTestUtils: [], forbiddenNames: [] }],
        messages: {
            directoryNameCase: '{{detail}}',
            testUtilsLocation: '{{detail}}',
            nonTestInTestsDir: '{{detail}}',
        },
    },
    create(context) {
        const { basePath, ...input } = context.options[0];
        const validated = validateDirectoryNameOptions(input);
        if (!validated.ok)
            throw ruleOptionsError('directory-name-case', validated.diagnostics);
        const options = validated.value;
        return {
            Program(node) {
                const filename = relativeFilename(context, basePath);
                if (filename === undefined)
                    return;
                const result = checkDirectoryName({ path: filename, options });
                if (!result.ok)
                    reportDiagnostics(context, node, result.diagnostics, 'directoryNameCase');
            },
        };
    },
};
export default rule;
