import { execFile } from 'node:child_process';
import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { selectPaths, validatePatterns } from '../pure/paths.js';
import { checkSuppressionBaseline, checkSuppressionGrantWindow } from '../pure/grantHistory.js';
import { grantIdentityKey, isPlainRecord, mergeSuppressionGrantTables, parseExactGrantTimestamp, parseGrantWindow, reconcileSuppressionGrants, validateSuppressionGrants, } from '../pure/grants.js';
import { isSupportedInlineSuppressionType } from '../pure/suppressionTypes.js';
import { collectSuppressionText, isSupportedSuppressionTextFile } from './suppressionText.js';
import { collectCssComments } from './cssComments.js';
import { gitExecutionEnvironment } from './gitEnvironment.js';
import { defaultGitLimits, describeGitFailure, GitCauseError } from './gitFailure.js';
import { isWithin } from './isWithin.js';
import { collectSourceComments } from './sourceComments.js';
import { parseSourceSyntax } from './sourceSyntax.js';
import { listTrackedEntries } from './trackedFiles.js';
const executeFile = promisify(execFile);
const checkId = 'common-ts/suppression-grants';
const issue = (code, file, message) => ({
    code: `${checkId}/${code}`,
    path: file,
    message,
});
const fail = (diagnostics) => ({ ok: false, diagnostics });
async function git(root, arguments_) {
    try {
        const { stdout } = await executeFile('git', arguments_, {
            cwd: root,
            env: gitExecutionEnvironment(),
            encoding: 'utf8',
            timeout: defaultGitLimits.timeoutMs,
            maxBuffer: defaultGitLimits.maxBuffer,
        });
        return stdout;
    }
    catch (error) {
        // The reported message names the cause; other failures keep their original error.
        const failure = describeGitFailure(error, defaultGitLimits, { cwd: root });
        if (failure)
            throw new GitCauseError(failure, error);
        throw error;
    }
}
async function oid(root, reference) {
    if (!reference ||
        reference.startsWith('-') ||
        reference.includes('\0') ||
        reference.includes('..'))
        throw new Error('Unsafe Git ref.');
    const output = await git(root, [
        'rev-parse',
        '--verify',
        '--end-of-options',
        reference + '^{commit}',
    ]);
    const value = output.trim();
    if (!/^(?:[a-f\d]{40}|[a-f\d]{64})$/u.test(value))
        throw new Error('Invalid commit OID.');
    return value.toLowerCase();
}
// Reading and parsing share one failure message, except a named Git cause, which must reach
// the caller instead of being replaced by it.
async function parseGrantTable(snapshot, file) {
    try {
        return { ok: true, value: JSON.parse(await snapshot.read(file)) };
    }
    catch (error) {
        if (error instanceof GitCauseError)
            throw error;
        return fail([issue('grant-file', file, 'Cannot read or parse the grant table.')]);
    }
}
async function headOrUnborn(root) {
    try {
        return await oid(root, 'HEAD');
    }
    catch (error) {
        // A timeout or overflow says nothing about whether HEAD exists, so it is not an unborn branch.
        if (error instanceof GitCauseError)
            throw error;
        const branchOutput = await git(root, ['symbolic-ref', '-q', 'HEAD']);
        const branch = branchOutput.trim();
        if (!branch.startsWith('refs/heads/'))
            throw error;
        const references = await git(root, ['for-each-ref', '--format=%(refname)', 'refs/heads']);
        if (references.split('\n').includes(branch))
            throw error;
        return undefined;
    }
}
function isValidOptions(options) {
    const allowed = new Set([
        'repoRoot',
        'basePath',
        'include',
        'exclude',
        'grantFiles',
        'assignedTypes',
        'forbiddenTypes',
        'completeKinds',
        'mode',
        'snapshot',
        'now',
        'base',
        'head',
        'testGlobs',
        'projectKind',
        'previousGrantFiles',
    ]);
    if (!isPlainRecord(options) ||
        Object.keys(options).some((key) => !allowed.has(key)) ||
        !['full', 'pre-commit', 'range'].includes(options.mode) ||
        !hasValidLists(options) ||
        !hasValidPolicySelectors(options))
        return false;
    if (options.mode === 'full')
        return (options.now === undefined &&
            options.base === undefined &&
            options.head === undefined &&
            (options.snapshot === undefined || new Set(['index', 'worktree']).has(options.snapshot)));
    if (options.mode === 'pre-commit')
        return (typeof options.now === 'string' &&
            parseExactGrantTimestamp(options.now) !== undefined &&
            options.base === undefined &&
            options.head === undefined &&
            options.snapshot === undefined);
    return (typeof options.base === 'string' &&
        options.base.length > 0 &&
        typeof options.head === 'string' &&
        options.head.length > 0 &&
        options.now === undefined &&
        options.snapshot === undefined);
}
function hasValidLists(options) {
    const values = [
        options.include,
        options.exclude,
        options.grantFiles,
        options.assignedTypes,
        options.forbiddenTypes ?? [],
        options.completeKinds,
    ];
    const areStringLists = values.every((value) => Array.isArray(value) && value.every((item) => typeof item === 'string'));
    return (areStringLists &&
        options.include.length > 0 &&
        options.grantFiles.length > 0 &&
        (options.assignedTypes.length > 0 || options.forbiddenTypes?.length === 1) &&
        options.completeKinds.length === 1 &&
        options.completeKinds[0] === 'inline' &&
        options.assignedTypes.every((type) => isSupportedInlineSuppressionType(type)) &&
        (options.forbiddenTypes === undefined ||
            (options.forbiddenTypes.length === 1 && options.forbiddenTypes[0] === 'secretlint')));
}
function hasValidPolicySelectors(options) {
    const isProjectKindValid = options.projectKind === undefined || ['app', 'library'].includes(options.projectKind);
    const areTestGlobsValid = options.testGlobs === undefined ||
        (Array.isArray(options.testGlobs) &&
            options.testGlobs.every((item) => typeof item === 'string'));
    const arePreviousFilesValid = options.previousGrantFiles === undefined ||
        (Array.isArray(options.previousGrantFiles) &&
            options.previousGrantFiles.every((item) => typeof item === 'string'));
    return isProjectKindValid && areTestGlobsValid && arePreviousFilesValid;
}
function parseTree(output) {
    if (output && !output.endsWith('\0'))
        throw new Error('Malformed tree output.');
    return output
        .split('\0')
        .filter(Boolean)
        .map((record) => {
        const tab = record.indexOf('\t');
        const [mode = '', , objectId = ''] = record.slice(0, tab).split(' ', 3);
        if (tab === -1 || !/^(?:[a-f\d]{40}|[a-f\d]{64})$/u.test(objectId))
            throw new Error('Malformed tree entry.');
        let kind;
        switch (mode) {
            case '120000': {
                kind = 'symlink';
                break;
            }
            case '160000': {
                kind = 'gitlink';
                break;
            }
            default: {
                kind = 'file';
            }
        }
        return { path: record.slice(tab + 1), mode, objectId, stage: 0, kind };
    });
}
async function indexSnapshot(root, isWorktree) {
    const listed = await listTrackedEntries({ repoRoot: root });
    if (!listed.ok)
        throw new Error(listed.diagnostics[0]?.message ?? 'Cannot read index.');
    const byPath = new Map();
    for (const entry of listed.value)
        if (entry.stage === 0 && !byPath.has(entry.path))
            byPath.set(entry.path, entry);
    return {
        entries: listed.value,
        byPath,
        read: async (file) => {
            const entry = byPath.get(file);
            if (!entry)
                throw new Error('Selected file has no stage-zero blob.');
            if (!isWorktree)
                return git(root, ['cat-file', 'blob', entry.objectId]);
            const full = path.join(root, file);
            let ancestor = root;
            const ancestors = file.split('/').slice(0, -1);
            for (const part of ancestors) {
                ancestor = path.join(ancestor, part);
                const stat = await lstat(ancestor);
                if (!stat.isDirectory() || stat.isSymbolicLink())
                    throw new Error('Selected worktree path traverses a symlink or non-directory.');
            }
            const stat = await lstat(full);
            const resolved = await realpath(full);
            if (!isWithin(root, full) || !stat.isFile() || !isWithin(root, resolved))
                throw new Error('Selected worktree path is not a regular file inside the repository.');
            return readFile(full, 'utf8');
        },
    };
}
async function treeSnapshot(root, commit) {
    const entries = parseTree(await git(root, ['ls-tree', '-rz', '--full-tree', commit]));
    const byPath = new Map();
    for (const entry of entries)
        if (!byPath.has(entry.path))
            byPath.set(entry.path, entry);
    return {
        entries,
        byPath,
        read: async (file) => {
            const entry = byPath.get(file);
            if (!entry)
                throw new Error('Selected file is absent from the tree.');
            return git(root, ['cat-file', 'blob', entry.objectId]);
        },
    };
}
function selected(snapshot, prefix, include, exclude) {
    const paths = snapshot.entries
        .map((entry) => entry.path)
        .filter((file) => !prefix || file.startsWith(`${prefix}/`))
        .map((file) => (prefix ? file.slice(prefix.length + 1) : file));
    const names = selectPaths({ paths, include, exclude }).map((file) => prefix ? `${prefix}/${file}` : file);
    const selectedNames = new Set(names);
    const bad = snapshot.entries.filter((entry) => selectedNames.has(entry.path) && (entry.stage !== 0 || entry.kind !== 'file'));
    return bad.length > 0
        ? fail(bad.map((entry) => issue('selection', entry.path, 'Selected file must be a resolved regular file.')))
        : { ok: true, value: names };
}
// Current tables must match a file; historical snapshots may predate every table.
async function tables(snapshot, prefix, patterns, { allowEmpty = false } = {}) {
    const files = selected(snapshot, prefix, patterns, []);
    if (!files.ok)
        return files;
    if (files.value.some((file) => !file.endsWith('.grants.json')))
        return fail([
            issue('grant-file', '', 'Grant tables must use the .grants.json filename suffix.'),
        ]);
    if (!allowEmpty && files.value.length === 0)
        return fail([issue('grant-files', patterns.join(','), 'No grant table matched.')]);
    const found = [];
    for (const file of files.value) {
        const checked = await readGrantTable(snapshot, file);
        if (!checked.ok)
            return checked;
        found.push(checked.value);
    }
    return mergeSuppressionGrantTables(found);
}
async function readGrantTable(snapshot, file) {
    const parsed = await parseGrantTable(snapshot, file);
    if (!parsed.ok)
        return parsed;
    const checked = validateSuppressionGrants(parsed.value);
    return checked.ok
        ? checked
        : fail(checked.diagnostics.map((entry) => ({ ...entry, path: `${file}${entry.path}` })));
}
function reconcileCurrent(items, found, options) {
    return reconcileSuppressionGrants({
        grants: items,
        observations: found,
        assignedTypes: options.assignedTypes,
        completeKinds: options.completeKinds,
    });
}
function lowerBound(items, offset, position) {
    let low = 0;
    let high = items.length;
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        const item = items[middle];
        if (item !== undefined && position(item) < offset)
            low = middle + 1;
        else
            high = middle;
    }
    return low;
}
function indexSourceLines(source) {
    let start = 0;
    const lines = source.split('\n').map((line) => {
        const indexed = { start, trimEnd: start + line.trimEnd().length };
        start += line.length + 1;
        return indexed;
    });
    return { lines, cursor: 0 };
}
function sourceLineAt(lines, offset) {
    return lowerBound(lines, offset + 1, (line) => line.start) - 1;
}
function target(source, index, end) {
    const { lines } = index;
    // Inspected comment ends are nondecreasing, including repeated decisions for one comment.
    let start = Math.max(index.cursor, end);
    const whitespace = /\s/u;
    while (start < source.length && whitespace.test(source.charAt(start)))
        start++;
    index.cursor = start;
    if (start === source.length)
        return { text: '', line: sourceLineAt(lines, end) + 1 };
    const at = sourceLineAt(lines, start);
    return { text: source.slice(start, lines[at]?.trimEnd), line: at + 1 };
}
function coverageForm(text) {
    return /^(?:\/\/|\/\*)\s*(?:v8|c8|istanbul|node:coverage) ignore (next|if|else)\b/u.exec(text)?.[1];
}
function hintAffectedNode(node, form, compiler) {
    if (form === 'next')
        return node;
    if (!compiler.isIfStatement(node))
        return undefined;
    return form === 'if' ? node.thenStatement : node.elseStatement;
}
function coverageSpanSlot(entries, start, nodeEnd) {
    const previous = entries.at(-1);
    if (previous?.start !== start)
        return entries.length;
    return previous.nodeEnd < nodeEnd ? entries.length - 1 : undefined;
}
function indexAffectedSpans(compiler, sourceFile, source) {
    const nodes = [];
    function visit(node) {
        if (node !== sourceFile)
            nodes.push({ node, start: node.getStart(sourceFile) });
        compiler.forEachChild(node, visit);
    }
    visit(sourceFile);
    // Stable sorting preserves the first DFS candidate when start and end both tie.
    nodes.sort((left, right) => left.start - right.start);
    const index = { next: [], if: [], else: [] };
    const forms = ['next', 'if', 'else'];
    let cursor = 0;
    let whitespaceStart = 0;
    for (const { node, start } of nodes) {
        const preceding = source.slice(cursor, start).trimEnd();
        if (preceding)
            whitespaceStart = cursor + preceding.length;
        cursor = start;
        for (const form of forms) {
            const affected = hintAffectedNode(node, form, compiler);
            if (!affected)
                continue;
            const entries = index[form];
            const slot = coverageSpanSlot(entries, start, node.end);
            if (slot === undefined)
                continue;
            entries[slot] = {
                start,
                nodeEnd: node.end,
                whitespaceStart,
                span: [affected.getStart(sourceFile), affected.end],
            };
        }
    }
    return index;
}
function affectedSpan(item, form, index) {
    const entries = index[form];
    const entry = entries.at(lowerBound(entries, item.end, (candidate) => candidate.start));
    return entry && item.end >= entry.whitespaceStart ? entry.span : undefined;
}
function withAffectedSpans(file, source, comments) {
    const coverage = comments.filter((item) => coverageForm(item.text));
    if (coverage.length === 0)
        return { ok: true, value: comments };
    const parsed = parseSourceSyntax({ file, source });
    if (!parsed.ok)
        return parsed;
    const { compiler, sourceFile } = parsed.value;
    const index = indexAffectedSpans(compiler, sourceFile, source);
    return {
        ok: true,
        value: comments.map((item) => {
            const form = coverageForm(item.text);
            if (!form)
                return item;
            const span = affectedSpan(item, form, index);
            return span ? { ...item, affectedStart: span[0], affectedEnd: span[1] } : item;
        }),
    };
}
async function occurrences(snapshot, prefix, options, isEmptyAllowed = false) {
    const files = selected(snapshot, prefix, options.include, options.exclude);
    if (!files.ok)
        return files;
    const found = [];
    const supported = files.value.filter(isSupportedSuppressionTextFile);
    if (!isEmptyAllowed && supported.length === 0)
        return fail([
            issue('selection', options.include.join(','), 'No supported source or text file was selected.'),
        ]);
    for (const file of supported) {
        const result = await occurrencesInFile(snapshot, prefix, options, file);
        if (!result.ok)
            return result;
        found.push(...result.value);
    }
    return { ok: true, value: found };
}
async function inspectOccurrencesInFile(snapshot, prefix, options, file) {
    const source = await snapshot.read(file);
    const relative = prefix ? file.slice(prefix.length + 1) : file;
    const isCode = /\.(?:[cm]?[jt]sx?|css)$/u.test(relative);
    const ranged = isCode
        ? commentsWithAffectedSpans(relative, source)
        : { ok: true, value: [] };
    if (!ranged.ok)
        return ranged;
    const inspected = collectSuppressionText({
        file: relative,
        source,
        comments: ranged.value,
        testFiles: options.testGlobs,
        projectKind: options.projectKind,
        forbiddenTypes: options.forbiddenTypes,
    });
    return inspected.ok
        ? { ok: true, value: { source, relative, occurrences: inspected.value } }
        : inspected;
}
async function occurrencesInFile(snapshot, prefix, options, file) {
    const inspected = await inspectOccurrencesInFile(snapshot, prefix, options, file);
    if (!inspected.ok)
        return inspected;
    const { source, relative, occurrences } = inspected.value;
    let lineIndex;
    const found = [];
    for (const occurrence of occurrences) {
        const { decision } = occurrence;
        if (decision.classification === 'forbidden' || decision.classification === 'unknown')
            return fail([
                issue('marker', relative, `Forbidden or unknown suppression marker: ${decision.classification}.`),
            ]);
        if (!decision.observation)
            continue;
        if (!decision.observation.approvalId)
            return fail([issue('marker', relative, 'A current suppression needs an approval ID.')]);
        const observation = {
            ...decision.observation,
            approvalId: decision.observation.approvalId,
        };
        lineIndex ??= indexSourceLines(source);
        const materialized = materializeOccurrence(source, relative, lineIndex, occurrence, observation);
        if (!materialized.ok)
            return materialized;
        found.push(materialized.value);
    }
    return { ok: true, value: found };
}
function commentsWithAffectedSpans(file, source) {
    const comments = file.endsWith('.css')
        ? collectCssComments({ file, source })
        : collectSourceComments({ file, source });
    if (!comments.ok)
        return comments;
    return file.endsWith('.css') ? comments : withAffectedSpans(file, source, comments.value);
}
function materializeOccurrence(source, relative, lineIndex, occurrence, observation) {
    const statement = target(source, lineIndex, occurrence.end);
    const lineStart = source.lastIndexOf('\n', occurrence.start - 1) + 1;
    const sameLineSource = source.slice(lineStart, occurrence.start).trim();
    const isAffectedSourcePresent = Boolean(observation.form === 'same-line' ? sameLineSource : statement.text);
    return isAffectedSourcePresent
        ? { ok: true, value: { observation } }
        : fail([issue('marker', relative, 'A suppression marker has no affected source line.')]);
}
function historicalGrantPatterns(options) {
    return [...new Set([...options.grantFiles, ...(options.previousGrantFiles ?? [])])];
}
function contractKey(item) {
    const window = item.grant && parseGrantWindow(item.grant);
    let authorization;
    if (window) {
        const { start, end } = window;
        authorization = ['grant', start.epochSecond, start.fraction, end.epochSecond, end.fraction];
    }
    else
        authorization = ['baseline', item.baseline?.commit.toLowerCase()];
    return JSON.stringify([
        item.id,
        grantIdentityKey(item),
        item.kind === 'inline' ? item.count : undefined,
        item.rechallenge,
        authorization,
    ]);
}
function parentContractKeys(parents) {
    const keys = new Set();
    for (const parent of parents)
        for (const grant of parent.items)
            keys.add(contractKey(grant));
    return keys;
}
function checkChangedContracts(current, parents, timestamp) {
    const parentKeys = parentContractKeys(parents);
    const hasPreviousContract = parentKeys.size > 0;
    for (const item of current.items) {
        const key = contractKey(item);
        if (parentKeys.has(key))
            continue;
        if (item.baseline) {
            if (hasPreviousContract)
                return fail([issue('baseline', item.id, 'A changed baseline needs a timed grant.')]);
            continue;
        }
        const isWithinWindow = checkSuppressionGrantWindow({ grant: item, introducedAt: timestamp }).ok;
        if (!isWithinWindow)
            return fail([issue('introduction', item.id, 'Approval introduction is outside its window.')]);
    }
    return { ok: true, value: undefined };
}
async function baselineFileEvidence(snapshot, prefix, options, file) {
    const entry = snapshot.byPath.get(file);
    if (!entry || !isSupportedSuppressionTextFile(file))
        return { ok: true, value: [] };
    if (entry.stage !== 0 || entry.kind !== 'file')
        return fail([issue('selection', file, 'Selected file must be a resolved regular file.')]);
    const inspected = await inspectOccurrencesInFile(snapshot, prefix, options, file);
    if (!inspected.ok)
        return inspected;
    const { source, relative, occurrences } = inspected.value;
    const evidence = [];
    let lineIndex;
    for (const occurrence of occurrences) {
        const { decision } = occurrence;
        if (decision.classification === 'forbidden' ||
            decision.classification === 'unknown' ||
            !decision.observation?.approvalId)
            continue;
        const observation = {
            ...decision.observation,
            approvalId: decision.observation.approvalId,
        };
        lineIndex ??= indexSourceLines(source);
        if (!materializeOccurrence(source, relative, lineIndex, occurrence, observation).ok)
            continue;
        evidence.push(observation);
    }
    return { ok: true, value: evidence };
}
function baselineFilesByReference(items, prefix) {
    const filesByReference = new Map();
    for (const item of items) {
        const reference = item.baseline?.commit.toLowerCase();
        if (!reference)
            continue;
        const files = filesByReference.get(reference) ?? new Set();
        if (item.kind === 'inline')
            files.add(prefix ? `${prefix}/${item.file}` : item.file);
        filesByReference.set(reference, files);
    }
    return filesByReference;
}
async function anchorFileEvidence(root, anchor, files, prefix, options, cache) {
    const snapshot = await treeSnapshot(root, anchor);
    const observed = [];
    for (const file of files) {
        const key = JSON.stringify([anchor, file]);
        let evidence = cache.get(key);
        if (!evidence) {
            const checked = await baselineFileEvidence(snapshot, prefix, options, file);
            if (!checked.ok)
                return checked;
            evidence = checked.value;
            cache.set(key, evidence);
        }
        observed.push(...evidence);
    }
    return { ok: true, value: observed };
}
async function checkFixedBaseline(root, prefix, options, table, lineageHead, observationsByAnchor) {
    const items = table.items.filter((item) => Boolean(item.baseline));
    if (items.length === 0)
        return { ok: true, value: undefined };
    if (!lineageHead)
        return fail([issue('input', '', 'A baseline needs a committed fixed anchor.')]);
    const shallow = await git(root, ['rev-parse', '--is-shallow-repository']);
    if (shallow.trim() === 'true')
        return fail([issue('input', '', 'Shallow history cannot prove a fixed anchor.')]);
    const grouped = new Map();
    for (const [reference, files] of baselineFilesByReference(items, prefix)) {
        const anchor = await oid(root, reference);
        await git(root, ['merge-base', '--is-ancestor', anchor, lineageHead]);
        const checked = await anchorFileEvidence(root, anchor, files, prefix, options, observationsByAnchor);
        if (!checked.ok)
            return checked;
        grouped.set(anchor, [...(grouped.get(anchor) ?? []), ...checked.value]);
    }
    const anchors = [...grouped].map(([commit, observations]) => ({ commit, observations }));
    const checked = checkSuppressionBaseline({ current: items, anchors });
    return checked.ok ? { ok: true, value: undefined } : checked;
}
function checkCensus(table, found, options) {
    const checked = reconcileCurrent(table.items, found.map(({ observation }) => observation), options);
    return checked.ok ? { ok: true, value: undefined } : checked;
}
async function parentsOf(root, commit) {
    const output = await git(root, ['rev-list', '--parents', '-n', '1', commit]);
    const parents = output.trim().split(' ');
    if (parents[0] !== commit)
        throw new Error('Cannot inspect commit parents.');
    return parents.slice(1);
}
async function parentTables(root, prefix, options, commit) {
    const parents = [];
    const parentCommits = await parentsOf(root, commit);
    for (const parent of parentCommits) {
        const snapshot = await treeSnapshot(root, parent);
        const checked = await tables(snapshot, prefix, historicalGrantPatterns(options), {
            allowEmpty: true,
        });
        if (!checked.ok)
            return checked;
        parents.push(checked.value);
    }
    return { ok: true, value: parents };
}
function checkRangeCensus(commit, table, found, state) {
    const anchor = state.anchorScopes.get(commit);
    if (anchor && table.items.length === 0) {
        return found.some(({ observation }) => !anchor.has(grantIdentityKey(observation)))
            ? fail([issue('missing', commit, 'An anchor has an unreviewed exception.')])
            : { ok: true, value: undefined };
    }
    return checkCensus(table, found, state.options);
}
async function checkRangeSnapshot(commit, state) {
    const { root, prefix, options } = state;
    const snapshot = commit === state.head ? state.headSnapshot : await treeSnapshot(root, commit);
    const checked = commit === state.head
        ? { ok: true, value: state.current }
        : await tables(snapshot, prefix, historicalGrantPatterns(options), { allowEmpty: true });
    if (!checked.ok)
        return checked;
    const found = commit === state.head
        ? { ok: true, value: state.headFound }
        : await occurrences(snapshot, prefix, options, true);
    if (!found.ok)
        return found;
    const inspected = checkRangeCensus(commit, checked.value, found.value, state);
    if (!inspected.ok)
        return inspected;
    const baseline = await checkFixedBaseline(root, prefix, options, checked.value, commit, state.observationsByAnchor);
    if (!baseline.ok)
        return baseline;
    const parents = await parentTables(root, prefix, options, commit);
    if (!parents.ok)
        return parents;
    const output = await git(root, ['show', '-s', '--format=%cI', commit]);
    const date = output.trim();
    return parseExactGrantTimestamp(date)
        ? checkChangedContracts(checked.value, parents.value, date)
        : fail([issue('input', commit, 'Invalid committer timestamp.')]);
}
async function checkRange(root, prefix, options) {
    const base = await oid(root, options.base ?? '');
    const head = await oid(root, options.head ?? '');
    await git(root, ['merge-base', '--is-ancestor', base, head]);
    const shallow = await git(root, ['rev-parse', '--is-shallow-repository']);
    if (shallow.trim() === 'true')
        return fail([issue('input', head, 'Shallow history cannot prove commit ancestry.')]);
    const output = await git(root, [
        'rev-list',
        '--topo-order',
        '--reverse',
        '--max-count=10001',
        `${base}..${head}`,
    ]);
    const commits = output.trim().split('\n').filter(Boolean);
    if (commits.length > 10_000)
        return fail([issue('history', head, 'Grant range exceeds the 10000 commit inspection limit.')]);
    const headSnapshot = await treeSnapshot(root, head);
    const headTable = await tables(headSnapshot, prefix, options.grantFiles);
    if (!headTable.ok)
        return headTable;
    const headFound = await occurrences(headSnapshot, prefix, options);
    if (!headFound.ok)
        return headFound;
    const current = headTable.value;
    const observationsByAnchor = new Map();
    const anchorScopes = new Map();
    for (const item of current.items) {
        if (!item.baseline)
            continue;
        const anchor = item.baseline.commit.toLowerCase();
        const scopes = anchorScopes.get(anchor) ?? new Set();
        scopes.add(grantIdentityKey(item));
        anchorScopes.set(anchor, scopes);
    }
    const state = {
        root,
        prefix,
        options,
        head,
        headSnapshot,
        headFound: headFound.value,
        current,
        anchorScopes,
        observationsByAnchor,
    };
    for (const commit of commits) {
        const checked = await checkRangeSnapshot(commit, state);
        if (!checked.ok)
            return checked;
    }
    if (commits.length === 0) {
        const headCensus = checkCensus(current, headFound.value, options);
        return headCensus.ok
            ? checkFixedBaseline(root, prefix, options, current, head, observationsByAnchor)
            : headCensus;
    }
    return { ok: true, value: undefined };
}
async function repositoryScope(options) {
    if (!isValidOptions(options))
        throw new Error('Invalid suppression check options.');
    if (!path.isAbsolute(options.repoRoot) || !path.isAbsolute(options.basePath))
        throw new Error('Repository paths must be absolute.');
    const root = await realpath(options.repoRoot);
    const base = await realpath(options.basePath);
    const reportedOutput = await git(root, ['rev-parse', '--show-toplevel']);
    const reported = reportedOutput.trim();
    if ((await realpath(reported)) !== root)
        throw new Error('repoRoot must identify the Git repository root.');
    if (!isWithin(root, base))
        throw new Error('basePath must be inside repoRoot.');
    const prefix = path.relative(root, base).split(path.sep).join('/');
    const allPatterns = [
        options.include,
        options.exclude,
        options.grantFiles,
        options.previousGrantFiles ?? [],
        options.testGlobs ?? [],
    ];
    for (const patterns of allPatterns) {
        const checked = validatePatterns(patterns);
        if (!checked.ok)
            return checked;
    }
    return { ok: true, value: { root, prefix } };
}
async function checkLocalSnapshot(root, prefix, options) {
    const snapshot = await indexSnapshot(root, options.mode === 'full' && options.snapshot === 'worktree');
    const checked = await tables(snapshot, prefix, options.grantFiles);
    if (!checked.ok)
        return checked;
    const found = await occurrences(snapshot, prefix, options);
    if (!found.ok)
        return found;
    const current = checked.value;
    const inspected = checkCensus(current, found.value, options);
    if (!inspected.ok)
        return inspected;
    const parent = await headOrUnborn(root);
    const baseline = await checkFixedBaseline(root, prefix, options, current, parent, new Map());
    if (!baseline.ok)
        return baseline;
    if (options.mode !== 'pre-commit')
        return { ok: true, value: undefined };
    const parents = [];
    if (parent) {
        const previous = await tables(await treeSnapshot(root, parent), prefix, historicalGrantPatterns(options), { allowEmpty: true });
        if (!previous.ok)
            return previous;
        parents.push(previous.value);
    }
    return checkChangedContracts(current, parents, options.now ?? '');
}
/**
@sourceScan
*/
export async function collectSuppressionGit(options) {
    try {
        const scope = await repositoryScope(options);
        if (!scope.ok)
            return scope;
        const { root, prefix } = scope.value;
        return options.mode === 'range'
            ? await checkRange(root, prefix, options)
            : await checkLocalSnapshot(root, prefix, options);
    }
    catch (error) {
        return fail([
            issue('input', '', error instanceof Error ? error.message : 'Cannot inspect Git inputs.'),
        ]);
    }
}
