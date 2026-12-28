import type { Diagnostic } from './result.js';
export { resultFromDiagnostics as repositoryResult } from './validation.js';
export declare const stringListSchema: {
    type: string;
    items: {
        type: string;
        minLength: number;
    };
};
export declare function repositoryDiagnostic(check: string, kind: string, path: string, message: string, line?: number): Diagnostic;
export declare function isExactRepositoryPath(file: string): boolean;
export declare function validateRepositoryPatterns(groups: Readonly<Record<string, readonly string[]>>): Diagnostic[];
