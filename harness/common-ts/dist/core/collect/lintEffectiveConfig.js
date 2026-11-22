import path from 'node:path';
import { isPlainRecord, validateGrantJsonInput } from '../pure/grants.js';
import { isRulePointer } from '../pure/lintEffectiveConfig.js';
import { compareText } from '../pure/validation.js';
const fail = (code, at, message) => ({
    ok: false,
    diagnostics: [{ code: `common-ts/lint-effective-config/${code}`, path: at, message }],
});
// The caller validates /rules/<id>. Both properties must be own data properties.
function selectedRuleValue(config, pointer) {
    if (typeof config !== 'object' || config === null)
        return undefined;
    const rulesProperty = Object.getOwnPropertyDescriptor(config, 'rules');
    if (!rulesProperty || !('value' in rulesProperty))
        return undefined;
    const rules = rulesProperty.value;
    if (typeof rules !== 'object' || rules === null)
        return undefined;
    const ruleId = pointer.slice('/rules/'.length).replaceAll('~1', '/').replaceAll('~0', '~');
    const ruleProperty = Object.getOwnPropertyDescriptor(rules, ruleId);
    return ruleProperty && 'value' in ruleProperty ? ruleProperty.value : undefined;
}
function stylelintIgnored(value) {
    if (!isPlainRecord(value) || !Array.isArray(value.results) || value.results.length !== 1)
        return undefined;
    const result = value.results[0];
    if (!isPlainRecord(result))
        return undefined;
    if (typeof result.ignored === 'boolean')
        return result.ignored;
    return result.ignored === undefined &&
        typeof result.source === 'string' &&
        Array.isArray(result.warnings) &&
        typeof result.errored === 'boolean'
        ? false
        : undefined;
}
async function collectConfig(request, at, input) {
    const { setting } = request;
    if (typeof setting !== 'string' ||
        (request.type !== 'eslint' && request.type !== 'stylelint') ||
        typeof request.file !== 'string' ||
        !request.file ||
        !isRulePointer(setting) ||
        !Object.hasOwn(request, 'expectedValue'))
        return fail('input', at, 'Invalid native config request.');
    const type = request.type;
    const targetFile = request.targetFile;
    const host = type === 'eslint' ? input.eslint : input.stylelint;
    if (!host)
        return fail('host', at, 'The selected native host is required.');
    const config = type === 'eslint'
        ? await host.calculateConfigForFile(targetFile)
        : await host.resolveConfig(targetFile);
    const nativeValue = selectedRuleValue(config, setting);
    if (!validateGrantJsonInput(nativeValue).ok)
        return fail('input', at, 'Selected native setting is missing or is not JSON.');
    return {
        ok: true,
        value: {
            kind: 'config',
            type,
            file: request.file,
            targetFile,
            setting,
            nativeValue,
            expectedValue: request.expectedValue,
        },
    };
}
async function collectPath(request, at, input) {
    if (!Array.isArray(request.types) ||
        request.types.length === 0 ||
        request.types.some((type) => type !== 'eslint' && type !== 'stylelint') ||
        new Set(request.types).size !== request.types.length ||
        typeof request.class !== 'string' ||
        !Array.isArray(request.paths) ||
        typeof request.expectedIgnored !== 'boolean')
        return fail('input', at, 'Invalid native path class request.');
    const types = request.types;
    const targetFile = request.targetFile;
    const ignoredResults = [];
    for (const type of types) {
        const host = type === 'eslint' ? input.eslint : input.stylelint;
        if (!host)
            return fail('host', at, 'The selected native host is required.');
        const ignored = type === 'eslint'
            ? await host.isPathIgnored(targetFile)
            : stylelintIgnored(await host.lint(targetFile));
        if (typeof ignored !== 'boolean')
            return fail('input', at, 'Native ignore result is unavailable.');
        ignoredResults.push(ignored);
    }
    const isNativeIgnored = ignoredResults[0];
    if (ignoredResults.some((ignored) => ignored !== isNativeIgnored))
        return fail('input', at, 'Native hosts disagree about the selected path.');
    return {
        ok: true,
        value: {
            kind: 'pathClass',
            types: types.toSorted(compareText),
            class: request.class,
            paths: request.paths.toSorted(compareText),
            targetFile,
            nativeIgnored: isNativeIgnored,
            expectedIgnored: request.expectedIgnored,
        },
    };
}
export async function collectLintEffectiveConfig(input) {
    if (!isPlainRecord(input) || !Array.isArray(input.requests))
        return fail('input', '', 'Expected explicit settings requests.');
    const selections = [];
    for (const [index, request] of input.requests.entries()) {
        const at = `/requests/${String(index)}`;
        if (!isPlainRecord(request) ||
            typeof request.targetFile !== 'string' ||
            !path.isAbsolute(request.targetFile))
            return fail('input', at, 'A native targetFile must be absolute.');
        try {
            const requestKind = request.kind;
            if (requestKind !== 'config' && requestKind !== 'pathClass')
                return fail('input', at, 'Unknown settings request kind.');
            const collected = requestKind === 'config'
                ? await collectConfig(request, at, input)
                : await collectPath(request, at, input);
            if (!collected.ok)
                return collected;
            selections.push(collected.value);
        }
        catch {
            return fail('host', at, 'Native settings host could not inspect the explicit target.');
        }
    }
    return { ok: true, value: { selections } };
}
