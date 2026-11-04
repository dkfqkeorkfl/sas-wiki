import type { ReferencePattern } from './featureTypes.js';
import type { ValidationResult } from './result.js';
export interface CitationSourceFact {
    file: string;
    text: string;
    start: number;
    end: number;
}
export type CitationFact = {
    file: string;
    start: number;
    end: number;
    target: string;
    historical: boolean;
} & ({
    kind: 'path';
} | {
    kind: 'symbol';
    symbol: string;
} | {
    kind: 'heading';
    title: string;
});
export interface CitationFacts {
    sources: CitationSourceFact[];
    citations: CitationFact[];
    trackedPaths: string[];
    declarations: {
        file: string;
        names: string[];
        members: Record<string, string[]>;
        opaqueOwners: string[];
    }[];
    headings: {
        file: string;
        titles: string[];
    }[];
    patterns: ReferencePattern[];
}
export declare function pathCandidates(files: readonly string[]): string[];
export declare function localTarget(citation: CitationFact): string | undefined;
export declare function resolveTarget(citation: CitationFact, candidates: readonly string[]): string[] | undefined;
export declare function isCitationIdentifier(value: string): boolean;
export declare function isSupportedCitationSymbol(symbol: string): boolean;
export declare function hasUnsupportedCitationLanguage(citation: CitationFact, targets: readonly string[]): boolean;
export declare function checkCitations(facts: CitationFacts): ValidationResult<{
    checked: number;
}>;
