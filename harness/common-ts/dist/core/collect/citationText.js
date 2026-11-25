import path from 'node:path';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString } from 'mdast-util-to-string';
import { isSupportedCitationSymbol, localTarget } from '../pure/citations.js';
import { indexLineStarts, lineAtOffset } from '../pure/textLines.js';
import { sortDiagnostics } from '../pure/validation.js';
// Keep valid citations available so their targets can be checked after a parse error.
function parsedCitationText(value, diagnostics) {
    return diagnostics.length > 0
        ? { ok: false, value, diagnostics: sortDiagnostics(diagnostics) }
        : { ok: true, value };
}
function visibleRanges(source, excluded) {
    const ranges = [];
    let cursor = 0;
    for (const span of excluded) {
        if (span.end <= cursor)
            continue;
        if (span.start > cursor)
            ranges.push({ start: cursor, end: span.start });
        cursor = span.end;
    }
    if (cursor < source.length)
        ranges.push({ start: cursor, end: source.length });
    return ranges;
}
export function markdownBodyRanges(source) {
    return visibleRanges(source, parseMarkdownRanges(source).referenceExcluded);
}
function unsupportedCitation(context, start, message) {
    return {
        ok: false,
        diagnostics: [
            {
                code: 'common-ts/citations/unsupported-citation',
                path: context.file,
                line: lineAtOffset(context.lineStarts, start),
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
function markdownDestinationSpan(context, { node, span: { end: nodeEnd }, labelScanStart, quoteDepth }) {
    const delimiter = node.type === 'link' ? '(' : ':';
    const labelEnd = markdownLabelEnd(context.source, { start: labelScanStart, end: nodeEnd }, delimiter);
    const destinationStart = markdownDestinationStart(context.source, { start: labelEnd, end: nodeEnd }, quoteDepth);
    const isAngled = context.source[destinationStart] === '<';
    const start = isAngled ? destinationStart + 1 : destinationStart;
    const span = { start, end: nodeEnd };
    const end = isAngled
        ? angledDestinationEnd(context.source, span)
        : bareDestinationEnd(context.source, span, node.type === 'link');
    return start < end && end <= nodeEnd ? { start, end } : undefined;
}
function parseWikiCitation(context, written, span) {
    const destination = written.trim();
    const hash = destination.indexOf('#');
    const file = hash === -1 ? destination : destination.slice(0, hash);
    const title = hash === -1 ? undefined : destination.slice(hash + 1);
    if (!destination ||
        title?.includes('#') ||
        title?.startsWith('^') ||
        (title !== undefined && !title.trim()) ||
        file.startsWith('/') ||
        /[\0\\:?]/u.test(file))
        return unsupportedCitation(context, span.start, 'Use a wiki file link or one Markdown heading; block references and heading chains are unsupported.');
    const writtenFile = file || `./${path.posix.basename(context.file)}`;
    const target = path.posix.extname(writtenFile) ? writtenFile : `${writtenFile}.md`;
    const base = {
        file: context.file,
        ...span,
        target,
        historical: false,
        wiki: true,
        kind: 'path',
    };
    if (title === undefined)
        return { ok: true, value: base };
    return target.endsWith('.md')
        ? { ok: true, value: { ...base, kind: 'heading', title } }
        : unsupportedCitation(context, span.start, 'Wiki heading fragments require standard Markdown.');
}
function isEscapedWikiOpener(source, start) {
    let escapes = 0;
    for (let offset = start - 1; source[offset] === '\\'; offset--)
        escapes++;
    return escapes % 2 !== 0;
}
function mergeSpans(spans) {
    const merged = [];
    const ordered = spans.toSorted((left, right) => left.start - right.start);
    for (const span of ordered) {
        const previous = merged.at(-1);
        if (previous && span.start <= previous.end)
            previous.end = Math.max(previous.end, span.end);
        else
            merged.push({ ...span });
    }
    return merged;
}
function hasSpanOverlap(spans, start, end) {
    let low = 0;
    let high = spans.length;
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (spans[middle].end <= start)
            low = middle + 1;
        else
            high = middle;
    }
    return low < spans.length && spans[low].start < end;
}
function excludeInlineHtmlElements(tags, excluded) {
    if (tags.length === 0)
        return;
    const open = [];
    const latestByName = new Map();
    function closeElement(name, end) {
        const index = latestByName.get(name);
        if (index === undefined)
            return;
        excluded.push({ start: open[index].start, end });
        for (let openIndex = open.length - 1; openIndex >= index; openIndex--) {
            const item = open[openIndex];
            if (item.previous === undefined)
                latestByName.delete(item.name);
            else
                latestByName.set(item.name, item.previous);
        }
        open.length = index;
    }
    for (const { start, end, value } of tags) {
        const tag = /^<(\/?)([a-z][\w-]*)(?=[\s/>])/iu.exec(value);
        if (!tag)
            continue;
        const name = tag[2].toLowerCase();
        if (tag[1] === '/') {
            closeElement(name, end);
        }
        else if (!value.endsWith('/>')) {
            const previous = latestByName.get(name);
            latestByName.set(name, open.length);
            open.push({ name, start, previous });
        }
    }
}
function* wikiCitationSpans(source, excluded) {
    const boundaryPattern = /[\r\n]|\]\]/gu;
    let cursor = 0;
    let lineBreak = -1;
    for (let opener = source.indexOf('[[', cursor); opener !== -1; opener = source.indexOf('[[', cursor)) {
        cursor = opener + 1;
        const start = opener + 2;
        if (start <= lineBreak ||
            isEscapedWikiOpener(source, opener) ||
            hasSpanOverlap(excluded, opener, start))
            continue;
        boundaryPattern.lastIndex = start;
        const boundary = boundaryPattern.exec(source);
        if (!boundary)
            return;
        const end = boundary.index;
        if (boundary[0] !== ']]') {
            // No closer remains before this line break for any later opener on the line.
            lineBreak = end;
            continue;
        }
        cursor = end + 2;
        const pipe = source.slice(start, end).indexOf('|');
        const targetEnd = pipe === -1 ? end : start + pipe;
        const overlapEnd = pipe === -1 ? cursor : targetEnd;
        if (source[opener - 1] !== '!' && !hasSpanOverlap(excluded, opener, overlapEnd))
            yield { start, end: targetEnd };
    }
}
function collectWikiCitations(context, excluded, resolve) {
    const citations = [];
    const diagnostics = [];
    const spans = wikiCitationSpans(context.source, excluded);
    for (const span of spans) {
        const parsed = parseWikiCitation(context, context.source.slice(span.start, span.end), span);
        const resolved = parsed.ok ? resolve(parsed.value) : parsed;
        if (resolved.ok)
            citations.push(resolved.value);
        else
            diagnostics.push(...resolved.diagnostics);
    }
    return { citations, diagnostics };
}
const wikiExcludedNodeTypes = new Set([
    'inlineCode',
    'link',
    'linkReference',
    'image',
    'imageReference',
    'definition',
]);
function parseMarkdownRanges(source) {
    // The parser strips an initial BOM before computing source positions.
    const bomLength = source.startsWith('\u{FEFF}') ? 1 : 0;
    const tree = fromMarkdown(source);
    const destinations = [];
    const referenceExcluded = [];
    const wikiOnlyExcluded = [];
    function recordRanges(node, span, quoteDepth, htmlTags) {
        if (node.type === 'html')
            htmlTags?.push({ ...span, value: node.value });
        if (node.type === 'code' || node.type === 'html')
            referenceExcluded.push(span);
        else if (wikiExcludedNodeTypes.has(node.type))
            wikiOnlyExcluded.push(span);
        if (node.type !== 'link' && node.type !== 'definition')
            return;
        // The last child's position ends before the closing label, even for escaped or nested labels.
        const labelEnd = node.type === 'link' ? node.children.at(-1)?.position?.end.offset : undefined;
        const labelScanStart = labelEnd === undefined ? span.start + 1 : labelEnd + bomLength;
        destinations.push({ node, span, labelScanStart, quoteDepth });
    }
    function visit(node, quoteDepth = 0, htmlTags) {
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        if (start === undefined || end === undefined)
            return;
        recordRanges(node, { start: start + bomLength, end: end + bomLength }, quoteDepth, htmlTags);
        if (!('children' in node))
            return;
        // Pair inline HTML tags only within the paragraph or heading that contains them.
        const localTags = node.type === 'paragraph' || node.type === 'heading' ? [] : undefined;
        const childQuoteDepth = node.type === 'blockquote' ? quoteDepth + 1 : quoteDepth;
        for (const child of node.children)
            visit(child, childQuoteDepth, localTags ?? htmlTags);
        if (localTags)
            excludeInlineHtmlElements(localTags, wikiOnlyExcluded);
    }
    visit(tree);
    return {
        destinations,
        referenceExcluded: mergeSpans(referenceExcluded),
        wikiExcluded: mergeSpans([...referenceExcluded, ...wikiOnlyExcluded]),
    };
}
function collectMarkdownDestinations(context, destinations) {
    const citations = [];
    const diagnostics = [];
    for (const destination of destinations) {
        const { url } = destination.node;
        if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/iu.test(url))
            continue;
        const span = markdownDestinationSpan(context, destination);
        const result = span
            ? parseDestination(context, url, span)
            : unsupportedCitation(context, destination.span.start, 'A citation needs a nonempty destination.');
        if (result.ok)
            citations.push(result.value);
        else
            diagnostics.push(...result.diagnostics);
    }
    return { citations, diagnostics };
}
export function collectMarkdownCitations(input, resolveWiki = (citation) => ({
    ok: true,
    value: citation,
}), shouldCollectSources = true) {
    const context = {
        ...input,
        lineStarts: input.lineStarts ?? indexLineStarts(input.source, 'markdown'),
    };
    const ranges = parseMarkdownRanges(context.source);
    const markdown = collectMarkdownDestinations(context, ranges.destinations);
    const wiki = collectWikiCitations(context, ranges.wikiExcluded, resolveWiki);
    const diagnostics = [...markdown.diagnostics, ...wiki.diagnostics];
    const value = {
        sources: shouldCollectSources
            ? visibleRanges(context.source, ranges.referenceExcluded).map(({ start, end }) => ({
                file: context.file,
                start,
                end,
                text: context.source.slice(start, end),
            }))
            : [],
        citations: [...markdown.citations, ...wiki.citations].toSorted((left, right) => left.start - right.start),
    };
    return parsedCitationText(value, diagnostics);
}
const commentTagKinds = { fileRef: 'path', symbolRef: 'symbol', headingRef: 'heading' };
function* commentTags(text, isValid) {
    const tags = /@(fileRef|symbolRef|headingRef)\b(?:[\t ]+"([^"\r\n]*)")?/gu;
    const trailingTag = /@(fileRef|symbolRef|headingRef)[\t ]+$/u;
    const restOfValue = /([^"\r\n]*)"/uy;
    for (let tag = tags.exec(text); tag; tag = tags.exec(text)) {
        let value = tag[2];
        const followingTag = trailingTag.exec(value ?? '');
        if (followingTag) {
            restOfValue.lastIndex = tags.lastIndex;
            const rest = restOfValue.exec(text);
            const start = tags.lastIndex - followingTag[0].length - 1;
            // Resume at the next tag only if the quote opens a valid value for it.
            if (rest &&
                trailingTag.exec(rest[1].trimStart())?.index !== 0 &&
                isValid({
                    start,
                    end: restOfValue.lastIndex,
                    name: followingTag[1],
                    value: rest[1],
                })) {
                tags.lastIndex = start;
                value = undefined;
            }
        }
        yield {
            start: tag.index,
            end: tags.lastIndex,
            name: tag[1],
            value,
        };
    }
}
function parseCommentTag(context, comment, { start: offset, end, name, value }, shouldDeferNumericReferences) {
    const start = comment.start + offset;
    if (value === undefined)
        return unsupportedCitation(context, start, 'Wrap a citation tag value in double quotes.');
    const span = { start, end: comment.start + end };
    const kind = commentTagKinds[name];
    if (shouldDeferNumericReferences) {
        const numericReference = /^([^#]+):\d+(?:[-,]\d+)*((?:#[^\r\n]*)?)$/u.exec(value);
        if (numericReference &&
            parseDestination(context, numericReference[1] + numericReference[2], span, kind).ok)
            return { ok: true, value: undefined };
    }
    return parseDestination(context, value, span, kind);
}
export function collectCommentCitations(input, comments, { shouldDeferNumericReferences = false } = {}) {
    const context = { ...input, lineStarts: input.lineStarts ?? indexLineStarts(input.source) };
    const citations = [];
    const diagnostics = [];
    for (const comment of comments) {
        const parseTag = (tag) => parseCommentTag(context, comment, tag, shouldDeferNumericReferences);
        const tags = commentTags(input.source.slice(comment.start, comment.end), (tag) => parseTag(tag).ok);
        for (const tag of tags) {
            const result = parseTag(tag);
            if (!result.ok)
                diagnostics.push(...result.diagnostics);
            else if (result.value)
                citations.push(result.value);
        }
    }
    return { citations, diagnostics };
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
function calloutHeadingTitle(node) {
    const first = node.children.at(0);
    if (first?.type !== 'paragraph')
        return undefined;
    const text = first.children
        .map((child) => (child.type === 'break' ? '\n' : toString(child)))
        .join('');
    const callout = /^\[![^\]]+\][+-]?[\t ]+([^\r\n]+)/u.exec(text);
    return callout?.[1].trim();
}
export function collectCitationHeadings(file, source, shouldIncludeWikiTitles = false) {
    const titles = [];
    const wikiTitles = new Set();
    const slugCounts = new Map();
    function addTitle(title) {
        titles.push(title);
        if (shouldIncludeWikiTitles)
            wikiTitles.add(title);
    }
    function visit(node) {
        if (node.type === 'heading') {
            const title = toString(node).replaceAll(/\s+/gu, ' ').trim();
            addTitle(title);
            const slug = headingSlug(title, slugCounts);
            if (slug)
                titles.push(slug);
        }
        else if (node.type === 'blockquote') {
            const title = calloutHeadingTitle(node);
            if (title)
                addTitle(title);
        }
        if ('children' in node)
            for (const child of node.children)
                visit(child);
    }
    visit(fromMarkdown(source));
    return {
        file,
        titles: [...new Set(titles)],
        ...(shouldIncludeWikiTitles && { wikiTitles: [...wikiTitles] }),
    };
}
