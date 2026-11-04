import type { DirectoryNameOptions, FilenameRoleOptions, TestFilenameOptions } from './naming.js';
import type { ValidationResult } from './result.js';
export declare function validateTestFilenameOptions(options: TestFilenameOptions): ValidationResult<TestFilenameOptions>;
export declare function validateDirectoryNameOptions(options: DirectoryNameOptions): ValidationResult<DirectoryNameOptions>;
export declare function validateFilenameRoleOptions(options: FilenameRoleOptions): ValidationResult<FilenameRoleOptions>;
