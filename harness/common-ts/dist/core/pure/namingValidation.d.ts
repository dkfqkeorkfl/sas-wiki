import type { DirectoryNameOptions, FilenameRoleOptions, SpecFilenameOptions, TestFilenameOptions } from './naming.js';
import type { ValidationResult } from './result.js';
export declare function isReservedTestFilenameToken(token: string): boolean;
export declare function validateTestFilenameOptionsWithDefaults(options: Omit<TestFilenameOptions, 'forbiddenPatterns'> & {
    forbiddenPatterns?: readonly string[];
}): ValidationResult<TestFilenameOptions>;
export declare function validateTestFilenameOptions(options: TestFilenameOptions): ValidationResult<TestFilenameOptions>;
export declare function validateSpecFilenameOptions(options: SpecFilenameOptions): ValidationResult<SpecFilenameOptions>;
export declare function validateDirectoryNameOptions(options: DirectoryNameOptions): ValidationResult<DirectoryNameOptions>;
export declare function validateFilenameRoleOptions(options: FilenameRoleOptions): ValidationResult<FilenameRoleOptions>;
