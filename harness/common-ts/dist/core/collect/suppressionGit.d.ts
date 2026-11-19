import type { ValidationResult } from '../pure/result.js';
import { type TrackedEntry } from './trackedFiles.js';
export interface SuppressionGitOptions {
    repoRoot: string;
    basePath: string;
    include: string[];
    exclude: string[];
    grantFiles: string[];
    assignedTypes: string[];
    forbiddenTypes?: string[];
    completeKinds: string[];
    mode: 'full' | 'pre-commit' | 'range';
    snapshot?: 'index' | 'worktree';
    now?: string;
    base?: string;
    head?: string;
    testGlobs?: string[];
    projectKind?: 'app' | 'library';
    previousGrantFiles?: string[];
}
export interface SuppressionGitReader {
    listEntries(options: {
        repoRoot: string;
    }): Promise<ValidationResult<TrackedEntry[]>>;
}
export declare function inspectSuppressionGit(options: SuppressionGitOptions, reader: SuppressionGitReader): Promise<ValidationResult<undefined>>;
/**
@sourceScan
*/
export declare function collectSuppressionGit(options: SuppressionGitOptions): Promise<ValidationResult<undefined>>;
