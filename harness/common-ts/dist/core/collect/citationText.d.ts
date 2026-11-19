import type { CitationFact, CitationFacts, CitationSourceFact } from '../pure/citations.js';
import type { Diagnostic, ValidationResult } from '../pure/result.js';
interface TextContext {
    file: string;
    source: string;
}
interface CitationTextFacts {
    sources: CitationSourceFact[];
    citations: CitationFact[];
}
export type CitationTextResult = ValidationResult<CitationTextFacts> | {
    ok: false;
    value: CitationTextFacts;
    diagnostics: Diagnostic[];
};
export declare function collectMarkdownCitations(context: TextContext, resolveWiki?: (citation: CitationFact) => ValidationResult<CitationFact>): CitationTextResult;
export declare function collectCommentCitations(context: TextContext, comments: readonly CitationSourceFact[]): CitationTextResult;
export declare function collectCitationHeadings(file: string, source: string, shouldIncludeWikiTitles?: boolean): CitationFacts['headings'][number];
export {};
