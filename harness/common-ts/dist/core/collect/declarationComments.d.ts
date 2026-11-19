import type { CommentFact } from '../pure/commentPatterns.js';
import type { ValidationResult } from '../pure/result.js';
import { type TrackedEntry } from './trackedFiles.js';
export interface DeclarationCommentInput {
    repoRoot: string;
    basePath: string;
    include: readonly string[];
    exclude: readonly string[];
}
export interface DeclarationReader {
    resolvePath(file: string): Promise<string>;
    listEntries(input: {
        repoRoot: string;
    }): Promise<ValidationResult<TrackedEntry[]>>;
    isFile(file: string): Promise<boolean>;
    read(file: string): Promise<string>;
}
/**
@sourceScan
*/
export declare function collectDeclarationComments(input: DeclarationCommentInput): Promise<ValidationResult<CommentFact[]>>;
export declare function collectDeclarationCommentsFromReader(input: DeclarationCommentInput, reader: DeclarationReader): Promise<ValidationResult<CommentFact[]>>;
