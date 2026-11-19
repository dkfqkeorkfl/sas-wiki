import { chmod, lstat, mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { setImmediate as waitForOutputEvents } from 'node:timers/promises';
import { inspectCopyDestination } from '../core/collect/copyDestination.js';
import { CopyFailure } from '../core/collect/copyFilesystem.js';
import { acquireCopyLock } from '../core/collect/copyLock.js';
import { collectCopySource } from '../core/collect/copySource.js';
import { syncCopyWorktree } from '../core/collect/copyWorktree.js';
import { readFilesystemType } from '../core/collect/filesystemType.js';
import { selectCopyMode } from '../core/pure/copyOptions.js';
import { collectCopyResults, inspectCopyCollect, parseCopyCollect, } from './copyCollectExecution.js';
import { createCopyEnvironment, inspectCopyEnvironment } from './copyEnvironmentExecution.js';
import { parseCopyPrepare, runCopyPrepare, } from './copyPrepareExecution.js';
import { runCopyProcess, subscribeCopySignals, } from './copyProcessExecution.js';
async function createCopyProcess(input, roots, shouldMapPaths) {
    await inspectCopyEnvironment(roots.sourceRoot, input.environment, roots.copyRoot);
    const environment = await createCopyEnvironment({ ...roots, environment: input.environment });
    return {
        ...input,
        cwd: roots.copyRoot,
        environment,
        roots: shouldMapPaths ? roots : undefined,
    };
}
async function executeInCopy(input) {
    const { location, result, options } = input;
    const sync = await syncCopyWorktree({
        sourceRoot: location.sourceRoot,
        destination: location.destination,
        also: options.also,
        excludeSubmodule: options.excludeSubmodule,
        maxBytes: options.maxBytes,
    });
    if (!sync.ok) {
        result.exitCode = 2;
        result.diagnostics = sync.diagnostics;
        return;
    }
    if (sync.value.excludedSubmodules?.length)
        result.excludedSubmodules = sync.value.excludedSubmodules;
    result.copyRoot = await realpath(sync.value.copyRoot);
    const copyIdentity = await lstat(result.copyRoot);
    const processInput = await createCopyProcess(input.process, { sourceRoot: location.sourceRoot, copyRoot: result.copyRoot }, options.mapPaths);
    await runCopyPrepare({
        commands: input.prepares,
        destination: location.destination,
        entries: sync.value.entries,
        isNew: sync.value.isNew,
        process: {
            cwd: processInput.cwd,
            environment: processInput.environment,
            // Standard output is reserved for the tool, so prepare logs go to standard error.
            stdout: processInput.stderr,
            stderr: processInput.stderr,
            onSignal: processInput.onSignal,
        },
        statuses: result.prepare,
    });
    result.exitCode = await runCopyProcess(processInput);
    result.collected = await collectCopyResults({
        sourceRoot: location.sourceRoot,
        copyRoot: result.copyRoot,
        copyIdentity,
        targets: input.targets,
        environment: input.process.environment,
    });
}
async function runLockedCopy(input, processInput, result) {
    const prepares = parseCopyPrepare(input.options);
    const targets = parseCopyCollect(input.options.collect);
    const sourcePath = path.resolve(input.sourceRoot);
    const sourceRoot = await realpath(sourcePath);
    await inspectCopyCollect({ sourceRoot, targets, environment: processInput.environment });
    const location = await inspectCopyDestination(sourceRoot, input.options.dest);
    if (location.isNew) {
        // Validate Git dependencies before creating the destination. The locked sync checks size.
        await collectCopySource({
            sourceRoot: location.sourceRoot,
            also: input.options.also,
            excludeSubmodule: input.options.excludeSubmodule,
            maxBytes: Infinity,
        });
    }
    await mkdir(location.destination, { recursive: true, mode: 0o700 });
    await chmod(location.destination, 0o700);
    const release = await acquireRunLock(location.destination, processInput.stderr);
    try {
        await executeInCopy({
            location,
            options: input.options,
            prepares,
            targets,
            process: processInput,
            result,
        });
    }
    finally {
        await release();
    }
}
function writeLockWait(stderr, pid, onError) {
    return new Promise((resolve) => {
        try {
            stderr.write(`Waiting for copy destination lock (pid ${String(pid)}).\n`, (error) => {
                if (error)
                    onError(error);
                resolve();
            });
        }
        catch (error) {
            onError(error);
            resolve();
        }
    });
}
async function acquireRunLock(destination, stderr) {
    let failure;
    let pendingWrite = Promise.resolve();
    const onError = (error) => {
        failure ??= new CopyFailure('run/output', destination, error instanceof Error ? error.message : String(error));
    };
    stderr.on('error', onError);
    let release;
    try {
        release = await acquireCopyLock({
            destination,
            onWait: ({ pid }) => {
                if (!failure)
                    pendingWrite = writeLockWait(stderr, pid, onError);
            },
        });
        await pendingWrite;
        await waitForOutputEvents();
        if (failure)
            throw failure;
        return release;
    }
    catch (error) {
        await release?.();
        throw error;
    }
    finally {
        stderr.off('error', onError);
    }
}
export async function runCopyCommand(input) {
    const filesystemType = input.options.mode === 'auto'
        ? (input.filesystemType ?? (await readFilesystemType(input.sourceRoot)))
        : undefined;
    const result = {
        exitCode: 2,
        mode: selectCopyMode({ mode: input.options.mode, filesystemType }),
        prepare: [],
        collected: 0,
        diagnostics: [],
    };
    const processInput = {
        command: input.options.command,
        cwd: input.sourceRoot,
        environment: input.environment ?? process.env,
        stdout: input.stdout ?? process.stdout,
        stderr: input.stderr ?? process.stderr,
        onSignal: input.onSignal ?? subscribeCopySignals,
    };
    try {
        if (result.mode === 'in-place') {
            result.exitCode = await runCopyProcess(processInput);
        }
        else
            await runLockedCopy(input, processInput, result);
    }
    catch (error) {
        result.exitCode = 2;
        result.diagnostics.push(error instanceof CopyFailure
            ? error.diagnostic
            : {
                code: 'common-ts/copy-run/execution',
                path: input.sourceRoot,
                message: error instanceof Error ? error.message : String(error),
            });
    }
    return result;
}
