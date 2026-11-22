import type { SuppressionObservation } from './grants.js';
import type { Diagnostic, ValidationResult } from './result.js';
export interface SuppressionComment {
    file: string;
    text: string;
    start: number;
    end: number;
    /**
     * End of the syntax node affected by an AST based coverage hint.
     */
    affectedEnd?: number;
    affectedStart?: number;
}
export interface SuppressionCommentInput {
    file: string;
    source: string;
    comments: SuppressionComment[];
    projectKind?: 'app' | 'library';
    testFiles?: string[];
    customTags?: string[];
    requireAffectedSpan?: boolean;
    isSecretlintIgnored?: boolean;
}
export type SuppressionMarkerReason = 'multiline-reason' | 'unclosed-range' | 'invalid-approval-id' | 'missing-reason';
export interface SuppressionDecision {
    classification: 'approval' | 'forbidden' | 'nonapproval' | 'unknown';
    reason?: SuppressionMarkerReason;
    observation?: SuppressionObservation;
    missingApproval?: RawSuppressionObservation;
}
export interface SuppressionOccurrence {
    decision: SuppressionDecision;
    start: number;
    end: number;
    closingStart?: number;
    closingEnd?: number;
    affectedEnd?: number;
    affectedStart?: number;
}
type RawSuppressionObservation = Omit<SuppressionObservation, 'approvalId'> & {
    approvalId?: string;
};
interface RawSuppressionDecision {
    classification: SuppressionDecision['classification'];
    reason?: SuppressionMarkerReason;
    observation?: RawSuppressionObservation;
    metadataStart?: number;
    metadataEnd?: number;
    markerOffset?: number;
}
export interface RawSuppressionOccurrence extends Omit<SuppressionOccurrence, 'decision'> {
    decision: RawSuppressionDecision;
    metadataStart?: number;
    metadataEnd?: number;
    markerStart?: number;
}
export declare function inspectRawSuppressionOccurrences(input: SuppressionCommentInput): ValidationResult<RawSuppressionOccurrence[]>;
export declare function inspectRawSuppressionOccurrencesForFile(input: Omit<SuppressionCommentInput, 'testFiles'>, isTestFile: boolean, spanDiagnostics: Diagnostic[]): ValidationResult<RawSuppressionOccurrence[]>;
export declare function inspectSuppressionOccurrences(input: SuppressionCommentInput): ValidationResult<SuppressionOccurrence[]>;
export declare function inspectSuppressionComments(input: SuppressionCommentInput): ValidationResult<SuppressionDecision[]>;
export {};
