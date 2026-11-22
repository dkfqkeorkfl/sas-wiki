import { isPlainRecord, validateGrantJsonInput } from './grants.js';
import { isOrderedUnique, isValidRelativePath } from './validation.js';
const analyzers = new Set(['eslint', 'stylelint']);
const configFields = new Set([
    'kind',
    'type',
    'file',
    'targetFile',
    'setting',
    'nativeValue',
    'expectedValue',
]);
const pathClassFields = new Set([
    'kind',
    'types',
    'class',
    'paths',
    'targetFile',
    'nativeIgnored',
    'expectedIgnored',
]);
const pointer = /^(?:\/(?:[^~/]|~[01])*)*$/u;
const diagnostic = (code, path, message) => ({
    code: `common-ts/lint-effective-config/${code}`,
    path,
    message,
});
const fail = (code, path, message) => ({
    ok: false,
    diagnostics: [diagnostic(code, path, message)],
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
function ruleOptions(value) {
    return Array.isArray(value) ? value.slice(1) : [];
}
function eslintRuleRelaxation(actual, expected) {
    const actualSeverity = severity(actual);
    const expectedSeverity = severity(expected);
    if (actualSeverity === undefined || expectedSeverity === undefined)
        return undefined;
    const expectedOptions = ruleOptions(expected);
    if (expectedOptions.length === 0 || isEqualJson(ruleOptions(actual), expectedOptions))
        return actualSeverity < expectedSeverity;
    if (actualSeverity === 0 && expectedSeverity !== 0)
        return true;
    if (expectedSeverity === 0)
        return false;
    return undefined;
}
const rulePointer = /^\/rules\/(?:[^~/]|~[01])+$/u;
export function isRulePointer(setting) {
    return rulePointer.test(setting);
}
function stylelintValues(value) {
    return Array.isArray(value) ? value : [value];
}
function isStylelintOff(values) {
    return values[0] === null;
}
function stylelintRuleRelaxation(actual, expected) {
    const actualValues = stylelintValues(actual);
    const expectedValues = stylelintValues(expected);
    if (actualValues.length === 0 || expectedValues.length === 0)
        return undefined;
    if (isEqualJson(actualValues, expectedValues) || isStylelintOff(expectedValues))
        return false;
    if (isStylelintOff(actualValues))
        return true;
    return undefined;
}
// A valid JSON Pointer can still name a setting whose effect is unknown.
function isRelaxation(row, analyzer) {
    const { setting, nativeValue: actual, expectedValue: expected } = row;
    if (!isRulePointer(setting))
        return undefined;
    if (analyzer === 'eslint')
        return eslintRuleRelaxation(actual, expected);
    return stylelintRuleRelaxation(actual, expected);
}
function validateConfig(row, at) {
    const analyzer = row.type;
    if ((analyzer !== 'eslint' && analyzer !== 'stylelint') ||
        typeof row.file !== 'string' ||
        !row.file ||
        typeof row.setting !== 'string' ||
        !pointer.test(row.setting) ||
        !Object.hasOwn(row, 'nativeValue') ||
        !Object.hasOwn(row, 'expectedValue'))
        return fail('input', at, 'Invalid selected analyzer, owner, pointer, or value.');
    if (!isValidRelativePath(row.file))
        return fail('input', `${at}/file`, 'Expected an exact relative POSIX path.');
    const values = [
        ['nativeValue', row.nativeValue],
        ['expectedValue', row.expectedValue],
    ];
    for (const [name, value] of values)
        if (!validateGrantJsonInput(value).ok)
            return fail('input', `${at}/${name}`, 'Selected value must be bounded JSON.');
    return validateGrantJsonInput(row).ok
        ? { ok: true, value: analyzer }
        : fail('input', at, 'Selected configuration must be bounded JSON.');
}
function checkConfig(row, at, seen) {
    const valid = validateConfig(row, at);
    if (!valid.ok)
        return valid;
    const key = jsonKey({
        type: row.type,
        file: row.file,
        targetFile: row.targetFile,
        setting: row.setting,
    });
    if (seen.has(key))
        return fail('duplicate', at, 'Duplicate selected native setting.');
    seen.add(key);
    const relaxed = isRelaxation(row, valid.value);
    if (relaxed === undefined)
        return fail('input', at, 'Unknown native setting or value; cannot establish its effect.');
    return {
        ok: true,
        value: relaxed
            ? diagnostic('weakened', at, 'Resolved rule value is weaker than the expected value.')
            : undefined,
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
        typeof row.nativeIgnored === 'boolean' &&
        typeof row.expectedIgnored === 'boolean';
    if (!isValid || !validateGrantJsonInput(row).ok)
        return fail('input', at, 'Invalid selected path class.');
    if (!isOrderedUnique(row.types))
        return fail('input', `${at}/types`, 'Entries must be sorted and unique.');
    if (!isOrderedUnique(row.paths))
        return fail('input', `${at}/paths`, 'Entries must be sorted and unique.');
    if (!row.paths.every(isValidRelativePath))
        return fail('input', `${at}/paths`, 'Expected relative POSIX patterns.');
    return { ok: true, value: true };
}
function checkPath(row, at, seen) {
    const valid = validatePath(row, at);
    if (!valid.ok)
        return valid;
    const key = jsonKey({
        types: row.types,
        class: row.class,
        paths: row.paths,
        targetFile: row.targetFile,
    });
    if (seen.has(key))
        return fail('duplicate', at, 'Duplicate selected path class.');
    seen.add(key);
    if (!row.nativeIgnored || row.expectedIgnored)
        return { ok: true, value: undefined };
    return {
        ok: true,
        value: diagnostic('ignored', at, 'Path class is ignored although the expected configuration checks it.'),
    };
}
function checkSelection(row, at, seen) {
    if (!isPlainRecord(row) || !['config', 'pathClass'].includes(row.kind))
        return fail('input', at, 'Expected a config or pathClass selection.');
    const allowedFields = row.kind === 'config' ? configFields : pathClassFields;
    const unknownField = Object.keys(row).find((key) => !allowedFields.has(key));
    if (unknownField !== undefined)
        return fail('input', `${at}/${unknownField}`, 'Unknown selection field.');
    if (typeof row.targetFile !== 'string' || !row.targetFile)
        return fail('input', `${at}/targetFile`, 'Expected a non-empty target file.');
    return row.kind === 'config' ? checkConfig(row, at, seen) : checkPath(row, at, seen);
}
export function checkLintEffectiveConfig(input) {
    if (!isPlainRecord(input) || !Array.isArray(input.selections))
        return fail('input', '', 'Expected selections.');
    const unknownInputField = Object.keys(input).find((key) => key !== 'selections');
    if (unknownInputField !== undefined)
        return fail('input', `/${unknownInputField}`, 'Unknown input field.');
    const violations = [];
    const seen = new Set();
    for (const [index, row] of input.selections.entries()) {
        const at = `/selections/${String(index)}`;
        const checked = checkSelection(row, at, seen);
        if (!checked.ok)
            return checked;
        if (checked.value)
            violations.push(checked.value);
    }
    return violations.length > 0
        ? { ok: false, diagnostics: violations }
        : { ok: true, value: { checked: true } };
}
