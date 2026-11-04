import { testTargetOptionsSchema } from '../core/pure/testTargets.js';
import { featureDefinitions } from '../core/pure/featureSchemas.js';
import { lintBypassProperties } from '../core/pure/lintBypass.js';
import { stringListSchema } from '../core/pure/repositoryValidation.js';
import { validatePatterns } from '../core/pure/paths.js';
import { createValidator } from '../core/pure/validation.js';
export const repositoryCommands = [
    'test-targets',
    'case-ids',
    'lint-bypass',
    'rule-decisions',
    'restricted-messages',
];
const repositoryCommandNames = new Set(repositoryCommands);
export const repositoryArgumentOptions = {
    policy: { type: 'string' },
    options: { type: 'string' },
    ledger: { type: 'string' },
    'eslint-config': { type: 'string' },
    'source-include': { type: 'string', multiple: true },
    'source-exclude': { type: 'string', multiple: true },
};
const hasTargetOptions = createValidator({
    ...testTargetOptionsSchema,
    definitions: featureDefinitions,
});
const hasCaseOptions = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['idPattern', 'callNames'],
    properties: {
        idPattern: { type: 'string', minLength: 1 },
        callNames: { ...stringListSchema, minItems: 1, uniqueItems: true },
    },
});
const hasBypassOptions = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['blockedRuleIds', 'blockedRulePrefixes', 'callers'],
    properties: {
        blockedRuleIds: lintBypassProperties.blockedRuleIds,
        blockedRulePrefixes: lintBypassProperties.blockedRulePrefixes,
        callers: lintBypassProperties.callers,
    },
});
export function isRepositoryCommand(command) {
    return repositoryCommandNames.has(command);
}
function argumentFailure(command) {
    if (command === 'restricted-messages')
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/cli/arguments',
                    path: '',
                    message: 'Use restricted-messages check with --policy <JSON file>, --eslint-config <relative file>, and --include <glob>.',
                },
            ],
        };
    return {
        ok: false,
        diagnostics: [
            {
                code: 'common-ts/cli/arguments',
                path: '',
                message: command === 'rule-decisions'
                    ? 'Use rule-decisions check with --ledger <JSON> and --eslint-config <source file>.'
                    : 'Use a repository command with check, feature --options <JSON>, and its explicit selection, ledger, or ESLint configuration options.',
            },
        ],
    };
}
function selection(values) {
    const include = values.include ?? [];
    if (include.length === 0)
        return argumentFailure();
    const exclude = values.exclude ?? [];
    for (const patterns of [include, exclude]) {
        const checked = validatePatterns(patterns);
        if (!checked.ok)
            return checked;
    }
    return { ok: true, value: { include, exclude } };
}
function allowedOptions(command) {
    const common = ['base-path', 'format', 'options'];
    switch (command) {
        case 'restricted-messages': {
            return ['base-path', 'format', 'policy', 'eslint-config', 'include', 'exclude'];
        }
        case 'test-targets': {
            return [...common, 'include', 'exclude', 'source-include', 'source-exclude'];
        }
        case 'case-ids': {
            return [...common, 'include', 'exclude', 'ledger'];
        }
        case 'lint-bypass': {
            return [...common, 'include', 'exclude', 'eslint-config'];
        }
        case 'rule-decisions': {
            return ['base-path', 'format', 'ledger', 'eslint-config'];
        }
    }
}
function targetArguments(common, values, options) {
    const selected = selection(values);
    if (!selected.ok)
        return selected;
    const sourceInclude = values['source-include'] ?? [];
    if (!hasTargetOptions(options) || sourceInclude.length === 0)
        return argumentFailure();
    const sourceExclude = values['source-exclude'] ?? [];
    for (const patterns of [sourceInclude, sourceExclude]) {
        const checked = validatePatterns(patterns);
        if (!checked.ok)
            return checked;
    }
    return {
        ok: true,
        value: {
            ...common,
            ...selected.value,
            command: 'test-targets',
            options,
            sourceInclude,
            sourceExclude,
        },
    };
}
function restrictedMessageArguments(common, values) {
    if (!values.policy?.trim() || !values['eslint-config']?.trim() || !values.include?.length)
        return argumentFailure('restricted-messages');
    const selected = selection(values);
    if (!selected.ok)
        return selected;
    return {
        ok: true,
        value: {
            ...common,
            ...selected.value,
            command: 'restricted-messages',
            policy: values.policy,
            eslintConfig: values['eslint-config'],
        },
    };
}
export function parseRepositoryArguments(command, common, values) {
    if (Object.keys(values).some((key) => !allowedOptions(command).includes(key)))
        return argumentFailure(command);
    if (command === 'restricted-messages') {
        return restrictedMessageArguments(common, values);
    }
    if (command === 'rule-decisions') {
        if (!values.ledger?.trim() || !values['eslint-config']?.trim())
            return argumentFailure(command);
        return {
            ok: true,
            value: { ...common, command, ledger: values.ledger, eslintConfig: values['eslint-config'] },
        };
    }
    if (!values.options)
        return argumentFailure();
    let options;
    try {
        options = JSON.parse(values.options);
    }
    catch {
        return argumentFailure();
    }
    if (command === 'test-targets')
        return targetArguments(common, values, options);
    const selected = selection(values);
    if (!selected.ok)
        return selected;
    if (command === 'case-ids') {
        if (!hasCaseOptions(options) || !values.ledger?.trim())
            return argumentFailure();
        return {
            ok: true,
            value: { ...common, ...selected.value, command, options, ledger: values.ledger },
        };
    }
    if (!hasBypassOptions(options) || !values['eslint-config']?.trim())
        return argumentFailure();
    return {
        ok: true,
        value: {
            ...common,
            ...selected.value,
            command,
            options,
            eslintConfig: values['eslint-config'],
        },
    };
}
