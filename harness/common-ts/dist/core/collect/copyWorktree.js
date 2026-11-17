import { chmod, mkdir, readFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { planCopySync } from '../pure/copySync.js';
import { compareText } from '../pure/validation.js';
import { applyCopyPlan, checkCopyParents } from './copyApply.js';
import { copyManifestName, copyMarkerName, copyProgressName, inspectCopyDestination, } from './copyDestination.js';
import { CopyFailure, copyStats } from './copyFilesystem.js';
import { writeCopyRecord } from './copyRecord.js';
import { collectCopySource, readCopyEntry } from './copySource.js';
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
async function readInterruptedEntries(copyRoot, entries, recorded) {
    const paths = recorded.keys().toArray();
    const currentPaths = new Set(entries.map((entry) => entry.path));
    const actual = [];
    const blockingPaths = new Set();
    for (const file of paths.toSorted(compareText)) {
        if (hasBlockingParent(file, blockingPaths))
            continue;
        await checkCopyParents(copyRoot, file);
        const stats = await copyStats(path.join(copyRoot, file));
        if (stats?.isDirectory())
            continue;
        const entry = stats ? await readCopyEntry(copyRoot, file, stats) : undefined;
        if (entry) {
            actual.push(entry);
            blockingPaths.add(file);
        }
        else if (!currentPaths.has(file)) {
            // Retain retired entries until their parent-directory transitions are applied.
            const retired = recorded.get(file);
            if (retired)
                actual.push(retired);
        }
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
    const recorded = new Map([...previous, ...pending].map((entry) => [entry.path, entry]));
    return {
        previous: await readInterruptedEntries(location.copyRoot, entries, recorded),
        isInterrupted,
    };
}
async function prepareCopy(input) {
    const location = await inspectCopyDestination(input.sourceRoot, input.destination);
    const entries = await collectCopySource({ ...input, sourceRoot: location.sourceRoot });
    const { previous, isInterrupted } = await previousEntries(location, entries);
    const plan = planCopySync({ entries, previous });
    return { location, entries, previous, plan, isInterrupted };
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
    // Git requires these directories even when the repository has no objects or refs yet.
    for (const directory of ['.git/objects', '.git/refs']) {
        const stats = await copyStats(path.join(location.sourceRoot, directory));
        if (stats?.isDirectory())
            await checkCopyParents(location.copyRoot, `${directory}/entry`, true);
    }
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
    const { location, entries, previous, plan, isInterrupted } = prepared;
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
        input.beforeCommit?.();
        const progress = path.join(location.destination, copyProgressName);
        await writeCopyRecord(progress, JSON.stringify(entries));
        await rename(progress, path.join(location.destination, copyManifestName));
    }
    return {
        ok: true,
        value: { copyRoot: location.copyRoot, entries, isNew: location.isNew, copy, update, remove },
    };
}
