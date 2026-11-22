import type { ValidationResult } from '../pure/result.js';
import { type LintEffectiveConfigSelection } from '../pure/lintEffectiveConfig.js';
import type { RepositoryLintHost } from './repositoryLintHost.js';
interface StylelintSettingsHost {
    resolveConfig(file: string): Promise<unknown>;
    lint(file: string): Promise<unknown>;
}
interface ConfigRequest {
    kind: 'config';
    type: 'eslint' | 'stylelint';
    file: string;
    targetFile: string;
    setting: string;
    expectedValue: unknown;
}
interface PathRequest {
    kind: 'pathClass';
    types: ('eslint' | 'stylelint')[];
    class: string;
    paths: string[];
    targetFile: string;
    expectedIgnored: boolean;
}
export interface LintEffectiveConfigCollectionInput {
    requests: (ConfigRequest | PathRequest)[];
    eslint?: RepositoryLintHost;
    stylelint?: StylelintSettingsHost;
}
export declare function collectLintEffectiveConfig(input: LintEffectiveConfigCollectionInput): Promise<ValidationResult<{
    selections: LintEffectiveConfigSelection[];
}>>;
export {};
