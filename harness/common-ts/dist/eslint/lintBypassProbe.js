export async function probeLintDirectives(input) {
    const { ESLint: Host } = await import('eslint');
    const { ConfigCommentParser } = await import('@eslint/plugin-kit');
    const commentParser = new ConfigCommentParser();
    const directives = [];
    const inspection = { hasExecuted: false };
    const rule = {
        meta: { schema: [] },
        create(context) {
            return {
                Program() {
                    const source = context.sourceCode;
                    if (typeof source.getDisableDirectives !== 'function' ||
                        typeof source.getInlineConfigNodes !== 'function')
                        throw new TypeError('ESLint directive APIs are unavailable.');
                    const native = source.getDisableDirectives();
                    if (native.problems.length > 0)
                        throw new Error('Cannot parse ESLint directives.');
                    const disableNodes = new Set(native.directives.map(({ node }) => node));
                    for (const directive of native.directives)
                        directives.push({
                            file: input.relativeFile,
                            kind: directive.type === 'enable' ? 'enable' : 'disable',
                            rules: Object.keys(commentParser.parseListConfig(directive.value)),
                        });
                    for (const node of source.getInlineConfigNodes())
                        if (!disableNodes.has(node))
                            directives.push({ file: input.relativeFile, kind: 'inline-config', rules: [] });
                    inspection.hasExecuted = true;
                },
            };
        },
    };
    const languageOptions = input.config.languageOptions;
    const parserOptions = languageOptions?.parserOptions;
    const probe = new Host({
        cwd: input.cwd,
        overrideConfigFile: true,
        ignore: false,
        allowInlineConfig: false,
        applySuppressions: false,
        cache: false,
        fix: false,
        overrideConfig: [
            {
                files: ['**/*.*'],
                languageOptions: {
                    ...languageOptions,
                    parserOptions: {
                        ...(typeof parserOptions === 'object' && parserOptions),
                        // Directive collection needs syntax only and must not start typed project services.
                        project: false,
                        projectService: false,
                        programs: undefined,
                    },
                },
                linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' },
                plugins: { 'repository-probe': { rules: { directives: rule } } },
                rules: { 'repository-probe/directives': 'error' },
            },
        ],
    });
    const results = await probe.lintText(input.text, { filePath: input.file, warnIgnored: false });
    if (!inspection.hasExecuted ||
        results.length !== 1 ||
        results.some((result) => result.fatalErrorCount > 0))
        throw new Error('The independent directive probe did not parse and inspect the selected file.');
    return directives;
}
