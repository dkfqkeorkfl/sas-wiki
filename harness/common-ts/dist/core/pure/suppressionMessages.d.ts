import type { SuppressionGrant, SuppressionObservation } from './grants.js';
export declare const missingSuppressionApprovalMessage: string;
export declare const forbiddenSuppressionMessage = "This suppression form is forbidden or unknown. Remove or replace the suppression.";
export declare function suppressionGrantMessage(item: Extract<SuppressionGrant | SuppressionObservation, {
    kind: 'inline';
}>, problem: 'missing' | 'count', count?: number): string;
