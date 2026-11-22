import { inspectRawSuppressionOccurrences, inspectRawSuppressionOccurrencesForFile, } from '../pure/suppressionMarkers.js';
import { coverageIgnorePrefixes, unknownSuppressionPrefixes } from '../pure/suppressionTypes.js';
const sourceExtension = /\.(?:[cm]?[jt]sx?|css)$/u;
const textExtension = /\.(?:md|markdown|ya?ml|json|txt|text|env)$/u;
function escapeRegExpText(text) {
    return text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw `\$&`);
}
const secretlintDirective = /secretlint-(?:disable-next-line|disable-line|disable|enable)/gu;
const coverageRangeDirective = new RegExp(String.raw `(?:${coverageIgnorePrefixes.join('|')})\s+ignore\s+(?:start|stop)(?=\W|$)`, 'gu');
const unknownDirective = new RegExp(String.raw `^[ \t]*(?:>[ \t]*|<!--[ \t]*)?(?:${unknownSuppressionPrefixes.map((name) => escapeRegExpText(name)).join('|')})\b`, 'gmu');
const jscpdDirective = /jscpd:ignore-(?:start|end)\b/gu;
export function isSupportedSuppressionTextFile(file) {
    return (sourceExtension.test(file) ||
        textExtension.test(file) ||
        /(?:^|\/)\.env(?:\.[^/]*)?$/u.test(file));
}
function rawComment(file, source, start, end) {
    return { file, text: source.slice(start, end), start, end };
}
function rawSourceMarker(input, markerStart, lineStart, lineEnd) {
    const prefix = input.source.slice(lineStart, markerStart);
    const block = prefix.lastIndexOf('/*');
    const single = prefix.lastIndexOf('//');
    if (block === -1 && single === -1)
        return undefined;
    const start = lineStart + Math.max(block, single);
    if (single > block)
        return rawComment(input.file, input.source, start, lineEnd);
    const closing = input.source.indexOf('*/', markerStart);
    const end = closing !== -1 && closing < lineEnd ? closing + 2 : lineEnd;
    return rawComment(input.file, input.source, start, end);
}
function rawTextMarker(input, markerStart, marker, lineEnd) {
    if (marker.endsWith('end'))
        return rawComment(input.file, input.source, markerStart, markerStart + marker.length);
    const line = input.source.slice(markerStart, lineEnd);
    const lineStart = input.source.lastIndexOf('\n', markerStart - 1) + 1;
    const isHtmlComment = input.source.slice(lineStart, markerStart).trimStart().startsWith('<!--');
    const htmlClose = isHtmlComment ? /[ \t]*-->[ \t]*$/u.exec(line) : undefined;
    const end = htmlClose ? markerStart + htmlClose.index : lineEnd;
    return rawComment(input.file, input.source, markerStart, end);
}
function rawJscpdComments(input, parsed) {
    const comments = [];
    const isSource = sourceExtension.test(input.file);
    for (const match of input.source.matchAll(jscpdDirective)) {
        const markerStart = match.index;
        if (parsed.some((comment) => comment.start <= markerStart && markerStart < comment.end))
            continue;
        const lineStart = input.source.lastIndexOf('\n', markerStart - 1) + 1;
        const lineEnd = input.source.indexOf('\n', markerStart);
        const end = lineEnd === -1 ? input.source.length : lineEnd;
        const comment = isSource
            ? rawSourceMarker(input, markerStart, lineStart, end)
            : rawTextMarker(input, markerStart, match[0], end);
        if (!comment || comments.some((item) => comment.start < item.end && item.start < comment.end))
            continue;
        comments.push(comment);
    }
    return comments;
}
function maskedMarkerLines(source, rawComments) {
    if (rawComments.length === 0)
        return source;
    const characters = source.split('');
    for (const comment of rawComments) {
        const lineStart = source.lastIndexOf('\n', comment.start - 1) + 1;
        const nextLine = source.indexOf('\n', comment.end);
        const lineEnd = nextLine === -1 ? source.length : nextLine;
        if (comment.text.includes('jscpd:ignore-end'))
            for (let index = lineStart; index < comment.start; index++)
                characters[index] = ' ';
        if (comment.text.includes('jscpd:ignore-start'))
            for (let index = comment.end; index < lineEnd; index++)
                characters[index] = ' ';
    }
    return characters.join('');
}
function rawForbidden(source, pattern, classification) {
    return Array.from(source.matchAll(pattern), (match) => ({
        start: match.index,
        end: match.index + match[0].length,
        decision: { classification },
    }));
}
function rawCoverageRanges(source) {
    const found = [];
    let start = 0;
    while (start <= source.length) {
        const newline = source.indexOf('\n', start);
        const end = newline === -1 ? source.length : newline;
        const lineEnd = newline !== -1 && source[end - 1] === '\r' ? end - 1 : end;
        const matches = rawForbidden(source.slice(start, lineEnd), coverageRangeDirective, 'forbidden');
        for (const item of matches)
            found.push({ ...item, start: item.start + start, end: item.end + start });
        if (newline === -1)
            break;
        start = newline + 1;
    }
    return found;
}
function hasSupportedForbiddenTypes(forbiddenTypes) {
    return (forbiddenTypes === undefined ||
        (Array.isArray(forbiddenTypes) &&
            forbiddenTypes.length === 1 &&
            forbiddenTypes[0] === 'secretlint'));
}
function appendRawOccurrences(occurrences, input, shouldScanRawSecretlint) {
    if (shouldScanRawSecretlint)
        occurrences.push(...rawForbidden(input.source, secretlintDirective, 'forbidden'));
    if (sourceExtension.test(input.file) && !input.file.endsWith('.css'))
        occurrences.push(...rawCoverageRanges(input.source));
    if (!sourceExtension.test(input.file))
        occurrences.push(...rawForbidden(input.source, unknownDirective, 'unknown'));
}
export function collectSuppressionText(input) {
    return collectTextOccurrences(input);
}
export function collectSuppressionTextForFile(input, isTestFile, spanDiagnostics) {
    return collectTextOccurrences(input, { isTestFile, spanDiagnostics });
}
function collectTextOccurrences(input, fileOptions) {
    if (!hasSupportedForbiddenTypes(input.forbiddenTypes))
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/suppression/text',
                    path: input.file,
                    message: 'Unsupported forbidden analyzer selection.',
                },
            ],
        };
    const hasRawAnalyzer = input.forbiddenTypes !== undefined;
    const isSecretlintIgnored = input.isSecretlintIgnored;
    const shouldScanRawSecretlint = hasRawAnalyzer && !isSecretlintIgnored;
    if (!isSupportedSuppressionTextFile(input.file))
        return hasRawAnalyzer
            ? {
                ok: true,
                value: shouldScanRawSecretlint
                    ? rawForbidden(input.source, secretlintDirective, 'forbidden')
                    : [],
            }
            : {
                ok: false,
                diagnostics: [
                    {
                        code: 'common-ts/suppression/text',
                        path: input.file,
                        message: 'Unsupported source or text file.',
                    },
                ],
            };
    if (sourceExtension.test(input.file) && input.comments === undefined)
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/suppression/text',
                    path: input.file,
                    message: 'Source files require parser-confirmed comments and affected spans.',
                },
            ],
        };
    const comments = input.comments ?? [];
    const rawComments = rawJscpdComments(input, comments);
    const markerInput = {
        file: input.file,
        source: sourceExtension.test(input.file)
            ? input.source
            : maskedMarkerLines(input.source, rawComments),
        comments: [...comments, ...rawComments],
        projectKind: input.projectKind,
        requireAffectedSpan: input.comments !== undefined,
        isSecretlintIgnored,
    };
    const inspected = fileOptions
        ? inspectRawSuppressionOccurrencesForFile(markerInput, fileOptions.isTestFile, fileOptions.spanDiagnostics)
        : inspectRawSuppressionOccurrences({ ...markerInput, testFiles: input.testFiles });
    if (!inspected.ok)
        return inspected;
    const occurrences = [...inspected.value];
    appendRawOccurrences(occurrences, input, shouldScanRawSecretlint);
    return { ok: true, value: occurrences.toSorted((left, right) => left.start - right.start) };
}
