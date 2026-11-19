import { type SuppressionArtifactInput, type SuppressionArtifactResult } from '../pure/suppressionArtifacts.js';
import type { ValidationResult } from '../pure/result.js';
import type { RegularFileReader } from './regularFileReader.js';
export interface SuppressionArtifactCollectionInput extends Omit<SuppressionArtifactInput, 'report'> {
    repoRoot: string;
    basePath: string;
    reportPath: string;
}
/**
@sourceScan
*/
export declare function collectSuppressionArtifacts(input: SuppressionArtifactCollectionInput): Promise<ValidationResult<SuppressionArtifactResult>>;
export declare function collectSuppressionArtifactsFromReader(input: SuppressionArtifactCollectionInput, reader: RegularFileReader): Promise<ValidationResult<SuppressionArtifactResult>>;
