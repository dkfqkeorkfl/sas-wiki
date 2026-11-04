import type { ValidationResult } from '../pure/result.js';
import type { SuppressionSettingSelection } from '../pure/suppressionSettings.js';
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
    directOverrideValue?: unknown;
}
interface PathRequest {
    kind: 'pathClass';
    types: ('eslint' | 'stylelint')[];
    class: string;
    paths: string[];
    targetFile: string;
    expectedIgnored: boolean;
    directOverridePaths: string[];
}
export interface SuppressionSettingsCollectionInput {
    requests: (ConfigRequest | PathRequest)[];
    eslint?: RepositoryLintHost;
    stylelint?: StylelintSettingsHost;
}
export declare function collectSuppressionSettings(input: SuppressionSettingsCollectionInput): Promise<ValidationResult<{
    selections: SuppressionSettingSelection[];
}>>;
export {};
