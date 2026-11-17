import type { ValidationResult } from '../pure/result.js';
export interface TsconfigPathsInput {
    basePath: string;
    tsconfigs?: string[];
}
/**
@sourceScan
*/
export declare function collectTsconfigPaths(input: TsconfigPathsInput): ValidationResult<string[]>;
