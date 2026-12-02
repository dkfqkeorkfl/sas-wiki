import { copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { Minimatch } from 'minimatch';
import { CopyFailure, copyStats } from '../core/collect/copyFilesystem.js';
import { isWithin } from '../core/collect/isWithin.js';
import { selectPaths } from '../core/pure/paths.js';
import { copyGitEnvironment } from './copyEnvironmentExecution.js';
import { captureCopyCommand } from './copyProcessExecution.js';
export function parseCopyCollect(patterns) {
    const targets = new Map();
    for (const pattern of patterns) {
        const parts = pattern.split('/');
        const magic = parts.findIndex((part) => new Minimatch(part, {
            nonegate: true,
            nocomment: true,
            magicalBraces: true,
        }).hasMagic());
        const isFile = magic === -1;
        const prefix = isFile ? pattern : parts.slice(0, magic).join('/');
        if (!prefix)
            throw new CopyFailure('run/collect-pattern', pattern, 'Collect patterns need a fixed folder prefix.');
        const key = `${isFile ? 'file' : 'folder'}:${prefix}`;
        const current = targets.get(key) ?? { prefix, patterns: [], isFile };
        current.patterns.push(pattern);
        targets.set(key, current);
    }
    return targets.values().toArray();
}
async function inspectCollectPath(root, prefix, isFile = false) {
    const targetPath = path.resolve(root, prefix);
    if (targetPath === root || !isWithin(root, targetPath))
        throw new CopyFailure('run/collect-target', prefix, 'Collect folders must stay inside the worktree.');
    const rootStats = await copyStats(root);
    if (!rootStats?.isDirectory())
        throw new CopyFailure('run/collect-target', root, 'The worktree root must be a real directory.');
    let current = root;
    const parts = path.relative(root, targetPath).split(path.sep);
    for (const [index, part] of parts.entries()) {
        current = path.join(current, part);
        const stats = await copyStats(current);
        const isValid = isFile && index === parts.length - 1 ? stats?.isFile() : stats?.isDirectory();
        if (stats && !isValid)
            throw new CopyFailure('run/collect-target', current, 'Collect paths must have real directory parents and a regular file or directory target.');
    }
}
export async function inspectCopyCollect(input) {
    if (input.targets.length === 0)
        return;
    const environment = await copyGitEnvironment(input.sourceRoot, input.environment);
    for (const { prefix, isFile } of input.targets) {
        await inspectCollectPath(input.sourceRoot, prefix, isFile);
        const folder = path.relative(input.sourceRoot, path.resolve(input.sourceRoot, prefix));
        const tracked = await captureCopyCommand({
            command: ['git', '--literal-pathspecs', 'ls-files', '-z', '--', folder],
            cwd: input.sourceRoot,
            environment,
        });
        if (!isFile) {
            const unignored = await captureCopyCommand({
                command: [
                    'git',
                    '--literal-pathspecs',
                    'ls-files',
                    '-z',
                    '--others',
                    '--exclude-standard',
                    '--',
                    folder,
                ],
                cwd: input.sourceRoot,
                environment,
            });
            if (tracked.length > 0 || unignored.length > 0)
                throw new CopyFailure('run/collect-target', prefix, 'Collect folders must contain only ignored, untracked files.');
            continue;
        }
        let ignored;
        try {
            ignored = await captureCopyCommand({
                command: ['git', 'check-ignore', '--no-index', '--', folder],
                cwd: input.sourceRoot,
                environment,
            });
        }
        catch {
            throw new CopyFailure('run/collect-target', prefix, 'The source collect target must be ignored by Git.');
        }
        if (tracked.length > 0 || ignored.length === 0)
            throw new CopyFailure('run/collect-target', prefix, 'Collect targets must be ignored and contain no tracked files.');
    }
}
async function collectFiles(root, relative) {
    const stats = await copyStats(path.join(root, relative));
    if (!stats)
        return [];
    if (!stats.isDirectory())
        throw new CopyFailure('run/collect-target', relative, 'The copy collect folder must be a real directory.');
    const files = [];
    const entries = await readdir(path.join(root, relative));
    for (const entry of entries) {
        const file = `${relative}/${entry}`;
        const stats = await copyStats(path.join(root, file));
        if (stats?.isDirectory())
            files.push(...(await collectFiles(root, file)));
        else if (stats?.isFile())
            files.push(file);
        else
            throw new CopyFailure('run/collect-target', file, 'Only regular result files may be collected.');
    }
    return files;
}
async function inspectCopyIdentity(root, identity) {
    const stats = await copyStats(root);
    if (!stats?.isDirectory() || stats.dev !== identity.dev || stats.ino !== identity.ino)
        throw new CopyFailure('run/collect-target', root, 'The copy root was replaced during execution.');
}
async function selectedCollectFiles(root, target) {
    const { prefix, patterns, isFile } = target;
    await inspectCollectPath(root, prefix, isFile);
    if (isFile) {
        const stats = await copyStats(path.join(root, prefix));
        return stats ? [prefix] : [];
    }
    return selectPaths({ paths: await collectFiles(root, prefix), include: patterns });
}
export async function collectCopyResults(input) {
    if (input.targets.length === 0)
        return 0;
    await inspectCopyIdentity(input.copyRoot, input.copyIdentity);
    // The tool may have replaced a validated source parent with a link while it ran.
    await inspectCopyCollect(input);
    const files = new Set();
    // Validate every source and copy folder before replacing any result folder.
    for (const target of input.targets) {
        const selected = await selectedCollectFiles(input.copyRoot, target);
        for (const file of selected)
            files.add(file);
    }
    await inspectCopyIdentity(input.copyRoot, input.copyIdentity);
    for (const { prefix, isFile } of input.targets)
        await rm(path.join(input.sourceRoot, prefix), { recursive: !isFile, force: true });
    for (const file of files) {
        const destination = path.join(input.sourceRoot, file);
        await mkdir(path.dirname(destination), { recursive: true });
        await copyFile(path.join(input.copyRoot, file), destination);
    }
    return files.size;
}
