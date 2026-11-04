import stylelint from 'stylelint';
import { collectCssComments } from '#common-ts/core/collect/cssComments';
import { matchReferencePatterns } from '#common-ts/core/pure/commentPatterns';
import { validateReferencePatterns } from '#common-ts/core/pure/commentValidation';
const ruleName = 'common-ts/no-reference-patterns';
const messages = stylelint.utils.ruleMessages(ruleName, { forbidden: (detail) => detail });
const isValidatedPatternOption = () => true;
const rule = (primary, secondary) => (root, result) => {
    if (primary === false)
        return;
    if (primary !== true ||
        typeof secondary !== 'object' ||
        secondary === null ||
        !('patterns' in secondary))
        throw new Error('Reference pattern configuration requires true and a patterns option.');
    const validated = validateReferencePatterns(secondary.patterns);
    if (!validated.ok)
        throw new Error(`Reference pattern configuration: ${validated.diagnostics.map((item) => item.message).join(' ')}`);
    if (!stylelint.utils.validateOptions(result, ruleName, {
        actual: secondary,
        possible: { patterns: [isValidatedPatternOption] },
    }))
        return;
    if (root.parent?.type === 'document')
        throw new Error('Unsupported Document syntax for raw CSS comment analysis.');
    const source = root.source;
    if (!source)
        throw new Error('Raw CSS source is required for comment analysis.');
    if (source.start?.offset !== 0 || source.end?.offset !== source.input.css.length)
        throw new Error('Unsupported partial or remapped raw CSS source.');
    const file = source.input.file ?? 'input.css';
    if (source.input.file && !file.endsWith('.css'))
        throw new Error('Unsupported source syntax; standard .css is required.');
    const comments = collectCssComments({ file, source: source.input.css });
    if (!comments.ok)
        throw new Error(comments.diagnostics.map((item) => item.message).join(' '));
    for (const comment of comments.value) {
        const matched = matchReferencePatterns({ text: comment.text, patterns: validated.value });
        if (!matched.ok)
            throw new Error(`Reference pattern configuration: ${matched.diagnostics.map((item) => item.message).join(' ')}`);
        for (const match of matched.value)
            stylelint.utils.report({
                message: messages.forbidden(match.message),
                ruleName,
                result,
                node: root,
                index: comment.start + match.start,
                endIndex: comment.start + match.end,
            });
    }
};
rule.ruleName = ruleName;
rule.messages = messages;
rule.meta = {
    url: 'https://github.com/dkfqkeorkfl/sas-devc/blob/main/harness/common-ts/docs/rules/no-reference-patterns.md',
};
export default rule;
