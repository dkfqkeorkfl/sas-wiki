import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { compareText } from '../pure/validation.js';
import { gitExecutionEnvironment } from './gitEnvironment.js';
const executeFile = promisify(execFile);
function entryKind(mode) {
    if (mode === '100644' || mode === '100755')
        return 'file';
    if (mode === '120000')
        return 'symlink';
    if (mode === '160000')
        return 'gitlink';
    return undefined;
}
function parseIndex(output) {
    if (output && !output.endsWith('\0'))
        return malformedIndex();
    const entries = [];
    for (const record of output.split('\0')) {
        if (!record)
            continue;
        const separator = record.indexOf('\t');
        const metadata = record.slice(0, separator).split(' ');
        const [mode, objectId, stage] = metadata;
        const kind = entryKind(mode);
        const file = record.slice(separator + 1);
        if (!file ||
            !kind ||
            separator === -1 ||
            metadata.length !== 3 ||
            !/^(?:[\da-f]{40}|[\da-f]{64})$/u.test(objectId) ||
            !/^[0-3]$/u.test(stage))
            return malformedIndex();
        entries.push({ path: file, mode, objectId, stage: Number(stage), kind });
    }
    return {
        ok: true,
        value: entries.toSorted((left, right) => compareText(left.path, right.path) || left.stage - right.stage),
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
export async function listTrackedEntries(options) {
    try {
        const repositoryRoot = await realpath(options.repoRoot);
        const executionOptions = {
            cwd: repositoryRoot,
            env: gitExecutionEnvironment(),
            encoding: 'utf8',
            timeout: 10_000,
            maxBuffer: 16 * 1024 * 1024,
        };
        const root = await executeFile('git', ['rev-parse', '--show-toplevel'], executionOptions);
        const reportedRoot = root.stdout.endsWith('\n') ? root.stdout.slice(0, -1) : root.stdout;
        if ((await realpath(reportedRoot)) !== repositoryRoot)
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
        const index = await executeFile('git', ['ls-files', '--cached', '--stage', '--full-name', '-z'], executionOptions);
        return parseIndex(index.stdout);
    }
    catch {
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/git/execute',
                    path: path.resolve(options.repoRoot),
                    message: 'Cannot read the Git index. Verify the repository root and Git installation.',
                },
            ],
        };
    }
}
export async function listTrackedFiles(options) {
    const result = await listTrackedEntries(options);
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
