import { parseSourceSyntax } from './sourceSyntax.js';
export function collectSourceComments(input) {
    const parsed = parseSourceSyntax(input);
    if (!parsed.ok)
        return parsed;
    const { compiler, sourceFile } = parsed.value;
    const tokens = [];
    function visit(node) {
        if (compiler.isJSDoc(node))
            return;
        const children = node.getChildren(sourceFile);
        if (children.length === 0 &&
            node.kind >= compiler.SyntaxKind.FirstToken &&
            node.kind <= compiler.SyntaxKind.LastToken)
            tokens.push(node);
        else
            for (const child of children)
                visit(child);
    }
    visit(sourceFile);
    const ranges = new Map();
    function retain(start, end) {
        ranges.set(start, end);
    }
    for (const token of tokens) {
        const start = token.pos === 0 ? (compiler.getShebang(input.source)?.length ?? 0) : token.pos;
        compiler.forEachLeadingCommentRange(input.source, start, retain);
        compiler.forEachTrailingCommentRange(input.source, token.end, retain);
    }
    // Trivia APIs do not know JSX/template lexical context; actual token spans own their text.
    const tokenSpans = tokens.map((token) => ({ start: token.getStart(sourceFile), end: token.end }));
    const comments = [...ranges].filter(([start]) => tokenSpans.every((span) => !(start >= span.start && start < span.end)));
    return {
        ok: true,
        value: comments
            .toSorted(([left], [right]) => left - right)
            .map(([start, end]) => ({
            file: input.file,
            text: input.source.slice(start, end),
            start,
            end,
        })),
    };
}
