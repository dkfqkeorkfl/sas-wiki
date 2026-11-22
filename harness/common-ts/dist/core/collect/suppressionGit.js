import { execFile } from 'node:child_process';
import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { deserialize, serialize } from 'node:v8';
import ignore from 'ignore';
import { selectPaths, validatePatternGroups } from '../pure/paths.js';
import { checkSuppressionBaseline, checkSuppressionGrantWindow } from '../pure/grantHistory.js';
import { grantIdentityKey, isPlainRecord, mergeSuppressionGrantTables, parseExactGrantTimestamp, parseGrantWindow, reconcileSuppressionGrants, validateSuppressionGrants, } from '../pure/grants.js';
import { isSupportedInlineSuppressionType } from '../pure/suppressionTypes.js';
import { missingSuppressionApprovalMessage, suppressionRejection, } from '../pure/suppressionMessages.js';
import { collectSuppressionTextForFile, isSupportedSuppressionTextFile, } from './suppressionText.js';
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
function inspectionFailure(error) {
    return issue('input', '', error instanceof Error ? error.message : 'Cannot inspect Git inputs.');
}
const secretlintIgnoreFile = '.secretlintignore';
const secretlintBuiltInPatterns = [
    '**/.git',
    '**/node_modules',
    '**/.secretlintrc',
    '**/.secretlintrc.json',
    '**/.secretlintrc.yaml',
    '**/.secretlintrc.yml',
    '**/.secretlintrc.js',
    '**/.secretlintignore*',
];
class SnapshotSelectionError extends Error {
    diagnostics;
    constructor(diagnostics) {
        super('Cannot select files from the snapshot.');
        this.diagnostics = diagnostics;
    }
}
async function git(root, arguments_, { input, encoding = 'utf8' } = {}) {
    try {
        const execution = executeFile('git', arguments_, {
            cwd: root,
            env: gitExecutionEnvironment(),
            encoding,
            timeout: defaultGitLimits.timeoutMs,
            maxBuffer: defaultGitLimits.maxBuffer,
        });
        if (input !== undefined) {
            const stdin = execution.child.stdin;
            // The Git process error is reported by execFile if it closes the pipe early.
            stdin?.on('error', () => { });
            stdin?.end(input);
        }
        const { stdout } = await execution;
        return typeof stdout === 'string' ? stdout : stdout.toString('utf8');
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
async function parseGrantTable(snapshot, file) {
    const text = await readSelectedFile(snapshot, file);
    try {
        return { ok: true, value: JSON.parse(text) };
    }
    catch {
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
    ];
    const areStringLists = values.every((value) => Array.isArray(value) && value.every((item) => typeof item === 'string'));
    return (areStringLists &&
        options.include.length > 0 &&
        options.grantFiles.length > 0 &&
        (options.assignedTypes.length > 0 || options.forbiddenTypes?.length === 1) &&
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
        .map((line) => {
        // Retained paths and object IDs must not keep the complete tree output alive.
        const record = Buffer.from(line).toString();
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
function snapshotPaths(entries) {
    const byPath = new Map();
    const collisions = new Map();
    for (const entry of entries) {
        if (entry.stage !== 0)
            continue;
        if (byPath.has(entry.path))
            collisions.set(entry.path, issue('selection', entry.path, 'Multiple Git entries decode to this path.'));
        else
            byPath.set(entry.path, entry);
    }
    for (const file of collisions.keys())
        byPath.delete(file);
    return { byPath, collisions };
}
function readFailure(file, error) {
    return issue('selection', file, error instanceof Error ? error.message : 'Cannot read the selected snapshot file.');
}
async function readSelectedFile(snapshot, file) {
    try {
        return await snapshot.read(file);
    }
    catch (error) {
        throw new SnapshotSelectionError([readFailure(file, error)]);
    }
}
async function worktreeFile(root, file) {
    const full = path.join(root, file);
    if (!isWithin(root, full))
        throw new Error('Selected worktree path escapes the repository.');
    let ancestor = root;
    const directories = file.split('/').slice(0, -1);
    for (const part of directories) {
        ancestor = path.join(ancestor, part);
        const stat = await lstat(ancestor);
        if (!stat.isDirectory())
            throw new Error('Selected worktree path traverses a symlink or non-directory.');
    }
    const stat = await lstat(full);
    if (!stat.isFile() || !isWithin(root, await realpath(full)))
        throw new Error('Selected worktree path is not a regular file inside the repository.');
    return { full, size: stat.size };
}
function isMissing(error) {
    return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
const maxCachedBlobSizes = 16_384;
const maxCachedProjectIgnores = 8;
class ProjectIgnoreCache {
    reads = new Map();
    successfulIds = new Set();
    async getOrRead(id, read) {
        const cached = this.reads.get(id);
        if (cached)
            return cached;
        const pending = read(id);
        this.reads.set(id, pending);
        // Keep rejected reads so snapshots that share the blob also share the diagnostic.
        const matcher = await pending;
        this.successfulIds.add(id);
        if (this.successfulIds.size > maxCachedProjectIgnores) {
            const oldest = this.successfulIds.values().next();
            if (!oldest.done) {
                this.successfulIds.delete(oldest.value);
                this.reads.delete(oldest.value);
            }
        }
        return matcher;
    }
}
async function queryBlobSizes(root, pending, sizes) {
    const failures = new Map();
    const batchSize = 4096;
    for (let offset = 0; offset < pending.length; offset += batchSize) {
        const batch = pending.slice(offset, offset + batchSize);
        try {
            const output = await git(root, ['cat-file', '--batch-check=%(objectsize)'], {
                input: batch.join('\n') + '\n',
            });
            const lines = output.trimEnd().split('\n');
            if (lines.length !== batch.length)
                throw new Error('Cannot determine the size of the selected Git blobs.');
            for (const [index, id] of batch.entries()) {
                if (/^\d+$/u.test(lines[index]))
                    sizes.set(id, Number(lines[index]));
            }
        }
        catch (error) {
            for (const id of batch)
                failures.set(id, error);
        }
    }
    return failures;
}
async function readBlobSizes(root, objectIds, cachedSizes) {
    // Keep every result needed by this selection, even if it exceeds the cache limit.
    const sizes = new Map();
    const pending = [];
    const uniqueIds = new Set(objectIds);
    for (const id of uniqueIds) {
        const size = cachedSizes.get(id);
        if (size === undefined)
            pending.push(id);
        else
            sizes.set(id, size);
    }
    const failures = await queryBlobSizes(root, pending, sizes);
    for (const id of pending) {
        const size = sizes.get(id);
        if (size === undefined)
            continue;
        cachedSizes.set(id, size);
        if (cachedSizes.size <= maxCachedBlobSizes)
            continue;
        const oldest = cachedSizes.keys().next();
        if (!oldest.done)
            cachedSizes.delete(oldest.value);
    }
    return { sizes, failures };
}
function blobSnapshot(root, entries, cache) {
    const paths = snapshotPaths(entries);
    const objectId = (file) => {
        const entry = paths.byPath.get(file);
        if (entry?.kind !== 'file')
            throw new Error('Selected path has no regular Git blob.');
        return entry.objectId;
    };
    const readBlob = (id) => git(root, ['cat-file', 'blob', id], { encoding: 'buffer' });
    async function readIgnoreBlob(id) {
        try {
            return ignore().add(id === undefined ? '' : await readBlob(id));
        }
        catch (error) {
            throw new SnapshotSelectionError([readFailure(secretlintIgnoreFile, error)]);
        }
    }
    return {
        entries,
        ...paths,
        sourceAnalysis: cache.sourceAnalysis,
        read: (file) => readBlob(objectId(file)),
        checkSizes: async (files) => {
            const objectIds = files.map((file) => objectId(file));
            const { sizes, failures } = await readBlobSizes(root, objectIds, cache.sizes);
            const oversized = [];
            const diagnostics = [];
            for (const [index, file] of files.entries()) {
                const id = objectIds[index];
                const size = sizes.get(id);
                if (size === undefined) {
                    const error = failures.get(id) ?? new Error('Cannot determine the size of the selected Git blob.');
                    diagnostics.push(readFailure(file, error));
                }
                else if (size > defaultGitLimits.maxBuffer)
                    oversized.push(file);
            }
            return { oversized, diagnostics };
        },
        loadSecretlintIgnore: async () => {
            const id = entries.some((entry) => entry.path === secretlintIgnoreFile)
                ? objectId(secretlintIgnoreFile)
                : undefined;
            // Reuse the rules while keeping each snapshot's memoized path matches local.
            return cache.projectIgnores
                ? ignore().add(await cache.projectIgnores.getOrRead(id, readIgnoreBlob))
                : readIgnoreBlob(id);
        },
    };
}
async function indexSnapshot(root, isWorktree, reader) {
    const listed = await reader.listEntries({ repoRoot: root });
    if (!listed.ok)
        throw new Error(listed.diagnostics[0]?.message ?? 'Cannot read index.');
    if (!isWorktree)
        return blobSnapshot(root, listed.value, { sizes: new Map() });
    const paths = snapshotPaths(listed.value);
    const read = async (file) => {
        const { full } = await worktreeFile(root, file);
        return readFile(full, 'utf8');
    };
    return {
        entries: listed.value,
        ...paths,
        read,
        checkSizes: async (files) => {
            const oversized = [];
            const diagnostics = [];
            for (const file of files) {
                try {
                    const { size } = await worktreeFile(root, file);
                    if (size > defaultGitLimits.maxBuffer)
                        oversized.push(file);
                }
                catch (error) {
                    diagnostics.push(readFailure(file, error));
                }
            }
            return { oversized, diagnostics };
        },
        loadSecretlintIgnore: async () => {
            let file;
            try {
                file = await worktreeFile(root, secretlintIgnoreFile);
            }
            catch (error) {
                if (isMissing(error))
                    return ignore();
                throw error;
            }
            if (file.size > defaultGitLimits.maxBuffer)
                throw new Error(`${secretlintIgnoreFile} is larger than the ${String(defaultGitLimits.maxBuffer)}-byte read limit.`);
            return ignore().add(await readFile(file.full, 'utf8'));
        },
    };
}
async function treeSnapshot(root, commit, cache) {
    const entries = parseTree(await git(root, ['ls-tree', '-rz', '--full-tree', commit]));
    return blobSnapshot(root, entries, cache ?? { sizes: new Map() });
}
function selectedPaths(snapshot, prefix, include, exclude) {
    const paths = snapshot.entries
        .map((entry) => entry.path)
        .filter((file) => !prefix || file.startsWith(`${prefix}/`))
        .map((file) => (prefix ? file.slice(prefix.length + 1) : file));
    return selectPaths({ paths, include, exclude }).map((file) => prefix ? `${prefix}/${file}` : file);
}
function invalidSelections(snapshot, files, collisionFiles) {
    const selected = new Set(files);
    const reportedCollisions = new Set(collisionFiles.filter((file) => snapshot.collisions.has(file)));
    return snapshot.entries
        .filter((entry) => selected.has(entry.path) &&
        !reportedCollisions.has(entry.path) &&
        (entry.stage !== 0 || entry.kind !== 'file'))
        .map((entry) => issue('selection', entry.path, 'Selected file must be a resolved regular file.'));
}
function selectionDiagnostics(snapshot, files, collisionFiles = files) {
    const diagnostics = invalidSelections(snapshot, files, collisionFiles);
    for (const file of collisionFiles) {
        const collision = snapshot.collisions.get(file);
        if (collision)
            diagnostics.push(collision);
    }
    return diagnostics;
}
async function checkSelectedSizes(snapshot, files) {
    const invalid = selectionDiagnostics(snapshot, files);
    const ignoreCollision = snapshot.collisions.get(secretlintIgnoreFile);
    if (ignoreCollision && !files.includes(secretlintIgnoreFile))
        invalid.push(ignoreCollision);
    const invalidPaths = new Set(invalid.map((diagnostic) => diagnostic.path));
    const { oversized, diagnostics } = await snapshot.checkSizes(files.filter((file) => !invalidPaths.has(file)));
    return { oversized, diagnostics: [...invalid, ...diagnostics] };
}
// Current tables must match a file; historical snapshots may predate every table.
async function tables(snapshot, prefix, patterns, { allowEmpty = false, precheckSizes = false, } = {}) {
    const files = selectedPaths(snapshot, prefix, patterns, []);
    if (precheckSizes) {
        const { oversized, diagnostics } = await checkSelectedSizes(snapshot, files.filter((file) => file.endsWith('.grants.json')));
        for (const file of oversized)
            diagnostics.push(oversizedDiagnostic(file, 'grant'));
        if (diagnostics.length > 0)
            return fail(diagnostics);
    }
    const diagnostics = selectionDiagnostics(snapshot, files);
    if (diagnostics.length > 0)
        return fail(diagnostics);
    if (files.some((file) => !file.endsWith('.grants.json')))
        return fail([
            issue('grant-file', '', 'Grant tables must use the .grants.json filename suffix.'),
        ]);
    if (!allowEmpty && files.length === 0)
        return fail([issue('grant-files', patterns.join(','), 'No grant table matched.')]);
    const found = [];
    for (const file of files) {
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
const maxBlobAnalyses = 4096;
const maxBlobAnalysisBytes = 16 * 1024 * 1024;
class BlobAnalysisCache {
    entries = new Map();
    bytes = 0;
    get(key) {
        const encoded = this.entries.get(key);
        if (!encoded)
            return undefined;
        this.entries.delete(key);
        this.entries.set(key, encoded);
        return deserialize(encoded);
    }
    retain(key, analysis) {
        // Serialization detaches comment-derived strings from the original blob's backing storage.
        const encoded = serialize(analysis);
        const size = encoded.buffer.byteLength;
        if (size <= maxBlobAnalysisBytes) {
            for (const [oldKey, oldValue] of this.entries) {
                if (this.bytes + size <= maxBlobAnalysisBytes && this.entries.size < maxBlobAnalyses)
                    break;
                this.entries.delete(oldKey);
                this.bytes -= oldValue.buffer.byteLength;
            }
            this.entries.set(key, encoded);
            this.bytes += size;
        }
        return deserialize(encoded);
    }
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
function indexMarkerLineStarts(source) {
    const starts = [0];
    for (const match of source.matchAll(/\r\n|[\n\r\u{2028}\u{2029}]/gu))
        starts.push(match.index + match[0].length);
    return starts;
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
function oversizedDiagnostic(file, reason) {
    const limit = defaultGitLimits.maxBuffer / (1024 * 1024);
    const size = `${file} is larger than the ${String(limit)} MiB read limit`;
    if (reason === 'grant')
        return issue('selection', file, `${size} for approval grant tables. Keep the table below this limit, for example by removing expired grants.`);
    if (reason === 'approval')
        return issue('selection', file, `${size}, so its suppression markers cannot be checked. Check the file size or the approval check selection (include and exclude patterns).`);
    return issue('selection', file, `${size}, so its suppression markers cannot be checked. If the file belongs in the repository, add its path to .secretlintignore so that neither Secretlint nor this check reads it for Secretlint controls. If it should not be tracked (a log or a build output), remove it from Git and add it to .gitignore.`);
}
async function selectSecretlintFiles(snapshot, files) {
    // The selection precheck reports a collision for the ignore file alongside other path errors.
    if (files.length === 0 || snapshot.collisions.has(secretlintIgnoreFile))
        return { ok: true, value: new Set() };
    let projectIgnores;
    try {
        projectIgnores = await snapshot.loadSecretlintIgnore();
    }
    catch (error) {
        return fail(error instanceof SnapshotSelectionError
            ? error.diagnostics
            : [readFailure(secretlintIgnoreFile, error)]);
    }
    const builtInIgnores = ignore().add(secretlintBuiltInPatterns);
    const isIgnored = (file) => {
        const { ignored, unignored } = projectIgnores.test(file);
        return ignored || (!unignored && builtInIgnores.ignores(file));
    };
    const selected = files.filter((file) => {
        // Secretlint prunes excluded directories before visiting their children.
        for (let slash = file.indexOf('/'); slash !== -1; slash = file.indexOf('/', slash + 1)) {
            if (isIgnored(file.slice(0, slash + 1)))
                return false;
        }
        return !isIgnored(snapshot.byPath.get(file)?.kind === 'gitlink' ? `${file}/` : file);
    });
    return { ok: true, value: new Set(selected) };
}
async function selectScanOccurrences(snapshot, prefix, options) {
    const files = selectedPaths(snapshot, prefix, options.include, options.exclude);
    const approvalFiles = new Set(options.assignedTypes.length > 0 ? files.filter(isSupportedSuppressionTextFile) : []);
    const selected = await selectSecretlintFiles(snapshot, files);
    const secretlintFiles = selected.ok ? selected.value : new Set();
    return {
        files: files.filter((file) => approvalFiles.has(file) || secretlintFiles.has(file)),
        approvalFiles,
        secretlintFiles,
        ignoreDiagnostics: selected.ok ? [] : selected.diagnostics,
        hasSourceCandidates: files.length > 0,
    };
}
async function checkOccurrenceSelection(snapshot, { files, approvalFiles, ignoreDiagnostics }, grantPaths) {
    const oversized = new Map();
    const grantFiles = new Set(grantPaths.filter((file) => file.endsWith('.grants.json')));
    const filesToRead = [...new Set([...files, ...grantFiles])];
    const { oversized: paths, diagnostics } = await checkSelectedSizes(snapshot, filesToRead);
    for (const file of paths) {
        if (grantFiles.has(file)) {
            oversized.set(file, 'grant');
            continue;
        }
        oversized.set(file, approvalFiles.has(file) ? 'approval' : 'secretlint');
    }
    return { oversized, diagnostics: [...ignoreDiagnostics, ...diagnostics] };
}
async function occurrences(snapshot, prefix, options, selection, isEmptyAllowed = false) {
    if (!selection) {
        const selected = selectedPaths(snapshot, prefix, options.include, options.exclude);
        const files = selected.filter(isSupportedSuppressionTextFile);
        const diagnostics = selectionDiagnostics(snapshot, selected, files);
        if (diagnostics.length > 0)
            return fail(diagnostics);
        selection = { files, hasSourceCandidates: files.length > 0 };
    }
    const { files, secretlintFiles, ignoreDiagnostics, hasSourceCandidates } = selection;
    if (ignoreDiagnostics?.length)
        return fail(ignoreDiagnostics);
    if (!isEmptyAllowed && !hasSourceCandidates)
        return fail([
            issue('selection', options.include.join(','), 'No supported source or text file was selected.'),
        ]);
    const found = [];
    const diagnostics = [];
    for (const file of files) {
        const { found: fileFound, diagnostics: fileDiagnostics } = await occurrencesInFile(snapshot, prefix, options, file, secretlintFiles?.has(file) ?? false);
        for (const occurrence of fileFound)
            found.push(occurrence);
        for (const diagnostic of fileDiagnostics)
            diagnostics.push(diagnostic);
    }
    return diagnostics.length > 0 ? fail(diagnostics) : { ok: true, value: found };
}
async function inspectOccurrencesInFile(snapshot, prefix, options, file, shouldScanSecretlint = options.forbiddenTypes?.includes('secretlint') === true) {
    const relative = prefix ? file.slice(prefix.length + 1) : file;
    const cache = snapshot.sourceAnalysis;
    const entry = snapshot.byPath.get(file);
    try {
        if (!cache || entry?.kind !== 'file') {
            const source = await readSelectedFile(snapshot, file);
            const comments = occurrenceComments(relative, source);
            return comments.ok
                ? analyzeOccurrences({ file: relative, source, comments: comments.value }, options, shouldScanSecretlint, hasTestDirectiveCandidate(relative, comments.value, options) &&
                    isTestPath(relative, options))
                : comments;
        }
        const analysisFile = blobAnalysisFile(relative);
        const key = `${entry.objectId}:${analysisFile}`;
        const analysis = cache.get(key) ??
            cache.retain(key, analyzeBlob(await readSelectedFile(snapshot, file), analysisFile, options));
        return occurrencesAtPath(analysis, analysisFile, relative, options, shouldScanSecretlint);
    }
    catch (error) {
        if (!(error instanceof SnapshotSelectionError))
            throw error;
        return fail(error.diagnostics);
    }
}
const suppressionCodeSuffix = /\.(?:[cm]?[jt]sx?|css)$/u;
function blobAnalysisFile(file) {
    const suffix = suppressionCodeSuffix.exec(file)?.[0];
    if (!suffix)
        return isSupportedSuppressionTextFile(file) ? 'source.txt' : 'source';
    const isDeclaration = suffix === '.ts' ? /\.d\.[^/\\]*$/u.test(file) : /\.d\.[cm]ts$/u.test(file);
    return `source${isDeclaration ? '.d' : ''}${suffix}`;
}
function occurrenceComments(file, source) {
    return suppressionCodeSuffix.test(file)
        ? commentsWithAffectedSpans(file, source)
        : { ok: true, value: [] };
}
function isTestPath(file, options) {
    return selectPaths({ paths: [file], include: options.testGlobs ?? [] }).length > 0;
}
function hasTestDirectiveCandidate(file, comments, options) {
    // Only an expect-error in a JavaScript or TypeScript comment depends on the test globs.
    return (Boolean(options.testGlobs?.length) &&
        !file.endsWith('.css') &&
        comments.some(({ text }) => text.includes('@ts-expect-error')));
}
function analyzeBlob(source, file, options) {
    const comments = occurrenceComments(file, source);
    if (!comments.ok)
        return comments;
    const input = { file, source, comments: comments.value };
    const hasSecretlint = options.forbiddenTypes?.includes('secretlint') === true;
    const hasTestVariant = hasTestDirectiveCandidate(file, comments.value, options);
    const hasIgnoredVariant = hasSecretlint && (file === 'source' || source.includes('secretlint-'));
    function inspect(shouldScanSecretlint, isTestFile) {
        try {
            return analyzeOccurrences(input, options, shouldScanSecretlint, isTestFile);
        }
        catch (error) {
            // Report a variant's failure only when the file is checked in that context.
            return fail([inspectionFailure(error)]);
        }
    }
    function variants(shouldScanSecretlint) {
        return {
            regular: inspect(shouldScanSecretlint, false),
            ...(hasTestVariant && { test: inspect(shouldScanSecretlint, true) }),
        };
    }
    return {
        ok: true,
        value: {
            initial: variants(hasSecretlint),
            ...(hasIgnoredVariant && { ignored: variants(false) }),
        },
    };
}
function occurrencesAtPath(analysis, analysisFile, file, options, shouldScanSecretlint) {
    let result;
    if (analysis.ok) {
        const variants = (shouldScanSecretlint ? undefined : analysis.value.ignored) ?? analysis.value.initial;
        result = variants.test && isTestPath(file, options) ? variants.test : variants.regular;
    }
    else
        result = analysis;
    function diagnosticsAtPath(diagnostics) {
        return diagnostics.map((entry) => ({
            ...entry,
            path: entry.path ? file + entry.path.slice(analysisFile.length) : '',
        }));
    }
    if (!result.ok)
        return fail(diagnosticsAtPath(result.diagnostics));
    const occurrences = result.value.occurrences.map((occurrence) => {
        const { decision } = occurrence;
        return decision.observation
            ? {
                ...occurrence,
                decision: { ...decision, observation: { ...decision.observation, file } },
            }
            : occurrence;
    });
    return {
        ok: true,
        value: { occurrences, spanDiagnostics: diagnosticsAtPath(result.value.spanDiagnostics) },
    };
}
function analyzeOccurrences(input, options, shouldScanSecretlint, isTestFile) {
    const spanDiagnostics = [];
    const inspected = collectSuppressionTextForFile({
        ...input,
        projectKind: options.projectKind,
        forbiddenTypes: shouldScanSecretlint ? options.forbiddenTypes : undefined,
        isSecretlintIgnored: !shouldScanSecretlint && options.forbiddenTypes?.includes('secretlint'),
    }, isTestFile, spanDiagnostics);
    if (!inspected.ok)
        return inspected;
    const { source } = input;
    let lineIndex;
    let markerLineStarts;
    const forbiddenOffsets = new Set();
    const occurrences = [];
    for (const occurrence of inspected.value) {
        const { decision } = occurrence;
        if (decision.classification === 'nonapproval')
            continue;
        const markerStart = occurrence.markerStart ?? occurrence.start;
        if (decision.classification === 'forbidden' || decision.classification === 'unknown') {
            // A raw-text scanner and the comment parser can find the same directive.
            if (forbiddenOffsets.has(markerStart))
                continue;
            forbiddenOffsets.add(markerStart);
        }
        let isAffectedSourcePresent = false;
        if (decision.observation?.approvalId) {
            lineIndex ??= indexSourceLines(source);
            isAffectedSourcePresent = hasAffectedSource(source, lineIndex, occurrence, decision.observation.form);
        }
        markerLineStarts ??= indexMarkerLineStarts(source);
        const line = lowerBound(markerLineStarts, markerStart + 1, (start) => start);
        occurrences.push({ decision, isAffectedSourcePresent, line });
    }
    return { ok: true, value: { occurrences, spanDiagnostics } };
}
async function occurrencesInFile(snapshot, prefix, options, file, shouldScanSecretlint) {
    const inspected = await inspectOccurrencesInFile(snapshot, prefix, options, file, shouldScanSecretlint);
    if (!inspected.ok)
        return { found: [], diagnostics: inspected.diagnostics };
    const relative = prefix ? file.slice(prefix.length + 1) : file;
    const found = [];
    const diagnostics = [...inspected.value.spanDiagnostics];
    for (const { decision, isAffectedSourcePresent, line } of inspected.value.occurrences) {
        const { observation } = decision;
        if (decision.classification === 'forbidden' || decision.classification === 'unknown') {
            const { message, reason } = suppressionRejection(decision);
            diagnostics.push({ ...issue('marker', relative, message), line, ...(reason && { reason }) });
            continue;
        }
        if (!observation)
            continue;
        if (isAffectedSourcePresent && observation.approvalId) {
            found.push({ observation: { ...observation, approvalId: observation.approvalId } });
            continue;
        }
        const message = observation.approvalId
            ? 'A suppression marker has no affected source line.'
            : missingSuppressionApprovalMessage;
        diagnostics.push({ ...issue('marker', relative, message), line });
    }
    return { found, diagnostics };
}
function commentsWithAffectedSpans(file, source) {
    const comments = file.endsWith('.css')
        ? collectCssComments({ file, source })
        : collectSourceComments({ file, source });
    if (!comments.ok)
        return comments;
    return file.endsWith('.css') ? comments : withAffectedSpans(file, source, comments.value);
}
function hasAffectedSource(source, lineIndex, occurrence, form) {
    const statement = target(source, lineIndex, occurrence.end);
    const lineStart = source.lastIndexOf('\n', occurrence.start - 1) + 1;
    const sameLineSource = source.slice(lineStart, occurrence.start).trim();
    return Boolean(form === 'same-line' ? sameLineSource : statement.text);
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
        item.count,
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
                return fail([
                    issue('baseline', item.id, 'A parent grant table already contains an approval. Use a timed grant for this new or changed exception.'),
                ]);
            continue;
        }
        const isWithinWindow = checkSuppressionGrantWindow({ grant: item, introducedAt: timestamp }).ok;
        if (!isWithinWindow)
            return fail([issue('introduction', item.id, 'Approval introduction is outside its window.')]);
    }
    return { ok: true, value: undefined };
}
async function baselineFileEvidence(snapshot, prefix, options, file) {
    const collision = snapshot.collisions.get(file);
    if (collision)
        return fail([collision]);
    const entry = snapshot.byPath.get(file);
    if (!entry || !isSupportedSuppressionTextFile(file))
        return { ok: true, value: [] };
    if (entry.stage !== 0 || entry.kind !== 'file')
        return fail([issue('selection', file, 'Selected file must be a resolved regular file.')]);
    const inspected = await inspectOccurrencesInFile(snapshot, prefix, options, file);
    if (!inspected.ok)
        return inspected;
    const spanDiagnostic = inspected.value.spanDiagnostics.at(0);
    if (spanDiagnostic)
        return fail([spanDiagnostic]);
    const evidence = [];
    for (const { decision, isAffectedSourcePresent } of inspected.value.occurrences) {
        if (!isAffectedSourcePresent ||
            decision.classification === 'forbidden' ||
            decision.classification === 'unknown' ||
            !decision.observation?.approvalId)
            continue;
        evidence.push({ ...decision.observation, approvalId: decision.observation.approvalId });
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
        files.add(prefix ? `${prefix}/${item.file}` : item.file);
        filesByReference.set(reference, files);
    }
    return filesByReference;
}
async function anchorFileEvidence(readSnapshot, anchor, files, prefix, options, cache) {
    const snapshot = await readSnapshot(anchor);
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
async function checkFixedBaseline(root, prefix, options, table, lineageHead, observationsByAnchor, readSnapshot = (commit) => treeSnapshot(root, commit)) {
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
        const checked = await anchorFileEvidence(readSnapshot, anchor, files, prefix, options, observationsByAnchor);
        if (!checked.ok)
            return checked;
        grouped.set(anchor, [...(grouped.get(anchor) ?? []), ...checked.value]);
    }
    const anchors = [...grouped].map(([commit, observations]) => ({ commit, observations }));
    const checked = checkSuppressionBaseline({ current: items, anchors });
    return checked.ok ? { ok: true, value: undefined } : checked;
}
function checkCensus(table, found, options) {
    const checked = reconcileSuppressionGrants({
        grants: table.items,
        observations: found.map(({ observation }) => observation),
        assignedTypes: options.assignedTypes,
    });
    return checked.ok ? { ok: true, value: undefined } : checked;
}
async function parentsOf(root, commit) {
    const output = await git(root, ['rev-list', '--parents', '-n', '1', commit]);
    const parents = output.trim().split(' ');
    if (parents[0] !== commit)
        throw new Error('Cannot inspect commit parents.');
    return parents.slice(1);
}
async function parentTables(commit, { root, prefix, options, readTree, precheckedCommits }) {
    const parents = [];
    const parentCommits = await parentsOf(root, commit);
    for (const parent of parentCommits) {
        const snapshot = await readTree(parent);
        const checked = await tables(snapshot, prefix, historicalGrantPatterns(options), {
            allowEmpty: true,
            precheckSizes: options.forbiddenTypes?.includes('secretlint') && !precheckedCommits.has(parent),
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
    let table = state.current;
    let found = state.headFound;
    if (commit !== state.head) {
        const snapshot = await state.readTree(commit);
        const checked = await tables(snapshot, prefix, historicalGrantPatterns(options), {
            allowEmpty: true,
        });
        if (!checked.ok)
            return checked;
        const selection = await state.selectOccurrences?.(snapshot);
        const scanned = await occurrences(snapshot, prefix, options, selection, true);
        if (!scanned.ok)
            return scanned;
        table = checked.value;
        found = scanned.value;
    }
    const inspected = checkRangeCensus(commit, table, found, state);
    if (!inspected.ok)
        return inspected;
    const baseline = await checkFixedBaseline(root, prefix, options, table, commit, state.observationsByAnchor, state.readTree);
    if (!baseline.ok)
        return baseline;
    const parents = await parentTables(commit, state);
    if (!parents.ok)
        return parents;
    const output = await git(root, ['show', '-s', '--format=%cI', commit]);
    const date = output.trim();
    return parseExactGrantTimestamp(date)
        ? checkChangedContracts(table, parents.value, date)
        : fail([issue('input', commit, 'Invalid committer timestamp.')]);
}
async function checkRangeSelections(commits, prefix, options, head, readTree, selectOccurrences) {
    const oversized = new Map();
    // The same ignore blob shares its read diagnostic across snapshots.
    const diagnostics = new Set();
    for (const commit of commits) {
        const snapshot = await readTree(commit);
        const selection = await selectOccurrences(snapshot);
        const grantPatterns = commit === head ? options.grantFiles : historicalGrantPatterns(options);
        const grantPaths = selectedPaths(snapshot, prefix, grantPatterns, []);
        const checked = await checkOccurrenceSelection(snapshot, selection, grantPaths);
        for (const diagnostic of checked.diagnostics)
            diagnostics.add(diagnostic);
        for (const [file, reason] of checked.oversized)
            if (reason === 'grant' || !oversized.has(file))
                oversized.set(file, reason);
    }
    for (const [file, reason] of oversized)
        diagnostics.add(oversizedDiagnostic(file, reason));
    return diagnostics.size > 0 ? fail([...diagnostics]) : { ok: true, value: undefined };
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
    const blobCache = {
        sizes: new Map(),
        projectIgnores: new ProjectIgnoreCache(),
        sourceAnalysis: new BlobAnalysisCache(),
    };
    // Keep only the last tree. Baseline paths can fall outside the scan selection.
    let lastTree;
    async function readTree(commit) {
        if (lastTree?.commit === commit)
            return lastTree.snapshot;
        const snapshot = await treeSnapshot(root, commit, blobCache);
        lastTree = { commit, snapshot };
        return snapshot;
    }
    const selectOccurrences = options.forbiddenTypes?.includes('secretlint')
        ? (snapshot) => selectScanOccurrences(snapshot, prefix, options)
        : undefined;
    const precheckedCommits = new Set(selectOccurrences ? [head, ...commits] : []);
    if (selectOccurrences) {
        const prechecked = await checkRangeSelections(precheckedCommits, prefix, options, head, readTree, selectOccurrences);
        if (!prechecked.ok)
            return prechecked;
    }
    const snapshot = await readTree(head);
    const headTable = await tables(snapshot, prefix, options.grantFiles);
    if (!headTable.ok)
        return headTable;
    const selection = await selectOccurrences?.(snapshot);
    const headFound = await occurrences(snapshot, prefix, options, selection);
    if (!headFound.ok)
        return headFound;
    return checkRangeHistory(commits, {
        root,
        prefix,
        options,
        head,
        precheckedCommits,
        selectOccurrences,
        readTree,
        headFound: headFound.value,
        current: headTable.value,
        anchorScopes: new Map(),
        observationsByAnchor: new Map(),
    });
}
async function checkRangeHistory(commits, state) {
    const { root, prefix, options, head, headFound, current, anchorScopes, observationsByAnchor } = state;
    for (const item of current.items) {
        if (!item.baseline)
            continue;
        const anchor = item.baseline.commit.toLowerCase();
        const scopes = anchorScopes.get(anchor) ?? new Set();
        scopes.add(grantIdentityKey(item));
        anchorScopes.set(anchor, scopes);
    }
    for (const commit of commits) {
        const checked = await checkRangeSnapshot(commit, state);
        if (!checked.ok)
            return checked;
    }
    if (commits.length === 0) {
        const headCensus = checkCensus(current, headFound, options);
        return headCensus.ok
            ? checkFixedBaseline(root, prefix, options, current, head, observationsByAnchor, state.readTree)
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
    const selection = validatePatternGroups({
        include: options.include,
        exclude: options.exclude,
        grantFiles: options.grantFiles,
        previousGrantFiles: options.previousGrantFiles ?? [],
        testGlobs: options.testGlobs ?? [],
    });
    return selection.ok
        ? { ok: true, value: { root, prefix, options: { ...options, ...selection.value } } }
        : selection;
}
async function checkLocalSnapshot(root, prefix, options, reader) {
    const snapshot = await indexSnapshot(root, options.mode === 'full' && options.snapshot === 'worktree', reader);
    let selection;
    if (options.forbiddenTypes?.includes('secretlint')) {
        const scan = await selectScanOccurrences(snapshot, prefix, options);
        const { oversized, diagnostics } = await checkOccurrenceSelection(snapshot, scan, selectedPaths(snapshot, prefix, options.grantFiles, []));
        for (const [file, reason] of oversized)
            diagnostics.push(oversizedDiagnostic(file, reason));
        if (diagnostics.length > 0)
            return fail(diagnostics);
        selection = scan;
    }
    const checked = await tables(snapshot, prefix, options.grantFiles);
    if (!checked.ok)
        return checked;
    const found = await occurrences(snapshot, prefix, options, selection);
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
        const previous = await tables(await treeSnapshot(root, parent), prefix, historicalGrantPatterns(options), { allowEmpty: true, precheckSizes: options.forbiddenTypes?.includes('secretlint') });
        if (!previous.ok)
            return previous;
        parents.push(previous.value);
    }
    return checkChangedContracts(current, parents, options.now ?? '');
}
export async function inspectSuppressionGit(options, reader) {
    try {
        const scope = await repositoryScope(options);
        if (!scope.ok)
            return scope;
        const { root, prefix, options: normalized } = scope.value;
        return normalized.mode === 'range'
            ? await checkRange(root, prefix, normalized)
            : await checkLocalSnapshot(root, prefix, normalized, reader);
    }
    catch (error) {
        return fail(error instanceof SnapshotSelectionError ? error.diagnostics : [inspectionFailure(error)]);
    }
}
/**
@sourceScan
*/
export async function collectSuppressionGit(options) {
    return inspectSuppressionGit(options, { listEntries: listTrackedEntries });
}
