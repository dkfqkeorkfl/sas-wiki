import type { Linter } from 'eslint';
import type { LintDirective } from '../core/pure/lintBypass.js';
export declare function probeLintDirectives(input: {
    cwd: string;
    file: string;
    relativeFile: string;
    text: string;
    config: Linter.Config;
}): Promise<LintDirective[]>;
