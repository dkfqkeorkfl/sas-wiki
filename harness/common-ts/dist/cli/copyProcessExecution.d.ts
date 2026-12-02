import { Writable } from 'node:stream';
export type CopySignalSubscription = (listener: (signal: NodeJS.Signals) => void) => () => void;
export interface CopyProcessInput {
    command: readonly string[];
    cwd: string;
    environment: NodeJS.ProcessEnv;
    stdout: Writable;
    stderr: Writable;
    roots?: {
        copyRoot: string;
        sourceRoot: string;
    };
    onSignal?: CopySignalSubscription;
}
export declare function subscribeCopySignals(listener: (signal: NodeJS.Signals) => void): () => void;
export declare function captureCopyCommand(input: {
    command: string[];
    cwd: string;
    environment: NodeJS.ProcessEnv;
}): Promise<string>;
export declare function runCopyProcess(input: CopyProcessInput): Promise<0 | 1>;
