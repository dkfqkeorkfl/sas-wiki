import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isExactRepositoryPath, repositoryDiagnostic } from '../pure/repositoryValidation.js';
import { createValidator, schemaDiagnostics } from '../pure/validation.js';
import { repositoryFiles } from './repositoryFiles.js';
const hasStructure = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['repoRoot', 'file'],
    properties: {
        repoRoot: { type: 'string', minLength: 1 },
        file: { type: 'string', minLength: 1 },
    },
});
/**
 * Reads the current UTF-8 worktree text of one tracked repository file.
 * @sourceScan
 */
export async function readTrackedFile(input) {
    if (!hasStructure(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasStructure.errors, 'common-ts/tracked-file/input'),
        };
    if (!isExactRepositoryPath(input.file))
        return {
            ok: false,
            diagnostics: [
                repositoryDiagnostic('tracked-file', 'input', input.file, 'Use an exact file path relative to repoRoot.'),
            ],
        };
    const opened = await repositoryFiles({
        repoRoot: input.repoRoot,
        basePath: input.repoRoot,
        include: [input.file],
        exclude: [],
    });
    if (!opened.ok)
        return opened;
    if (opened.value.entries.every((entry) => entry.path !== input.file))
        return {
            ok: false,
            diagnostics: [
                repositoryDiagnostic('tracked-file', 'untracked', input.file, 'The requested file must be tracked by Git.'),
            ],
        };
    const verified = await opened.value.verify(input.file);
    if (!verified.ok)
        return verified;
    if (verified.value !== path.join(opened.value.root, input.file))
        return {
            ok: false,
            diagnostics: [
                repositoryDiagnostic('tracked-file', 'symlink', input.file, 'Tracked file paths must not resolve through symbolic links.'),
            ],
        };
    // Read the path that passed the symlink check; resolving it again could follow a swapped link.
    try {
        return { ok: true, value: await readFile(verified.value, 'utf8') };
    }
    catch {
        return {
            ok: false,
            diagnostics: [
                repositoryDiagnostic('tracked-file', 'read', input.file, 'Cannot read the tracked file.'),
            ],
        };
    }
}
