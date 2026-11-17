declare const rule: import("eslint").JSRuleDefinition<{
    RuleOptions: [import("#common-ts/core/pure/naming").SpecFilenameOptions & {
        basePath: string;
    }];
}>;
export default rule;
