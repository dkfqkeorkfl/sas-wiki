import { escape } from 'minimatch';
export const SELF_TEST_MARKER = 'self';
export const SOURCE_SCAN_TEST_MARKER = 'source-scan';
const extensions = ['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx'];
function compareText(left, right) {
    if (left === right)
        return 0;
    return left < right ? -1 : 1;
}
function invalid(path, message) {
    return { code: 'common-ts/test-globs/configuration', path, message };
}
function normalizedRoots(input, diagnostics) {
    if (!Array.isArray(input) || input.length === 0) {
        diagnostics.push(invalid('/roots', 'Select at least one literal relative directory.'));
        return [];
    }
    const roots = new Set();
    for (const root of input) {
        if (typeof root !== 'string' ||
            root.length === 0 ||
            root.startsWith('/') ||
            /^[A-Za-z]:/u.test(root) ||
            /[\\\0]/u.test(root) ||
            root.split('/').includes('..')) {
            diagnostics.push(invalid('/roots', 'Use literal relative POSIX directories without traversal.'));
            continue;
        }
        roots.add(root
            .split('/')
            .filter((part) => part && part !== '.')
            .join('/') || '.');
    }
    return [...roots].toSorted(compareText);
}
function normalizedExtensions(input, diagnostics) {
    if (input === undefined)
        return [...extensions].toSorted(compareText);
    if (!Array.isArray(input) || input.length === 0) {
        diagnostics.push(invalid('/extensions', 'Select at least one supported test extension.'));
        return [];
    }
    const selected = new Set();
    for (const extension of input) {
        if (typeof extension !== 'string' || extensions.every((value) => value !== extension)) {
            diagnostics.push(invalid('/extensions', 'Use a supported JavaScript or TypeScript extension.'));
            continue;
        }
        selected.add(extension);
    }
    return [...selected].toSorted(compareText);
}
function literalRoot(root) {
    const literal = escape(root, { magicalBraces: true });
    // Minimatch processes leading negation and comments before wildcard matching.
    return /^[!#]/u.test(literal) ? `\\${literal}` : literal;
}
export function createHarnessTestPatterns(input) {
    if (typeof input !== 'object' || input === null || Array.isArray(input))
        return { ok: false, diagnostics: [invalid('', 'Pattern options must be an object.')] };
    const diagnostics = [];
    if (Object.keys(input).some((key) => key !== 'roots' && key !== 'extensions'))
        diagnostics.push(invalid('', 'Pattern options contain an unknown property.'));
    const roots = normalizedRoots('roots' in input ? input.roots : undefined, diagnostics);
    const selected = normalizedExtensions('extensions' in input ? input.extensions : undefined, diagnostics);
    if (diagnostics.length > 0)
        return { ok: false, diagnostics };
    const extensionList = selected.join(',');
    const ending = selected.length === 1 ? extensionList : `{${extensionList}}`;
    const patternsFor = (marker) => roots
        .map((root) => {
        const prefix = root === '.' ? '' : `${literalRoot(root)}/`;
        return `${prefix}**/*${marker}.{test,spec}.${ending}`;
    })
        .toSorted(compareText);
    const all = patternsFor('');
    const self = [
        ...patternsFor(`.${SELF_TEST_MARKER}`),
        ...patternsFor(`.${SELF_TEST_MARKER}.${SOURCE_SCAN_TEST_MARKER}`),
    ].toSorted(compareText);
    const sourceScan = patternsFor(`.${SOURCE_SCAN_TEST_MARKER}`);
    return {
        ok: true,
        value: { all, self, sourceScan, enforce: { include: [...all], exclude: [...self] } },
    };
}
