import type { CitationFacts } from '../pure/citations.js';
import type { NormalizedDocumentation } from '../pure/citationValidation.js';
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
export type CitationSourceFiles = Pick<CitationFiles, 'prefix' | 'entries' | 'entriesAt' | 'read' | 'select' | 'inspectIndex'>;
export interface CitationReader {
    resolvePath(file: string): Promise<string>;
    listEntries(input: {
        repoRoot: string;
    }): Promise<ValidationResult<TrackedEntry[]>>;
    openFiles(root: string, prefix: string, entries: readonly TrackedEntry[]): CitationSourceFiles;
}
/**
@sourceScan
*/
export declare function collectCitationFacts(input: CitationCollectionInput): Promise<ValidationResult<CitationFacts>>;
export declare function collectCitationFactsFromReader(input: CitationCollectionInput, reader: CitationReader): Promise<ValidationResult<CitationFacts>>;
