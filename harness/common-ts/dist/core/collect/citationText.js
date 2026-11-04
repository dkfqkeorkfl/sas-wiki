import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString } from 'mdast-util-to-string';
import { isSupportedCitationSymbol, resolveTarget } from '../pure/citations.js';
const schemeToken = /[a-z][a-z0-9+.-]*:\/\/[^\s`"'<>]+/giu;
const mailToken = /mailto:[^\s`"'<>]+/giu;
const networkToken = /(?:localhost|\[[\da-f:]+\]|[\w-]+(?:\.[\w-]+)+):\d[^\s`"'<>]*/giu;
const nonlocalToken = /(?<![^\s`"'])(?:@[^\s/]+\/|[#~/])[^\s`"'<>]+/gu;
const externalGrammars = [schemeToken, mailToken, networkToken, nonlocalToken];
function hasKnownExtension(value) {
    return (/\.[cm]?[jt]sx?$/u.test(value) ||
        /\.(?:jsonc?|mdx?|ya?ml|toml)$/u.test(value) ||
        /\.(?:css|scss|less|html|sh|txt|svg|png|ico|icns)$/u.test(value));
}
function isExtensionLabel(value) {
    if (!value.startsWith('.'))
        return false;
    const extension = value.startsWith('.d.') ? value.slice(2) : value;
    return !extension.includes('.', 1) && hasKnownExtension(extension);
}
function externalSpans(source) {
    const spans = [];
    // Each grammar scans linearly; visibleSources merges their possibly overlapping spans.
    for (const grammar of externalGrammars) {
        for (const match of source.matchAll(grammar)) {
            const beforeColon = match[0].split(':', 1)[0];
            if (grammar === networkToken && hasKnownExtension(beforeColon))
                continue;
            spans.push({ start: match.index, end: match.index + match[0].length });
        }
    }
    return spans;
}
function externalMasks(source, localCitations) {
    const localRanges = localCitations.toSorted((left, right) => left.start - right.start);
    const externalRanges = externalSpans(source).toSorted((left, right) => left.start - right.start);
    const masks = [];
    let index = 0;
    for (const external of externalRanges) {
        let local = localRanges.at(index);
        while (local && local.end <= external.start) {
            index++;
            local = localRanges.at(index);
        }
        // A recognized local citation owns its entire raw token, including spaces or punctuation.
        if (!local || local.start >= external.end)
            masks.push(external);
    }
    return masks;
}
function visibleSources(context, excluded, localCitations, start = 0, end = context.source.length) {
    const sources = [];
    let cursor = start;
    const spans = [...excluded, ...externalMasks(context.source, localCitations)].toSorted((left, right) => left.start - right.start);
    for (const span of spans) {
        if (span.end <= cursor || span.start >= end)
            continue;
        if (span.start > cursor)
            sources.push({
                file: context.file,
                start: cursor,
                end: span.start,
                text: context.source.slice(cursor, span.start),
            });
        cursor = Math.max(cursor, span.end);
    }
    if (cursor < end)
        sources.push({
            file: context.file,
            start: cursor,
            end,
            text: context.source.slice(cursor, end),
        });
    return sources;
}
function isExternal(value) {
    return (/^[~/#@]/u.test(value) ||
        /^[a-z][a-z0-9+.-]*:\/\//iu.test(value) ||
        value.startsWith('mailto:') ||
        externalSpans(value).some((span) => span.start === 0 && span.end === value.length));
}
function isReferenceCandidate(context, target, resolved) {
    const isLiteral = context.literalPaths.includes(target);
    if (!isLiteral && (isExtensionLabel(target) || /[<>{}*$?]/u.test(target)))
        return false;
    const isExplicit = target.startsWith('./') || target.startsWith('../');
    const isIndexedTarget = resolved !== undefined && resolved.some((file) => context.literalPaths.includes(file));
    return (isLiteral ||
        isExplicit ||
        isIndexedTarget ||
        context.candidates.includes(target) ||
        hasKnownExtension(target));
}
function candidate(context, text, start, end) {
    if (isExternal(text))
        return { ok: true, value: undefined };
    const colon = text.indexOf(':');
    const target = colon === -1 ? text : text.slice(0, colon);
    const tail = colon === -1 ? undefined : text.slice(colon + 1);
    const base = {
        file: context.file,
        start,
        end,
        target,
        kind: 'path',
        historical: context.documentation.historicalMarkers.some((marker) => context.source
            .slice(Math.max(0, start - context.documentation.historicalPrefixLength), start)
            .includes(marker)),
    };
    const resolved = resolveTarget(base, context.candidates);
    if (!isReferenceCandidate(context, target, resolved))
        return { ok: true, value: undefined };
    if (resolved === undefined)
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/citations/unsupported-citation',
                    path: `${context.file}:${String(start)}`,
                    message: 'Use a local path without escaping the repository.',
                },
            ],
        };
    if (tail !== undefined && !/^\d+(?:[-,]\d+)*$/u.test(tail)) {
        const symbol = tail.replace(/\(\)$/u, '');
        return isSupportedCitationSymbol(symbol)
            ? { ok: true, value: { ...base, kind: 'symbol', symbol } }
            : {
                ok: false,
                diagnostics: [
                    {
                        code: 'common-ts/citations/unsupported-citation',
                        path: `${context.file}:${String(start)}`,
                        message: 'Use a lexical name or one direct named member.',
                    },
                ],
            };
    }
    const heading = /^의?[\t ]*「([^」\r\n]*)」/u.exec(context.source.slice(end));
    if (heading && !heading[1].trim())
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/citations/unsupported-citation',
                    path: `${context.file}:${String(start)}`,
                    message: 'A heading citation needs a nonblank title.',
                },
            ],
        };
    if (heading)
        return {
            ok: true,
            value: { ...base, kind: 'heading', title: heading[1], end: end + heading[0].length },
        };
    return { ok: true, value: base };
}
function collectTokens(context, text, offset) {
    const citations = [];
    const tokens = text.matchAll(/`([^`\r\n]+)`|"([^"\r\n]+)"|'([^'\r\n]+)'|[^\s`"'「」]+/gu);
    for (const token of tokens) {
        const quoted = token.at(1) ?? token.at(2) ?? token.at(3);
        const value = quoted ?? token[0].replace(/[;,.]$/u, '');
        const start = offset + token.index;
        const end = start + token[0].length;
        if (quoted !== undefined && context.source[end] === ':')
            return {
                ok: false,
                diagnostics: [
                    {
                        code: 'common-ts/citations/unsupported-citation',
                        path: `${context.file}:${String(start)}`,
                        message: 'Quote the whole citation including its symbol.',
                    },
                ],
            };
        const result = candidate(context, value, start, end);
        if (!result.ok)
            return result;
        if (result.value)
            citations.push(result.value);
    }
    return { ok: true, value: citations };
}
export function collectMarkdownCitations(context) {
    const tree = fromMarkdown(context.source);
    const excluded = [];
    const citations = [];
    const diagnostics = [];
    function visit(node) {
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        if (start === undefined || end === undefined)
            return;
        if (node.type === 'code' || node.type === 'html') {
            excluded.push({ start, end });
            return;
        }
        if (node.type === 'inlineCode') {
            const result = candidate(context, node.value, start, end);
            if (!result.ok)
                diagnostics.push(...result.diagnostics);
            else if (result.value)
                citations.push(result.value);
        }
        else if ('children' in node)
            for (const child of node.children)
                visit(child);
    }
    visit(tree);
    return diagnostics.length > 0
        ? { ok: false, diagnostics }
        : { ok: true, value: { sources: visibleSources(context, excluded, citations), citations } };
}
export function collectCommentCitations(context, comments) {
    const sources = [];
    const citations = [];
    for (const comment of comments) {
        const result = collectTokens(context, comment.text, comment.start);
        if (!result.ok)
            return result;
        sources.push(...visibleSources(context, [], result.value, comment.start, comment.end));
        citations.push(...result.value);
    }
    return { ok: true, value: { sources, citations } };
}
export function collectCitationHeadings(file, source) {
    const titles = [];
    function visit(node) {
        if (node.type === 'heading')
            titles.push(toString(node).replaceAll(/\s+/gu, ' ').trim());
        else if (node.type === 'blockquote') {
            const first = node.children.at(0);
            if (first?.type === 'paragraph') {
                const callout = /^\[![^\]]+\][\t ]+([^\r\n]+)/u.exec(toString(first));
                if (callout)
                    titles.push(callout[1].trim());
            }
        }
        if ('children' in node)
            for (const child of node.children)
                visit(child);
    }
    visit(fromMarkdown(source));
    return { file, titles: [...new Set(titles)] };
}
