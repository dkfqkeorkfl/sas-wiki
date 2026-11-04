import type { CommentFact } from '../pure/commentPatterns.js';
import type { ValidationResult } from '../pure/result.js';
export declare function collectSourceComments(input: {
    file: string;
    source: string;
}): ValidationResult<CommentFact[]>;
