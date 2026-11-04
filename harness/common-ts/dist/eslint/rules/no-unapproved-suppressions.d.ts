import type { JSRuleDefinition } from 'eslint';
import type { SuppressionGrant } from '#common-ts/core/pure/grants';
interface Options {
    basePath: string;
    grants: SuppressionGrant[];
    projectKind: 'app' | 'library';
    testFiles: string[];
    customTags?: string[];
    coreRules?: string[];
}
declare const rule: JSRuleDefinition<{
    RuleOptions: [Options];
}>;
export default rule;
