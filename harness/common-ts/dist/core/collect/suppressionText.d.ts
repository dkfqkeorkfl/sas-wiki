import type { Diagnostic, ValidationResult } from '../pure/result.js';
import { type RawSuppressionOccurrence, type SuppressionComment } from '../pure/suppressionMarkers.js';
export interface SuppressionTextInput {
    file: string;
    source: string;
    /**
     * Parser-confirmed comments with affected spans for JS, TS, and CSS source.
     */
    comments?: SuppressionComment[];
    testFiles?: string[];
    projectKind?: 'app' | 'library';
    forbiddenTypes?: string[];
    isSecretlintIgnored?: boolean;
}
export declare function isSupportedSuppressionTextFile(file: string): boolean;
export declare function collectSuppressionText(input: SuppressionTextInput): ValidationResult<RawSuppressionOccurrence[]>;
export declare function collectSuppressionTextForFile(input: Omit<SuppressionTextInput, 'testFiles'>, isTestFile: boolean, spanDiagnostics: Diagnostic[]): ValidationResult<RawSuppressionOccurrence[]>;
