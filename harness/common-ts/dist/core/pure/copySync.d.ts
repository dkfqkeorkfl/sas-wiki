import type { ValidationResult } from './result.js';
export type CopyEntry = {
    path: string;
    type: 'file';
    size: number;
    mtimeMs: number;
    mode: number;
} | {
    path: string;
    type: 'symlink';
    size: number;
    mtimeMs: number;
    mode: number;
    target: string;
} | {
    path: string;
    type: 'gitlink';
    size: 0;
    mtimeMs: 0;
    mode: 0;
};
export interface CopySyncPlan {
    copy: string[];
    update: string[];
    remove: string[];
    removeDirectories: string[];
}
export interface PrepareRecord {
    command: string;
    succeeded: boolean;
    entries: CopyEntry[];
}
export declare function planCopySync(input: unknown): ValidationResult<CopySyncPlan>;
export declare function shouldRunPrepare(input: {
    command: string;
    when: readonly string[];
    entries: readonly CopyEntry[];
    isNewCopy: boolean;
    previous?: PrepareRecord;
}): boolean;
