import type { Writable } from 'node:stream';
import { type CopyOptions } from '../core/pure/copyOptions.js';
import type { Diagnostic } from '../core/pure/result.js';
import { type CopySignalSubscription } from './copyProcessExecution.js';
export interface CopyCommandInput {
    sourceRoot: string;
    options: CopyOptions;
    filesystemType?: number;
    stdout?: Writable;
    stderr?: Writable;
    environment?: NodeJS.ProcessEnv;
    onSignal?: CopySignalSubscription;
}
export interface CopyCommandResult {
    exitCode: 0 | 1 | 2;
    mode: 'copy' | 'in-place';
    copyRoot?: string;
    excludedSubmodules?: string[];
    prepare: {
        command: string;
        status: 'ran' | 'skipped' | 'failed';
    }[];
    collected: number;
    diagnostics: Diagnostic[];
}
export declare function runCopyCommand(input: CopyCommandInput): Promise<CopyCommandResult>;
