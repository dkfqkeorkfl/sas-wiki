import type { ReferencePattern } from './featureTypes.js';
import type { ValidationResult } from './result.js';
export declare function validateReferencePatterns(input: unknown): ValidationResult<ReferencePattern[]>;
export declare function selectReferencePatterns(patterns: readonly ReferencePattern[], ids: readonly string[]): ReferencePattern[];
