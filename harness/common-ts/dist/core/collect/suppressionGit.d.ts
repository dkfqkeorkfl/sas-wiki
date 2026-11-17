import type { ValidationResult } from '../pure/result.js';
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
/**
@sourceScan
*/
export declare function collectSuppressionGit(options: SuppressionGitOptions): Promise<ValidationResult<undefined>>;
