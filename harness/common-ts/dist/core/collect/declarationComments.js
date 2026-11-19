import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { selectPaths, validatePatterns } from '../pure/paths.js';
import { compareText, sortDiagnostics } from '../pure/validation.js';
import { isWithin } from './isWithin.js';
import { selectedEntryDiagnostics } from './selection.js';
import { collectSourceComments } from './sourceComments.js';
import { listTrackedEntries } from './trackedFiles.js';
function failure(kind, file, message) {
    return {
        ok: false,
        diagnostics: [{ code: `common-ts/declarations/${kind}`, path: file, message }],
    };
}
async function readDeclaration(repositoryRoot, file, reader) {
    if (!/\.d\.(?:ts|mts|cts)$/u.test(file))
        return failure('unsupported-source', file, 'Declaration inputs must use .d.ts, .d.mts or .d.cts.');
    try {
        const fullPath = path.join(repositoryRoot, file);
        if (!(await reader.isFile(fullPath)))
            return failure('index', file, 'A selected declaration must be a regular file.');
        const physicalPath = await reader.resolvePath(fullPath);
        return isWithin(repositoryRoot, physicalPath)
            ? collectSourceComments({ file, source: await reader.read(physicalPath) })
            : failure('outside', file, 'A selected declaration resolves outside repoRoot.');
    }
    catch {
        return failure('read', file, 'Cannot read the selected tracked declaration.');
    }
}
function selectDeclarations(entries, scope) {
    const paths = entries
        .map((entry) => path.posix.relative(scope.prefix, entry.path))
        .filter((file) => file !== '..' && !file.startsWith('../'));
    const selected = new Set();
    const diagnostics = [];
    for (const pattern of scope.include) {
        const matches = selectPaths({ paths, include: [pattern], exclude: scope.exclude });
        if (matches.length === 0)
            diagnostics.push({
                code: 'common-ts/declarations/empty-selection',
                path: pattern,
                message: 'This include selects no tracked declarations after exclusions.',
            });
        for (const file of matches)
            selected.add(path.posix.join(scope.prefix, file));
    }
    diagnostics.push(...selectedEntryDiagnostics(entries, selected).map((diagnostic) => ({
        ...diagnostic,
        code: 'common-ts/declarations/index',
    })));
    return diagnostics.length > 0
        ? { ok: false, diagnostics: sortDiagnostics(diagnostics) }
        : { ok: true, value: [...selected].toSorted(compareText) };
}
async function collectWithinRepository(input, repositoryRoot, reader) {
    const lexicalRoot = path.resolve(input.repoRoot);
    const lexicalBase = path.resolve(input.basePath);
    if (!isWithin(lexicalRoot, lexicalBase))
        return failure('outside', '', 'basePath must be inside repoRoot.');
    const basePath = await reader.resolvePath(lexicalBase);
    if (!isWithin(repositoryRoot, basePath))
        return failure('outside', '', 'basePath must resolve inside repoRoot.');
    const includes = validatePatterns(input.include);
    if (!includes.ok)
        return includes;
    const excludes = validatePatterns(input.exclude);
    if (!excludes.ok)
        return excludes;
    if (includes.value.length === 0)
        return failure('empty-selection', '', 'Declare at least one nonempty include.');
    const entries = await reader.listEntries({ repoRoot: repositoryRoot });
    if (!entries.ok)
        return entries;
    const prefix = path.relative(lexicalRoot, lexicalBase).split(path.sep).join('/');
    const selected = selectDeclarations(entries.value, {
        prefix,
        include: includes.value,
        exclude: excludes.value,
    });
    if (!selected.ok)
        return selected;
    const comments = [];
    const diagnostics = [];
    for (const file of selected.value) {
        const result = await readDeclaration(repositoryRoot, file, reader);
        if (result.ok)
            comments.push(...result.value);
        else
            diagnostics.push(...result.diagnostics);
    }
    return diagnostics.length > 0
        ? { ok: false, diagnostics: sortDiagnostics(diagnostics) }
        : { ok: true, value: comments };
}
/**
@sourceScan
*/
export async function collectDeclarationComments(input) {
    return collectDeclarationCommentsFromReader(input, {
        resolvePath: realpath,
        listEntries: listTrackedEntries,
        isFile: async (file) => {
            const metadata = await lstat(file);
            return metadata.isFile();
        },
        read: (file) => readFile(file, 'utf8'),
    });
}
export async function collectDeclarationCommentsFromReader(input, reader) {
    try {
        return await collectWithinRepository(input, await reader.resolvePath(input.repoRoot), reader);
    }
    catch {
        return failure('read', '', 'Cannot resolve declaration input paths.');
    }
}
