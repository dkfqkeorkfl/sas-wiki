import stylelint from 'stylelint';
import rule from './rules/no-reference-patterns.js';
import suppressions from './rules/no-unapproved-suppressions.js';
export const plugins = [
    stylelint.createPlugin(rule.ruleName, rule),
    stylelint.createPlugin(suppressions.ruleName, suppressions),
];
