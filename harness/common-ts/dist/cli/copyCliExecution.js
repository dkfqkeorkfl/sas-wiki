import { chmod, mkdir } from 'node:fs/promises';
import { inspectCopyDestination } from '../core/collect/copyDestination.js';
import { CopyFailure } from '../core/collect/copyFilesystem.js';
import { acquireCopyLock } from '../core/collect/copyLock.js';
import { collectCopySource } from '../core/collect/copySource.js';
import { syncCopyWorktree } from '../core/collect/copyWorktree.js';
import { escapeTextField } from './text.js';
import { runCopyCommand } from './copyExecution.js';
import { renderCheckResult } from './index.js';
function copyResultData(data) {
    const { exitCode, mode, copyRoot, excludedSubmodules } = data;
    return {
        exitCode,
        mode,
        ...(copyRoot !== undefined && { copyRoot }),
        ...(excludedSubmodules?.length && { excludedSubmodules }),
    };
}
async function syncCopy(sourceRoot, options) {
    const location = await inspectCopyDestination(sourceRoot, options.dest);
    // Check the size before creating the destination needed by the lock.
    await collectCopySource({
        sourceRoot: location.sourceRoot,
        also: options.also,
        excludeSubmodule: options.excludeSubmodule,
        maxBytes: options.maxBytes,
    });
    await mkdir(location.destination, { recursive: true, mode: 0o700 });
    await chmod(location.destination, 0o700);
    const release = await acquireCopyLock({
        destination: location.destination,
        onWait: ({ pid }) => {
            process.stderr.write(`Waiting for copy destination lock (pid ${String(pid)}).\n`);
        },
    });
    try {
        const result = await syncCopyWorktree({
            sourceRoot: location.sourceRoot,
            destination: location.destination,
            also: options.also,
            excludeSubmodule: options.excludeSubmodule,
            maxBytes: options.maxBytes,
        });
        return {
            checkId: 'common-ts/copy',
            status: result.ok ? 'pass' : 'error',
            diagnostics: result.ok ? [] : result.diagnostics,
            data: result.ok
                ? copyResultData({
                    exitCode: 0,
                    mode: 'copy',
                    copyRoot: result.value.copyRoot,
                    excludedSubmodules: result.value.excludedSubmodules,
                })
                : { exitCode: 2, mode: 'copy' },
        };
    }
    finally {
        await release();
    }
}
function copyStatus(exitCode) {
    if (exitCode === 0)
        return 'pass';
    return exitCode === 1 ? 'violation' : 'error';
}
export async function executeCopyCommand(sourceRoot, options) {
    try {
        if (options.action === 'sync')
            return await syncCopy(sourceRoot, options);
        const result = await runCopyCommand({ sourceRoot, options });
        return {
            checkId: 'common-ts/copy',
            status: copyStatus(result.exitCode),
            diagnostics: result.diagnostics,
            data: copyResultData(result),
        };
    }
    catch (error) {
        return {
            checkId: 'common-ts/copy',
            status: 'error',
            diagnostics: [
                error instanceof CopyFailure
                    ? error.diagnostic
                    : {
                        code: 'common-ts/copy/execution',
                        path: sourceRoot,
                        message: error instanceof Error ? error.message : String(error),
                    },
            ],
        };
    }
}
export function renderCopyResult(result, format) {
    const rendered = renderCheckResult(result, format);
    return format === 'text' && result.data?.copyRoot !== undefined
        ? `${rendered}${escapeTextField(result.data.copyRoot)}\n`
        : rendered;
}
