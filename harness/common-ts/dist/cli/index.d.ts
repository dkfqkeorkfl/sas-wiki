import { collectAliasSources, type AliasCollectionInput } from '../core/collect/aliasSources.js';
import { collectDeclarationComments, type DeclarationCommentInput } from '../core/collect/declarationComments.js';
import { collectCitationFacts, type CitationCollectionInput } from '../core/collect/citationFacts.js';
import { type ReferencePattern } from '../core/pure/commentPatterns.js';
import type { Diagnostic } from '../core/pure/result.js';
export { parseCliArguments, type CliArguments } from './arguments.js';
export { runSuppressionGrantCheck, runSuppressionInvocationCheck, runSuppressionArtifactCheck, type SuppressionCheckResult, } from './suppressionChecks.js';
export { runSuppressionSettingsCheck } from './suppressionToolChecks.js';
export type { SuppressionCliArguments } from './suppressionArguments.js';
export type { RepositoryCliArguments, RepositoryCommand, CaseIdOptions, LintBypassOptions, } from './repositoryArguments.js';
export { runTestTargetCheck, runCaseIdCheck, type TestTargetResult } from './repositoryChecks.js';
export { runFilenameTokenCheck } from './filenameTokenChecks.js';
export { runMutationFloorCheck, runMutationTargetExtraction, runSourceScanCheck, runStrykerConfigCheck, type SourceScanCheckOptions, type MutationFloorOptions, type MutationTargetOptions, type MutationFloorResult, type MutationTargetResult, } from './strykerChecks.js';
export type { TargetCollectionInput } from '../core/collect/testTargets.js';
export type { CaseCollectionInput } from '../core/collect/caseIds.js';
export interface DeclarationCheckOptions extends DeclarationCommentInput {
    patterns: readonly ReferencePattern[];
}
export interface CheckResult {
    checkId: string;
    status: 'pass' | 'violation' | 'error';
    diagnostics: Diagnostic[];
}
/**
@sourceScan
*/
export declare function runCitationCheck(options: CitationCollectionInput): Promise<CheckResult>;
export declare function runCitationCheckFromReader(options: CitationCollectionInput, read: typeof collectCitationFacts): Promise<CheckResult>;
/**
@sourceScan
*/
export declare function runDeclarationCheck(options: DeclarationCheckOptions): Promise<CheckResult>;
export declare function runDeclarationCheckFromReader(options: DeclarationCheckOptions, read: typeof collectDeclarationComments): Promise<CheckResult>;
/**
@sourceScan
*/
export declare function runAliasCheck(options: AliasCollectionInput): Promise<CheckResult>;
export declare function runAliasCheckFromReader(options: AliasCollectionInput, read: typeof collectAliasSources): Promise<CheckResult>;
export declare function exitCodeFor(result: CheckResult): 0 | 1 | 2;
export declare function renderCheckResult(result: CheckResult, format: 'json' | 'text'): string;
export { type AliasCollectionInput } from '../core/collect/aliasSources.js';
export { type CitationCollectionInput } from '../core/collect/citationFacts.js';
export { runLintBypassCheck, runRuleDecisionCheck } from './lintDecisionChecks.js';
export { runRestrictedMessageCheck } from './restrictedMessages.js';
export type { RestrictedMessageInput } from '../core/collect/restrictedMessages.js';
export type { LintBypassInput } from '../core/collect/lintBypass.js';
export type { RuleDecisionInput } from '../core/collect/ruleDecisions.js';
