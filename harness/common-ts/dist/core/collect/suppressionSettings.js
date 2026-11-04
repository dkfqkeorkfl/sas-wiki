import path from 'node:path';
import { isPlainRecord, validateGrantJsonInput } from '../pure/grants.js';
const fail = (code, at, message) => ({
    ok: false,
    diagnostics: [{ code: `common-ts/settings/${code}`, path: at, message }],
});
function selectedLeaf(config, pointer) {
    if (!/^(?:\/(?:[^~/]|~[01])*)*$/u.test(pointer))
        return undefined;
    if (pointer === '')
        return config;
    let current = config;
    for (const token of pointer.slice(1).split('/')) {
        if (typeof current !== 'object' || current === null)
            return undefined;
        const name = token.replaceAll('~1', '/').replaceAll('~0', '~');
        const descriptor = Object.getOwnPropertyDescriptor(current, name);
        if (!descriptor || !('value' in descriptor))
            return undefined;
        current = descriptor.value;
    }
    return current;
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
    if ((request.type !== 'eslint' && request.type !== 'stylelint') ||
        typeof request.file !== 'string' ||
        !request.file ||
        typeof request.setting !== 'string' ||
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
    const nativeValue = selectedLeaf(config, request.setting);
    if (!validateGrantJsonInput(nativeValue).ok)
        return fail('input', at, 'Selected native setting is missing or is not JSON.');
    return {
        ok: true,
        value: {
            kind: 'config',
            type,
            file: request.file,
            setting: request.setting,
            nativeValue,
            expectedValue: request.expectedValue,
            ...(Object.hasOwn(request, 'directOverrideValue') && {
                directOverrideValue: request.directOverrideValue,
            }),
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
        typeof request.expectedIgnored !== 'boolean' ||
        !Array.isArray(request.directOverridePaths))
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
            types,
            class: request.class,
            paths: request.paths,
            nativeIgnored: isNativeIgnored,
            expectedIgnored: request.expectedIgnored,
            directOverridePaths: request.directOverridePaths,
        },
    };
}
export async function collectSuppressionSettings(input) {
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
