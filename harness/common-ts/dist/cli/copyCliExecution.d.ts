import type { CopyOptions } from '../core/pure/copyOptions.js';
import { type CopyCommandResult } from './copyExecution.js';
import { type CheckResult } from './index.js';
export interface CopyCliResult extends CheckResult {
    data?: Pick<CopyCommandResult, 'exitCode' | 'mode' | 'copyRoot' | 'excludedSubmodules'>;
}
export declare function executeCopyCommand(sourceRoot: string, options: CopyOptions): Promise<CopyCliResult>;
export declare function renderCopyResult(result: CopyCliResult, format: 'text' | 'json'): string;
