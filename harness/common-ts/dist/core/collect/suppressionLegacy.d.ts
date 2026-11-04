import type { JsonValue } from '../pure/ledger.js';
import type { ValidationResult } from '../pure/result.js';
interface LegacyCommon {
    id: string;
    reason: string;
    rechallenge?: string;
}
type LegacyApproval = {
    mode: 'baseline';
    baselineId: string;
    approvedAt?: never;
    commitBy?: never;
} | {
    mode: 'grant';
    approvedAt: string;
    commitBy: string;
    baselineId?: never;
};
type LegacyScope = {
    kind: 'inline';
    type: string;
    file: string;
    form: string;
    targets: string[];
    lines: number;
    count: number;
} | {
    kind: 'config';
    type: string;
    file: string;
    setting: string;
    value: JsonValue;
} | {
    kind: 'pathClass';
    types: string[];
    class: string;
    paths: string[];
};
export type LegacyGrant = LegacyCommon & LegacyApproval & LegacyScope;
export interface LegacyGrantTable {
    $schema: string;
    items: LegacyGrant[];
    baselineBatches?: {
        id: string;
        commit: string;
    }[];
}
export declare function decodeLegacySuppressionTable(input: unknown): ValidationResult<LegacyGrantTable>;
export {};
