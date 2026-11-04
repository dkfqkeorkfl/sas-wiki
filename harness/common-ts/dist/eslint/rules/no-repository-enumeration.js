import { checkRepositoryEnumeration } from '#common-ts/core/pure/repositoryEnumeration';
import { documentationUrl, ruleOptionsError } from '../rulePaths.js';
import { collectRepositoryEnumerationSites } from '../repositoryEnumerationSites.js';
const rule = {
    meta: {
        type: 'problem',
        docs: {
            description: 'Use tracked repository paths instead of filesystem or glob enumeration in repository checks.',
            url: documentationUrl('no-repository-enumeration'),
        },
        schema: [],
        messages: { enumeration: '{{detail}}' },
    },
    create(context) {
        return {
            'Program:exit'() {
                const sites = collectRepositoryEnumerationSites(context.sourceCode, context.filename);
                for (const site of sites) {
                    const result = checkRepositoryEnumeration(site.fact);
                    if (result.ok)
                        continue;
                    for (const diagnostic of result.diagnostics) {
                        if (diagnostic.code !== 'common-ts/no-repository-enumeration/enumeration')
                            throw ruleOptionsError('no-repository-enumeration', result.diagnostics);
                        context.report({
                            loc: site.node.loc,
                            messageId: 'enumeration',
                            data: { detail: diagnostic.message },
                        });
                    }
                }
            },
        };
    },
};
export default rule;
