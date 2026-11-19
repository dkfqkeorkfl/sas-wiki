import { chmod, mkdir, readdir, readFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { planCopySync } from '../pure/copySync.js';
import { compareText } from '../pure/validation.js';
import { applyCopyPlan, checkCopyParents } from './copyApply.js';
import { copyManifestName, copyMarkerName, copyProgressName, inspectCopyDestination, } from './copyDestination.js';
import { CopyFailure, copyStats } from './copyFilesystem.js';
import { writeCopyRecord } from './copyRecord.js';
import { collectCopySource, createGitlinkEntry, readCopyEntry } from './copySource.js';
async function readManifest(destination, name) {
    const file = path.join(destination, name);
    const stats = await copyStats(file);
    if (!stats)
        return [];
    if (!stats.isFile())
        throw new CopyFailure('destination/foreign', file, 'Runner records must be regular files.');
    const value = JSON.parse(await readFile(file, 'utf8'));
    // Pending records can contain both sides of a file/directory transition.
    if (!Array.isArray(value))
        throw new CopyFailure('destination/foreign', file, 'Invalid copy manifest.');
    for (const entry of value) {
        const validation = planCopySync({ entries: [entry], previous: [] });
        if (!validation.ok)
            throw new CopyFailure('destination/foreign', file, 'Invalid copy manifest entry.');
    }
    return value;
}
function hasBlockingParent(file, blockingPaths) {
    for (let end = file.indexOf('/'); end !== -1; end = file.indexOf('/', end + 1))
        if (blockingPaths.has(file.slice(0, end)))
            return true;
    return false;
}
async function inspectInterruptedPath(input) {
    const { copyRoot, file, currentPaths, recorded } = input;
    await checkCopyParents(copyRoot, file);
    const target = path.join(copyRoot, file);
    const stats = await copyStats(target);
    if (stats?.isDirectory()) {
        // Only placeholders are directories, so an empty one at a recorded path is a leftover
        // placeholder, even when a later record of the same path described something else.
        const children = await readdir(target);
        return children.length === 0
            ? { entry: createGitlinkEntry(file), isBlocking: true }
            : { isBlocking: false };
    }
    const entry = stats ? await readCopyEntry(copyRoot, file, stats) : undefined;
    if (entry)
        return { entry, isBlocking: true };
    // Retain retired entries until their parent-directory transitions are applied.
    return { entry: currentPaths.has(file) ? undefined : recorded.get(file), isBlocking: false };
}
async function readInterruptedEntries(copyRoot, entries, recorded) {
    const paths = recorded.keys().toArray();
    const currentPaths = new Set(entries.map((entry) => entry.path));
    const actual = [];
    const blockingPaths = new Set();
    for (const file of paths.toSorted(compareText)) {
        if (hasBlockingParent(file, blockingPaths))
            continue;
        const state = await inspectInterruptedPath({ copyRoot, file, currentPaths, recorded });
        if (state.entry)
            actual.push(state.entry);
        if (state.isBlocking)
            blockingPaths.add(file);
    }
    return actual;
}
async function previousEntries(location, entries) {
    const previous = await readManifest(location.destination, copyManifestName);
    const pending = await readManifest(location.destination, copyProgressName);
    const isInterrupted = !!(await copyStats(path.join(location.destination, copyProgressName)));
    if (!isInterrupted)
        return { previous, isInterrupted };
    // Inspect every possibly applied entry: the interrupted operation may not have finished.
    const candidates = [...previous, ...pending];
    const recorded = new Map(candidates.map((entry) => [entry.path, entry]));
    return {
        previous: await readInterruptedEntries(location.copyRoot, entries, recorded),
        isInterrupted,
    };
}
async function prepareCopy(input) {
    const location = await inspectCopyDestination(input.sourceRoot, input.destination);
    const source = await collectCopySource({ ...input, sourceRoot: location.sourceRoot });
    const { previous, isInterrupted } = await previousEntries(location, source.entries);
    const plan = planCopySync({ entries: source.entries, previous });
    return { location, ...source, previous, plan, isInterrupted };
}
async function startCopy(location, entries) {
    if (location.isNew)
        await writeCopyRecord(path.join(location.destination, copyMarkerName), location.sourceRoot);
    await mkdir(location.copyRoot, { recursive: true, mode: 0o700 });
    const progress = path.join(location.destination, copyProgressName);
    const stats = await copyStats(progress);
    if (stats && !stats.isFile())
        throw new CopyFailure('destination/foreign', progress, 'Runner records must be regular files.');
    await writeCopyRecord(progress, JSON.stringify(entries));
}
/**
 * The caller must hold acquireCopyLock's destination lock for the whole sync.
 * Do not commit to or check out the source while syncing: this is not an atomic
 * snapshot, and detected changes during copying stop with copy-source/changed.
 * Safety and input problems return diagnostics (ok: false); unexpected I/O errors
 * and exceptions from the test hooks reject the promise.
 */
export async function syncCopyWorktree(input) {
    let prepared;
    try {
        prepared = await prepareCopy(input);
    }
    catch (error) {
        if (error instanceof CopyFailure)
            return { ok: false, diagnostics: [error.diagnostic] };
        throw error;
    }
    const { location, entries, gitDirectories, excludedSubmodules, previous, plan, isInterrupted } = prepared;
    if (!plan.ok)
        return plan;
    await mkdir(location.destination, { recursive: true, mode: 0o700 });
    await chmod(location.destination, 0o700);
    const { copy, update, remove, removeDirectories } = plan.value;
    if (isInterrupted ||
        location.isNew ||
        copy.length + update.length + remove.length + removeDirectories.length > 0) {
        const pending = new Map([...previous, ...entries].map((entry) => [entry.path, entry]));
        await startCopy(location, pending.values().toArray());
        const result = await applyCopyPlan({
            ...location,
            entries,
            plan: plan.value,
            beforeApply: input.beforeApply,
        });
        if (!result.ok)
            return result;
        for (const directory of gitDirectories)
            await checkCopyParents(location.copyRoot, `${directory}/entry`, true);
        input.beforeCommit?.();
        const progress = path.join(location.destination, copyProgressName);
        await writeCopyRecord(progress, JSON.stringify(entries));
        await rename(progress, path.join(location.destination, copyManifestName));
    }
    return {
        ok: true,
        value: {
            copyRoot: location.copyRoot,
            entries,
            isNew: location.isNew,
            copy,
            update,
            remove,
            ...(excludedSubmodules.length > 0 && { excludedSubmodules }),
        },
    };
}
