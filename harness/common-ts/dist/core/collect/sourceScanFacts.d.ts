import type { SourceScanFacts } from '../pure/sourceScan.js';
import type { ValidationResult } from '../pure/result.js';
import { type RepositorySelectionInput } from './repositoryFiles.js';
export interface SourceScanCollectionInput extends RepositorySelectionInput {
    helperInclude?: readonly string[];
    helperExclude?: readonly string[];
    tsconfig: string;
}
/**
A single Git snapshot selects both tests and helpers; Compiler APIs stay private to collection.
@sourceScan
*/
export declare function collectSourceScanFacts(input: unknown): Promise<ValidationResult<SourceScanFacts>>;
