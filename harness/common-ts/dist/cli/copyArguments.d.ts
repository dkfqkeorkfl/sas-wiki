import { type CopyOptions } from '../core/pure/copyOptions.js';
import type { ValidationResult } from '../core/pure/result.js';
export interface CopyCliArguments {
    command: 'copy';
    basePath?: string;
    format: 'text' | 'json';
    output?: string;
    options: CopyOptions;
}
export declare function argumentsBeforeTerminator(arguments_: string[]): string[];
export declare function copyResultArguments(arguments_: string[]): {
    basePath?: string;
    output?: string;
};
export declare function parseCopyArguments(arguments_: string[]): ValidationResult<CopyCliArguments>;
