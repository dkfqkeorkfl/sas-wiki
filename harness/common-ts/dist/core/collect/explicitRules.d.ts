import type { ValidationResult } from '../pure/result.js';
import { type ExplicitRuleFacts, type ExplicitRulePolicy } from '../pure/explicitRuleValidation.js';
export interface ExplicitRuleInput {
    basePath: string;
    configFile?: string;
    policy?: unknown;
}
export declare function loadExplicitRulePolicy(file?: string | URL): ValidationResult<ExplicitRulePolicy>;
/**
@sourceScan
*/
export declare function collectExplicitRules(input: unknown): Promise<ValidationResult<ExplicitRuleFacts>>;
