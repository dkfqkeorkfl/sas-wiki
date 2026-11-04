import type { JSRuleDefinition } from 'eslint';
import { type TestFilenameOptions } from '#common-ts/core/pure/naming';
type Options = TestFilenameOptions & {
    basePath: string;
};
declare const rule: JSRuleDefinition<{
    RuleOptions: [Options];
}>;
export default rule;
