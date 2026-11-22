import type { ValidationResult } from './result.js';
export interface ConfigSettingSelection {
    kind: 'config';
    type: string;
    file: string;
    targetFile: string;
    setting: string;
    nativeValue: unknown;
    expectedValue: unknown;
}
export interface PathClassSettingSelection {
    kind: 'pathClass';
    types: string[];
    class: string;
    paths: string[];
    targetFile: string;
    nativeIgnored: boolean;
    expectedIgnored: boolean;
}
export type LintEffectiveConfigSelection = ConfigSettingSelection | PathClassSettingSelection;
export interface LintEffectiveConfigInput {
    selections: LintEffectiveConfigSelection[];
}
export declare function isRulePointer(setting: string): boolean;
export declare function checkLintEffectiveConfig(input: LintEffectiveConfigInput): ValidationResult<{
    checked: true;
}>;
