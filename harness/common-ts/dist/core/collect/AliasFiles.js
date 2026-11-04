import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { selectedEntryDiagnostics } from './selection.js';
import { isWithin } from './isWithin.js';
export class AliasFiles {
    entries;
    root;
    basePath;
    constructor(repositoryRoot, basePath, entries) {
        this.entries = entries;
        this.root = realpathSync(repositoryRoot);
        if (!path.isAbsolute(basePath) || !isWithin(path.resolve(repositoryRoot), basePath))
            throw new Error('basePath must be an absolute directory inside repoRoot.');
        this.basePath = path.resolve(this.root, path.relative(path.resolve(repositoryRoot), basePath));
        if (!isWithin(this.root, realpathSync(this.basePath)))
            throw new Error('basePath resolves outside repoRoot.');
    }
    relative(file) {
        const absolute = path.resolve(file);
        if (!isWithin(this.root, absolute))
            throw new Error('An alias configuration escapes repoRoot.');
        return path.relative(this.root, absolute).split(path.sep).join('/');
    }
    resolve(file, basePath = this.basePath) {
        if (!file.trim() || file.includes('\0') || file.includes('\\'))
            throw new Error('Alias files must use nonempty relative POSIX paths.');
        if (path.isAbsolute(file))
            throw new Error('Alias files must be relative paths.');
        const absolute = path.resolve(basePath, file);
        this.relative(absolute);
        return absolute;
    }
    read(file) {
        const relative = this.relative(file);
        const selected = new Set([relative]);
        if (this.entries.every((entry) => entry.path !== relative))
            throw new Error(`Alias configuration ${relative} must be tracked.`);
        const diagnostics = selectedEntryDiagnostics(this.entries, selected);
        if (diagnostics.length > 0)
            throw new Error(diagnostics[0].message);
        if (!lstatSync(file).isFile() || !isWithin(this.root, realpathSync(file)))
            throw new Error(`Alias configuration ${relative} must be a regular file inside repoRoot.`);
        return readFileSync(file, 'utf8');
    }
}
