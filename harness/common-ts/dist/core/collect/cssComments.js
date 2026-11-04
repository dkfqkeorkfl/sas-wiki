import { isTokenComment, tokenize } from '@csstools/css-tokenizer';
export function collectCssComments(input) {
    const diagnostics = [];
    const tokens = tokenize({ css: input.source }, {
        onParseError: (error) => {
            diagnostics.push({
                code: 'common-ts/comments/syntax',
                path: input.file,
                message: error.message,
            });
        },
    });
    if (diagnostics.length > 0)
        return { ok: false, diagnostics };
    return {
        ok: true,
        value: tokens
            .filter((token) => isTokenComment(token))
            .map((token) => ({
            file: input.file,
            text: input.source.slice(token[2], token[3] + 1),
            start: token[2],
            end: token[3] + 1,
        })),
    };
}
