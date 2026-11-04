import type { SuppressionCheckResult } from './suppressionChecks.js';
import type { SuppressionToolCliArguments } from './suppressionToolArguments.js';
interface RepositoryContext {
    repoRoot: string;
    basePath: string;
}
export declare function executeSuppressionToolCommand(arguments_: SuppressionToolCliArguments, context: RepositoryContext): SuppressionCheckResult | Promise<SuppressionCheckResult>;
export {};
