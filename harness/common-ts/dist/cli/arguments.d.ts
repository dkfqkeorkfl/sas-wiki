import { type CopyCliArguments } from './copyArguments.js';
import type { AliasOwner, AliasTool } from '../core/pure/aliasSources.js';
import type { NormalizedDocumentation } from '../core/pure/citationValidation.js';
import type { ReferencePattern } from '../core/pure/commentPatterns.js';
import type { ValidationResult } from '../core/pure/result.js';
import { type StrykerCliArguments } from './strykerArguments.js';
import { type RepositoryCliArguments } from './repositoryArguments.js';
import { type SuppressionCliArguments } from './suppressionArguments.js';
import { type LintEffectiveConfigCliArguments } from './lintEffectiveConfigArguments.js';
interface CommonArguments {
    basePath?: string;
    format: 'json' | 'text';
}
export type CliArguments = CopyCliArguments | StrykerCliArguments | RepositoryCliArguments | SuppressionCliArguments | LintEffectiveConfigCliArguments | (CommonArguments & ({
    command: 'aliases';
    source: AliasOwner;
    tools: AliasTool[];
} | {
    command: 'declarations';
    include: string[];
    exclude: string[];
    patterns: ReferencePattern[];
} | {
    command: 'citations';
    documentation: NormalizedDocumentation;
    patterns: ReferencePattern[];
}));
export declare const hasAliasOwner: import("ajv").ValidateFunction<AliasOwner>;
export declare const hasAliasTool: import("ajv").ValidateFunction<AliasTool>;
export declare function requestedCommand(arguments_: string[]): string | undefined;
export declare function parseCliArguments(arguments_: string[]): ValidationResult<CliArguments>;
export {};
