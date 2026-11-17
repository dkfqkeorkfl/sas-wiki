import type { Stats } from 'node:fs';
import type { CopyEntry } from '../pure/copySync.js';
export declare function readCopyEntry(root: string, file: string, stats?: Stats): Promise<CopyEntry | undefined>;
export declare function collectCopySource(input: {
    sourceRoot: string;
    also?: string[];
    maxBytes?: number;
}): Promise<CopyEntry[]>;
