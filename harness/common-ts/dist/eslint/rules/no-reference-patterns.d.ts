import type { JSRuleDefinition } from 'eslint';
import { type ReferencePattern } from '#common-ts/core/pure/commentPatterns';
declare const rule: JSRuleDefinition<{
    RuleOptions: [{
        patterns: ReferencePattern[];
    }];
}>;
export default rule;
