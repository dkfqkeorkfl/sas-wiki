import { readFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { relateCopyPaths } from '../pure/copyPaths.js';
import { CopyFailure, copyStats } from './copyFilesystem.js';
export const copyMarkerName = 'source';
export const copyLockName = 'lock';
export const copyManifestName = 'manifest.json';
export const copyProgressName = 'in-progress.json';
function isCopyRunnerName(name) {
    return (/^lock(?:\.reclaim)*$/u.test(name) ||
        /^(?:lock|source)\.[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.tmp$/u.test(name));
}
async function resolveMissingPath(file) {
    return (await copyStats(file))
        ? realpath(file)
        : path.join(await resolveMissingPath(path.dirname(file)), path.basename(file));
}
export async function inspectCopyDestination(sourceRoot, destination) {
    sourceRoot = await realpath(sourceRoot);
    destination = path.resolve(destination);
    const stats = await copyStats(destination);
    if (stats?.isSymbolicLink())
        throw new CopyFailure('destination/symlink', destination, 'The destination is a symbolic link.');
    destination = await resolveMissingPath(destination);
    if (relateCopyPaths({ source: sourceRoot, destination }) !== 'separate')
        throw new CopyFailure('destination/overlap', destination, 'Source and destination overlap.');
    if (stats && typeof process.getuid === 'function' && stats.uid !== process.getuid())
        throw new CopyFailure('destination/owner', destination, 'The destination belongs to another user.');
    const marker = path.join(destination, copyMarkerName);
    const markerStats = await copyStats(marker);
    if (markerStats && (!markerStats.isFile() || (await readFile(marker, 'utf8')) !== sourceRoot))
        throw new CopyFailure('destination/foreign', marker, 'The marker belongs to another source.');
    if (!markerStats && stats) {
        const names = await readdir(destination);
        if (names.some((name) => !isCopyRunnerName(name)))
            throw new CopyFailure('destination/unmarked', destination, 'Nonempty destination has no marker.');
    }
    const copyRoot = path.join(destination, 'worktree');
    const rootStats = await copyStats(copyRoot);
    if (rootStats && !rootStats.isDirectory())
        throw new CopyFailure('apply/parent-link', copyRoot, 'The copy root must be a real directory.');
    return { sourceRoot, destination, copyRoot, isNew: !markerStats };
}
