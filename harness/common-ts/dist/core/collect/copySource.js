import { execFile } from 'node:child_process';
import { readdir, readFile, readlink, realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { normalizedPatterns, selectPaths } from '../pure/paths.js';
import { compareText } from '../pure/validation.js';
import { CopyFailure, copyStats, hasErrorCode } from './copyFilesystem.js';
import { gitExecutionEnvironment } from './gitEnvironment.js';
import { isWithin } from './isWithin.js';
const executeFile = promisify(execFile);
const gitlinkMode = '160000';
async function sourceGit(sourceRoot, arguments_) {
    const { stdout } = await executeFile('git', ['-C', sourceRoot, ...arguments_], {
        env: gitExecutionEnvironment(),
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
    return stdout;
}
async function readGitConfig(sourceRoot, arguments_) {
    try {
        return await sourceGit(sourceRoot, ['config', ...arguments_]);
    }
    catch (error) {
        if (hasErrorCode(error, 1))
            return undefined;
        throw error;
    }
}
async function inspectConditionalIncludes(sourceRoot, gitRoot) {
    const files = ['config'];
    const enabled = await readGitConfig(sourceRoot, [
        '--file',
        path.join(gitRoot, 'config'),
        '--includes',
        '--bool',
        '--get',
        'extensions.worktreeConfig',
    ]);
    if (enabled?.trim() === 'true')
        files.push('config.worktree');
    for (const file of files) {
        const condition = await readGitConfig(sourceRoot, [
            '--file',
            path.join(gitRoot, file),
            '--includes',
            '--name-only',
            '--get-regexp',
            '^includeif\\.gitdir(/i)?:',
        ]);
        if (condition !== undefined)
            throw new CopyFailure('git/dependent', gitRoot, 'Git has a location-dependent conditional include.');
    }
}
async function inspectGitDirectory(repository, gitRoot, isNested) {
    for (const file of ['commondir', 'objects/info/alternates'])
        if (await copyStats(path.join(gitRoot, file)))
            throw new CopyFailure('git/dependent', gitRoot, `Git depends on ${file}.`);
    await inspectConditionalIncludes(repository, gitRoot);
    const worktree = await readGitConfig(repository, ['--includes', '--get', 'core.worktree']);
    if (worktree === undefined)
        return;
    const configuredPath = worktree.replace(/\n$/u, '');
    const dependency = new CopyFailure('git/dependent', gitRoot, 'Git has a location-dependent core.worktree.');
    if (!isNested ||
        path.isAbsolute(configuredPath) ||
        path.posix.normalize(configuredPath) !== configuredPath ||
        path.resolve(gitRoot, configuredPath) !== repository)
        throw dependency;
    // Check the path Git will open, preserving parent traversal until after link resolution.
    const resolved = await realpathOrFail(`${gitRoot}/${configuredPath}`, dependency);
    if (resolved !== (await realpath(repository)))
        throw dependency;
}
function parseGitDirectoryPointer(content) {
    const label = 'gitdir: ';
    return content.startsWith(label) ? content.slice(label.length).replace(/[\r\n]+$/u, '') : '';
}
async function resolveNestedGitDirectory(input) {
    const { sourceRoot, repository, gitFile, isGitlink, stats } = input;
    if (stats.isDirectory())
        return gitFile;
    if (!isGitlink || !stats.isFile())
        throw new CopyFailure('git/dependent', gitFile, 'Nested repositories need their own Git data.');
    const pointer = parseGitDirectoryPointer(await readFile(gitFile, 'utf8'));
    const gitRoot = path.join(sourceRoot, '.git');
    const target = path.resolve(repository, pointer);
    const dependency = new CopyFailure('git/dependent', gitFile, 'The submodule gitdir must point inside the source .git using a relative path.');
    const isInvalidPointer = target === gitRoot ||
        !pointer ||
        pointer.includes('\0') ||
        path.isAbsolute(pointer) ||
        path.posix.normalize(pointer) !== pointer;
    if (isInvalidPointer || !(await isContainedDirectory(gitRoot, target)))
        throw dependency;
    // Check the path Git will open, preserving parent traversal until after link resolution.
    const resolved = await realpathOrFail(`${repository}/${pointer}`, dependency);
    if (resolved !== target)
        throw dependency;
    return target;
}
async function isContainedDirectory(root, target) {
    if (!isWithin(root, target))
        return false;
    const stats = await copyStats(target);
    return stats?.isDirectory() === true;
}
async function realpathOrFail(file, failure) {
    try {
        return await realpath(file);
    }
    catch (error) {
        if (hasErrorCode(error, 'ENOENT') || hasErrorCode(error, 'ENOTDIR'))
            throw failure;
        throw error;
    }
}
async function gitFiles(sourceRoot, relative = '.git') {
    const files = [];
    const children = await readdir(path.join(sourceRoot, relative), { withFileTypes: true });
    for (const entry of children) {
        const child = `${relative}/${entry.name}`;
        if (entry.isDirectory()) {
            const nested = await gitFiles(sourceRoot, child);
            for (const file of nested)
                files.push(file);
        }
        else if (entry.isFile() || entry.isSymbolicLink())
            files.push(child);
    }
    return files;
}
export async function readCopyEntry(root, file, stats) {
    const absolute = path.join(root, file);
    stats ??= await copyStats(absolute);
    if (!stats)
        return undefined;
    const properties = {
        path: file,
        size: stats.size,
        mtimeMs: stats.mtimeMs,
        mode: stats.mode & 0o777,
    };
    if (stats.isSymbolicLink())
        return { ...properties, type: 'symlink', target: await readlink(absolute) };
    if (stats.isFile())
        return { ...properties, type: 'file' };
    if (file.startsWith('.git/'))
        return undefined;
    throw new CopyFailure('source/entry-type', file, 'Only regular files and symbolic links can be copied.');
}
export function createGitlinkEntry(file) {
    return { path: file, type: 'gitlink', size: 0, mtimeMs: 0, mode: 0 };
}
async function trackedModes(repository, prefix) {
    const output = await sourceGit(repository, ['ls-files', '-z', '--stage']);
    return new Map(output
        .split('\0')
        .filter(Boolean)
        .map((record) => [prefix + record.slice(record.indexOf('\t') + 1), record.slice(0, 6)]));
}
async function listRepositoryPaths(repository, prefix, flags) {
    const output = await sourceGit(repository, ['ls-files', '-z', ...flags, '--exclude-standard']);
    return output
        .split('\0')
        .filter(Boolean)
        .map((file) => prefix + file);
}
async function listSourceFiles(repository, prefix, also) {
    const files = await listRepositoryPaths(repository, prefix, ['--cached', '--others']);
    if (also.length > 0) {
        const ignored = await listRepositoryPaths(repository, prefix, ['--others', '--ignored']);
        const selected = selectPaths({ paths: ignored, include: also });
        for (const file of selected)
            files.push(file);
    }
    return [...new Set(files)];
}
async function collectGitMetadata(sourceRoot, repository, gitRoot, collection) {
    const gitPath = path.relative(sourceRoot, gitRoot);
    const localGit = path.relative(sourceRoot, path.join(repository, '.git'));
    const files = localGit === gitPath ? await gitFiles(sourceRoot, localGit) : [localGit];
    for (const file of files) {
        const entry = await readCopyEntry(sourceRoot, file);
        if (entry)
            collection.entries.push(entry);
    }
    // Git requires these directories even when the repository has no objects or refs yet.
    for (const name of ['objects', 'refs']) {
        const directory = path.posix.join(gitPath, name);
        const stats = await copyStats(path.join(sourceRoot, directory));
        if (stats?.isDirectory())
            collection.gitDirectories.push(directory);
    }
}
async function collectNestedRepository(input) {
    const { selection, collection, file, isGitlink, isExcluded } = input;
    const repository = path.join(selection.sourceRoot, file);
    const gitFile = path.join(repository, '.git');
    const stats = isExcluded ? undefined : await copyStats(gitFile);
    if (!stats) {
        if (!isGitlink)
            throw new CopyFailure('source/entry-type', file, 'Nested repository .git is missing.');
        collection.entries.push(createGitlinkEntry(file));
        if (isExcluded)
            collection.excludedSubmodules.push(file);
        return;
    }
    if ((await realpath(repository)) !== repository)
        throw new CopyFailure('git/dependent', file, 'Nested repository paths must be real directories.');
    const gitRoot = await resolveNestedGitDirectory({
        sourceRoot: selection.sourceRoot,
        repository,
        gitFile,
        isGitlink,
        stats,
    });
    await inspectGitDirectory(repository, gitRoot, true);
    await collectRepository(selection, repository, file + '/', gitRoot, collection);
}
async function collectRepository(selection, repository, prefix, gitRoot, collection) {
    const files = await listSourceFiles(repository, prefix, selection.also);
    const modes = await trackedModes(repository, prefix);
    const gitlinks = [...modes].filter(([, mode]) => mode === gitlinkMode).map(([file]) => file);
    const excludedGitlinks = new Set(selectPaths({ paths: gitlinks, include: selection.excludeSubmodule }));
    for (const listedPath of files) {
        const hasDirectorySuffix = listedPath.endsWith('/');
        const file = hasDirectorySuffix ? listedPath.slice(0, -1) : listedPath;
        const stats = await copyStats(path.join(selection.sourceRoot, file));
        if (!stats)
            continue;
        const isGitlink = modes.get(file) === gitlinkMode;
        if (stats.isDirectory() && (isGitlink || hasDirectorySuffix)) {
            await collectNestedRepository({
                selection,
                collection,
                file,
                isGitlink,
                isExcluded: excludedGitlinks.has(file),
            });
        }
        else if (!stats.isDirectory() || !modes.has(file)) {
            const entry = await readCopyEntry(selection.sourceRoot, file, stats);
            if (entry)
                collection.entries.push(entry);
        }
    }
    await collectGitMetadata(selection.sourceRoot, repository, gitRoot, collection);
}
function normalizeSourcePatterns(patterns, field) {
    const diagnostics = [];
    const normalized = normalizedPatterns(patterns, field, diagnostics);
    if (diagnostics.length > 0)
        throw new CopyFailure('source/pattern', field, diagnostics.map((item) => item.message).join(' '));
    return normalized;
}
export async function collectCopySource(input) {
    const sourceRoot = await realpath(input.sourceRoot);
    const gitRoot = path.join(sourceRoot, '.git');
    const gitRootStats = await copyStats(gitRoot);
    if (!gitRootStats?.isDirectory())
        throw new CopyFailure('git/not-directory', gitRoot, 'Source .git must be a directory.');
    await inspectGitDirectory(sourceRoot, gitRoot, false);
    const selection = {
        sourceRoot,
        also: normalizeSourcePatterns(input.also, '/also'),
        excludeSubmodule: normalizeSourcePatterns(input.excludeSubmodule, '/excludeSubmodule'),
    };
    const collection = {
        entries: [],
        excludedSubmodules: [],
        gitDirectories: [],
    };
    await collectRepository(selection, sourceRoot, '', gitRoot, collection);
    if (collection.entries.reduce((total, entry) => total + entry.size, 0) >
        (input.maxBytes ?? 1024 ** 3))
        throw new CopyFailure('source/size', input.sourceRoot, 'Source exceeds the copy size limit.');
    collection.entries.sort((left, right) => compareText(left.path, right.path));
    collection.excludedSubmodules.sort(compareText);
    return collection;
}
