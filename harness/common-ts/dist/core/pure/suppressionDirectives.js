import { findSuppressionMarkers, } from './suppressionRegistry.js';
import { lineAtOffset, lineEndOffset } from './textLines.js';
const approvalTag = /\[approval:([^\s[\]]+)\][ \t]*/u;
function directiveText(text, markerLength, endOfLine) {
    const tag = approvalTag.exec(text);
    if (tag) {
        const marker = text.slice(0, markerLength);
        const suffix = text
            .slice(markerLength, tag.index)
            .replaceAll(/(\r\n|[\r\n\f\u{2028}\u{2029}])[ \t]*\*+[ \t]*/gu, '$1')
            .trimEnd()
            .replace(/(?:--|:)$/u, '')
            .trimEnd();
        return {
            directive: marker + suffix,
            reason: text.slice(tag.index + tag[0].length, endOfLine(tag.index)).trim(),
            approvalId: tag[1],
            metadataOffset: tag.index,
            metadataLength: tag[0].length,
        };
    }
    const line = text.slice(0, endOfLine(0));
    const separator = /[ \t]+--(?:[ \t]+|$)|:[ \t]+/u.exec(line.slice(markerLength));
    if (!separator)
        return { directive: line.trimEnd(), reason: '' };
    const end = markerLength + separator.index;
    return {
        directive: line.slice(0, end).trimEnd(),
        reason: line.slice(end + separator[0].length).trim(),
    };
}
export function suppressionDirectives(registry, source, lineStarts, { start, end }, comment) {
    const text = source.slice(start, end);
    const matches = findSuppressionMarkers(registry, comment ? 'comments' : 'source', text);
    const tags = text.matchAll(/\[approval:[^\s[\]]+\]/gu);
    let tag = tags.next().value;
    const visible = matches.filter(({ offset }) => {
        while (tag && tag.index + tag[0].length <= offset)
            tag = tags.next().value;
        return !tag || offset < tag.index;
    });
    return visible.map(({ offset, length, ...registered }, index) => {
        const markerStart = start + offset;
        const line = lineAtOffset(lineStarts, markerStart);
        const endOfLine = (relative) => lineEndOffset(source, lineStarts, lineAtOffset(lineStarts, markerStart + relative)) -
            markerStart;
        const nextMarker = visible[index + 1]?.offset ?? text.length;
        const limit = comment ? nextMarker : Math.min(nextMarker, offset + endOfLine(0));
        const raw = text.slice(offset, limit).split(/\*\/|-->/u, 1)[0];
        const parsed = directiveText(raw, length, endOfLine);
        const metadataStart = parsed.metadataOffset === undefined ? undefined : markerStart + parsed.metadataOffset;
        return {
            ...registered,
            start: markerStart,
            end: markerStart + raw.trimEnd().length,
            line,
            directive: parsed.directive,
            reason: parsed.reason,
            ...(parsed.approvalId && { approvalId: parsed.approvalId }),
            ...(metadataStart !== undefined &&
                parsed.metadataLength !== undefined && {
                metadataStart,
                metadataEnd: metadataStart + parsed.metadataLength,
            }),
        };
    });
}
