import { SELF_TEST_MARKER, SOURCE_SCAN_TEST_MARKER } from './testGlobs.js';
import { normalizedPatterns } from './paths.js';
import { compareText, sortDiagnostics } from './validation.js';
const reservedTokens = new Set([SELF_TEST_MARKER, SOURCE_SCAN_TEST_MARKER, 'test', 'spec', 'e2e']);
const tokenPattern = /^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*$/u;
function normalizedTokens(values, field, diagnostics, shouldCheckReserved) {
    const seen = new Set();
    for (const [index, token] of values.entries()) {
        if (token === '.' ||
            token === '..' ||
            !token.trim() ||
            /[/\\\0]/u.test(token) ||
            (shouldCheckReserved && !tokenPattern.test(token)) ||
            seen.has(token))
            diagnostics.push({
                code: 'common-ts/config/invalid-token',
                path: `${field}/${String(index)}`,
                message: 'Use unique, nonblank names without path separators or traversal.',
            });
        if (shouldCheckReserved && reservedTokens.has(token))
            diagnostics.push({
                code: 'common-ts/config/reserved-token',
                path: `${field}/${String(index)}`,
                message: `The token ${token} is reserved for filename syntax.`,
            });
        seen.add(token);
    }
    return [...values].toSorted(compareText);
}
function normalizedRegexes(values, diagnostics) {
    const normalized = [];
    for (const [index, pattern] of values.entries()) {
        try {
            if (!pattern.trim() || normalized.includes(pattern))
                throw new Error('Invalid pattern');
            new RegExp(`^(?:${pattern})$`, 'u');
            normalized.push(pattern);
        }
        catch {
            diagnostics.push({
                code: 'common-ts/config/forbidden-pattern',
                path: `/forbiddenPatterns/${String(index)}`,
                message: 'Forbidden patterns must be nonblank, unique regular expressions.',
            });
        }
    }
    return normalized.toSorted(compareText);
}
function resultFor(value, diagnostics) {
    return diagnostics.length > 0
        ? { ok: false, diagnostics: sortDiagnostics(diagnostics) }
        : { ok: true, value };
}
// Structural schemas run at public configuration and ESLint boundaries before semantic checks.
export function validateTestFilenameOptions(options) {
    const diagnostics = [];
    normalizedPatterns(options.roots.map((root) => root.pattern), '/roots', diagnostics);
    const roots = options.roots
        .map((root) => ({
        pattern: root.pattern
            .split('/')
            .filter((part) => part && part !== '.')
            .join('/'),
        extensions: [...root.extensions].toSorted(compareText),
        targetCase: root.targetCase,
        selfTail: root.selfTail,
        sourceScanTail: root.sourceScanTail,
    }))
        .toSorted((left, right) => compareText(left.pattern, right.pattern));
    const kinds = normalizedTokens(options.kinds, '/kinds', diagnostics, true);
    const roleSuffixes = normalizedTokens(options.roleSuffixes, '/roleSuffixes', diagnostics, true);
    for (const kind of kinds)
        if (roleSuffixes.includes(kind))
            diagnostics.push({
                code: 'common-ts/config/kind-role-collision',
                path: '/kinds',
                message: `A kind and a role must not share the token ${kind}.`,
            });
    return resultFor({
        roots,
        placement: options.placement,
        kinds,
        roleSuffixes,
        forbiddenPatterns: normalizedRegexes(options.forbiddenPatterns, diagnostics),
    }, diagnostics);
}
export function validateDirectoryNameOptions(options) {
    const diagnostics = [];
    return resultFor({
        roots: normalizedPatterns(options.roots, '/roots', diagnostics),
        allowTestUtils: normalizedPatterns(options.allowTestUtils, '/allowTestUtils', diagnostics),
        forbiddenNames: normalizedTokens(options.forbiddenNames, '/forbiddenNames', diagnostics, false),
    }, diagnostics);
}
export function validateFilenameRoleOptions(options) {
    const diagnostics = [];
    return resultFor({
        roleSuffixes: normalizedTokens(options.roleSuffixes, '/roleSuffixes', diagnostics, true),
        allowFiles: normalizedPatterns(options.allowFiles, '/allowFiles', diagnostics),
    }, diagnostics);
}
