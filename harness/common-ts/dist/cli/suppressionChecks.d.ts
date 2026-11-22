import { collectSuppressionGit, type SuppressionGitOptions } from '../core/collect/suppressionGit.js';
import type { Diagnostic } from '../core/pure/result.js';
export interface SuppressionCheckResult {
    checkId: string;
    status: 'pass' | 'violation' | 'error';
    diagnostics: Diagnostic[];
}
/**
@sourceScan
*/
export declare function runSuppressionGrantCheck(options: SuppressionGitOptions): Promise<SuppressionCheckResult>;
export declare function runSuppressionGrantCheckFromReader(options: SuppressionGitOptions, read: typeof collectSuppressionGit): Promise<SuppressionCheckResult>;
