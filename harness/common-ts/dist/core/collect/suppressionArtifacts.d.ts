import { type SuppressionArtifactInput, type SuppressionArtifactResult } from '../pure/suppressionArtifacts.js';
import type { ValidationResult } from '../pure/result.js';
export interface SuppressionArtifactCollectionInput extends Omit<SuppressionArtifactInput, 'report'> {
    repoRoot: string;
    basePath: string;
    reportPath: string;
}
/**
@sourceScan
*/
export declare function collectSuppressionArtifacts(input: SuppressionArtifactCollectionInput): Promise<ValidationResult<SuppressionArtifactResult>>;
