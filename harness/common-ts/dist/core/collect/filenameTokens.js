import path from 'node:path';
import sharedTokens from '#common-ts/schemas/filename-tokens' with { type: 'json' };
import { checkFilenameTokens, validateFilenameTokens, } from '../pure/filenameTokens.js';
import { jsonMemberNames } from '../pure/jsonMemberNames.js';
import { createValidator, jsonPointerPath, schemaDiagnostics, sortDiagnostics, } from '../pure/validation.js';
import { loadJsonDocument } from './jsonDocument.js';
import { featureDefinitions, filenameTokenOptionsSchema } from '../pure/featureSchemas.js';
import { isExactRepositoryPath } from '../pure/repositoryValidation.js';
import { isWithin } from './isWithin.js';
import { repositoryFiles, repositorySelectionProperties, relativeRepositoryFile, } from './repositoryFiles.js';
const hasCollectionInput = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['repoRoot', 'basePath', 'include', 'exclude', 'options'],
    properties: {
        ...repositorySelectionProperties,
        options: filenameTokenOptionsSchema,
        filenameTokens: { type: 'string', minLength: 1 },
    },
    definitions: featureDefinitions,
});
export function loadFilenameTokens(options = {}) {
    const shared = {
        file: new URL('../../schemas/filename-tokens.json', import.meta.url).href,
        document: sharedTokens,
    };
    const loaded = loadJsonDocument(options, 'common-ts/filename-tokens/file', 'filename token', 'common-ts/filename-tokens/options');
    if (!loaded.ok)
        return loaded;
    if (loaded.value === undefined)
        return validateFilenameTokens({ shared });
    const { file, document, text } = loaded.value;
    const result = validateFilenameTokens({ shared, project: { file, document } });
    const diagnostics = result.ok ? [] : [...result.diagnostics];
    // Shape failures take precedence over semantic checks, including source-level duplicates.
    if (diagnostics.some(({ code }) => code.startsWith('common-ts/filename-tokens/configuration/')))
        return result;
    const seen = new Set();
    for (const key of jsonMemberNames(text)) {
        if (seen.has(key))
            diagnostics.push({
                code: 'common-ts/filename-tokens/duplicate',
                path: jsonPointerPath(`${file}#`, key),
                message: `Token ${key} in ${file} duplicates token ${key} in the same table ${file}.`,
            });
        seen.add(key);
    }
    return diagnostics.length > 0 ? { ok: false, diagnostics: sortDiagnostics(diagnostics) } : result;
}
function tableFileFailure(file) {
    return {
        ok: false,
        diagnostics: [
            {
                code: 'common-ts/filename-tokens/file',
                path: file,
                message: 'Use an exact regular token table path inside basePath without symbolic links.',
            },
        ],
    };
}
async function loadCollectionTokens(files, tableFile) {
    if (tableFile === undefined)
        return loadFilenameTokens();
    if (!isExactRepositoryPath(tableFile))
        return tableFileFailure(tableFile);
    const file = path.posix.join(files.prefix, tableFile);
    const verified = await files.verify(file);
    if (!verified.ok)
        return tableFileFailure(tableFile);
    const base = path.join(files.root, files.prefix);
    return isWithin(base, verified.value) && verified.value === path.join(files.root, file)
        ? loadFilenameTokens({ additionalFile: verified.value })
        : tableFileFailure(tableFile);
}
async function collectTokenFacts(input) {
    const opened = await repositoryFiles(input);
    if (!opened.ok)
        return opened;
    const files = opened.value;
    const tokens = await loadCollectionTokens(files, input.filenameTokens);
    if (!tokens.ok)
        return tokens;
    const facts = {
        paths: [],
        tokens: tokens.value,
        testFilenameOptions: input.options,
    };
    const options = checkFilenameTokens(facts);
    if (!options.ok)
        return {
            ...options,
            diagnostics: options.diagnostics.map((diagnostic) => /^\/(?:folderCases|nameCases|extensions)/u.test(diagnostic.path)
                ? { ...diagnostic, code: 'common-ts/filename-tokens/options' }
                : diagnostic),
        };
    const selected = files.select(input.include, input.exclude);
    if (!selected.ok)
        return selected;
    for (const file of selected.value) {
        const verified = await files.verify(file);
        if (!verified.ok)
            return {
                ok: false,
                diagnostics: verified.diagnostics.map((diagnostic) => ({
                    ...diagnostic,
                    path: relativeRepositoryFile(files, diagnostic.path),
                })),
            };
    }
    return {
        ok: true,
        value: {
            ...facts,
            paths: selected.value.map((file) => relativeRepositoryFile(files, file)),
        },
    };
}
/**
@sourceScan
*/
export async function collectFilenameTokens(input) {
    if (!hasCollectionInput(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasCollectionInput.errors, 'common-ts/filename-tokens/options').map((diagnostic) => ({ ...diagnostic, code: 'common-ts/filename-tokens/options' })),
        };
    const result = await collectTokenFacts(input);
    if (result.ok)
        return result;
    const { basePath } = input;
    return {
        ...result,
        diagnostics: result.diagnostics.map((diagnostic) => ({
            ...diagnostic,
            path: diagnostic.path === basePath || diagnostic.path.startsWith(`${basePath}${path.sep}`)
                ? path.relative(basePath, diagnostic.path).split(path.sep).join('/')
                : diagnostic.path,
        })),
    };
}
