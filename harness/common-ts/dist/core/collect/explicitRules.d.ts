import type { ValidationResult } from '../pure/result.js';
import { type ExplicitRuleFacts, type ExplicitRulePolicy } from '../pure/explicitRuleValidation.js';
export interface ExplicitRuleInput {
    policy: unknown;
    source: string;
    fileName: string;
    targetFiles: string[];
}
export declare function loadExplicitRulePolicy(file: string | URL): ValidationResult<ExplicitRulePolicy>;
export declare function collectExplicitRules(input: unknown): Promise<ValidationResult<ExplicitRuleFacts>>;
