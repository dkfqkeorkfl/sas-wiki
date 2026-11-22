import type { Diagnostic, ValidationResult } from './result.js';
export interface SuppressionBaseline {
    commit: string;
}
export interface SuppressionTimedGrant {
    approvedAt: string;
    timeoutSeconds: number;
}
interface InlineScope {
    kind: 'inline';
    reason: string;
    rechallenge?: string;
    type: string;
    file: string;
    targets: string[];
    lines: number;
    count?: number;
}
type Approval = {
    baseline: SuppressionBaseline;
    grant?: never;
} | {
    grant: SuppressionTimedGrant;
    baseline?: never;
};
export type SuppressionGrant = InlineScope & {
    id: string;
    count: number;
} & Approval;
export type SuppressionObservation = InlineScope & {
    approvalId: string;
    form?: string;
    introducedAt?: string;
};
export interface SuppressionGrantTable {
    $schema: string;
    items: SuppressionGrant[];
}
export declare function isPlainRecord(value: unknown): value is Record<string, unknown>;
export declare function validateGrantJsonInput(value: unknown): ValidationResult<{
    valid: true;
}>;
export interface ExactGrantTimestamp {
    epochSecond: number;
    fraction: string;
}
export declare function parseExactGrantTimestamp(value: unknown): ExactGrantTimestamp | undefined;
export declare function compareExactGrantTimestamps(left: ExactGrantTimestamp, right: ExactGrantTimestamp): -1 | 0 | 1;
export declare function parseGrantWindow(input: unknown): {
    start: ExactGrantTimestamp;
    end: ExactGrantTimestamp;
} | undefined;
export declare function grantIdentity(item: SuppressionGrant | SuppressionObservation): {
    kind: "inline";
    reason: string;
    type: string;
    file: string;
    targets: string[];
    lines: number;
};
export declare function grantIdentityKey(item: SuppressionGrant | SuppressionObservation): string;
export declare function grantAuthorizationKey(item: SuppressionGrant | SuppressionObservation): string;
export declare function validateSuppressionGrants(input: unknown): ValidationResult<SuppressionGrantTable>;
export declare function mergeSuppressionGrantTables(tables: readonly SuppressionGrantTable[]): ValidationResult<SuppressionGrantTable>;
export declare function observationDiagnostics(value: unknown, path: string): Diagnostic[];
export declare function reconcileSuppressionGrants(input: unknown): ValidationResult<{
    matched: true;
}>;
export {};
