import type { SuppressionSettingsInput } from '../core/pure/suppressionSettings.js';
import type { SuppressionInvocationInput } from '../core/pure/suppressionInvocations.js';
import type { SuppressionArtifactCollectionInput } from '../core/collect/suppressionArtifacts.js';
import type { ValidationResult } from '../core/pure/result.js';
export declare const suppressionToolCommands: readonly ["suppression-settings", "suppression-invocations", "suppression-artifacts"];
export type SuppressionToolCommand = (typeof suppressionToolCommands)[number];
interface CommonArguments {
    basePath?: string;
    format: 'json' | 'text';
}
type ArtifactOptions = Omit<SuppressionArtifactCollectionInput, 'repoRoot' | 'basePath'>;
export type SuppressionToolCliArguments = CommonArguments & ({
    command: 'suppression-settings';
    options: SuppressionSettingsInput;
} | {
    command: 'suppression-invocations';
    options: SuppressionInvocationInput;
} | {
    command: 'suppression-artifacts';
    options: ArtifactOptions;
});
export declare function isSuppressionToolCommand(command: string): command is SuppressionToolCommand;
export declare function parseSuppressionToolArguments(command: SuppressionToolCommand, common: CommonArguments, values: {
    options?: string;
}): ValidationResult<SuppressionToolCliArguments>;
export {};
