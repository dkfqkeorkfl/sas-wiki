import type { CopyOptions } from '../core/pure/copyOptions.js';
import { type CopyEntry } from '../core/pure/copySync.js';
import { type CopyProcessInput } from './copyProcessExecution.js';
export interface CopyPrepareCommand {
    command: string;
    when: string[];
    words: string[];
}
export declare function parseCopyPrepare(options: CopyOptions): CopyPrepareCommand[];
export declare function runCopyPrepare(input: {
    commands: CopyPrepareCommand[];
    destination: string;
    entries: CopyEntry[];
    isNew: boolean;
    process: Omit<CopyProcessInput, 'command'>;
    statuses: {
        command: string;
        status: 'ran' | 'skipped' | 'failed';
    }[];
}): Promise<void>;
