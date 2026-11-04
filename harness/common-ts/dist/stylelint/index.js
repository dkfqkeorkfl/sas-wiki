import { plugins } from './plugins.js';
export { createCommentStylelintConfig, createSuppressionStylelintConfig } from './config.js';
export const namespace = 'common-ts';
export const configs = {
    recommended: { plugins, rules: {} },
    strict: { plugins, rules: {} },
};
export { plugins as default } from './plugins.js';
