import type { CitationFact, CitationFacts, CitationSourceFact } from '../pure/citations.js';
import type { NormalizedDocumentation } from '../pure/citationValidation.js';
import type { ValidationResult } from '../pure/result.js';
interface TextContext {
    file: string;
    source: string;
    documentation: NormalizedDocumentation;
    literalPaths: readonly string[];
    candidates: readonly string[];
}
export interface CitationTextFacts {
    sources: CitationSourceFact[];
    citations: CitationFact[];
}
export declare function collectMarkdownCitations(context: TextContext): ValidationResult<CitationTextFacts>;
export declare function collectCommentCitations(context: TextContext, comments: readonly CitationSourceFact[]): ValidationResult<CitationTextFacts>;
export declare function collectCitationHeadings(file: string, source: string): CitationFacts['headings'][number];
export {};
