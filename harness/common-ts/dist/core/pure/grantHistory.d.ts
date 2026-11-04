import type { ValidationResult } from './result.js';
export declare function checkSuppressionGrantWindow(input: unknown): ValidationResult<{
    withinWindow: true;
}>;
export declare function checkSuppressionBaseline(input: unknown): ValidationResult<{
    valid: true;
}>;
