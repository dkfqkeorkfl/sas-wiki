import type { Diagnostic, ValidationResult } from '../pure/result.js';
export interface TrackedEntry {
    path: string;
    mode: string;
    objectId: string;
    stage: number;
    kind: 'file' | 'symlink' | 'gitlink';
}
interface TrackedIndexSnapshot {
    entries: TrackedEntry[];
    invalidPathDiagnostics: ReadonlyMap<string, Diagnostic>;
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
export interface GitExecutionOptions {
    cwd: string;
    env: Readonly<Record<string, string | undefined>>;
    encoding: 'buffer';
    timeout: number;
    maxBuffer: number;
}
export interface TrackedGitReader {
    realpath(file: string): Promise<string>;
    git(arguments_: readonly string[], options: GitExecutionOptions): Promise<{
        stdout: Uint8Array;
    }>;
}
export declare function readTrackedIndex(options: TrackedListOptions): Promise<ValidationResult<TrackedIndexSnapshot>>;
export declare function listTrackedEntriesFromReader(options: TrackedListOptions, reader: TrackedGitReader): Promise<ValidationResult<TrackedEntry[]>>;
/**
@sourceScan
*/
export declare function listTrackedEntries(options: TrackedListOptions): Promise<ValidationResult<TrackedEntry[]>>;
export declare function listTrackedFilesFromReader(options: TrackedListOptions, reader: TrackedGitReader): Promise<ValidationResult<string[]>>;
/**
@sourceScan
*/
export declare function listTrackedFiles(options: TrackedListOptions): Promise<ValidationResult<string[]>>;
export {};
