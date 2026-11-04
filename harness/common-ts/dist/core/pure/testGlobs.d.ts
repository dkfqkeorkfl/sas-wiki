import type { ValidationResult } from './result.js';
export declare const SELF_TEST_MARKER = "self";
export declare const SOURCE_SCAN_TEST_MARKER = "source-scan";
export type TestExtension = 'js' | 'mjs' | 'cjs' | 'jsx' | 'ts' | 'mts' | 'cts' | 'tsx';
type HarnessTestPatterns = {
    all: string[];
    self: string[];
    sourceScan: string[];
    enforce: {
        include: string[];
        exclude: string[];
    };
};
/**
Select test paths; downstream hosts remain responsible for loading their module IDs.
*/
export declare function createHarnessTestPatterns(input: {
    roots: readonly string[];
    extensions?: readonly TestExtension[];
}): ValidationResult<HarnessTestPatterns>;
export {};
