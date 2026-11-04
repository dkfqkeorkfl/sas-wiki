import schema from '#common-ts/schemas/grants.v1.schema' with { type: 'json' };
import { compareExactGrantTimestamps, isPlainRecord, parseExactGrantTimestamp, validateGrantJsonInput, } from '../pure/grants.js';
import { compareText, createValidator, schemaDiagnostics, sortDiagnostics, } from '../pure/validation.js';
const hasValidStructure = createValidator(schema);
const diagnostic = (code, path, message) => ({
    code: `common-ts/grants/${code}`,
    path,
    message,
});
const failure = (diagnostics) => ({
    ok: false,
    diagnostics: sortDiagnostics(diagnostics),
});
function isValidText(value) {
    return value.length > 0 && value === value.trim() && !/[\r\n\u{2028}\u{2029}]/u.test(value);
}
function isValidRelativePath(value) {
    return (value.length > 0 &&
        !value.startsWith('/') &&
        !value.includes('\\') &&
        !value.includes('\0') &&
        value.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..'));
}
function isOrderedUnique(values) {
    return values.every((value, index) => value.length > 0 && (index === 0 || compareText(values[index - 1] ?? '', value) < 0));
}
function hasValidWindow(start, end) {
    if (compareExactGrantTimestamps(start, end) >= 0)
        return false;
    const seconds = end.epochSecond - start.epochSecond;
    return seconds < 3600 || (seconds === 3600 && end.fraction <= start.fraction);
}
function scopeIdentity(item) {
    const common = { kind: item.kind, reason: item.reason };
    if (item.kind === 'inline')
        return {
            ...common,
            type: item.type,
            file: item.file,
            form: item.form,
            targets: item.targets,
            lines: item.lines,
        };
    if (item.kind === 'config')
        return {
            ...common,
            type: item.type,
            file: item.file,
            setting: item.setting,
            value: item.value,
        };
    return { ...common, types: item.types, class: item.class, paths: item.paths };
}
function scopeKey(item) {
    return JSON.stringify(scopeIdentity(item), (_, nested) => isPlainRecord(nested)
        ? Object.fromEntries(Object.entries(nested).toSorted(([a], [b]) => compareText(a, b)))
        : nested);
}
function approvalBatchKey(item) {
    const identity = scopeKey(item);
    if (item.mode === 'baseline')
        return JSON.stringify([identity, 'baseline', item.baselineId]);
    const start = parseExactGrantTimestamp(item.approvedAt);
    const end = parseExactGrantTimestamp(item.commitBy);
    return JSON.stringify([
        identity,
        'grant',
        start && [start.epochSecond, start.fraction],
        end && [end.epochSecond, end.fraction],
    ]);
}
function textDiagnostics(item, path) {
    const diagnostics = [];
    for (const field of ['id', 'reason', 'rechallenge']) {
        const value = item[field];
        if (value !== undefined && !isValidText(value))
            diagnostics.push(diagnostic('text', `${path}/${field}`, 'Expected nonblank single-line text without outer whitespace.'));
    }
    return diagnostics;
}
function scopeDiagnostics(item, path) {
    const diagnostics = [];
    if ((item.kind === 'inline' || item.kind === 'config') && !isValidRelativePath(item.file))
        diagnostics.push(diagnostic('path', `${path}/file`, 'Expected an exact relative POSIX path.'));
    if (item.kind === 'inline') {
        if (!isOrderedUnique(item.targets))
            diagnostics.push(diagnostic('order', `${path}/targets`, 'Entries must be sorted and unique.'));
        if (item.form === 'same-line')
            diagnostics.push(diagnostic('form', `${path}/form`, 'Same-line suppressions are forbidden.'));
    }
    else if (item.kind === 'pathClass') {
        for (const field of ['types', 'paths'])
            if (!isOrderedUnique(item[field]))
                diagnostics.push(diagnostic('order', `${path}/${field}`, 'Entries must be sorted and unique.'));
        if (item.paths.some((value) => !isValidRelativePath(value)))
            diagnostics.push(diagnostic('path', `${path}/paths`, 'Expected relative POSIX patterns.'));
    }
    return diagnostics;
}
function windowDiagnostics(item, path) {
    const diagnostics = [];
    if (item.mode !== 'grant')
        return diagnostics;
    const start = parseExactGrantTimestamp(item.approvedAt);
    const end = parseExactGrantTimestamp(item.commitBy);
    if (start === undefined || end === undefined)
        diagnostics.push(diagnostic('timestamp', path, 'Approval timestamps need valid calendar dates, seconds, and offsets.'));
    else if (!hasValidWindow(start, end))
        diagnostics.push(diagnostic('window', path, 'The approval window must be positive and at most 3600 seconds.'));
    return diagnostics;
}
function semanticDiagnostics(item, path) {
    const diagnostics = textDiagnostics(item, path);
    diagnostics.push(...scopeDiagnostics(item, path), ...windowDiagnostics(item, path));
    return diagnostics;
}
export function decodeLegacySuppressionTable(input) {
    const json = validateGrantJsonInput(input);
    if (!json.ok)
        return json;
    if (!hasValidStructure(input))
        return failure(schemaDiagnostics(hasValidStructure.errors, 'common-ts/grants'));
    const diagnostics = [];
    const ids = new Set();
    const batches = new Set();
    const approvals = new Set();
    const baselineBatches = input.baselineBatches ?? [];
    for (const [index, batch] of baselineBatches.entries()) {
        if (!isValidText(batch.id) || batches.has(batch.id))
            diagnostics.push(diagnostic('batch', `/baselineBatches/${String(index)}/id`, 'Batch IDs must be unique nonblank text.'));
        batches.add(batch.id);
    }
    for (const [index, item] of input.items.entries()) {
        const path = `/items/${String(index)}`;
        diagnostics.push(...semanticDiagnostics(item, path));
        if (ids.has(item.id))
            diagnostics.push(diagnostic('duplicate', `${path}/id`, 'Grant IDs must be unique.'));
        ids.add(item.id);
        const approvalKey = approvalBatchKey(item);
        if (approvals.has(approvalKey))
            diagnostics.push(diagnostic('duplicate', path, 'An identity and approval batch must be unique.'));
        approvals.add(approvalKey);
        if (item.mode === 'baseline' && !batches.has(item.baselineId))
            diagnostics.push(diagnostic('batch', `${path}/baselineId`, 'Baseline must reference a fixed batch.'));
    }
    if (diagnostics.length > 0)
        return failure(diagnostics);
    return {
        ok: true,
        value: {
            $schema: input.$schema,
            items: input.items.toSorted((left, right) => compareText(left.id, right.id)),
            ...(input.baselineBatches !== undefined && { baselineBatches: input.baselineBatches }),
        },
    };
}
