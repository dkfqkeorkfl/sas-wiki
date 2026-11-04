import path from 'node:path';
import stylelint from 'stylelint';
import { collectCssComments } from '#common-ts/core/collect/cssComments';
import { matchSuppressionDecisions } from '#common-ts/core/pure/suppressionMatching';
import { inspectSuppressionOccurrences, } from '#common-ts/core/pure/suppressionMarkers';
const ruleName = 'common-ts/no-unapproved-suppressions';
const messages = stylelint.utils.ruleMessages(ruleName, { unapproved: (detail) => detail });
function configOptions(primary, secondary) {
    if (primary !== true ||
        typeof secondary !== 'object' ||
        secondary === null ||
        !('basePath' in secondary) ||
        !('grants' in secondary))
        throw new Error('Suppression configuration requires a basePath and validated grants.');
    return secondary;
}
function rawCss(root, options) {
    if (root.parent?.type === 'document')
        throw new Error('Unsupported Document syntax for raw CSS suppression analysis.');
    const source = root.source;
    if (!source || source.start?.offset !== 0 || source.end?.offset !== source.input.css.length)
        throw new Error('Raw CSS source is required for suppression analysis.');
    const physical = source.input.file ?? 'input.css';
    if (!physical.endsWith('.css'))
        throw new Error('Standard .css source is required.');
    const file = path.relative(options.basePath, physical).replaceAll('\\', '/');
    return file.startsWith('../') || path.isAbsolute(file)
        ? undefined
        : { file, css: source.input.css };
}
function reportDecisions(root, result, occurrences, options, file) {
    const reports = matchSuppressionDecisions({
        decisions: occurrences.map((item) => item.decision),
        grants: options.grants,
        file,
        coreRules: options.coreRules,
    });
    for (const [index, detail] of reports.entries()) {
        if (detail === undefined)
            continue;
        const occurrence = occurrences[index];
        stylelint.utils.report({
            message: messages.unapproved(detail),
            ruleName,
            result,
            node: root,
            index: occurrence.start,
            endIndex: occurrence.end,
        });
    }
}
function checkCss(root, result, options) {
    const source = rawCss(root, options);
    if (!source)
        return;
    const comments = collectCssComments({ file: source.file, source: source.css });
    if (!comments.ok)
        throw new Error(comments.diagnostics.map((item) => item.message).join(' '));
    const inspected = inspectSuppressionOccurrences({
        file: source.file,
        source: source.css,
        comments: comments.value,
    });
    if (!inspected.ok)
        throw new Error(inspected.diagnostics.map((item) => item.message).join(' '));
    reportDecisions(root, result, inspected.value, options, source.file);
}
const rule = (primary, secondary) => (root, result) => {
    if (primary === false)
        return;
    checkCss(root, result, configOptions(primary, secondary));
};
rule.ruleName = ruleName;
rule.messages = messages;
rule.meta = {
    url: 'https://github.com/dkfqkeorkfl/sas-devc/blob/main/harness/common-ts/docs/rules/no-unapproved-suppressions.md',
};
export default rule;
