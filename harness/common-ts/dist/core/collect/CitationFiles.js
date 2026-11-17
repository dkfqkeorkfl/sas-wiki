import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { selectPaths } from '../pure/paths.js';
import { compareText } from '../pure/validation.js';
import { isWithin } from './isWithin.js';
import { selectedEntryDiagnostics } from './selection.js';
export function citationFailure(kind, file, message) {
    return { ok: false, diagnostics: [{ code: `common-ts/citations/${kind}`, path: file, message }] };
}
export class CitationFiles {
    root;
    prefix;
    entries;
    constructor(root, prefix, entries) {
        this.root = root;
        this.prefix = prefix;
        this.entries = entries;
    }
    select(include, exclude) {
        const paths = this.entries
            .map((entry) => path.posix.relative(this.prefix, entry.path))
            .filter((file) => file !== '..' && !file.startsWith('../'));
        const selected = new Set();
        for (const pattern of include) {
            const matches = selectPaths({ paths, include: [pattern], exclude });
            if (matches.length === 0)
                return citationFailure('empty-selection', pattern, 'Every include must select a tracked source after exclusions.');
            for (const file of matches)
                selected.add(path.posix.join(this.prefix, file));
        }
        return { ok: true, value: [...selected].toSorted(compareText) };
    }
    inspectIndex(paths, canIncludeGitlinks = false) {
        const entries = canIncludeGitlinks
            ? this.entries.filter((entry) => entry.kind !== 'gitlink' || entry.stage !== 0)
            : this.entries;
        const indexDiagnostics = selectedEntryDiagnostics(entries, new Set(paths));
        return indexDiagnostics.length > 0
            ? {
                ok: false,
                diagnostics: indexDiagnostics.map((diagnostic) => ({
                    ...diagnostic,
                    code: 'common-ts/citations/index',
                })),
            }
            : { ok: true, value: undefined };
    }
    async verify(file) {
        const indexed = this.inspectIndex([file]);
        if (!indexed.ok)
            return indexed;
        try {
            const fullPath = path.join(this.root, file);
            if (!isWithin(this.root, fullPath))
                return citationFailure('outside', file, 'A selected path escapes repoRoot.');
            const metadata = await lstat(fullPath);
            if (!metadata.isFile())
                return citationFailure('index', file, 'A selected path must be a regular file.');
            const physical = await realpath(fullPath);
            return isWithin(this.root, physical)
                ? { ok: true, value: physical }
                : citationFailure('outside', file, 'A selected path resolves outside repoRoot.');
        }
        catch {
            return citationFailure('read', file, 'Cannot read a selected tracked source.');
        }
    }
    async read(file) {
        const verified = await this.verify(file);
        if (!verified.ok)
            return verified;
        try {
            return { ok: true, value: await readFile(verified.value, 'utf8') };
        }
        catch {
            return citationFailure('read', file, 'Cannot read a selected tracked source.');
        }
    }
}
