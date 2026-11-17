declare const rule: import("eslint").JSRuleDefinition<{
    RuleOptions: [import("#common-ts/core/pure/naming").TestFilenameOptions & {
        basePath: string;
    }];
}>;
export default rule;
