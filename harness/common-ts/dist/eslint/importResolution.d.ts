import type * as ts from 'typescript';
import type { ImportRuntime } from '../core/pure/featureTypes.js';
import type { ValidationResult } from '../core/pure/result.js';
export interface NearImportOptions {
    basePath: string;
    repoRoot: string;
    zones: string[];
    exclude: string[];
    aliasKeys: string[];
    runtime: ImportRuntime;
}
export interface NearImportResolution {
    importer: string;
    target: string;
    candidate: string;
    canFix: boolean;
}
export declare function validateNearImportOptions(input: NearImportOptions): ValidationResult<NearImportOptions>;
type EmissionProgram = Pick<ts.Program, 'getCompilerOptions' | 'getRootFileNames'>;
type ImportResolutionProgram = EmissionProgram & Pick<ts.Program, 'getModeForUsageLocation'>;
export declare function resolveNearImport(input: {
    program: ImportResolutionProgram;
    sourceFile: ts.SourceFile;
    node: ts.StringLiteralLike;
    specifier: string;
    usage: 'import' | 'require';
    options: NearImportOptions;
    compiler: typeof ts;
    hasCurrentRuntimeOrigin: boolean;
}): NearImportResolution | undefined;
export {};
