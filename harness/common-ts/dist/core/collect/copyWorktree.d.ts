import { type CopyEntry } from '../pure/copySync.js';
import type { ValidationResult } from '../pure/result.js';
export interface CopyWorktreeInput {
    sourceRoot: string;
    destination: string;
    also?: string[];
    excludeSubmodule?: string[];
    maxBytes?: number;
    beforeApply?: (operation: {
        path: string;
    }) => void;
    beforeCommit?: () => void;
}
export interface CopyWorktreeResult {
    copyRoot: string;
    entries: CopyEntry[];
    isNew: boolean;
    copy: string[];
    update: string[];
    remove: string[];
    excludedSubmodules?: string[];
}
/**
 * The caller must hold acquireCopyLock's destination lock for the whole sync.
 * Do not commit to or check out the source while syncing: this is not an atomic
 * snapshot, and detected changes during copying stop with copy-source/changed.
 * Safety and input problems return diagnostics (ok: false); unexpected I/O errors
 * and exceptions from the test hooks reject the promise.
 */
export declare function syncCopyWorktree(input: CopyWorktreeInput): Promise<ValidationResult<CopyWorktreeResult>>;
