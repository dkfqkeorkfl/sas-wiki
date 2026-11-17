import type { ValidationResult } from '../pure/result.js';
export interface ReadTrackedFileInput {
    repoRoot: string;
    file: string;
}
/**
 * Reads the current UTF-8 worktree text of one tracked repository file.
 * @sourceScan
 */
export declare function readTrackedFile(input: unknown): Promise<ValidationResult<string>>;
