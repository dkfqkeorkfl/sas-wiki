import { constants } from 'node:fs';
import { mkdir, open, rmdir, symlink, unlink } from 'node:fs/promises';
import path from 'node:path';
import { CopyFailure, copyStats, hasErrorCode } from './copyFilesystem.js';
import { isWithin } from './isWithin.js';
export async function checkCopyParents(root, file, shouldCreate = false) {
    if (!isWithin(root, path.resolve(root, file)))
        throw new CopyFailure('apply/path', file, 'The entry must remain inside the copy.');
    const parent = path.dirname(path.join(root, file));
    const relative = path.relative(root, parent);
    let current = root;
    for (const segment of ['', ...relative.split(path.sep).filter(Boolean)]) {
        current = path.join(current, segment);
        const stats = await copyStats(current);
        if (stats && !stats.isDirectory())
            throw new CopyFailure('apply/parent-link', current, 'Every parent must be a real directory.');
        if (!stats && shouldCreate)
            await mkdir(current, { mode: 0o700 });
    }
}
async function prepareCopyTarget(root, file) {
    await checkCopyParents(root, file, true);
    const target = path.join(root, file);
    if (await copyStats(target))
        await unlink(target);
    return target;
}
async function openCopySource(file) {
    try {
        return await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    }
    catch (error) {
        const changes = ['ELOOP', 'ENOENT', 'ENOTDIR', 'ENXIO', 'ENODEV', 'EISDIR'];
        if (changes.some((code) => hasErrorCode(error, code)))
            throw new CopyFailure('source/changed', file, 'The source changed after it was listed.');
        throw error;
    }
}
async function inspectCopySource(source, entry) {
    const stats = await source.stat();
    if (!stats.isFile() || stats.size !== entry.size || stats.mtimeMs !== entry.mtimeMs)
        throw new CopyFailure('source/changed', entry.path, 'The source changed after it was listed.');
    return stats;
}
async function copyContents(source, target) {
    const buffer = Buffer.alloc(64 * 1024);
    for (;;) {
        const { bytesRead } = await source.read(buffer);
        if (bytesRead === 0)
            return;
        await target.writeFile(buffer.subarray(0, bytesRead));
    }
}
async function writeCopyFile(sourceRoot, root, entry) {
    const source = await openCopySource(path.join(sourceRoot, entry.path));
    try {
        const stats = await inspectCopySource(source, entry);
        const file = await prepareCopyTarget(root, entry.path);
        const target = await open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
        try {
            await copyContents(source, target);
            await inspectCopySource(source, entry);
            await target.chmod(entry.mode);
            await target.utimes(stats.atime, entry.mtimeMs / 1000);
        }
        finally {
            await target.close();
        }
    }
    finally {
        await source.close();
    }
}
async function writeCopyEntry(source, root, entry) {
    if (entry.type === 'gitlink') {
        await checkCopyParents(root, entry.path, true);
        const target = path.join(root, entry.path);
        const stats = await copyStats(target);
        if (stats?.isDirectory())
            return;
        if (stats)
            await unlink(target);
        await mkdir(target, { mode: 0o700 });
    }
    else if (entry.type === 'symlink') {
        const target = await prepareCopyTarget(root, entry.path);
        await symlink(entry.target, target);
    }
    else
        await writeCopyFile(source, root, entry);
}
// A directory that gained files since it was copied holds generated files the manifest does not
// list, so it stays in place.
async function removeEmptyDirectory(target) {
    try {
        await rmdir(target);
    }
    catch (error) {
        if (!hasErrorCode(error, 'ENOTEMPTY') && !hasErrorCode(error, 'EEXIST'))
            throw error;
    }
}
async function applyCopyOperation(input) {
    try {
        await checkCopyParents(input.copyRoot, input.file);
        const target = path.join(input.copyRoot, input.file);
        if (input.kind === 'write') {
            const entry = input.entries.get(input.file);
            if (!entry)
                throw new Error(`Missing copy entry: ${input.file}`);
            await writeCopyEntry(input.sourceRoot, input.copyRoot, entry);
        }
        else {
            const stats = await copyStats(target);
            // A placeholder folder may have become a link or a file; never follow it.
            if (stats && input.kind === 'directory' && stats.isDirectory())
                await removeEmptyDirectory(target);
            else if (stats)
                await unlink(target);
        }
        return { ok: true, value: undefined };
    }
    catch (error) {
        if (error instanceof CopyFailure)
            return { ok: false, diagnostics: [error.diagnostic] };
        throw error;
    }
}
export async function applyCopyPlan(input) {
    const entries = new Map(input.entries.map((entry) => [entry.path, entry]));
    const operations = [
        ...input.plan.remove.map((file) => ({ file, kind: 'remove' })),
        ...input.plan.removeDirectories.map((file) => ({ file, kind: 'directory' })),
        ...[...input.plan.copy, ...input.plan.update].map((file) => ({ file, kind: 'write' })),
    ];
    for (const operation of operations) {
        input.beforeApply?.({ path: operation.file });
        const result = await applyCopyOperation({ ...input, ...operation, entries });
        if (!result.ok)
            return result;
    }
    return { ok: true, value: undefined };
}
