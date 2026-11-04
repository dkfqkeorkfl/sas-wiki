import type { Config } from 'stylelint';
import type { ReferencePattern } from '../core/pure/featureTypes.js';
import type { ValidationResult } from '../core/pure/result.js';
import { type SuppressionGrant } from '../core/pure/grants.js';
export interface SuppressionStylelintConfigOptions {
    basePath: string;
    files: string[];
    grants: SuppressionGrant[];
    coreRules?: string[];
    coreRuleSettings?: Config['rules'];
}
export declare function createSuppressionStylelintConfig(input: SuppressionStylelintConfigOptions): ValidationResult<Config>;
export declare function createCommentStylelintConfig(input: {
    patterns: ReferencePattern[];
} | undefined): ValidationResult<Config>;
