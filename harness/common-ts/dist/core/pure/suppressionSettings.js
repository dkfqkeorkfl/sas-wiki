import { isPlainRecord, observationDiagnostics, reconcileSuppressionGrants, validateGrantJsonInput, validateSuppressionGrants, } from './grants.js';
const analyzers = new Set([
    'eslint',
    'stylelint',
    'knip',
    'jscpd',
    'secretlint',
    'vitest',
    'stryker',
]);
const pointer = /^(?:\/(?:[^~/]|~[01])*)*$/u;
const fail = (code, path, message) => ({
    ok: false,
    diagnostics: [{ code: `common-ts/settings/${code}`, path, message }],
});
function jsonKey(value) {
    if (Array.isArray(value))
        return `[${value.map((item) => jsonKey(item)).join(',')}]`;
    if (isPlainRecord(value)) {
        const keys = Object.keys(value).toSorted((left, right) => left.localeCompare(right));
        const members = keys.map((key) => JSON.stringify(key) + ':' + jsonKey(value[key]));
        return `{${members.join(',')}}`;
    }
    return JSON.stringify(value);
}
function isEqualJson(left, right) {
    return jsonKey(left) === jsonKey(right);
}
function severity(value) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first === 0 || first === 'off')
        return 0;
    if (first === 1 || first === 'warn')
        return 1;
    if (first === 2 || first === 'error')
        return 2;
    return undefined;
}
function eslintRuleRelaxation(actual, expected) {
    const actualSeverity = severity(actual);
    const expectedSeverity = severity(expected);
    if (actualSeverity === undefined || expectedSeverity === undefined)
        return undefined;
    if (actualSeverity !== expectedSeverity)
        return actualSeverity < expectedSeverity;
    if (isEqualJson(actual, expected))
        return false;
    return Array.isArray(actual) &&
        Array.isArray(expected) &&
        actual.length === 1 &&
        expected.length === 1
        ? false
        : undefined;
}
function isStringList(value) {
    return value.every((item) => typeof item === 'string');
}
function emptyIgnoreRelaxation(patterns) {
    const exclusions = patterns.filter((item) => !item.startsWith('!'));
    if (exclusions.length === 0)
        return undefined;
    const negations = patterns.filter((item) => item.startsWith('!'));
    if (negations.length === 0)
        return true;
    const exclusion = exclusions[0];
    if (exclusions.length !== 1 || patterns[0] !== exclusion || !exclusion.endsWith('/**'))
        return undefined;
    const directory = exclusion.slice(0, -2);
    if (/[?*[\]{}!]/u.test(directory))
        return undefined;
    return negations.every((item) => {
        const pattern = item.slice(1);
        if (!pattern.startsWith(directory) || !pattern.endsWith('/**'))
            return false;
        const descendant = pattern.slice(directory.length, -3);
        return descendant
            .split('/')
            .every((part) => part !== '' && part !== '.' && part !== '..' && !/[?*[\]{}!]/u.test(part));
    })
        ? true
        : undefined;
}
function orderedIgnoreRelaxation(actual, expected) {
    if (!isStringList(actual) || !isStringList(expected))
        return undefined;
    if (expected.length === 0)
        return emptyIgnoreRelaxation(actual);
    const shared = Math.min(actual.length, expected.length);
    if (actual.slice(0, shared).some((item, index) => !isEqualJson(item, expected[index])))
        return undefined;
    const isAdded = actual.length > expected.length;
    const changed = isAdded ? actual.slice(shared) : expected.slice(shared);
    const effects = changed.map((item) => item.startsWith('!') !== isAdded);
    return new Set(effects).size === 1 ? effects[0] : undefined;
}
function listRelaxation(actual, expected, isOrderedIgnore) {
    if (!Array.isArray(actual) || !Array.isArray(expected))
        return undefined;
    if (isEqualJson(actual, expected))
        return false;
    if (isOrderedIgnore)
        return orderedIgnoreRelaxation(actual, expected);
    const expectedKeys = new Set(expected.map((item) => jsonKey(item)));
    if (actual.some((item) => !expectedKeys.has(jsonKey(item))))
        return true;
    return actual.length < expected.length ? false : undefined;
}
const listControls = {
    knip: /^\/(?:ignoreDependencies|ignoreExportsUsedInFile|ignore|ignoreFiles)$/u,
    secretlint: /^\/(?:ignore|rules\/\d+\/(?:allows|allowMessageIds))$/u,
    jscpd: /^\/(?:ignore|ignorePattern)$/u,
    stryker: /^\/(?:excludedMutations|ignorers)$/u,
    stylelint: /^\/ignoreFiles$/u,
    vitest: /^\/coverage\/exclude$/u,
};
const rulePointer = /^\/rules\/(?:[^~/]|~[01])+$/u;
function stylelintRuleRelaxation(actual, expected) {
    if (actual === null && expected !== null)
        return true;
    if (expected === null && actual !== null)
        return false;
    return isEqualJson(actual, expected) ? false : undefined;
}
function jscpdMinimumRelaxation(actual, expected) {
    return typeof actual === 'number' &&
        typeof expected === 'number' &&
        Number.isSafeInteger(actual) &&
        Number.isSafeInteger(expected) &&
        actual > 0 &&
        expected > 0
        ? actual > expected
        : undefined;
}
function booleanRelaxation(actual, expected, isOffRelaxed) {
    if (typeof actual !== 'boolean' || typeof expected !== 'boolean')
        return undefined;
    return isOffRelaxed ? !actual && expected : actual && !expected;
}
// Only a selected, understood native control can establish a relaxation.
function isRelaxation(row) {
    const { type, setting, nativeValue: actual, expectedValue: expected } = row;
    if (type === 'eslint' && rulePointer.test(setting))
        return eslintRuleRelaxation(actual, expected);
    if (type === 'stylelint' && rulePointer.test(setting))
        return stylelintRuleRelaxation(actual, expected);
    if (type === 'jscpd' && ['/minTokens', '/minLines'].includes(setting))
        return jscpdMinimumRelaxation(actual, expected);
    if (type === 'secretlint' && /^\/rules\/\d+\/disabled$/u.test(setting))
        return booleanRelaxation(actual, expected, false);
    if (type === 'vitest' && setting === '/coverage/enabled')
        return booleanRelaxation(actual, expected, true);
    if (type === 'stryker' && setting === '/ignoreStatic')
        return booleanRelaxation(actual, expected, false);
    return listControls[type]?.test(setting)
        ? listRelaxation(actual, expected, setting === '/ignore' || setting === '/ignoreFiles')
        : undefined;
}
function configScope(row) {
    return jsonKey({
        type: row.type,
        file: row.file,
        setting: row.setting,
        value: row.nativeValue,
    });
}
function pathScope(row) {
    return jsonKey({ types: row.types, class: row.class, paths: row.paths });
}
function validateConfig(row, at) {
    if (typeof row.type !== 'string' ||
        !analyzers.has(row.type) ||
        typeof row.file !== 'string' ||
        !row.file ||
        typeof row.setting !== 'string' ||
        !pointer.test(row.setting) ||
        !Object.hasOwn(row, 'nativeValue') ||
        !Object.hasOwn(row, 'expectedValue'))
        return fail('input', at, 'Invalid selected analyzer, owner, pointer, or value.');
    const values = [
        ['nativeValue', row.nativeValue],
        ['expectedValue', row.expectedValue],
    ];
    if (Object.hasOwn(row, 'directOverrideValue'))
        values.push(['directOverrideValue', row.directOverrideValue]);
    for (const [name, value] of values)
        if (!validateGrantJsonInput(value).ok)
            return fail('input', `${at}/${name}`, 'Selected value must be bounded JSON.');
    const shape = observationDiagnostics({
        kind: 'config',
        type: row.type,
        file: row.file,
        setting: row.setting,
        value: row.nativeValue,
        reason: 'Selected native setting',
    }, at);
    return shape.length > 0 ? { ok: false, diagnostics: shape } : { ok: true, value: true };
}
function observeConfig(row, at, grants, seen) {
    const valid = validateConfig(row, at);
    if (!valid.ok)
        return valid;
    const key = jsonKey({ type: row.type, file: row.file, setting: row.setting });
    if (seen.has(key))
        return fail('duplicate', at, 'Duplicate selected native setting.');
    seen.add(key);
    if (Object.hasOwn(row, 'directOverrideValue') &&
        !isEqualJson(row.nativeValue, row.directOverrideValue))
        return fail('input', at, 'Direct override does not match the selected native value.');
    const relaxed = isRelaxation(row);
    if (relaxed === undefined)
        return fail('input', at, 'Unknown native setting or value; cannot establish its effect.');
    if (!relaxed)
        return { ok: true, value: undefined };
    const nativeScope = configScope(row);
    const matching = grants.filter((item) => item.kind === 'config' &&
        configScope({
            ...row,
            type: item.type,
            file: item.file,
            setting: item.setting,
            nativeValue: item.value,
        }) === nativeScope);
    const reason = matching.length === 1 ? matching[0].reason : '__unapproved__';
    return {
        ok: true,
        value: {
            kind: 'config',
            type: row.type,
            file: row.file,
            setting: row.setting,
            value: row.nativeValue,
            reason,
        },
    };
}
function validatePath(row, at) {
    const isValid = Array.isArray(row.types) &&
        row.types.length > 0 &&
        row.types.every((type) => typeof type === 'string' && analyzers.has(type)) &&
        typeof row.class === 'string' &&
        !!row.class &&
        Array.isArray(row.paths) &&
        row.paths.length > 0 &&
        row.paths.every((item) => typeof item === 'string' && !!item) &&
        Array.isArray(row.directOverridePaths) &&
        row.directOverridePaths.every((item) => typeof item === 'string') &&
        typeof row.nativeIgnored === 'boolean' &&
        typeof row.expectedIgnored === 'boolean';
    if (!isValid)
        return fail('input', at, 'Invalid selected path class.');
    const shape = observationDiagnostics({
        kind: 'pathClass',
        types: row.types,
        class: row.class,
        paths: row.paths,
        reason: 'Selected native paths',
    }, at);
    return shape.length > 0 ? { ok: false, diagnostics: shape } : { ok: true, value: true };
}
function observePath(row, at, grants, seen) {
    const valid = validatePath(row, at);
    if (!valid.ok)
        return valid;
    const key = pathScope(row);
    if (seen.has(key))
        return fail('duplicate', at, 'Duplicate selected path class.');
    seen.add(key);
    if (!row.nativeIgnored || row.expectedIgnored)
        return { ok: true, value: undefined };
    if (row.paths.some((item) => !row.directOverridePaths.includes(item)))
        return fail('input', at, 'Ignored path has no matching direct exclusion.');
    const matching = grants.filter((item) => item.kind === 'pathClass' &&
        pathScope({ ...row, types: item.types, class: item.class, paths: item.paths }) === key);
    const reason = matching.length === 1 ? matching[0].reason : '__unapproved__';
    return {
        ok: true,
        value: { kind: 'pathClass', types: row.types, class: row.class, paths: row.paths, reason },
    };
}
export function checkSuppressionSettings(input) {
    if (!isPlainRecord(input) ||
        !Array.isArray(input.selections) ||
        !Array.isArray(input.grants) ||
        !Array.isArray(input.assignedTypes) ||
        !Array.isArray(input.completeKinds))
        return fail('input', '', 'Expected selections, grants, assignedTypes, and completeKinds.');
    const checked = validateSuppressionGrants({
        $schema: './grants.schema.json',
        items: input.grants,
    });
    if (!checked.ok)
        return checked;
    const observations = [];
    const seen = new Set();
    for (const [index, row] of input.selections.entries()) {
        const at = `/selections/${String(index)}`;
        if (!isPlainRecord(row) || !['config', 'pathClass'].includes(row.kind))
            return fail('input', at, 'Expected a config or pathClass selection.');
        const observed = row.kind === 'config'
            ? observeConfig(row, at, checked.value.items, seen)
            : observePath(row, at, checked.value.items, seen);
        if (!observed.ok)
            return observed;
        if (observed.value)
            observations.push(observed.value);
    }
    const reconciled = reconcileSuppressionGrants({
        grants: input.grants,
        observations,
        assignedTypes: input.assignedTypes,
        completeKinds: input.completeKinds,
    });
    return reconciled.ok ? { ok: true, value: { observations } } : reconciled;
}
