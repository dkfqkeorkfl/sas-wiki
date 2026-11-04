import { type TestExtension } from './testGlobs.js';
import { type ValidationResult } from './result.js';
export interface TestFilenameRoot {
    pattern: string;
    extensions: readonly TestExtension[];
    targetCase: 'identifier' | 'kebabCase' | 'mixed';
    selfTail: boolean;
    sourceScanTail: boolean;
}
export interface TestFilenameOptions {
    roots: readonly TestFilenameRoot[];
    placement: 'testsDir' | 'mirror';
    kinds: readonly string[];
    roleSuffixes: readonly string[];
    forbiddenPatterns: readonly string[];
}
export interface ParsedTestFilename {
    target: string;
    role: string | null;
    targetStem: string;
    topics: string[];
    kinds: string[];
    self: boolean;
    sourceScan: boolean;
    extension: TestExtension;
}
export interface DirectoryNameOptions {
    roots: readonly string[];
    allowTestUtils: readonly string[];
    forbiddenNames: readonly string[];
}
export interface FilenameRoleOptions {
    roleSuffixes: readonly string[];
    allowFiles: readonly string[];
}
export interface FilenameExportFact {
    name: string;
    isValue: boolean;
    kind: 'function' | 'class' | 'other';
}
export declare function parseTestFilename(input: {
    path: string;
    options: TestFilenameOptions;
}): ValidationResult<ParsedTestFilename | null>;
export declare function checkDirectoryName(input: {
    path: string;
    options: DirectoryNameOptions;
}): ValidationResult<null>;
export declare function checkFilenameRoleSuffix(input: {
    path: string;
    options: FilenameRoleOptions;
}): ValidationResult<null>;
export declare function checkFilenameExportMatch(input: {
    path: string;
    exports: readonly FilenameExportFact[];
}): ValidationResult<null>;
