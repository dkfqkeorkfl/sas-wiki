import path from 'node:path';
import { resolveRestrictedMessagePolicy, restrictedRuleId, restrictedProviderDiagnostics, isRestrictedRuleDisabled, } from '../pure/restrictedMessages.js';
import { createValidator, schemaDiagnostics } from '../pure/validation.js';
import { repositoryFiles, repositorySelectionProperties, relativeRepositoryFile, } from './repositoryFiles.js';
import { calculateRepositoryConfig } from './eslintConfig.js';
const hasInput = createValidator({
    type: 'object',
    additionalProperties: false,
    required: [...Object.keys(repositorySelectionProperties), 'eslint'],
    properties: {
        ...repositorySelectionProperties,
        policy: { type: 'object' },
        eslint: { type: 'object' },
    },
});
const failure = (kind, message, file = '') => ({
    ok: false,
    diagnostics: [{ code: `common-ts/restricted-messages/${kind}`, path: file, message }],
});
function selectedMessageFile(config, policy, file) {
    const fact = { file, rules: {}, providers: {} };
    const settings = Object.entries(config.rules ?? {});
    for (const [id, setting] of settings) {
        const isSelected = policy.rules.some((target) => {
            if (target.provider === 'eslint' || target.namespace !== undefined)
                return id === restrictedRuleId(target);
            const slash = id.lastIndexOf('/');
            return slash > 0 && id.slice(slash + 1) === target.rule;
        });
        if (!isSelected)
            continue;
        fact.rules[id] = setting;
        const slash = id.lastIndexOf('/');
        if (slash < 1 || isRestrictedRuleDisabled(setting))
            continue;
        const namespace = id.slice(0, slash);
        const name = config.plugins?.[namespace]?.meta?.name;
        if (typeof name === 'string')
            fact.providers[namespace] = name;
    }
    return fact;
}
async function collectSelectedFiles(input, repository, selected) {
    const files = [];
    let selectedFile = '';
    try {
        for (const file of selected) {
            selectedFile = relativeRepositoryFile(repository, file);
            const absolute = path.join(repository.root, file);
            if (await input.eslint.isPathIgnored(absolute))
                continue;
            const config = await calculateRepositoryConfig(input.eslint, absolute);
            if (config === undefined)
                return failure('config', 'Check the ESLint configuration: no effective configuration applies to this selected file.', selectedFile);
            const fact = selectedMessageFile(config, input.policy, relativeRepositoryFile(repository, file));
            const diagnostics = restrictedProviderDiagnostics(fact, input.policy);
            if (diagnostics.length > 0)
                return { ok: false, diagnostics };
            files.push(fact);
        }
    }
    catch {
        return failure('host', 'Check the ESLint host ignore and configuration settings for this selected file.', selectedFile);
    }
    return files.length === 0
        ? failure('empty-selection', 'Select at least one tracked file that ESLint does not ignore.')
        : { ok: true, value: { policy: input.policy, files } };
}
/**
@sourceScan
*/
export async function collectRestrictedMessageFacts(input) {
    if (!hasInput(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasInput.errors, 'common-ts/restricted-messages'),
        };
    const policy = resolveRestrictedMessagePolicy(input.policy);
    if (!policy.ok)
        return policy;
    if (typeof input.eslint.isPathIgnored !== 'function' ||
        typeof input.eslint.calculateConfigForFile !== 'function')
        return failure('host', 'Provide the ESLint ignore and effective configuration APIs.');
    const opened = await repositoryFiles(input);
    if (!opened.ok)
        return opened;
    const selected = opened.value.select(input.include, input.exclude);
    if (!selected.ok)
        return selected;
    const indexed = opened.value.inspectIndex(selected.value);
    return indexed.ok
        ? collectSelectedFiles({ ...input, policy: policy.value }, opened.value, selected.value)
        : indexed;
}
