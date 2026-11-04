import type { TestFilenameOptions } from './naming.js';
import type { ValidationResult } from './result.js';
export interface SourceScanFact {
    file: string;
    textReadReasons: readonly string[];
    collectsFiles: boolean;
}
export interface SourceScanFacts {
    files: readonly SourceScanFact[];
}
export interface SourceScanReaderContract {
    module: string;
    exportName: string;
    textRead: boolean;
    collectsFiles: boolean;
}
export type SourceScanRule = 'missing-source-scan' | 'non-collecting-guard';
export interface SourceScanPending {
    $schema: string;
    items: readonly {
        id: string;
        file: string;
        rule: SourceScanRule;
        reason: string;
    }[];
}
export interface SourceScanInput {
    facts: SourceScanFacts;
    testFilenameOptions: TestFilenameOptions;
    pending: SourceScanPending;
}
export declare function validateSourceScanInput(input: unknown): ValidationResult<SourceScanInput>;
