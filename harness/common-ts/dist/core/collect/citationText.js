import path from 'node:path';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString } from 'mdast-util-to-string';
import { isSupportedCitationSymbol, localTarget } from '../pure/citations.js';
import { sortDiagnostics } from '../pure/validation.js';
function visibleSources(context, excluded) {
    const sources = [];
    let cursor = 0;
    const orderedSpans = excluded.toSorted((left, right) => left.start - right.start);
    for (const span of orderedSpans) {
        if (span.end <= cursor)
            continue;
        if (span.start > cursor)
            sources.push({
                file: context.file,
                start: cursor,
                end: span.start,
                text: context.source.slice(cursor, span.start),
            });
        cursor = span.end;
    }
    if (cursor < context.source.length)
        sources.push({
            file: context.file,
            start: cursor,
            end: context.source.length,
            text: context.source.slice(cursor),
        });
    return sources;
}
function unsupportedCitation(context, start, message) {
    return {
        ok: false,
        diagnostics: [
            {
                code: 'common-ts/citations/unsupported-citation',
                path: `${context.file}:${String(start)}`,
                message,
            },
        ],
    };
}
function inferredCitationKind(target) {
    const extension = path.posix.extname(target);
    if (extension === '.md')
        return 'heading';
    if (/^\.(?:js|mjs|cjs|ts|mts|cts|jsx|tsx)$/u.test(extension))
        return 'symbol';
    return undefined;
}
function classifyFragment(context, base, fragment, kind) {
    if (kind === 'path' || (kind === undefined && (!fragment || /^L\d+(?:-L\d+)?$/u.test(fragment))))
        return { ok: true, value: base };
    const semanticKind = kind ?? inferredCitationKind(base.target);
    if (semanticKind === 'symbol' && isSupportedCitationSymbol(fragment))
        return { ok: true, value: { ...base, kind: 'symbol', symbol: fragment } };
    if (semanticKind === 'heading' && fragment.trim())
        return { ok: true, value: { ...base, kind: 'heading', title: fragment } };
    return unsupportedCitation(context, base.start, 'Use a nonblank Markdown heading or a lexical name with at most one direct member.');
}
function parseDestination(context, value, span, kind) {
    const hash = value.indexOf('#');
    const writtenPath = hash === -1 ? value : value.slice(0, hash);
    if (writtenPath.includes('?'))
        return unsupportedCitation(context, span.start, 'Citation destinations cannot contain a query.');
    if ((kind === 'path' && hash !== -1) ||
        (hash === -1 && (kind === 'symbol' || kind === 'heading')))
        return unsupportedCitation(context, span.start, 'Use a path for fileRef and a path#name for symbolRef or headingRef.');
    if (!writtenPath.trim() ||
        writtenPath.startsWith('/') ||
        /^[a-z][a-z0-9+.-]*:/iu.test(writtenPath))
        return unsupportedCitation(context, span.start, 'Use a local path relative to the citing file.');
    const normalized = path.posix.normalize(writtenPath);
    const target = normalized.startsWith('../') ? normalized : `./${normalized}`;
    const base = {
        file: context.file,
        ...span,
        target,
        kind: 'path',
        historical: false,
    };
    if (localTarget(base) === undefined)
        return unsupportedCitation(context, span.start, 'Use a local path without escaping the repository.');
    let fragment;
    try {
        fragment = hash === -1 ? '' : decodeURIComponent(value.slice(hash + 1));
    }
    catch {
        return unsupportedCitation(context, span.start, 'Use a valid percent-encoded fragment.');
    }
    return classifyFragment(context, base, fragment, kind);
}
function markdownLabelEnd(source, span, delimiter) {
    let cursor = span.start;
    while (cursor < span.end) {
        if (source[cursor] === '\\')
            cursor += 2;
        else if (source[cursor] === ']' && source[cursor + 1] === delimiter) {
            cursor += 2;
            break;
        }
        else
            cursor++;
    }
    return cursor;
}
function markdownDestinationStart(source, span, quoteDepth) {
    let cursor = span.start;
    let quotesRemaining = 0;
    while (cursor < span.end) {
        const character = source[cursor];
        if (character === '\r' || character === '\n')
            quotesRemaining = quoteDepth;
        else if (character === '>' && quotesRemaining > 0)
            quotesRemaining--;
        else if (!/[\t ]/u.test(character))
            break;
        cursor++;
    }
    return cursor;
}
function angledDestinationEnd(source, span) {
    let cursor = span.start;
    while (cursor < span.end) {
        const character = source[cursor];
        if (character === '\\') {
            cursor += 2;
            continue;
        }
        if (character === '>')
            break;
        cursor++;
    }
    return cursor;
}
function bareDestinationEnd(source, span, isLink) {
    let cursor = span.start;
    let depth = 0;
    while (cursor < span.end) {
        const character = source[cursor];
        if (character === '\\') {
            cursor += 2;
            continue;
        }
        if (/[\t\n\r ]/u.test(character))
            break;
        if (character === '(')
            depth++;
        else if (character === ')') {
            if (depth === 0 && isLink)
                break;
            depth--;
        }
        cursor++;
    }
    return cursor;
}
function markdownDestinationSpan(context, node, quoteDepth) {
    const nodeStart = node.position?.start.offset;
    const nodeEnd = node.position?.end.offset;
    if (nodeStart === undefined || nodeEnd === undefined)
        return undefined;
    // Child positions end before the link's closing label, including escaped or nested labels.
    const labelStart = node.type === 'link'
        ? (node.children.at(-1)?.position?.end.offset ?? nodeStart + 1)
        : nodeStart + 1;
    const delimiter = node.type === 'link' ? '(' : ':';
    const labelEnd = markdownLabelEnd(context.source, { start: labelStart, end: nodeEnd }, delimiter);
    const destinationStart = markdownDestinationStart(context.source, { start: labelEnd, end: nodeEnd }, quoteDepth);
    const isAngled = context.source[destinationStart] === '<';
    const start = isAngled ? destinationStart + 1 : destinationStart;
    const span = { start, end: nodeEnd };
    const end = isAngled
        ? angledDestinationEnd(context.source, span)
        : bareDestinationEnd(context.source, span, node.type === 'link');
    return start < end && end <= nodeEnd ? { start, end } : undefined;
}
export function collectMarkdownCitations(context) {
    const excluded = [];
    const citations = [];
    const diagnostics = [];
    function collectDestination(node, start, quoteDepth) {
        if (/^(?:[a-z][a-z0-9+.-]*:|\/|#)/iu.test(node.url))
            return;
        const span = markdownDestinationSpan(context, node, quoteDepth);
        const result = span
            ? parseDestination(context, node.url, span)
            : unsupportedCitation(context, start, 'A citation needs a nonempty destination.');
        if (result.ok)
            citations.push(result.value);
        else
            diagnostics.push(...result.diagnostics);
    }
    function visit(node, quoteDepth = 0) {
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        if (start === undefined || end === undefined)
            return;
        if (node.type === 'code' || node.type === 'html') {
            excluded.push({ start, end });
            return;
        }
        if (node.type === 'link' || node.type === 'definition')
            collectDestination(node, start, quoteDepth);
        if ('children' in node)
            for (const child of node.children)
                visit(child, node.type === 'blockquote' ? quoteDepth + 1 : quoteDepth);
    }
    visit(fromMarkdown(context.source));
    const value = { sources: visibleSources(context, excluded), citations };
    return diagnostics.length > 0
        ? { ok: false, value, diagnostics: sortDiagnostics(diagnostics) }
        : { ok: true, value };
}
function parseCommentTag(context, comment, tag) {
    const kinds = { fileRef: 'path', symbolRef: 'symbol', headingRef: 'heading' };
    const start = comment.start + tag.index;
    const name = tag[1];
    const value = tag[2];
    return value === undefined
        ? unsupportedCitation(context, start, 'Wrap a citation tag value in double quotes.')
        : parseDestination(context, value, { start, end: start + tag[0].length }, kinds[name]);
}
export function collectCommentCitations(context, comments) {
    const citations = [];
    const diagnostics = [];
    for (const comment of comments) {
        for (const tag of comment.text.matchAll(/@(fileRef|symbolRef|headingRef)\b(?:[\t ]+"([^"\r\n]*)")?/gu)) {
            const result = parseCommentTag(context, comment, tag);
            if (result.ok)
                citations.push(result.value);
            else
                diagnostics.push(...result.diagnostics);
        }
    }
    const value = { sources: [...comments], citations };
    return diagnostics.length > 0
        ? { ok: false, value, diagnostics: sortDiagnostics(diagnostics) }
        : { ok: true, value };
}
/**
 * Derives the anchor GitHub renders for a heading: lowercase, punctuation removed, spaces
 * turned into hyphens, and a numeric suffix for repeated headings. Ordinary Markdown links
 * use this anchor, so a link fragment may name either the heading title or this anchor.
 */
function headingSlug(title, counts) {
    const base = title
        .toLowerCase()
        .replaceAll(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
        .replaceAll(' ', '-');
    if (base === '')
        return undefined;
    let slug = base;
    while (counts.has(slug)) {
        const seen = (counts.get(base) ?? 0) + 1;
        counts.set(base, seen);
        slug = `${base}-${String(seen)}`;
    }
    counts.set(slug, 0);
    return slug;
}
export function collectCitationHeadings(file, source) {
    const titles = [];
    const slugCounts = new Map();
    function visit(node) {
        if (node.type === 'heading') {
            const title = toString(node).replaceAll(/\s+/gu, ' ').trim();
            titles.push(title);
            const slug = headingSlug(title, slugCounts);
            if (slug)
                titles.push(slug);
        }
        else if (node.type === 'blockquote') {
            const first = node.children.at(0);
            if (first?.type === 'paragraph') {
                const callout = /^\[![^\]]+\][+-]?[\t ]+([^\r\n]+)/u.exec(toString(first));
                const title = callout?.[1].trim();
                if (title)
                    titles.push(title);
            }
        }
        if ('children' in node)
            for (const child of node.children)
                visit(child);
    }
    visit(fromMarkdown(source));
    return { file, titles: [...new Set(titles)] };
}
