import { execFile } from 'node:child_process';
import { readdir, readlink } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { normalizedPatterns, selectPaths } from '../pure/paths.js';
import { compareText } from '../pure/validation.js';
import { CopyFailure, copyStats, hasErrorCode } from './copyFilesystem.js';
import { gitExecutionEnvironment } from './gitEnvironment.js';
const executeFile = promisify(execFile);
async function sourceGit(sourceRoot, arguments_) {
    const { stdout } = await executeFile('git', arguments_, {
        cwd: sourceRoot,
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
async function inspectGitDirectory(sourceRoot) {
    const gitRoot = path.join(sourceRoot, '.git');
    const stats = await copyStats(gitRoot);
    if (!stats?.isDirectory())
        throw new CopyFailure('git/not-directory', gitRoot, 'Source .git must be a directory.');
    for (const file of ['commondir', 'objects/info/alternates'])
        if (await copyStats(path.join(gitRoot, file)))
            throw new CopyFailure('git/dependent', gitRoot, `Git depends on ${file}.`);
    await inspectConditionalIncludes(sourceRoot, gitRoot);
    const worktree = await readGitConfig(sourceRoot, ['--includes', '--get', 'core.worktree']);
    if (worktree !== undefined)
        throw new CopyFailure('git/dependent', gitRoot, 'Git has a core.worktree setting.');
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
async function trackedModes(sourceRoot) {
    const output = await sourceGit(sourceRoot, ['ls-files', '--stage', '-z']);
    return new Map(output
        .split('\0')
        .filter(Boolean)
        .map((record) => [record.slice(record.indexOf('\t') + 1), record.slice(0, 6)]));
}
async function readSourceEntry(sourceRoot, file, modes) {
    const stats = await copyStats(path.join(sourceRoot, file));
    if (!stats)
        return undefined;
    if (file.endsWith('/') || modes.get(file) === '160000')
        throw new CopyFailure('source/entry-type', file, 'Nested repositories cannot be copied.');
    return stats.isDirectory() && modes.has(file)
        ? undefined
        : readCopyEntry(sourceRoot, file, stats);
}
async function listSourceFiles(sourceRoot, also) {
    const diagnostics = [];
    const include = normalizedPatterns(also, '/also', diagnostics);
    if (diagnostics.length > 0)
        throw new CopyFailure('source/pattern', '/also', diagnostics.map((item) => item.message).join(' '));
    const listed = await sourceGit(sourceRoot, [
        'ls-files',
        '-z',
        '--cached',
        '--others',
        '--exclude-standard',
    ]);
    const files = listed.split('\0').filter(Boolean);
    if (include.length > 0) {
        const ignoredOutput = await sourceGit(sourceRoot, [
            'ls-files',
            '-z',
            '--others',
            '--ignored',
            '--exclude-standard',
        ]);
        const ignored = ignoredOutput.split('\0').filter(Boolean);
        const selected = selectPaths({ paths: ignored, include });
        for (const file of selected)
            files.push(file);
    }
    const metadata = await gitFiles(sourceRoot);
    for (const file of metadata)
        files.push(file);
    return files;
}
export async function collectCopySource(input) {
    await inspectGitDirectory(input.sourceRoot);
    const files = await listSourceFiles(input.sourceRoot, input.also);
    const modes = await trackedModes(input.sourceRoot);
    const entries = [];
    for (const file of [...new Set(files)].toSorted(compareText)) {
        const entry = await readSourceEntry(input.sourceRoot, file, modes);
        if (entry)
            entries.push(entry);
    }
    if (entries.reduce((total, entry) => total + entry.size, 0) > (input.maxBytes ?? 1024 ** 3))
        throw new CopyFailure('source/size', input.sourceRoot, 'Source exceeds the copy size limit.');
    return entries;
}
