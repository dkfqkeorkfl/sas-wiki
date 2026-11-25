import { Buffer } from 'node:buffer';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { compareText } from '../pure/validation.js';
import { gitExecutionEnvironment } from './gitEnvironment.js';
import { describeGitFailure, resolveGitLimits, } from './gitFailure.js';
import { runGitProcess } from './gitProcess.js';
function entryKind(mode) {
    if (mode === '100644' || mode === '100755')
        return 'file';
    if (mode === '120000')
        return 'symlink';
    if (mode === '160000')
        return 'gitlink';
    return undefined;
}
const gitPathDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const TAB_BYTE = 0x09;
const NUL_BYTE = 0x00;
function parseIndexRecord(record) {
    const separator = record.indexOf(TAB_BYTE);
    if (separator === -1)
        return;
    const metadata = record.toString('latin1', 0, separator).split(' ');
    const [mode, objectId, stage] = metadata;
    const kind = entryKind(mode);
    const pathBytes = record.subarray(separator + 1);
    if (!kind ||
        pathBytes.length === 0 ||
        metadata.length !== 3 ||
        !/^(?:[\da-f]{40}|[\da-f]{64})$/u.test(objectId) ||
        !/^[0-3]$/u.test(stage))
        return;
    try {
        return {
            path: gitPathDecoder.decode(pathBytes),
            mode,
            objectId,
            stage: Number(stage),
            kind,
        };
    }
    catch {
        return {
            code: 'common-ts/git/index',
            // This is a display path. Never use it to open a worktree file.
            path: pathBytes.toString('utf8'),
            message: 'A tracked path in the Git index is not valid UTF-8.',
        };
    }
}
function parseIndex(bytes) {
    const output = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const entries = [];
    const invalidPathDiagnostics = new Map();
    let offset = 0;
    while (offset < output.length) {
        const end = output.indexOf(NUL_BYTE, offset);
        if (end === -1)
            return malformedIndex();
        const record = output.subarray(offset, end);
        offset = end + 1;
        if (record.length === 0)
            continue;
        const parsed = parseIndexRecord(record);
        if (!parsed)
            return malformedIndex();
        if ('code' in parsed)
            invalidPathDiagnostics.set(parsed.path, parsed);
        else
            entries.push(parsed);
    }
    return {
        ok: true,
        value: {
            entries: entries.toSorted((left, right) => compareText(left.path, right.path) || left.stage - right.stage),
            invalidPathDiagnostics,
        },
    };
}
function malformedIndex() {
    return {
        ok: false,
        diagnostics: [
            {
                code: 'common-ts/git/index',
                path: '',
                message: 'Git returned an invalid NUL-delimited index record.',
            },
        ],
    };
}
function gitDiagnostic(code, repositoryRoot, message) {
    return { ok: false, diagnostics: [{ code, path: path.resolve(repositoryRoot), message }] };
}
// What the caller can do about a limit that was reached.
const limitRemedies = {
    buffer: ' Pass a larger maxBuffer.',
    timeout: ' Pass a larger timeoutMs or check the repository disk.',
};
function gitFailureResult(error, limits, cwd) {
    const failure = describeGitFailure(error, limits, { cwd: path.resolve(cwd) });
    return failure
        ? gitDiagnostic(`common-ts/git/${failure.kind}`, cwd, failure.message + (limitRemedies[failure.kind] ?? ''))
        : gitDiagnostic('common-ts/git/execute', cwd, 'Cannot read the Git index. Verify the repository root and Git installation.');
}
const gitReader = {
    realpath: (file) => realpath(file),
    git: runGitProcess,
};
const indexArguments = ['ls-files', '--cached', '--stage', '--full-name', '-z'];
function trackedGitOptions(cwd, limits) {
    return {
        cwd,
        env: gitExecutionEnvironment(),
        encoding: 'buffer',
        timeout: limits.timeoutMs,
        maxBuffer: limits.maxBuffer,
    };
}
async function readTrackedIndexFromReader(options, reader) {
    const limits = resolveGitLimits(options);
    if (!limits)
        return gitDiagnostic('common-ts/git/options', options.repoRoot, 'timeoutMs and maxBuffer must be positive integers.');
    try {
        const repositoryRoot = await reader.realpath(options.repoRoot);
        const executionOptions = trackedGitOptions(repositoryRoot, limits);
        const root = await reader.git(['rev-parse', '--show-toplevel'], executionOptions);
        const rootPath = gitPathDecoder.decode(root.stdout);
        const reportedRoot = rootPath.endsWith('\n') ? rootPath.slice(0, -1) : rootPath;
        if ((await reader.realpath(reportedRoot)) !== repositoryRoot)
            return {
                ok: false,
                diagnostics: [
                    {
                        code: 'common-ts/git/root',
                        path: options.repoRoot,
                        message: 'repoRoot must identify the repository root, not a child directory.',
                    },
                ],
            };
        const index = await reader.git(indexArguments, executionOptions);
        return parseIndex(index.stdout);
    }
    catch (error) {
        return gitFailureResult(error, limits, options.repoRoot);
    }
}
export function readTrackedIndex(options) {
    return readTrackedIndexFromReader(options, gitReader);
}
export async function listTrackedEntriesFromReader(options, reader) {
    const result = await readTrackedIndexFromReader(options, reader);
    if (!result.ok)
        return result;
    const { entries, invalidPathDiagnostics } = result.value;
    return invalidPathDiagnostics.size === 0
        ? { ok: true, value: entries }
        : { ok: false, diagnostics: invalidPathDiagnostics.values().toArray() };
}
/**
@sourceScan
*/
export async function listTrackedEntries(options) {
    return listTrackedEntriesFromReader(options, gitReader);
}
export async function listTrackedFilesFromReader(options, reader) {
    const result = await listTrackedEntriesFromReader(options, reader);
    if (!result.ok)
        return result;
    const conflicts = result.value.filter((entry) => entry.stage !== 0);
    return conflicts.length > 0
        ? {
            ok: false,
            diagnostics: [...new Set(conflicts.map((entry) => entry.path))].map((file) => ({
                code: 'common-ts/git/conflict',
                path: file,
                message: 'Resolve the index conflict before projecting tracked paths.',
            })),
        }
        : {
            ok: true,
            value: result.value.filter((entry) => entry.kind === 'file').map((entry) => entry.path),
        };
}
/**
@sourceScan
*/
export async function listTrackedFiles(options) {
    return listTrackedFilesFromReader(options, gitReader);
}
