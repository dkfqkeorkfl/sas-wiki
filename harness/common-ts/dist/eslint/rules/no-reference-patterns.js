import { featureDefinitions } from '#common-ts/core/pure/featureSchemas';
import { matchReferencePatterns, } from '#common-ts/core/pure/commentPatterns';
import { validateReferencePatterns } from '#common-ts/core/pure/commentValidation';
import { documentationUrl, ruleOptionsError } from '../rulePaths.js';
const rule = {
    meta: {
        type: 'problem',
        docs: {
            description: 'Reject injected reference patterns in actual source comments.',
            url: documentationUrl('no-reference-patterns'),
        },
        schema: [
            {
                type: 'object',
                additionalProperties: false,
                required: ['patterns'],
                properties: {
                    patterns: {
                        ...featureDefinitions.referencePatterns,
                        description: 'Reference patterns selected from the project policy.',
                        items: featureDefinitions.referencePattern,
                    },
                },
            },
        ],
        defaultOptions: [{ patterns: [] }],
        messages: { forbidden: '{{detail}}' },
    },
    create(context) {
        const checked = validateReferencePatterns(context.options[0].patterns);
        if (!checked.ok)
            throw ruleOptionsError('no-reference-patterns configuration', checked.diagnostics);
        return {
            Program() {
                for (const comment of context.sourceCode.getAllComments()) {
                    const range = comment.range;
                    if (!range)
                        throw new Error('The no-reference-patterns rule requires comment ranges from the source parser.');
                    const [start, end] = range;
                    const text = context.sourceCode.text.slice(start, end);
                    if (start === 0 && text.startsWith('#!'))
                        continue;
                    const result = matchReferencePatterns({ text, patterns: checked.value });
                    if (!result.ok)
                        throw ruleOptionsError('no-reference-patterns configuration', result.diagnostics);
                    for (const match of result.value)
                        context.report({
                            loc: {
                                start: context.sourceCode.getLocFromIndex(start + match.start),
                                end: context.sourceCode.getLocFromIndex(start + match.end),
                            },
                            messageId: 'forbidden',
                            data: { detail: match.message },
                        });
                }
            },
        };
    },
};
export default rule;
