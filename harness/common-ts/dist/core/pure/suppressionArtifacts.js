import { isPlainRecord } from './grants.js';
import { normalizeMutationPath, validateMutationReport, } from './mutationReport.js';
const diagnostic = (kind, at, message) => ({
    code: `common-ts/suppression-artifacts/${kind}`,
    path: at,
    message,
});
const failure = (at, message) => ({
    ok: false,
    diagnostics: [diagnostic('input', at, message)],
});
function isRecord(value) {
    return isPlainRecord(value);
}
function isSafeFile(value) {
    return typeof value === 'string' && normalizeMutationPath(value) === value;
}
function sourceIndex(input) {
    const files = new Map();
    for (const [index, row] of input.source.entries()) {
        if (!isRecord(row) ||
            !isSafeFile(row.file) ||
            typeof row.text !== 'string' ||
            files.has(row.file))
            return failure(`/source/${String(index)}`, 'Source files must be unique safe paths with text.');
        files.set(row.file, { text: row.text });
    }
    return { ok: true, value: files };
}
function selectedIndex(input) {
    const files = new Set();
    for (const [index, file] of input.selectedFiles.entries()) {
        if (!isSafeFile(file) || files.has(file))
            return failure(`/selectedFiles/${String(index)}`, 'Selected files must be unique safe paths.');
        files.add(file);
    }
    return { ok: true, value: files };
}
function validateObservations(input) {
    for (const [index, row] of input.inline.entries()) {
        const observation = isRecord(row) ? row.observation : undefined;
        if (!isRecord(observation) ||
            observation.kind !== 'inline' ||
            typeof observation.type !== 'string' ||
            !isSafeFile(observation.file) ||
            !Array.isArray(observation.targets) ||
            observation.targets.some((target) => typeof target !== 'string') ||
            !Number.isSafeInteger(row.start) ||
            !Number.isSafeInteger(row.end) ||
            row.start < 0 ||
            row.end <= row.start)
            return failure(`/inline/${String(index)}`, 'Invalid current inline observation or source span.');
    }
    for (const [index, row] of input.settings.entries()) {
        if (!isRecord(row) ||
            typeof row.type !== 'string' ||
            !isSafeFile(row.file) ||
            typeof row.setting !== 'string' ||
            !Object.hasOwn(row, 'nativeValue'))
            return failure(`/settings/${String(index)}`, 'Invalid current native setting observation.');
    }
    return { ok: true, value: true };
}
function utf16Lines(source) {
    if (source.utf16)
        return source.utf16;
    const starts = [];
    const lengths = [];
    let offset = 0;
    for (const line of source.text.split('\n')) {
        starts.push(offset);
        lengths.push(line.length);
        offset += line.length + 1;
    }
    source.utf16 = { starts, lengths };
    return source.utf16;
}
function position(source, line, column) {
    if (!Number.isSafeInteger(line) || line < 1 || !Number.isSafeInteger(column) || column < 1)
        return undefined;
    const lines = utf16Lines(source);
    return line > lines.starts.length || column > lines.lengths[line - 1] + 1
        ? undefined
        : lines.starts[line - 1] + column - 1;
}
function lineAtOffset(starts, offset) {
    let lower = 0;
    let upper = starts.length;
    while (lower < upper) {
        const middle = Math.floor((lower + upper) / 2);
        if (starts[middle] <= offset)
            lower = middle + 1;
        else
            upper = middle;
    }
    return lower;
}
function hasMatchingDirective(input, file, source, mutant, start) {
    const mutantLine = mutant.location?.start.line;
    if (mutantLine === undefined)
        return false;
    const { text } = source;
    return input.inline.some(({ observation, start: from, end: to }) => {
        if (observation.kind !== 'inline' ||
            observation.type !== 'stryker' ||
            observation.file !== file ||
            !Number.isSafeInteger(from) ||
            !Number.isSafeInteger(to) ||
            from < 0 ||
            to > text.length ||
            from >= to ||
            !observation.targets.includes(mutant.mutatorName ?? ''))
            return false;
        const comment = text.slice(from, to);
        if (!/Stryker disable next-line/u.test(comment))
            return false;
        const commentLine = lineAtOffset(utf16Lines(source).starts, from);
        return mutantLine === commentLine + 1 && start > to;
    });
}
function currentStrykerSource(file, entry, sources) {
    const source = sources.get(file);
    if (source === undefined)
        return failure(`/source/${file}`, 'Every reported Stryker file requires current source text.');
    if (entry.source === undefined)
        return failure(`/report/files/${file}/source`, 'Artifact evidence requires report source text.');
    if (entry.source !== source.text)
        return failure(`/report/files/${file}/source`, 'Report source differs from current source text.');
    return { ok: true, value: source };
}
function checkStrykerMutant(input, file, source, mutant, at) {
    if (!mutant.location || !mutant.mutatorName || !mutant.id)
        return failure(at, 'Current source comparison needs mutant id, mutator, and location.');
    const start = position(source, mutant.location.start.line, mutant.location.start.column);
    const end = position(source, mutant.location.end.line, mutant.location.end.column);
    if (start === undefined || end === undefined || start >= end)
        return failure(at, 'Mutant coordinates do not identify a current source span.');
    const hasInline = hasMatchingDirective(input, file, source, mutant, start);
    if (!hasInline && mutant.status === 'Ignored') {
        const hasExactConfig = input.settings.some((setting) => setting.type === 'stryker' &&
            setting.setting === '/excludedMutations' &&
            Array.isArray(setting.nativeValue) &&
            setting.nativeValue.includes(mutant.mutatorName));
        if (!hasExactConfig)
            return failure(at, 'Ignored mutant has no matching current inline or exact native setting evidence.');
    }
    return {
        ok: true,
        value: hasInline && mutant.status !== 'Ignored'
            ? diagnostic('violation', at, 'Completed mutant contradicts a current inline disable instruction.')
            : undefined,
    };
}
function checkStrykerFile(input, file, entry, selected, sources) {
    if (selected.size > 0 && !selected.has(file))
        return failure(`/report/files/${file}`, 'Report file is outside selected files.');
    const current = currentStrykerSource(file, entry, sources);
    if (!current.ok)
        return current;
    const diagnostics = [];
    for (const [index, mutant] of entry.mutants.entries()) {
        const at = `/report/files/${file}/mutants/${String(index)}`;
        const checked = checkStrykerMutant(input, file, current.value, mutant, at);
        if (!checked.ok)
            return checked;
        if (checked.value)
            diagnostics.push(checked.value);
    }
    return { ok: true, value: diagnostics };
}
function checkStryker(input, selected, sources) {
    const report = validateMutationReport(input.report);
    if (!report.ok)
        return failure('/report', 'Invalid Stryker mutation report.');
    if ([...selected].some((file) => !sources.has(file)))
        return failure('/source', 'Selected Stryker files require current source text.');
    const diagnostics = [];
    for (const [file, entry] of Object.entries(report.value.files)) {
        const checked = checkStrykerFile(input, file, entry, selected, sources);
        if (!checked.ok)
            return checked;
        diagnostics.push(...checked.value);
    }
    return diagnostics.length > 0
        ? { ok: false, diagnostics }
        : {
            ok: true,
            value: {
                checkedFiles: Object.keys(report.value.files),
                scope: 'selected-current-source-only',
            },
        };
}
function isFiniteNonnegative(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
function isNonnegativeInteger(value) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function isJscpdLocation(value, positions) {
    if (!isNonnegativeInteger(value.column) ||
        !isNonnegativeInteger(value.position) ||
        !isNonnegativeInteger(value.line) ||
        value.line < 1 ||
        value.line > positions.starts.length ||
        !positions.boundaries.has(value.position))
        return false;
    const lineStart = positions.starts[value.line - 1];
    const nextLineStart = positions.starts.at(value.line);
    return (value.position === lineStart + value.column &&
        (nextLineStart === undefined || value.position < nextLineStart) &&
        value.position <= positions.byteLength);
}
function byteLocations(source) {
    if (source.utf8)
        return source.utf8;
    const bytes = Buffer.from(source.text, 'utf8');
    const starts = [0];
    for (const [index, byte] of bytes.entries())
        if (byte === 10)
            starts.push(index + 1);
    const boundaries = new Set([0]);
    let offset = 0;
    for (const character of source.text) {
        offset += Buffer.byteLength(character, 'utf8');
        boundaries.add(offset);
    }
    source.utf8 = { starts, boundaries, byteLength: bytes.length };
    return source.utf8;
}
function isJscpdEndpoint(value, selected, sources) {
    if (!isRecord(value) || !isSafeFile(value.name))
        return false;
    const file = value.name;
    if (selected.size > 0 && !selected.has(file))
        return false;
    const source = sources.get(file);
    if (source === undefined ||
        !Number.isSafeInteger(value.start) ||
        !Number.isSafeInteger(value.end) ||
        value.start < 1 ||
        value.end < value.start)
        return false;
    const start = value.startLoc;
    const end = value.endLoc;
    if (!isRecord(start) || !isRecord(end))
        return false;
    const positions = byteLocations(source);
    const hasValidLocations = isJscpdLocation(start, positions) && isJscpdLocation(end, positions);
    return (hasValidLocations &&
        value.start === start.line &&
        value.end === end.line &&
        start.position < end.position &&
        start.line <= end.line &&
        value.end <= positions.starts.length);
}
function checkJscpd(input, selected, sources) {
    const report = input.report;
    if (!isRecord(report) ||
        !isRecord(report.statistics) ||
        !Array.isArray(report.duplicates) ||
        !isRecord(report.statistics.total) ||
        !isRecord(report.statistics.formats))
        return failure('/report', 'Invalid jscpd JSON report structure.');
    const countKeys = [
        'clones',
        'duplicatedLines',
        'duplicatedTokens',
        'lines',
        'newClones',
        'newDuplicatedLines',
        'sources',
        'tokens',
    ];
    if (typeof report.statistics.detectionDate !== 'string' ||
        [report.statistics.total, ...Object.values(report.statistics.formats)].some((entry) => !isRecord(entry) ||
            countKeys.some((key) => !isNonnegativeInteger(entry[key])) ||
            !isFiniteNonnegative(entry.percentage) ||
            !isFiniteNonnegative(entry.percentageTokens)))
        return failure('/report/statistics', 'Invalid jscpd statistics.');
    if ([...selected].some((file) => !sources.has(file)))
        return failure('/source', 'Selected jscpd files require current source text.');
    const checked = new Set();
    for (const [index, duplicate] of report.duplicates.entries()) {
        if (!isRecord(duplicate) ||
            !isJscpdEndpoint(duplicate.firstFile, selected, sources) ||
            !isJscpdEndpoint(duplicate.secondFile, selected, sources) ||
            typeof duplicate.format !== 'string' ||
            !isNonnegativeInteger(duplicate.lines) ||
            !isNonnegativeInteger(duplicate.tokens))
            return failure(`/report/duplicates/${String(index)}`, 'Invalid jscpd duplicate path or UTF-8 byte range.');
        checked.add(duplicate.firstFile.name);
        checked.add(duplicate.secondFile.name);
    }
    return { ok: true, value: { checkedFiles: [...checked], scope: 'selected-current-source-only' } };
}
const knipCategories = new Set([
    'owners',
    'binaries',
    'catalog',
    'catalogReferences',
    'cycles',
    'dependencies',
    'devDependencies',
    'duplicates',
    'enumMembers',
    'exports',
    'files',
    'namespaceMembers',
    'nsExports',
    'nsTypes',
    'optionalPeerDependencies',
    'types',
    'unlisted',
    'unresolved',
]);
function isKnipItem(value) {
    return isRecord(value) && typeof value.name === 'string';
}
function isKnipCategory(category, items) {
    if (!knipCategories.has(category) || !Array.isArray(items))
        return false;
    const isNested = category === 'cycles' || category === 'duplicates';
    return items.every((group) => isNested
        ? Array.isArray(group) && group.every((item) => isKnipItem(item))
        : isKnipItem(group));
}
function validateKnipEntry(entry, index, checked) {
    if (!isRecord(entry) || !isSafeFile(entry.file) || checked.has(entry.file))
        return failure(`/report/issues/${String(index)}`, 'Invalid or duplicate Knip issue file.');
    for (const [category, items] of Object.entries(entry)) {
        if (category === 'file')
            continue;
        if (!knipCategories.has(category))
            return failure(`/report/issues/${String(index)}/${category}`, 'Unknown Knip issue category.');
        if (!isKnipCategory(category, items))
            return failure(`/report/issues/${String(index)}/${category}`, 'Invalid Knip issue entries.');
    }
    checked.add(entry.file);
    return { ok: true, value: entry.file };
}
function checkKnip(input, selected, sources) {
    const report = input.report;
    if (!isRecord(report) || !Array.isArray(report.issues))
        return failure('/report/issues', 'Knip report needs an issues array.');
    const checked = new Set();
    for (const [index, issues] of report.issues.entries()) {
        const valid = validateKnipEntry(issues, index, checked);
        if (!valid.ok)
            return valid;
        const file = valid.value;
        if (selected.size > 0 && !selected.has(file))
            return failure(`/report/issues/${file}`, 'Knip issue is outside selected files.');
        if (!sources.has(file))
            return failure(`/source/${file}`, 'Knip issue requires current source text.');
    }
    if ([...selected].some((file) => !sources.has(file)))
        return failure('/source', 'Selected Knip files require current source text; issues omit ignored findings.');
    return {
        ok: true,
        value: { checkedFiles: [...checked], scope: 'selected-current-source-only' },
    };
}
export function checkSuppressionArtifacts(input) {
    if (!isRecord(input) ||
        !['stryker', 'jscpd', 'knip'].includes(input.tool) ||
        !['mutation', 'report'].includes(input.gate) ||
        (input.tool === 'stryker') !== (input.gate === 'mutation') ||
        !Array.isArray(input.selectedFiles) ||
        !Array.isArray(input.source) ||
        !Array.isArray(input.inline) ||
        !Array.isArray(input.settings))
        return failure('', 'Invalid artifact tool, gate, or observation lists.');
    const selected = selectedIndex(input);
    if (!selected.ok)
        return selected;
    const sources = sourceIndex(input);
    if (!sources.ok)
        return sources;
    const observations = validateObservations(input);
    if (!observations.ok)
        return observations;
    if (input.tool === 'stryker')
        return checkStryker(input, selected.value, sources.value);
    if (input.tool === 'jscpd')
        return checkJscpd(input, selected.value, sources.value);
    return checkKnip(input, selected.value, sources.value);
}
