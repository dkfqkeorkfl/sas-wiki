import type { Config } from 'stylelint';
export { createCommentStylelintConfig, createSuppressionStylelintConfig } from './config.js';
export declare const namespace = "common-ts";
export declare const configs: {
    recommended: Config;
    strict: Config;
};
export { plugins as default } from './plugins.js';
