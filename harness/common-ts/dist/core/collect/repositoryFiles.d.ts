import type { ValidationResult } from '../pure/result.js';
import { CitationFiles } from './CitationFiles.js';
export interface RepositorySelectionInput {
    repoRoot: string;
    basePath: string;
    include: readonly string[];
    exclude: readonly string[];
}
export declare const repositorySelectionProperties: {
    repoRoot: {
        type: string;
        minLength: number;
    };
    basePath: {
        type: string;
        minLength: number;
    };
    include: {
        type: string;
        minItems: number;
        items: {
            type: string;
            minLength: number;
        };
    };
    exclude: {
        type: string;
        items: {
            type: string;
            minLength: number;
        };
    };
};
export declare function repositoryFiles(input: RepositorySelectionInput): Promise<ValidationResult<CitationFiles>>;
export declare function relativeRepositoryFile(files: CitationFiles, file: string): string;
