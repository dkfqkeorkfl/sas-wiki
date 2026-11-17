import type { ValidationResult } from '../pure/result.js';
import { type TestTargetFacts, type TestTargetOptions } from '../pure/testTargets.js';
import { type RepositorySelectionInput } from './repositoryFiles.js';
export interface TargetCollectionInput extends RepositorySelectionInput {
    sourceInclude: readonly string[];
    sourceExclude: readonly string[];
    options: TestTargetOptions;
}
/**
@sourceScan
*/
export declare function collectTestTargets(input: unknown): Promise<ValidationResult<TestTargetFacts>>;
