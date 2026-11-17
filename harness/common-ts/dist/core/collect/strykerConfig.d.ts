import type { ValidationResult } from '../pure/result.js';
import { type StrykerConfigFacts } from '../pure/strykerConfigValidation.js';
export interface StrykerConfigCollectionInput extends Omit<StrykerConfigFacts, 'trackedPaths'> {
    repoRoot: string;
    basePath: string;
}
/**
@sourceScan
*/
export declare function collectStrykerConfigFacts(input: unknown): Promise<ValidationResult<StrykerConfigFacts>>;
