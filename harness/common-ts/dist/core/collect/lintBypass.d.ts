import { type LintBypassFacts, type LintCaller } from '../pure/lintBypass.js';
import type { ValidationResult } from '../pure/result.js';
import { type RepositorySelectionInput } from './repositoryFiles.js';
import type { RepositoryLintHost } from './repositoryLintHost.js';
export interface LintBypassInput extends RepositorySelectionInput {
    blockedRuleIds: string[];
    blockedRulePrefixes: string[];
    callers: LintCaller[];
    eslint: RepositoryLintHost;
}
/**
@sourceScan
*/
export declare function collectLintBypass(input: unknown): Promise<ValidationResult<LintBypassFacts>>;
