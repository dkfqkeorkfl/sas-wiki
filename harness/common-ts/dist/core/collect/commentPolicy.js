import { readFileSync } from 'node:fs';
import sharedPatterns from '#common-ts/schemas/comment-restrictions.default' with { type: 'json' };
import documentSchema from '#common-ts/schemas/comment-restrictions.schema' with { type: 'json' };
import { validateReferencePatterns } from '../pure/commentValidation.js';
import { createValidator, schemaDiagnostics } from '../pure/validation.js';
const hasDocument = createValidator(documentSchema);
function atFile(result, file, prefix = '') {
    return result.ok
        ? result
        : {
            ok: false,
            diagnostics: result.diagnostics.map((item) => ({
                ...item,
                path: `${file}#${prefix}${item.path}`,
            })),
        };
}
function failure(file, message) {
    return {
        ok: false,
        diagnostics: [{ code: 'common-ts/comments/configuration', path: file, message }],
    };
}
function documentPatterns(input, file) {
    if (!hasDocument(input))
        return atFile({
            ok: false,
            diagnostics: schemaDiagnostics(hasDocument.errors, 'common-ts/comments/configuration'),
        }, file);
    if (input.patterns.length === 0)
        return { ok: true, value: [] };
    const checked = atFile(validateReferencePatterns(input.patterns), file, '/patterns');
    return checked.ok
        ? { ok: true, value: input.patterns.map((pattern) => ({ ...pattern })) }
        : checked;
}
export function loadCommentPatterns(options = {}) {
    const baseFile = new URL('../../schemas/comment-restrictions.default.json', import.meta.url).href;
    const defaults = documentPatterns(sharedPatterns, baseFile);
    if (!defaults.ok)
        return defaults;
    if (options.additionalFile !== undefined && options.optionalAdditionalFile !== undefined)
        return failure('/additionalFile', 'Choose either a required or an optional additional file.');
    const file = options.additionalFile ?? options.optionalAdditionalFile;
    if (file === undefined)
        return defaults;
    const location = String(file);
    let document;
    try {
        document = JSON.parse(readFileSync(file, 'utf8'));
    }
    catch (error) {
        if (options.optionalAdditionalFile !== undefined &&
            error instanceof Error &&
            'code' in error &&
            error.code === 'ENOENT')
            return defaults;
        return failure(location, error instanceof SyntaxError
            ? 'Use valid JSON in the comment pattern file.'
            : 'Cannot read the comment pattern file. Check that the path exists and is readable.');
    }
    const addition = documentPatterns(document, location);
    if (!addition.ok)
        return addition;
    const combined = validateReferencePatterns([...defaults.value, ...addition.value]);
    if (combined.ok)
        return combined;
    return {
        ok: false,
        diagnostics: combined.diagnostics.map((item) => {
            const localPath = item.path.replace(/^\/(\d+)/u, (_match, index) => `/${String(Number(index) - defaults.value.length)}`);
            return { ...item, path: `${location}#/patterns${localPath}` };
        }),
    };
}
