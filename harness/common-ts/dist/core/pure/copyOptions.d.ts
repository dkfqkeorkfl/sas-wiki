import type { ValidationResult } from './result.js';
export type CopyMode = 'auto' | 'copy' | 'in-place';
export type CopyArgumentToken = {
    kind: 'option';
    name: string;
    value?: string;
} | {
    kind: 'positional';
    value: string;
} | {
    kind: 'option-terminator';
};
interface CopyPrepare {
    command: string;
    when: string[];
}
export interface CopyOptions {
    action: 'sync' | 'run';
    dest: string;
    mode: CopyMode;
    maxBytes?: number;
    format: 'text' | 'json';
    output?: string;
    also: string[];
    excludeSubmodule: string[];
    prepare: CopyPrepare[];
    collect: string[];
    mapPaths: boolean;
    command: string[];
}
export declare function validateCopyOptions(input: {
    action: 'sync' | 'run';
    tokens: readonly CopyArgumentToken[];
}): ValidationResult<CopyOptions>;
export declare function selectCopyMode(input: {
    mode: CopyMode;
    filesystemType: number | undefined;
}): 'copy' | 'in-place';
export {};
