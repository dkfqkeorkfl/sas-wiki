import type { ValidationResult } from '../pure/result.js';
export interface TrackedEntry {
    path: string;
    mode: string;
    objectId: string;
    stage: number;
    kind: 'file' | 'symlink' | 'gitlink';
}
export declare function listTrackedEntries(options: {
    repoRoot: string;
}): Promise<ValidationResult<TrackedEntry[]>>;
export declare function listTrackedFiles(options: {
    repoRoot: string;
}): Promise<ValidationResult<string[]>>;
