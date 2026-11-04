import { lstat, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { probeLintDirectives } from '#common-ts/eslint/lintBypassProbe';
import { lintBypassProperties, validateLintBypassFacts, } from '../pure/lintBypass.js';
import { createValidator, schemaDiagnostics, compareText } from '../pure/validation.js';
import { repositoryDiagnostic } from '../pure/repositoryValidation.js';
import { repositoryFiles, repositorySelectionProperties, relativeRepositoryFile, } from './repositoryFiles.js';
import { isWithin } from './isWithin.js';
import { calculateRepositoryConfig } from './eslintConfig.js';
const hasStructure = createValidator({
    type: 'object',
    additionalProperties: false,
    required: [
        ...Object.keys(repositorySelectionProperties),
        'blockedRuleIds',
        'blockedRulePrefixes',
        'callers',
        'eslint',
    ],
    properties: {
        ...repositorySelectionProperties,
        blockedRuleIds: lintBypassProperties.blockedRuleIds,
        blockedRulePrefixes: lintBypassProperties.blockedRulePrefixes,
        callers: lintBypassProperties.callers,
        eslint: { type: 'object' },
    },
});
const failure = (kind, file, message) => ({
    ok: false,
    diagnostics: [repositoryDiagnostic('lint-bypass', kind, file, message)],
});
async function collectDirectives(input, files, selected) {
    const directives = [];
    let inspected = 0;
    for (const file of selected) {
        const absolute = path.join(files.root, file);
        if (await input.eslint.isPathIgnored(absolute))
            continue;
        const read = await files.read(file);
        if (!read.ok)
            return read;
        const config = await calculateRepositoryConfig(input.eslint, absolute);
        if (config === undefined)
            return failure('config', relativeRepositoryFile(files, file), 'No ESLint configuration applies to the selected source.');
        const found = await probeLintDirectives({
            cwd: files.root,
            file: absolute,
            relativeFile: relativeRepositoryFile(files, file),
            text: read.value,
            config,
        });
        directives.push(...found);
        inspected++;
    }
    return inspected === 0
        ? failure('empty-selection', '', 'Select at least one source that ESLint does not ignore.')
        : { ok: true, value: directives };
}
async function callerDirectory(files, caller) {
    const directory = path.resolve(files.root, files.prefix, caller.cwd);
    if (!isWithin(files.root, directory))
        return failure('outside', caller.file, 'Caller cwd escapes repoRoot.');
    try {
        const physical = await realpath(directory);
        if (!isWithin(files.root, physical))
            return failure('outside', caller.file, 'Caller cwd resolves outside repoRoot.');
        const metadata = await stat(physical);
        return metadata.isDirectory()
            ? { ok: true, value: physical }
            : failure('cwd', caller.file, 'Caller cwd must be an existing directory.');
    }
    catch {
        return failure('cwd', caller.file, 'Cannot resolve the caller working directory.');
    }
}
async function localSuppression(files, caller) {
    const directory = await callerDirectory(files, caller);
    if (!directory.ok)
        return directory;
    const local = path.join(directory.value, 'eslint-suppressions.json');
    try {
        const metadata = await lstat(local);
        if (!metadata.isFile())
            return failure('bulk', caller.file, 'A local suppression path must be a regular file.');
        if (!isWithin(files.root, await realpath(local)))
            return failure('outside', caller.file, 'The caller suppression path escapes repoRoot.');
        return { ok: true, value: path.relative(files.root, local).split(path.sep).join('/') };
    }
    catch (error) {
        return error instanceof Error && 'code' in error && error.code === 'ENOENT'
            ? { ok: true, value: undefined }
            : failure('bulk', caller.file, 'Cannot inspect the caller suppression path.');
    }
}
async function collectBulkFiles(files, callers) {
    const bulk = new Set();
    for (const entry of files.entries) {
        if (path.posix.basename(entry.path).toLowerCase() !== 'eslint-suppressions.json')
            continue;
        const read = await files.read(entry.path);
        if (!read.ok)
            return read;
        bulk.add(entry.path);
    }
    for (const caller of callers) {
        const local = await localSuppression(files, caller);
        if (!local.ok)
            return local;
        if (local.value !== undefined)
            bulk.add(local.value);
    }
    return { ok: true, value: [...bulk].toSorted(compareText) };
}
export async function collectLintBypass(input) {
    if (!hasStructure(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasStructure.errors, 'common-ts/lint-bypass'),
        };
    const facts = {
        directives: [],
        bulkFiles: [],
        callers: input.callers,
        blockedRuleIds: input.blockedRuleIds,
        blockedRulePrefixes: input.blockedRulePrefixes,
    };
    const validated = validateLintBypassFacts(facts);
    if (!validated.ok)
        return validated;
    if (typeof input.eslint.isPathIgnored !== 'function' ||
        typeof input.eslint.calculateConfigForFile !== 'function')
        return failure('host', '', 'Provide an ESLint host with ignore and configuration APIs.');
    const opened = await repositoryFiles(input);
    if (!opened.ok)
        return opened;
    const files = opened.value;
    const selected = files.select(input.include, input.exclude);
    if (!selected.ok)
        return selected;
    const indexed = files.inspectIndex(selected.value);
    if (!indexed.ok)
        return indexed;
    try {
        const directives = await collectDirectives(input, files, selected.value);
        if (!directives.ok)
            return directives;
        const bulkFiles = await collectBulkFiles(files, input.callers);
        if (!bulkFiles.ok)
            return bulkFiles;
        return {
            ok: true,
            value: { ...facts, directives: directives.value, bulkFiles: bulkFiles.value },
        };
    }
    catch {
        return failure('probe', '', 'Cannot calculate ESLint configuration or complete the independent directive probe.');
    }
}
