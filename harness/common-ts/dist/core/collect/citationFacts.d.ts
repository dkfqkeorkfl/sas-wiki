import type { CitationFacts } from '../pure/citations.js';
import type { NormalizedDocumentation } from '../pure/citationValidation.js';
import type { ReferencePattern } from '../pure/featureTypes.js';
import type { ValidationResult } from '../pure/result.js';
export interface CitationCollectionInput {
    repoRoot: string;
    basePath: string;
    documentation: NormalizedDocumentation;
    patterns: readonly ReferencePattern[];
}
/**
@sourceScan
*/
export declare function collectCitationFacts(input: CitationCollectionInput): Promise<ValidationResult<CitationFacts>>;
