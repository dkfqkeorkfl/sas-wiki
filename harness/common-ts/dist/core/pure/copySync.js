import { selectPaths } from './paths.js';
import { compareText, createValidator, schemaDiagnostics, sortDiagnostics } from './validation.js';
const entryProperties = {
    path: { type: 'string' },
    size: { type: 'number' },
    mtimeMs: { type: 'number' },
    mode: { type: 'number' },
};
const entriesSchema = {
    type: 'array',
    items: {
        oneOf: [
            {
                type: 'object',
                additionalProperties: false,
                required: ['path', 'type', 'size', 'mtimeMs', 'mode'],
                properties: { ...entryProperties, type: { const: 'file' } },
            },
            {
                type: 'object',
                additionalProperties: false,
                required: ['path', 'type', 'size', 'mtimeMs', 'mode', 'target'],
                properties: { ...entryProperties, type: { const: 'symlink' }, target: { type: 'string' } },
            },
            {
                type: 'object',
                additionalProperties: false,
                required: ['path', 'type', 'size', 'mtimeMs', 'mode'],
                properties: {
                    path: entryProperties.path,
                    type: { const: 'gitlink' },
                    size: { const: 0 },
                    mtimeMs: { const: 0 },
                    mode: { const: 0 },
                },
            },
        ],
    },
};
const hasStructure = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['entries', 'previous'],
    properties: { entries: entriesSchema, previous: entriesSchema },
});
function hasEntryChanged(entry, previous) {
    return (entry.type !== previous.type ||
        entry.size !== previous.size ||
        entry.mtimeMs !== previous.mtimeMs ||
        entry.mode !== previous.mode ||
        (entry.type === 'symlink' && previous.type === 'symlink' && entry.target !== previous.target));
}
function entryDiagnostics(entries, field) {
    const diagnostics = [];
    const paths = new Set();
    for (const [index, entry] of entries.entries()) {
        const path = `/${field}/${String(index)}/path`;
        if (entry.path.includes('\0') ||
            entry.path.split('/').some((part) => !part || part === '.' || part === '..'))
            diagnostics.push({
                code: 'common-ts/copy-sync/path',
                path,
                message: 'Use a nonempty relative path without NUL, empty, dot or parent segments.',
            });
        if (paths.has(entry.path))
            diagnostics.push({
                code: 'common-ts/copy-sync/duplicate',
                path,
                message: 'Entry paths must be unique within each list.',
            });
        if ([...paths].some((seenPath) => seenPath.startsWith(`${entry.path}/`) || entry.path.startsWith(`${seenPath}/`)))
            diagnostics.push({
                code: 'common-ts/copy-sync/conflict',
                path,
                message: 'An entry cannot be an ancestor or descendant of another entry in the same list.',
            });
        paths.add(entry.path);
    }
    return diagnostics;
}
function transitionParents(path, current) {
    const segments = path.split('/');
    const parents = [];
    segments.pop();
    while (segments.length > 0) {
        const parent = segments.join('/');
        const replacement = current.get(parent);
        if (replacement?.type === 'gitlink')
            return parents;
        parents.push(parent);
        if (replacement)
            return parents;
        segments.pop();
    }
    // Remove parent directories only when a current entry replaces one; other directories
    // may still contain generated files that are absent from the manifest.
    return [];
}
// Empty directories required by Git may have no file entries in the manifest.
function requiredGitDirectories(entryPath, directories) {
    if (!entryPath.endsWith('/HEAD'))
        return [];
    const directory = entryPath.slice(0, -'/HEAD'.length);
    return directory.split('/').includes('.git') && directories.has(directory)
        ? [`${directory}/objects`, `${directory}/refs`]
        : [];
}
function transitionDirectories(previous, current) {
    const directories = new Set(previous.flatMap((entry) => transitionParents(entry.path, current)));
    const currentParents = new Set();
    for (const file of current.keys()) {
        for (let end = file.indexOf('/'); end !== -1; end = file.indexOf('/', end + 1))
            currentParents.add(file.slice(0, end));
    }
    for (const entry of previous) {
        if (entry.type === 'gitlink' &&
            current.get(entry.path)?.type !== 'gitlink' &&
            !currentParents.has(entry.path))
            directories.add(entry.path);
        for (const required of requiredGitDirectories(entry.path, directories))
            directories.add(required);
    }
    return [...directories].toSorted((left, right) => right.split('/').length - left.split('/').length || compareText(left, right));
}
export function planCopySync(input) {
    if (!hasStructure(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasStructure.errors, 'common-ts/copy-sync'),
        };
    const diagnostics = [
        ...entryDiagnostics(input.entries, 'entries'),
        ...entryDiagnostics(input.previous, 'previous'),
    ];
    if (diagnostics.length > 0)
        return { ok: false, diagnostics: sortDiagnostics(diagnostics) };
    const previous = new Map(input.previous.map((entry) => [entry.path, entry]));
    const current = new Map(input.entries.map((entry) => [entry.path, entry]));
    const copy = [];
    const update = [];
    for (const entry of input.entries) {
        const before = previous.get(entry.path);
        if (!before)
            copy.push(entry.path);
        else if (hasEntryChanged(entry, before))
            update.push(entry.path);
    }
    // Apply remove, then removeDirectories in array order (deepest first), then copy/update.
    return {
        ok: true,
        value: {
            copy,
            update,
            remove: input.previous
                .filter((entry) => entry.type !== 'gitlink' && !current.has(entry.path))
                .map((entry) => entry.path),
            removeDirectories: transitionDirectories(input.previous, current),
        },
    };
}
export function shouldRunPrepare(input) {
    const previous = input.previous;
    if (!previous || input.isNewCopy || !previous.succeeded || input.command !== previous.command)
        return true;
    if (input.when.length === 0)
        return false;
    const paths = selectPaths({
        paths: input.entries.map((entry) => entry.path),
        include: input.when,
    });
    const current = new Map(input.entries.map((entry) => [entry.path, entry]));
    const before = new Map(previous.entries.map((entry) => [entry.path, entry]));
    return (paths.length !== before.size ||
        paths.some((path) => {
            const entry = current.get(path);
            const oldEntry = before.get(path);
            return !entry || !oldEntry || hasEntryChanged(entry, oldEntry);
        }));
}
