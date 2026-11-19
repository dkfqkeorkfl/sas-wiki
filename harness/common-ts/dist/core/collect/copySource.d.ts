import type { Stats } from 'node:fs';
import type { CopyEntry } from '../pure/copySync.js';
export declare function readCopyEntry(root: string, file: string, stats?: Stats): Promise<CopyEntry | undefined>;
export declare function createGitlinkEntry(file: string): CopyEntry;
interface CopySourceCollection {
    entries: CopyEntry[];
    excludedSubmodules: string[];
    gitDirectories: string[];
}
export declare function collectCopySource(input: {
    sourceRoot: string;
    also?: string[];
    excludeSubmodule?: string[];
    maxBytes?: number;
}): Promise<CopySourceCollection>;
export {};
