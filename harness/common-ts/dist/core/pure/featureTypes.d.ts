type PathPatterns = string[];
export interface Imports {
    boundaries?: ImportBoundaries;
    near?: NearImports;
    noTestUtils?: boolean;
    aliases?: ImportAliases;
}
interface ImportBoundaries {
    /**
     * @minItems 1
     */
    zones: string[];
    aliasHint: string;
}
interface NearImports {
    /**
     * @minItems 1
     */
    zones: string[];
    exclude?: PathPatterns;
    runtime: ImportRuntime;
}
export interface ImportRuntime {
    kind: 'rawNodeTS' | 'nodeEmitted' | 'bundler' | 'unknown';
    conditions: string[];
    preserveSymlinks?: boolean;
}
interface ImportAliases {
    source: {
        kind: 'tsconfig' | 'packageImports';
        file: string;
    };
    tools?: {
        kind: 'node' | 'typescript' | 'vite' | 'vitest' | 'stryker';
        file: string;
    }[];
}
export interface ReferencePattern {
    id: string;
    regex: string;
    message: string;
}
export interface Documentation {
    documents?: PathPatterns;
    configComments?: PathPatterns;
    exclude?: PathPatterns;
    /**
     * @minItems 1
     */
    headingRoots: string[];
    /**
     * @minItems 1
     */
    patternIds: string[];
    historicalMarkers?: string[];
    historicalPrefixLength?: number;
}
export {};
