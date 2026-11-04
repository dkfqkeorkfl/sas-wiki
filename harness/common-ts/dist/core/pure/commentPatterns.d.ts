import type { ReferencePattern } from './featureTypes.js';
import type { ValidationResult } from './result.js';
export type { ReferencePattern } from './featureTypes.js';
export interface CommentFact {
    file: string;
    text: string;
    start: number;
    end: number;
}
export interface PatternMatch {
    patternId: string;
    start: number;
    end: number;
    message: string;
}
export declare function matchReferencePatterns(input: {
    text: string;
    patterns: readonly ReferencePattern[];
}): ValidationResult<PatternMatch[]>;
export declare function checkCommentPatterns(input: {
    comments: readonly CommentFact[];
    patterns: readonly ReferencePattern[];
}): ValidationResult<{
    checked: number;
}>;
export declare function projectTitlePatterns(patterns: readonly ReferencePattern[]): ValidationResult<{
    mustNotMatch: [string, string];
}>;
