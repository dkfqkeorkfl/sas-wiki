import type { Documentation, ReferencePattern } from './featureTypes.js';
import type { CitationFacts } from './citations.js';
import type { ValidationResult } from './result.js';
export type NormalizedDocumentation = Omit<Required<Documentation>, 'headingRoots' | 'patternIds'> & {
    headingRoots: string[];
    patternIds: string[];
};
export declare function validateDocumentation(input: unknown, patterns: readonly ReferencePattern[]): ValidationResult<NormalizedDocumentation>;
export declare function validateCitationFacts(input: unknown): ValidationResult<CitationFacts>;
