import type { Diagnostic } from '../pure/result.js';
export declare class CopyFailure extends Error {
    readonly diagnostic: Diagnostic;
    constructor(code: string, path: string, message: string);
}
export declare function hasErrorCode(error: unknown, code: string | number): boolean;
export declare function copyStats(file: string): Promise<import("fs").Stats | undefined>;
