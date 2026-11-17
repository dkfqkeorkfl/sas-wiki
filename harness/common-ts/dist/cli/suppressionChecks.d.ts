import { type SuppressionGitOptions } from '../core/collect/suppressionGit.js';
import { type SuppressionArtifactCollectionInput } from '../core/collect/suppressionArtifacts.js';
import type { Diagnostic } from '../core/pure/result.js';
import { type SuppressionInvocationInput } from '../core/pure/suppressionInvocations.js';
export interface SuppressionCheckResult {
    checkId: string;
    status: 'pass' | 'violation' | 'error';
    diagnostics: Diagnostic[];
}
/**
@sourceScan
*/
export declare function runSuppressionGrantCheck(options: SuppressionGitOptions): Promise<SuppressionCheckResult>;
export declare function runSuppressionInvocationCheck(options: SuppressionInvocationInput): SuppressionCheckResult;
/**
@sourceScan
*/
export declare function runSuppressionArtifactCheck(options: SuppressionArtifactCollectionInput): Promise<SuppressionCheckResult>;
