import type * as ts from 'typescript';
import type { FilenameExportFact } from '../core/pure/naming.js';
import type { ValidationResult } from '../core/pure/result.js';
export declare function collectExportFacts(input: {
    program: ts.Program;
    sourceFile: ts.SourceFile;
}): ValidationResult<FilenameExportFact[]>;
