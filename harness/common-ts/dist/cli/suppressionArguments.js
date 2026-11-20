import { validatePatternGroups } from '../core/pure/paths.js';
import { isSupportedInlineSuppressionType } from '../core/pure/suppressionTypes.js';
export const suppressionArgumentOptions = {
    grant: { type: 'string', multiple: true },
    'assigned-type': { type: 'string', multiple: true },
    'forbidden-type': { type: 'string', multiple: true },
    'complete-kind': { type: 'string', multiple: true },
    mode: { type: 'string' },
    snapshot: { type: 'string' },
    now: { type: 'string' },
    base: { type: 'string' },
    head: { type: 'string' },
    'previous-grant': { type: 'string', multiple: true },
    'test-glob': { type: 'string', multiple: true },
    'project-kind': { type: 'string' },
};
function hasRequiredOptions(values) {
    const assignedTypes = values['assigned-type'];
    return (Boolean(values.include?.length) &&
        Boolean(values.grant?.length) &&
        (Boolean(assignedTypes?.length) || values['forbidden-type']?.length === 1) &&
        (assignedTypes ?? []).every((type) => isSupportedInlineSuppressionType(type)) &&
        (values['forbidden-type'] === undefined ||
            (values['forbidden-type'].length === 1 && values['forbidden-type'][0] === 'secretlint')) &&
        (values.mode === 'full' || values.mode === 'pre-commit' || values.mode === 'range'));
}
function hasValidModeOptions(values) {
    if (values.mode === 'full')
        return (values.now === undefined &&
            values.base === undefined &&
            values.head === undefined &&
            (values.snapshot === undefined || ['index', 'worktree'].includes(values.snapshot)));
    if (values.mode === 'pre-commit')
        return (Boolean(values.now) &&
            values.base === undefined &&
            values.head === undefined &&
            values.snapshot === undefined);
    return (values.mode === 'range' &&
        Boolean(values.base && values.head) &&
        values.now === undefined &&
        values.snapshot === undefined);
}
function hasValidOptionalOptions(values) {
    return ((values['project-kind'] === undefined || ['app', 'library'].includes(values['project-kind'])) &&
        (values['complete-kind'] === undefined ||
            (values['complete-kind'].length === 1 && values['complete-kind'][0] === 'inline')));
}
function invalid() {
    return {
        ok: false,
        diagnostics: [
            {
                code: 'common-ts/cli/arguments',
                path: '',
                message: 'Provide explicit source, grant, analyzer, and mode options for suppression-grants check.',
            },
        ],
    };
}
export function parseSuppressionArguments(common, values) {
    const allowed = new Set([
        'base-path',
        'format',
        'include',
        'exclude',
        ...Object.keys(suppressionArgumentOptions),
    ]);
    if (Object.keys(values).some((key) => !allowed.has(key)) ||
        !hasValidModeOptions(values) ||
        !hasValidOptionalOptions(values) ||
        !hasRequiredOptions(values))
        return invalid();
    const mode = values.mode;
    const selection = validatePatternGroups({
        include: values.include,
        exclude: values.exclude ?? [],
        grantFiles: values.grant,
        previousGrantFiles: values['previous-grant'] ?? [],
        testGlobs: values['test-glob'] ?? [],
    });
    if (!selection.ok)
        return selection;
    const { include, exclude, grantFiles, previousGrantFiles, testGlobs } = selection.value;
    return {
        ok: true,
        value: {
            ...common,
            command: 'suppression-grants',
            include,
            exclude,
            grantFiles,
            assignedTypes: values['assigned-type'] ?? [],
            ...(values['forbidden-type'] && { forbiddenTypes: values['forbidden-type'] }),
            completeKinds: values['complete-kind'] ?? ['inline'],
            mode,
            ...(values.snapshot && { snapshot: values.snapshot }),
            ...(values.now && { now: values.now }),
            ...(values.base && { base: values.base }),
            ...(values.head && { head: values.head }),
            ...(values['previous-grant'] && { previousGrantFiles }),
            ...(values['test-glob'] && { testGlobs }),
            ...(values['project-kind'] && { projectKind: values['project-kind'] }),
        },
    };
}
