/**
 * Both paths must be absolute Linux real paths, with symlinks and .. resolved by the caller.
 * This function compares path segments only.
 */
export function relateCopyPaths(input) {
    const source = input.source.split('/').filter(Boolean);
    const destination = input.destination.split('/').filter(Boolean);
    const shared = source.slice(0, destination.length);
    if (shared.some((segment, index) => segment !== destination[index]))
        return 'separate';
    if (source.length === destination.length)
        return 'same';
    return source.length < destination.length ? 'inside-source' : 'contains-source';
}
function beforeSgr(text, end) {
    while (text[end - 1] === 'm') {
        let start = end - 2;
        while (start >= 0 && /[0-9;]/u.test(text[start]))
            start--;
        if (text[start] !== '[' || text[start - 1] !== '\u{1B}')
            break;
        end = start - 1;
    }
    return end;
}
function afterSgr(text, start) {
    while (text[start] === '\u{1B}' && text[start + 1] === '[') {
        let end = start + 2;
        while (end < text.length && /[0-9;]/u.test(text[end]))
            end++;
        if (text[end] !== 'm')
            break;
        start = end + 1;
    }
    return start;
}
export function copyPathContext(text, end) {
    let context = '';
    // Seven visible characters are enough to recognize the file:// scheme.
    for (let count = 0; count < 7; count++) {
        end = beforeSgr(text, end);
        if (end === 0)
            break;
        context = text[--end] + context;
    }
    return context;
}
export function inspectCopyPathBoundary(text, start, end) {
    const before = beforeSgr(text, start);
    const after = afterSgr(text, end);
    const hasStartBoundary = before === 0 ||
        /[\s"'`([{<=:]/u.test(text[before - 1]) ||
        (text[before - 1] === '/' && copyPathContext(text, before) === 'file://');
    const hasEndBoundary = after === text.length || /[/\s"'`:;,)\]>}]/u.test(text[after]);
    return { matches: hasStartBoundary && hasEndBoundary, after };
}
export function mapCopyPaths(text, roots) {
    return text.replaceAll(roots.copyRoot, (match, offset) => {
        const boundary = inspectCopyPathBoundary(text, offset, offset + roots.copyRoot.length);
        return boundary.matches ? roots.sourceRoot : match;
    });
}
