function stringTokenEnd(text, start) {
    for (let index = start + 1; index < text.length; index += 1) {
        if (text[index] === '\\')
            index += 1;
        else if (text[index] === '"')
            return index;
    }
    return text.length;
}
function depthChange(character) {
    if (character === '{' || character === '[')
        return 1;
    if (character === '}' || character === ']')
        return -1;
    return 0;
}
/**
 * Returns decoded top-level member names, including repeats, from valid JSON text.
 */
export function jsonMemberNames(text) {
    if (!text.trimStart().startsWith('{'))
        return [];
    const names = [];
    let depth = 0;
    let isExpectingName = true;
    let index = 0;
    while (index < text.length) {
        const character = text[index];
        if (character === '"') {
            const end = stringTokenEnd(text, index);
            if (depth === 1 && isExpectingName) {
                names.push(JSON.parse(text.slice(index, end + 1)));
                isExpectingName = false;
            }
            index = end + 1;
            continue;
        }
        depth += depthChange(character);
        if (character === ',' && depth === 1)
            isExpectingName = true;
        index += 1;
    }
    return names;
}
