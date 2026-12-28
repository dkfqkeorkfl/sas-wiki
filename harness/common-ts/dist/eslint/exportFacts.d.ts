import type * as ts from 'typescript';
import type { FilenameExportFact } from '../core/pure/naming.js';
import type { ValidationResult } from '../core/pure/result.js';
export interface UnresolvedExport {
    start: number;
    end: number;
    names: readonly string[] | undefined;
}
export type ExportFactsResult = Extract<ValidationResult<never>, {
    ok: false;
}> | {
    ok: true;
    value: FilenameExportFact[];
    unresolved?: readonly UnresolvedExport[];
};
type ExportProgram = Pick<ts.Program, 'getCompilerOptions' | 'getSourceFile' | 'getTypeChecker'>;
export declare function canSupplyFilenameExport(unresolved: readonly UnresolvedExport[], stem: string): boolean;
export declare function collectExportFacts(input: {
    program: ExportProgram;
    sourceFile: ts.SourceFile;
}): ExportFactsResult;
export {};
