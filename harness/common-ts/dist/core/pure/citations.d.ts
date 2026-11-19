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
    wiki?: true;
} | {
    kind: 'symbol';
    symbol: string;
    wiki?: never;
} | {
    kind: 'heading';
    title: string;
    wiki?: true;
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
        wikiTitles?: string[];
    }[];
    patterns: ReferencePattern[];
}
export declare function localTarget(citation: CitationFact): string | undefined;
export declare function isCitationIdentifier(value: string): boolean;
export declare function isSupportedCitationSymbol(symbol: string): boolean;
export declare function hasUnsupportedCitationLanguage(citation: CitationFact, targets: readonly string[]): boolean;
export declare function checkCitations(facts: CitationFacts): ValidationResult<{
    checked: number;
}>;
