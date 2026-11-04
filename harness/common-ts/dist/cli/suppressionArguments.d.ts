import type { ValidationResult } from '../core/pure/result.js';
import type { SuppressionGitOptions } from '../core/collect/suppressionGit.js';
export type SuppressionCliArguments = Omit<SuppressionGitOptions, 'repoRoot' | 'basePath'> & {
    command: 'suppression-grants';
    basePath?: string;
    format: 'json' | 'text';
};
export declare const suppressionArgumentOptions: {
    readonly grant: {
        readonly type: "string";
        readonly multiple: true;
    };
    readonly 'assigned-type': {
        readonly type: "string";
        readonly multiple: true;
    };
    readonly 'forbidden-type': {
        readonly type: "string";
        readonly multiple: true;
    };
    readonly 'complete-kind': {
        readonly type: "string";
        readonly multiple: true;
    };
    readonly mode: {
        readonly type: "string";
    };
    readonly snapshot: {
        readonly type: "string";
    };
    readonly now: {
        readonly type: "string";
    };
    readonly base: {
        readonly type: "string";
    };
    readonly head: {
        readonly type: "string";
    };
    readonly 'previous-grant': {
        readonly type: "string";
        readonly multiple: true;
    };
    readonly 'test-glob': {
        readonly type: "string";
        readonly multiple: true;
    };
    readonly 'project-kind': {
        readonly type: "string";
    };
};
interface Values {
    include?: string[];
    exclude?: string[];
    grant?: string[];
    'assigned-type'?: string[];
    'forbidden-type'?: string[];
    'complete-kind'?: string[];
    mode?: string;
    snapshot?: string;
    now?: string;
    base?: string;
    head?: string;
    'previous-grant'?: string[];
    'test-glob'?: string[];
    'project-kind'?: string;
}
export declare function parseSuppressionArguments(common: {
    basePath?: string;
    format: 'json' | 'text';
}, values: Values): ValidationResult<SuppressionCliArguments>;
export {};
