import type { Diagnostic, ValidationResult } from './result.js';
export declare function validatePatterns(patterns: readonly string[]): ValidationResult<string[]>;
export declare function normalizedPatterns(patterns: readonly string[] | undefined, field: string, diagnostics: Diagnostic[]): string[];
export declare function selectPaths(options: {
    paths: readonly string[];
    include: readonly string[];
    exclude?: readonly string[];
}): string[];
