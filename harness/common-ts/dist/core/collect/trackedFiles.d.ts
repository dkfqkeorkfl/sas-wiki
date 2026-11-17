import type { ValidationResult } from '../pure/result.js';
export interface TrackedEntry {
    path: string;
    mode: string;
    objectId: string;
    stage: number;
    kind: 'file' | 'symlink' | 'gitlink';
}
/**
 * `timeoutMs` and `maxBuffer` bound the Git calls. Omitted, they keep the defaults of
 * `defaultGitLimits`; raise them for a very large repository or a slow file system.
 */
export interface TrackedListOptions {
    repoRoot: string;
    timeoutMs?: number;
    maxBuffer?: number;
}
/**
@sourceScan
*/
export declare function listTrackedEntries(options: TrackedListOptions): Promise<ValidationResult<TrackedEntry[]>>;
/**
@sourceScan
*/
export declare function listTrackedFiles(options: TrackedListOptions): Promise<ValidationResult<string[]>>;
