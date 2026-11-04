import { type SuppressionObservation } from './grants.js';
import type { ValidationResult } from './result.js';
export interface SuppressionArtifactInput {
    tool: 'stryker' | 'jscpd' | 'knip';
    report: unknown;
    selectedFiles: string[];
    gate: 'mutation' | 'report';
    source: {
        file: string;
        text: string;
    }[];
    inline: {
        observation: SuppressionObservation;
        start: number;
        end: number;
    }[];
    settings: {
        type: string;
        file: string;
        setting: string;
        nativeValue: unknown;
    }[];
}
export interface SuppressionArtifactResult {
    checkedFiles: string[];
    scope: 'selected-current-source-only';
}
export declare function checkSuppressionArtifacts(input: SuppressionArtifactInput): ValidationResult<SuppressionArtifactResult>;
