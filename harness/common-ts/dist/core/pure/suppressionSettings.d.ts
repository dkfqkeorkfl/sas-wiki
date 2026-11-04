import { type SuppressionGrant, type SuppressionObservation } from './grants.js';
import type { ValidationResult } from './result.js';
export interface ConfigSettingSelection {
    kind: 'config';
    type: string;
    file: string;
    setting: string;
    nativeValue: unknown;
    expectedValue: unknown;
    directOverrideValue?: unknown;
}
export interface PathClassSettingSelection {
    kind: 'pathClass';
    types: string[];
    class: string;
    paths: string[];
    nativeIgnored: boolean;
    expectedIgnored: boolean;
    directOverridePaths: string[];
}
export type SuppressionSettingSelection = ConfigSettingSelection | PathClassSettingSelection;
export interface SuppressionSettingsInput {
    selections: SuppressionSettingSelection[];
    grants: SuppressionGrant[];
    assignedTypes: string[];
    completeKinds: ('config' | 'pathClass')[];
}
export declare function checkSuppressionSettings(input: SuppressionSettingsInput): ValidationResult<{
    observations: SuppressionObservation[];
}>;
