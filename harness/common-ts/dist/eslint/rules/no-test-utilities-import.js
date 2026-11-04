import { checkTestUtilitiesImport } from '#common-ts/core/pure/importPaths';
import { moduleSpecifierVisitor } from '../moduleSpecifiers.js';
import { basePathSchema, documentationUrl, relativeFilename } from '../rulePaths.js';
const rule = {
    meta: {
        type: 'problem',
        docs: {
            description: 'Prevent product imports of test-utils module segments.',
            url: documentationUrl('no-test-utilities-import'),
        },
        schema: [
            {
                type: 'object',
                additionalProperties: false,
                required: ['basePath'],
                properties: { basePath: basePathSchema },
            },
        ],
        defaultOptions: [{ basePath: '' }],
        messages: { testUtilsImport: '{{detail}}' },
    },
    create(context) {
        const importer = relativeFilename(context, context.options[0].basePath);
        if (importer === undefined)
            return {};
        return moduleSpecifierVisitor(context.sourceCode, ({ specifier, node }) => {
            const result = checkTestUtilitiesImport({ importer, specifier });
            if (!result.ok)
                for (const diagnostic of result.diagnostics)
                    context.report({
                        loc: node.loc,
                        messageId: 'testUtilsImport',
                        data: { detail: diagnostic.message },
                    });
        });
    },
};
export default rule;
