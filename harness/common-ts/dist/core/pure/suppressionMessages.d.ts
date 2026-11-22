import type { SuppressionGrant, SuppressionObservation } from './grants.js';
import type { SuppressionDecision, SuppressionMarkerReason } from './suppressionMarkers.js';
export declare const missingSuppressionApprovalMessage: string;
type SuppressionRejectionReason = SuppressionMarkerReason | 'unsupported-analyzer';
export declare function suppressionRejection(decision: Pick<SuppressionDecision, 'classification' | 'reason'>): {
    message: string;
    reason?: SuppressionRejectionReason;
};
export declare function suppressionGrantMessage(item: SuppressionGrant | SuppressionObservation, problem: 'missing' | 'count', count?: number): string;
export {};
