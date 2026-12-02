import type { CopyEntry, CopySyncPlan } from '../pure/copySync.js';
import type { ValidationResult } from '../pure/result.js';
export declare function checkCopyParents(root: string, file: string, shouldCreate?: boolean): Promise<void>;
export declare function applyCopyPlan(input: {
    sourceRoot: string;
    copyRoot: string;
    entries: CopyEntry[];
    plan: CopySyncPlan;
    beforeApply?: (operation: {
        path: string;
    }) => void;
}): Promise<ValidationResult<undefined>>;
