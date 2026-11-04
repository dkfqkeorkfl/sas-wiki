import { sortDiagnostics } from './validation.js';
import { compareExactGrantTimestamps, grantIdentityKey, isPlainRecord, observationDiagnostics, parseExactGrantTimestamp, parseGrantWindow, validateGrantJsonInput, validateSuppressionGrants, } from './grants.js';
const diagnostic = (code, path, message) => ({
    code: `common-ts/grants/${code}`,
    path,
    message,
});
const failure = (diagnostics) => ({
    ok: false,
    diagnostics: sortDiagnostics(diagnostics),
});
const isFixedOid = (value) => typeof value === 'string' && /^(?:[a-f\d]{40}|[a-f\d]{64})$/iu.test(value);
function checkedGrants(input) {
    if (!Array.isArray(input))
        return failure([diagnostic('input', '/grants', 'Expected grant items.')]);
    const checked = validateSuppressionGrants({
        $schema: './grants.schema.json',
        items: input,
    });
    return checked.ok ? { ok: true, value: checked.value.items } : checked;
}
export function checkSuppressionGrantWindow(input) {
    const json = validateGrantJsonInput(input);
    if (!json.ok)
        return json;
    if (!isPlainRecord(input) || !isPlainRecord(input.grant))
        return failure([diagnostic('input', '', 'Expected a grant and introduction time.')]);
    const checked = checkedGrants([input.grant]);
    if (!checked.ok)
        return failure(checked.diagnostics);
    const grant = checked.value[0];
    if (!grant.grant)
        return failure([diagnostic('window', '/grant', 'Expected a timed grant.')]);
    const introducedAt = parseExactGrantTimestamp(input.introducedAt);
    if (introducedAt === undefined)
        return failure([
            diagnostic('timestamp', '/introducedAt', 'Expected an exact timestamp with seconds and an offset.'),
        ]);
    const window = parseGrantWindow(grant.grant);
    return window === undefined ||
        compareExactGrantTimestamps(introducedAt, window.start) < 0 ||
        compareExactGrantTimestamps(introducedAt, window.end) > 0
        ? failure([
            diagnostic('window', '/introducedAt', 'Introduction is outside the approval window.'),
        ])
        : { ok: true, value: { withinWindow: true } };
}
function isBaselineInput(value) {
    return (isPlainRecord(value) &&
        Array.isArray(value.current) &&
        Array.isArray(value.anchors) &&
        value.anchors.every((anchor) => isPlainRecord(anchor) &&
            typeof anchor.commit === 'string' &&
            Array.isArray(anchor.observations)));
}
function isCheckedObservation(value, path, diagnostics) {
    diagnostics.push(...observationDiagnostics(value, path));
    return diagnostics.length === 0;
}
function anchorScope(item, path, commit) {
    if (!isPlainRecord(item))
        return failure(observationDiagnostics(item, path));
    const normalized = item.kind === 'inline' && item.approvalId === undefined
        ? { ...item, approvalId: 'historical' }
        : item;
    const diagnostics = [];
    return isCheckedObservation(normalized, path, diagnostics)
        ? { ok: true, value: JSON.stringify([commit, grantIdentityKey(normalized)]) }
        : failure(diagnostics);
}
function anchoredScopes(anchors) {
    const diagnostics = [];
    const seen = new Set();
    const scopes = new Set();
    for (const [index, anchor] of anchors.entries()) {
        const commit = anchor.commit.toLowerCase();
        if (!isFixedOid(anchor.commit) || seen.has(commit))
            diagnostics.push(diagnostic('anchor', `/anchors/${String(index)}/commit`, 'Anchor must be a unique fixed commit OID.'));
        seen.add(commit);
        for (const [position, item] of anchor.observations.entries()) {
            const path = `/anchors/${String(index)}/observations/${String(position)}`;
            const checked = anchorScope(item, path, commit);
            if (checked.ok)
                scopes.add(checked.value);
            else
                diagnostics.push(...checked.diagnostics);
        }
    }
    return diagnostics.length > 0 ? failure(diagnostics) : { ok: true, value: scopes };
}
export function checkSuppressionBaseline(input) {
    const json = validateGrantJsonInput(input);
    if (!json.ok)
        return json;
    if (!isBaselineInput(input) ||
        Object.keys(input).some((key) => !['current', 'anchors'].includes(key)))
        return failure([diagnostic('input', '', 'Expected current and fixed anchors.')]);
    const current = checkedGrants(input.current);
    const evidence = anchoredScopes(input.anchors);
    const diagnostics = [];
    if (!current.ok)
        diagnostics.push(...current.diagnostics);
    if (!evidence.ok)
        diagnostics.push(...evidence.diagnostics);
    if (!current.ok || !evidence.ok)
        return failure(diagnostics);
    for (const item of current.value) {
        if (!item.baseline) {
            diagnostics.push(diagnostic('baseline', `/items/${item.id}`, 'Expected baseline entries only.'));
            continue;
        }
        const key = JSON.stringify([item.baseline.commit.toLowerCase(), grantIdentityKey(item)]);
        if (!evidence.value.has(key))
            diagnostics.push(diagnostic('anchor', `/items/${item.id}`, 'Baseline has no matching exception in its fixed anchor.'));
    }
    return diagnostics.length > 0 ? failure(diagnostics) : { ok: true, value: { valid: true } };
}
