import { RegExpParser, visitRegExpAST } from '@eslint-community/regexpp';
import { validateReferencePatterns } from './commentValidation.js';
import { compareText, sortDiagnostics } from './validation.js';
export function matchReferencePatterns(input) {
    const checked = validateReferencePatterns(input.patterns);
    if (!checked.ok)
        return checked;
    const matches = [];
    for (const pattern of checked.value) {
        const patternMatches = input.text.matchAll(new RegExp(pattern.regex, 'gu'));
        for (const match of patternMatches) {
            if (match[0].length === 0)
                return {
                    ok: false,
                    diagnostics: [
                        {
                            code: 'common-ts/comments/configuration',
                            path: pattern.id,
                            message: 'A reference pattern produced an empty match.',
                        },
                    ],
                };
            matches.push({
                patternId: pattern.id,
                start: match.index,
                end: match.index + match[0].length,
                message: pattern.message,
            });
        }
    }
    return {
        ok: true,
        value: matches.toSorted((left, right) => left.start - right.start ||
            left.end - right.end ||
            compareText(left.patternId, right.patternId)),
    };
}
export function checkCommentPatterns(input) {
    const checked = validateReferencePatterns(input.patterns);
    if (!checked.ok)
        return checked;
    const diagnostics = [];
    for (const comment of input.comments) {
        const result = matchReferencePatterns({ text: comment.text, patterns: checked.value });
        if (!result.ok)
            return result;
        for (const match of result.value)
            diagnostics.push({
                code: 'common-ts/comments/forbidden',
                path: `${comment.file}:${String(comment.start + match.start)}`,
                message: match.message,
            });
    }
    return diagnostics.length > 0
        ? { ok: false, diagnostics: sortDiagnostics(diagnostics) }
        : { ok: true, value: { checked: input.comments.length } };
}
function hasUnsafeComposition(source) {
    const ast = new RegExpParser().parsePattern(source, 0, source.length, { unicode: true });
    let isUnsafe = false;
    visitRegExpAST(ast, {
        onBackreferenceEnter() {
            isUnsafe = true;
        },
        onCapturingGroupEnter(group) {
            if (group.name !== null)
                isUnsafe = true;
        },
    });
    return isUnsafe;
}
export function projectTitlePatterns(patterns) {
    const checked = validateReferencePatterns(patterns);
    if (!checked.ok)
        return checked;
    if (checked.value.length > 1 &&
        checked.value.some((pattern) => hasUnsafeComposition(pattern.regex)))
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/comments/title-projection',
                    path: '/comments/titles',
                    message: 'Title pattern composition cannot preserve backreferences or named captures.',
                },
            ],
        };
    const source = checked.value.length === 1
        ? checked.value[0].regex
        : checked.value.map((pattern) => `(?:${pattern.regex})`).join('|');
    try {
        new RegExp(source, 'u');
    }
    catch {
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/comments/title-projection',
                    path: '/comments/titles',
                    message: 'The composed title pattern is not a valid Unicode regular expression.',
                },
            ],
        };
    }
    return {
        ok: true,
        value: { mustNotMatch: [source, checked.value.map((pattern) => pattern.message).join(' ')] },
    };
}
