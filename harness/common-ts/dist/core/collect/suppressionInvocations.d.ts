import type { ValidationResult } from '../pure/result.js';
import type { SuppressionInvocation } from '../pure/suppressionInvocations.js';
export interface SuppressionCaller extends Omit<SuppressionInvocation, 'argv' | 'failurePropagation'> {
    text: string;
    scripts?: Record<string, string>;
}
export interface SuppressionCallerInput {
    callers: SuppressionCaller[];
}
export declare function collectSuppressionInvocations(input: SuppressionCallerInput): ValidationResult<{
    invocations: SuppressionInvocation[];
}>;
