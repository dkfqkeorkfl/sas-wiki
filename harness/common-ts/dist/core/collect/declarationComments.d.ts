import type { CommentFact } from '../pure/commentPatterns.js';
import type { ValidationResult } from '../pure/result.js';
export interface DeclarationCommentInput {
    repoRoot: string;
    basePath: string;
    include: readonly string[];
    exclude: readonly string[];
}
/**
@sourceScan
*/
export declare function collectDeclarationComments(input: DeclarationCommentInput): Promise<ValidationResult<CommentFact[]>>;
