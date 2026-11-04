import { type SuppressionGrant } from './grants.js';
import type { SuppressionDecision } from './suppressionMarkers.js';
export declare function matchSuppressionDecisions(input: {
    decisions: SuppressionDecision[];
    grants: SuppressionGrant[];
    file: string;
    coreRules: string[];
}): (string | undefined)[];
