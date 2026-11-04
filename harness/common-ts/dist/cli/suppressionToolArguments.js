import { createValidator } from '../core/pure/validation.js';
export const suppressionToolCommands = [
    'suppression-settings',
    'suppression-invocations',
    'suppression-artifacts',
];
const commandNames = new Set(suppressionToolCommands);
const text = { type: 'string', minLength: 1 };
const list = { type: 'array' };
const hasSettingsOptions = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['selections', 'grants', 'assignedTypes', 'completeKinds'],
    properties: { selections: list, grants: list, assignedTypes: list, completeKinds: list },
});
const hasInvocationOptions = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['invocations'],
    properties: { invocations: list },
});
const hasArtifactOptions = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['tool', 'reportPath', 'selectedFiles', 'gate', 'source', 'inline', 'settings'],
    properties: {
        tool: text,
        reportPath: text,
        selectedFiles: list,
        gate: text,
        source: list,
        inline: list,
        settings: list,
    },
});
export function isSuppressionToolCommand(command) {
    return commandNames.has(command);
}
function invalid() {
    return {
        ok: false,
        diagnostics: [
            {
                code: 'common-ts/cli/arguments',
                path: '',
                message: 'Use a suppression tool command with check --options <inline JSON>.',
            },
        ],
    };
}
export function parseSuppressionToolArguments(command, common, values) {
    if (!values.options ||
        Object.keys(values).some((key) => !['options', 'base-path', 'format'].includes(key)))
        return invalid();
    let options;
    try {
        options = JSON.parse(values.options);
    }
    catch {
        return invalid();
    }
    switch (command) {
        case 'suppression-settings': {
            return hasSettingsOptions(options)
                ? { ok: true, value: { ...common, command, options } }
                : invalid();
        }
        case 'suppression-invocations': {
            return hasInvocationOptions(options)
                ? { ok: true, value: { ...common, command, options } }
                : invalid();
        }
        case 'suppression-artifacts': {
            return hasArtifactOptions(options)
                ? { ok: true, value: { ...common, command, options } }
                : invalid();
        }
    }
}
