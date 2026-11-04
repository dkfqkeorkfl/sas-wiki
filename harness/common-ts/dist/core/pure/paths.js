import { braceExpand, minimatch } from 'minimatch';
import { compareText } from './validation.js';
// minimatch 11's brace-expansion dependency truncates at this default limit.
// Validate one extra expansion so truncation cannot hide an unsafe final branch.
const braceExpansionLimit = 100_000;
function hasBalancedGlob(pattern) {
    let braceDepth = 0;
    let isInClass = false;
    for (const character of pattern) {
        if (character === '[' && !isInClass)
            isInClass = true;
        else if (character === ']' && isInClass)
            isInClass = false;
        else if (!isInClass && character === '{')
            braceDepth++;
        else if (!isInClass && character === '}') {
            if (braceDepth === 0)
                return false;
            braceDepth--;
        }
    }
    return !isInClass && braceDepth === 0;
}
function patternProblem(pattern) {
    if (!pattern.trim())
        return 'A path pattern must not be blank.';
    if (pattern.includes('\0') || pattern.includes('\\'))
        return 'Use relative POSIX paths without NUL or backslashes.';
    if (pattern.startsWith('/') || /^[a-z]:/iu.test(pattern))
        return 'Absolute paths are not supported.';
    if (pattern.split('/').includes('..'))
        return 'Parent traversal is not supported.';
    if (pattern.startsWith('!') || /[!*+?@]\(/u.test(pattern))
        return 'Use files.exclude instead of negation or extglob.';
    if (!hasBalancedGlob(pattern))
        return 'Close every brace and character class.';
    return undefined;
}
function expansionProblem(pattern) {
    try {
        const expanded = braceExpand(pattern, { braceExpandMax: braceExpansionLimit + 1 });
        if (expanded.length > braceExpansionLimit)
            return "Patterns must not exceed minimatch's 100,000 brace expansion limit.";
        for (const branch of expanded) {
            const problem = patternProblem(branch);
            if (problem)
                return problem;
        }
    }
    catch {
        return "Pattern exceeds minimatch's supported length or expansion limits.";
    }
    return undefined;
}
export function validatePatterns(patterns) {
    const diagnostics = [];
    const normalized = new Set();
    for (const [index, pattern] of patterns.entries()) {
        const message = patternProblem(pattern) ?? expansionProblem(pattern);
        if (message) {
            diagnostics.push({ code: 'common-ts/config/pattern', path: `/${String(index)}`, message });
            continue;
        }
        const canonical = pattern
            .split('/')
            .filter((part) => part && part !== '.')
            .join('/');
        if (!canonical || normalized.has(canonical)) {
            diagnostics.push({
                code: 'common-ts/config/duplicate-pattern',
                path: `/${String(index)}`,
                message: 'Patterns must be nonempty and unique after normalization.',
            });
        }
        normalized.add(canonical);
    }
    return diagnostics.length > 0
        ? { ok: false, diagnostics }
        : { ok: true, value: [...normalized].toSorted(compareText) };
}
export function normalizedPatterns(patterns, field, diagnostics) {
    const result = validatePatterns(patterns ?? []);
    if (result.ok)
        return result.value;
    diagnostics.push(...result.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        path: `${field}${diagnostic.path}`,
    })));
    return [];
}
export function selectPaths(options) {
    const matcherOptions = {
        platform: 'linux',
        dot: true,
        nocase: false,
        matchBase: false,
        nobrace: false,
        nonegate: true,
        nocomment: true,
        braceExpandMax: braceExpansionLimit,
    };
    return [...new Set(options.paths)]
        .filter((file) => options.include.some((pattern) => minimatch(file, pattern, matcherOptions)) &&
        (options.exclude ?? []).every((pattern) => !minimatch(file, pattern, matcherOptions)))
        .toSorted(compareText);
}
