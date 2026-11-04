import { featureDefinitions } from './featureSchemas.js';
import { compareText, createValidator, schemaDiagnostics, sortDiagnostics } from './validation.js';
const hasPatternStructure = createValidator({
    $ref: '#/definitions/referencePatterns',
    definitions: featureDefinitions,
});
export function validateReferencePatterns(input) {
    if (!hasPatternStructure(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasPatternStructure.errors, 'common-ts/comments/configuration'),
        };
    const diagnostics = [];
    const ids = new Set();
    for (const [index, pattern] of input.entries()) {
        const location = `/${String(index)}`;
        if (!pattern.id.trim() || ids.has(pattern.id))
            diagnostics.push({
                code: 'common-ts/comments/configuration',
                path: `${location}/id`,
                message: `Pattern ID ${JSON.stringify(pattern.id)} must be nonblank and unique.`,
            });
        ids.add(pattern.id);
        if (!pattern.message.trim())
            diagnostics.push({
                code: 'common-ts/comments/configuration',
                path: `${location}/message`,
                message: 'A pattern message must not be blank.',
            });
        try {
            if (new RegExp(pattern.regex, 'u').test(''))
                diagnostics.push({
                    code: 'common-ts/comments/configuration',
                    path: `${location}/regex`,
                    message: `Pattern ${pattern.id} must not match empty text.`,
                });
        }
        catch {
            diagnostics.push({
                code: 'common-ts/comments/configuration',
                path: `${location}/regex`,
                message: `Pattern ${pattern.id} must be a valid Unicode regular expression.`,
            });
        }
    }
    return diagnostics.length > 0
        ? { ok: false, diagnostics: sortDiagnostics(diagnostics) }
        : {
            ok: true,
            value: input
                .map((pattern) => ({ ...pattern }))
                .toSorted((left, right) => compareText(left.id, right.id)),
        };
}
export function selectReferencePatterns(patterns, ids) {
    const selected = new Set(ids);
    return patterns
        .filter((pattern) => selected.has(pattern.id))
        .map((pattern) => ({ ...pattern }))
        .toSorted((left, right) => compareText(left.id, right.id));
}
