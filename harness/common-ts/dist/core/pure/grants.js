import schema from '#common-ts/schemas/grants.schema' with { type: 'json' };
import { compareText, createValidator, isOrderedUnique, isValidRelativePath, schemaDiagnostics, sortDiagnostics, } from './validation.js';
import { suppressionGrantMessage } from './suppressionMessages.js';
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
const nativeObjectSource = Function.prototype.toString.call(Object);
export function isPlainRecord(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return false;
    const prototype = Object.getPrototypeOf(value);
    if (prototype === null || prototype === Object.prototype)
        return true;
    if (Object.getPrototypeOf(prototype) !== null)
        return false;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'constructor');
    const constructor = descriptor && 'value' in descriptor ? descriptor.value : undefined;
    return (typeof constructor === 'function' &&
        Object.getOwnPropertyDescriptor(constructor, 'prototype')?.value === prototype &&
        Function.prototype.toString.call(constructor) === nativeObjectSource);
}
// Counts expanded JSON code units plus one unit per value. Shared subtrees are measured once,
// then charged at each occurrence. This is an input safety budget, not a policy threshold.
const MAX_EXPANDED_JSON_UNITS = 16 * 1024 * 1024;
const OVER_BUDGET = MAX_EXPANDED_JSON_UNITS + 1;
function addJsonCost(current, additional) {
    return Math.min(OVER_BUDGET, current + additional);
}
function jsonStringCost(value) {
    let cost = 3;
    for (let index = 0; index < value.length; index += 1) {
        const code = value.codePointAt(index) ?? 0;
        if (code > 65_535) {
            cost = addJsonCost(cost, 2);
            index += 1;
        }
        else if ((code >= 55_296 && code <= 57_343) ||
            (code < 0x20 && ![8, 9, 10, 12, 13].includes(code)))
            cost = addJsonCost(cost, 6);
        else if ([8, 9, 10, 12, 13, 34, 92].includes(code))
            cost = addJsonCost(cost, 2);
        else
            cost = addJsonCost(cost, 1);
        if (cost > MAX_EXPANDED_JSON_UNITS)
            return cost;
    }
    return cost;
}
function scalarJsonCost(value) {
    if (value === null)
        return 5;
    if (typeof value === 'boolean')
        return value ? 5 : 6;
    if (typeof value === 'number')
        return Number.isFinite(value) ? JSON.stringify(value).length + 1 : undefined;
    if (typeof value === 'string')
        return jsonStringCost(value);
    return undefined;
}
function objectJsonCost(value, state, depth) {
    let cost = 3;
    let height = 0;
    const keys = Object.keys(value);
    for (const [index, key] of keys.entries()) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (descriptor === undefined || !('value' in descriptor))
            return undefined;
        const child = measureJsonCost(descriptor.value, state, depth + 1);
        if (child === undefined)
            return undefined;
        const keyCost = scalarJsonCost(key);
        if (keyCost === undefined)
            return undefined;
        cost = addJsonCost(cost, keyCost - 1 + 1 + child.cost + (index > 0 ? 1 : 0));
        height = Math.max(height, child.height + 1);
        if (cost > MAX_EXPANDED_JSON_UNITS)
            return { cost, height };
    }
    return Object.getOwnPropertyNames(value).length === keys.length ? { cost, height } : undefined;
}
function arrayJsonCost(value, state, depth) {
    if (value.length > MAX_EXPANDED_JSON_UNITS)
        return { cost: OVER_BUDGET, height: 0 };
    let cost = 3;
    let height = 0;
    for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (descriptor === undefined || !('value' in descriptor))
            return undefined;
        const child = measureJsonCost(descriptor.value, state, depth + 1);
        if (child === undefined)
            return undefined;
        cost = addJsonCost(cost, child.cost + (index > 0 ? 1 : 0));
        height = Math.max(height, child.height + 1);
        if (cost > MAX_EXPANDED_JSON_UNITS)
            return { cost, height };
    }
    return Object.getOwnPropertyNames(value).length === value.length + 1
        ? { cost, height }
        : undefined;
}
function measureJsonCost(value, state, depth) {
    if (depth > 256)
        return undefined;
    const scalar = scalarJsonCost(value);
    if (scalar !== undefined)
        return { cost: scalar, height: 0 };
    if (typeof value !== 'object' || value === null)
        return undefined;
    if (!Array.isArray(value) && !isPlainRecord(value))
        return undefined;
    if (Object.getOwnPropertySymbols(value).length > 0 || state.active.has(value))
        return undefined;
    const completed = state.completed.get(value);
    if (completed !== undefined)
        return depth + completed.height <= 256 || completed.cost > MAX_EXPANDED_JSON_UNITS
            ? completed
            : undefined;
    state.active.add(value);
    const cost = Array.isArray(value)
        ? arrayJsonCost(value, state, depth)
        : objectJsonCost(value, state, depth);
    state.active.delete(value);
    if (cost !== undefined)
        state.completed.set(value, cost);
    return cost;
}
function expandedJsonCost(value) {
    try {
        return measureJsonCost(value, { active: new Set(), completed: new WeakMap() }, 0)?.cost;
    }
    catch {
        return undefined;
    }
}
export function validateGrantJsonInput(value) {
    const cost = expandedJsonCost(value);
    if (cost === undefined)
        return failure([diagnostic('json', '', 'Expected finite, acyclic JSON values.')]);
    if (cost > MAX_EXPANDED_JSON_UNITS)
        return failure([diagnostic('resource-limit', '', 'Expanded JSON exceeds 16,777,216 units.')]);
    return { ok: true, value: { valid: true } };
}
function isValidText(value) {
    return value.length > 0 && value === value.trim() && !/[\r\n\u{2028}\u{2029}]/u.test(value);
}
function isValidApprovalId(value) {
    return value.length > 0 && !/[\s[\]]/u.test(value);
}
// Deliberately accepts seconds and an explicit offset, but never normalizes an invalid calendar date.
export function parseExactGrantTimestamp(value) {
    if (typeof value !== 'string')
        return undefined;
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(?:Z|([+-])(\d{2}):(\d{2}))$/u.exec(value);
    if (!match)
        return undefined;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6]);
    const offsetHour = match[8] ? Number(match[9]) : 0;
    const offsetMinute = match[8] ? Number(match[10]) : 0;
    const isLeap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (month < 1 ||
        month > 12 ||
        day < 1 ||
        day > (days[month - 1] ?? 0) ||
        hour > 23 ||
        minute > 59 ||
        second > 59 ||
        offsetHour > 23 ||
        offsetMinute > 59)
        return undefined;
    const wholeSeconds = match[7] ? value.replace(match[7], '') : value;
    const epoch = Date.parse(wholeSeconds);
    const fractionDigits = match.at(7)?.slice(1) ?? '';
    let fractionEnd = fractionDigits.length;
    while (fractionEnd > 0 && fractionDigits[fractionEnd - 1] === '0')
        fractionEnd -= 1;
    return Number.isNaN(epoch)
        ? undefined
        : { epochSecond: epoch / 1000, fraction: fractionDigits.slice(0, fractionEnd) };
}
export function compareExactGrantTimestamps(left, right) {
    if (left.epochSecond !== right.epochSecond)
        return left.epochSecond < right.epochSecond ? -1 : 1;
    if (left.fraction === right.fraction)
        return 0;
    return left.fraction < right.fraction ? -1 : 1;
}
function decimalDuration(value) {
    const text = String(value);
    const exponentAt = text.indexOf('e-');
    if (exponentAt !== -1)
        return {
            seconds: 0,
            fraction: '0'.repeat(Number(text.slice(exponentAt + 2)) - 1) +
                text.slice(0, exponentAt).replace('.', ''),
        };
    const point = text.indexOf('.');
    return point === -1
        ? { seconds: value, fraction: '' }
        : { seconds: Number(text.slice(0, point)), fraction: text.slice(point + 1) };
}
export function parseGrantWindow(input) {
    if (!isPlainRecord(input))
        return undefined;
    const start = parseExactGrantTimestamp(input.approvedAt);
    const timeout = input.timeoutSeconds;
    if (start === undefined ||
        typeof timeout !== 'number' ||
        !Number.isFinite(timeout) ||
        timeout <= 0 ||
        timeout > 3600)
        return undefined;
    const duration = decimalDuration(timeout);
    const length = Math.max(start.fraction.length, duration.fraction.length);
    const digits = Array.from({ length }, () => '0');
    let carry = 0;
    for (let index = length - 1; index >= 0; index--) {
        const sum = Number(start.fraction[index] ?? 0) + Number(duration.fraction[index] ?? 0) + carry;
        digits[index] = String(sum % 10);
        carry = Math.floor(sum / 10);
    }
    let end = length;
    while (end > 0 && digits[end - 1] === '0')
        end -= 1;
    return {
        start,
        end: {
            epochSecond: start.epochSecond + duration.seconds + carry,
            fraction: digits.slice(0, end).join(''),
        },
    };
}
export function grantIdentity(item) {
    const { kind, reason, type, file, targets, lines } = item;
    return { kind, reason, type, file, targets, lines };
}
export function grantIdentityKey(item) {
    const fields = Object.entries(grantIdentity(item));
    const orderedFields = fields.toSorted(([left], [right]) => compareText(left, right));
    return JSON.stringify(Object.fromEntries(orderedFields));
}
export function grantAuthorizationKey(item) {
    const scope = grantIdentityKey(item);
    return JSON.stringify(['id' in item ? item.id : item.approvalId, scope]);
}
function shapeDiagnostics(item, path) {
    const diagnostics = [];
    for (const field of ['id', 'reason', 'rechallenge']) {
        const value = item[field];
        if (value !== undefined && !isValidText(value))
            diagnostics.push(diagnostic('text', `${path}/${field}`, 'Expected nonblank single-line text without outer whitespace.'));
    }
    if (!isValidApprovalId(item.id))
        diagnostics.push(diagnostic('id', `${path}/id`, 'Expected an approval ID token.'));
    if (!isValidRelativePath(item.file))
        diagnostics.push(diagnostic('path', `${path}/file`, 'Expected an exact relative POSIX path.'));
    if (!isOrderedUnique(item.targets))
        diagnostics.push(diagnostic('order', `${path}/targets`, 'Entries must be sorted and unique.'));
    return diagnostics;
}
function semanticDiagnostics(item, path) {
    const diagnostics = shapeDiagnostics(item, path);
    if (!item.grant)
        return diagnostics;
    if (parseExactGrantTimestamp(item.grant.approvedAt) === undefined)
        diagnostics.push(diagnostic('timestamp', path, 'Approval timestamps need valid calendar dates, seconds, and offsets.'));
    else if (parseGrantWindow(item.grant) === undefined)
        diagnostics.push(diagnostic('window', path, 'The approval window must be positive and at most 3600 seconds.'));
    return diagnostics;
}
export function validateSuppressionGrants(input) {
    const json = validateGrantJsonInput(input);
    if (!json.ok)
        return json;
    if (!hasValidStructure(input))
        return failure(schemaDiagnostics(hasValidStructure.errors, 'common-ts/grants').map((entry) => entry.path.endsWith('/grant/timeoutSeconds') &&
            ['common-ts/grants/exclusiveMinimum', 'common-ts/grants/maximum'].includes(entry.code)
            ? diagnostic('window', entry.path, 'The approval window must be positive and at most 3600 seconds.')
            : entry));
    const diagnostics = [];
    const ids = new Set();
    for (const [index, item] of input.items.entries()) {
        const path = `/items/${String(index)}`;
        diagnostics.push(...semanticDiagnostics(item, path));
        if (ids.has(item.id))
            diagnostics.push(diagnostic('duplicate', `${path}/id`, 'Grant IDs must be unique.'));
        ids.add(item.id);
    }
    if (diagnostics.length > 0)
        return failure(diagnostics);
    return {
        ok: true,
        value: {
            $schema: input.$schema,
            items: input.items.toSorted((left, right) => compareText(left.id, right.id)),
        },
    };
}
export function mergeSuppressionGrantTables(tables) {
    const json = validateGrantJsonInput(tables);
    if (!json.ok)
        return json;
    if (!Array.isArray(tables))
        return failure([diagnostic('input', '', 'Expected grant tables.')]);
    const merged = {
        $schema: './grants.schema.json',
        items: [],
    };
    const diagnostics = [];
    const ids = new Set();
    for (const [index, table] of tables.entries()) {
        const checked = validateSuppressionGrants(table);
        if (!checked.ok) {
            diagnostics.push(...checked.diagnostics.map((entry) => ({
                ...entry,
                path: `/tables/${String(index)}${entry.path}`,
            })));
            continue;
        }
        mergeCheckedTable(checked.value, index, { merged, diagnostics, ids });
    }
    if (diagnostics.length > 0)
        return failure(diagnostics);
    merged.items.sort((left, right) => compareText(left.id, right.id));
    return { ok: true, value: merged };
}
function mergeCheckedTable(table, index, state) {
    for (const item of table.items) {
        if (state.ids.has(item.id))
            state.diagnostics.push(diagnostic('duplicate', `/tables/${String(index)}/items/${item.id}`, 'Grant IDs must be unique across tables.'));
        state.ids.add(item.id);
        state.merged.items.push(item);
    }
}
export function observationDiagnostics(value, path) {
    const json = validateGrantJsonInput(value);
    if (!json.ok)
        return json.diagnostics.map((entry) => ({ ...entry, path: `${path}${entry.path}` }));
    if (!isPlainRecord(value))
        return [diagnostic('observation', path, 'Expected a JSON observation.')];
    const allowed = new Set([
        'kind',
        'reason',
        'rechallenge',
        'type',
        'file',
        'form',
        'targets',
        'lines',
        'count',
        'approvalId',
        'introducedAt',
    ]);
    if (Object.keys(value).some((key) => !allowed.has(key)))
        return [diagnostic('observation', path, 'Unknown observation property.')];
    if (value.kind !== 'inline')
        return [diagnostic('observation', path, 'Unknown observation kind.')];
    if (typeof value.approvalId !== 'string' || !isValidApprovalId(value.approvalId))
        return [diagnostic('observation', path, 'Expected an inline approval ID only.')];
    if (value.form !== undefined && (typeof value.form !== 'string' || !isValidText(value.form)))
        return [diagnostic('observation', path, 'Expected a valid native form.')];
    const fields = Object.fromEntries(Object.entries(value).filter(([key]) => !['introducedAt', 'approvalId', 'form'].includes(key)));
    const candidate = {
        ...fields,
        id: 'observation',
        ...(value.count === undefined && { count: 1 }),
        baseline: { commit: '0'.repeat(40) },
    };
    const checked = validateSuppressionGrants({
        $schema: './grants.schema.json',
        items: [candidate],
    });
    return checked.ok
        ? []
        : checked.diagnostics.map((entry) => ({ ...entry, path: `${path}${entry.path}` }));
}
function collectAssignedTypes(assignedTypes) {
    const assigned = new Set();
    const diagnostics = [];
    for (const type of assignedTypes) {
        if (typeof type === 'string' && isValidText(type))
            assigned.add(type);
        else
            diagnostics.push(diagnostic('input', '/assignedTypes', 'Expected analyzer type names.'));
    }
    return { assigned, diagnostics };
}
function usageDiagnostics(grants, observations) {
    const approved = new Map();
    const used = new Map();
    const diagnostics = [];
    for (const item of grants)
        approved.set(grantAuthorizationKey(item), item);
    for (const [index, item] of observations.entries()) {
        const key = grantAuthorizationKey(item);
        if (!approved.has(key)) {
            diagnostics.push(diagnostic('missing', `/observations/${String(index)}`, suppressionGrantMessage(item, 'missing')));
            continue;
        }
        const count = (used.get(key) ?? 0) + (item.count ?? 1);
        if (Number.isSafeInteger(count))
            used.set(key, count);
        else
            diagnostics.push(diagnostic('count', `/observations/${String(index)}`, 'Observed count exceeds the safe integer range.'));
    }
    for (const [key, item] of approved) {
        const count = used.get(key) ?? 0;
        if (count === 0)
            diagnostics.push(diagnostic('unused', `/grants/${item.id}`, 'Approval is not used.'));
        else if (count > item.count)
            diagnostics.push(diagnostic('count', `/grants/${item.id}`, suppressionGrantMessage(item, 'count', count)));
    }
    return diagnostics;
}
export function reconcileSuppressionGrants(input) {
    const json = validateGrantJsonInput(input);
    if (!json.ok)
        return json;
    if (!isPlainRecord(input) ||
        !Array.isArray(input.grants) ||
        !Array.isArray(input.observations) ||
        !Array.isArray(input.assignedTypes) ||
        Object.keys(input).some((key) => !['grants', 'observations', 'assignedTypes'].includes(key)))
        return failure([diagnostic('input', '', 'Expected grants, observations, and assigned types.')]);
    const checked = validateSuppressionGrants({
        $schema: './grants.schema.json',
        items: input.grants,
    });
    if (!checked.ok)
        return failure(checked.diagnostics);
    const { assigned, diagnostics } = collectAssignedTypes(input.assignedTypes);
    for (const [index, item] of input.observations.entries())
        diagnostics.push(...observationDiagnostics(item, `/observations/${String(index)}`));
    if (diagnostics.length > 0)
        return failure(diagnostics);
    const grants = checked.value.items;
    for (const item of grants) {
        if (!assigned.has(item.type))
            diagnostics.push(diagnostic('unassigned', `/grants/${item.id}`, 'Grant analyzer has no assigned consumer.'));
    }
    if (diagnostics.length > 0)
        return failure(diagnostics);
    const usage = usageDiagnostics(grants, input.observations);
    return usage.length > 0 ? failure(usage) : { ok: true, value: { matched: true } };
}
