import type { CitationFact, CitationFacts, CitationTargetFacts } from '../pure/citations.js';
import { type NormalizedDocumentation } from '../pure/citationValidation.js';
import type { ReferencePattern } from '../pure/featureTypes.js';
import type { ValidationResult } from '../pure/result.js';
import { CitationFiles } from './CitationFiles.js';
import { type TrackedEntry } from './trackedFiles.js';
export interface CitationCollectionInput {
    repoRoot: string;
    basePath: string;
    documentation: NormalizedDocumentation;
    patterns: readonly ReferencePattern[];
}
type CitationSourceFiles = Pick<CitationFiles, 'prefix' | 'entries' | 'entriesAt' | 'read' | 'select' | 'inspectIndex'>;
export interface CitationReader {
    resolvePath(file: string): Promise<string>;
    listEntries(input: {
        repoRoot: string;
    }): Promise<ValidationResult<TrackedEntry[]>>;
    openFiles(root: string, prefix: string, entries: readonly TrackedEntry[]): CitationSourceFiles;
}
export declare function indexWikiNoteNames(files: CitationSourceFiles): Map<string, Set<string>>;
export declare function resolveWikiCitation(files: CitationSourceFiles, noteNames: ReadonlyMap<string, ReadonlySet<string>>, citation: CitationFact, line: number): ValidationResult<CitationFact>;
export interface ResolvedCitationTarget {
    file: string;
    isGitlink: boolean;
}
export declare function readCitationTarget(files: Pick<CitationSourceFiles, 'read'>, citation: CitationFact, { file, isGitlink }: ResolvedCitationTarget, shouldIncludeWikiTitles?: boolean): Promise<ValidationResult<CitationTargetFacts>>;
interface CitationLocations {
    root: string;
    vault: string;
    resolvePath(file: string): Promise<string>;
}
export declare function resolveCitationTarget(files: CitationSourceFiles, headingRoots: readonly string[], citation: CitationFact, locations: CitationLocations, line: number | undefined): Promise<ValidationResult<ResolvedCitationTarget | undefined>>;
export declare function trackedCitationPaths(entries: readonly TrackedEntry[]): string[];
/**
@sourceScan
*/
export declare function collectCitationFacts(input: CitationCollectionInput): Promise<ValidationResult<CitationFacts>>;
export declare function collectCitationFactsFromReader(input: CitationCollectionInput, reader: CitationReader): Promise<ValidationResult<CitationFacts>>;
export {};
