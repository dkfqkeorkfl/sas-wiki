import { SELF_TEST_MARKER, SOURCE_SCAN_TEST_MARKER } from './testGlobs.js';
import { emptyResult } from './result.js';
import { selectPaths } from './paths.js';
import { compareText } from './validation.js';
const identifierPattern = /^[A-Za-z][A-Za-z0-9]*$/u;
const kebabPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const testCandidatePattern = /\.(?:test|spec)\.[cm]?[jt]sx?$/iu;
const testFilePattern = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const declarationPattern = /\.d\.[cm]?tsx?$/u;
const bareHelperPattern = /^(?:helpers?|utils?)$/iu;
const reservedTopics = new Set(['test', 'spec', 'e2e']);
function violation(rule, cause, path, message) {
    return { ok: false, diagnostics: [{ code: `common-ts/${rule}/${cause}`, path, message }] };
}
function hasMatch(path, patterns) {
    return selectPaths({ paths: [path], include: patterns }).length === 1;
}
function parentPaths(path) {
    const directories = path.split('/').slice(0, -1);
    return ['', ...directories.map((_part, index) => directories.slice(0, index + 1).join('/'))];
}
function rootDepth(path, patterns) {
    const matched = parentPaths(path).findIndex((parent) => hasMatch(parent, patterns));
    return matched === -1 ? undefined : matched;
}
function rootPolicy(root) {
    return JSON.stringify([
        [...root.extensions].toSorted(compareText),
        root.targetCase,
        root.selfTail,
        root.sourceScanTail,
    ]);
}
function hasValidTarget(target, root) {
    if (root.targetCase === 'identifier')
        return identifierPattern.test(target);
    if (root.targetCase === 'kebabCase')
        return kebabPattern.test(target);
    return identifierPattern.test(target) || kebabPattern.test(target);
}
function readMarker(path, segment, state, root) {
    const isSelfMarker = segment === SELF_TEST_MARKER;
    const isAllowedMarker = isSelfMarker ? root.selfTail : root.sourceScanTail;
    const hasRepeatedMarker = isSelfMarker ? state.self : state.sourceScan;
    const hasWrongOrder = isSelfMarker && state.sourceScan;
    if (!isAllowedMarker || hasRepeatedMarker || hasWrongOrder)
        return violation('test-filename', 'marker', path, `Marker ${segment} is repeated, misplaced, or not allowed.`);
    if (isSelfMarker)
        state.self = true;
    else
        state.sourceScan = true;
    return emptyResult();
}
function readKind(path, segment, state) {
    if (state.self || state.sourceScan)
        return violation('test-filename', 'order', path, `Kind ${segment} must precede filename markers.`);
    if (state.kinds.includes(segment))
        return violation('test-filename', 'duplicateKind', path, `Kind ${segment} must not repeat.`);
    state.kinds.push(segment);
    return emptyResult();
}
function readTopic(path, segment, state) {
    if (state.self || state.sourceScan || state.kinds.length > 0)
        return violation('test-filename', 'order', path, `Topic ${segment} must precede kinds and markers.`);
    if (!identifierPattern.test(segment) || reservedTopics.has(segment))
        return violation('test-filename', 'topic', path, `Topic ${segment} is invalid or reserved.`);
    state.topics.push(segment);
    return emptyResult();
}
function readSegment(path, segment, index, state, root, options) {
    if (options.roleSuffixes.includes(segment)) {
        if (index !== 0)
            return violation('test-filename', 'role', path, `Place role ${segment} immediately after the target.`);
        state.role = segment;
        return emptyResult();
    }
    if (segment === SELF_TEST_MARKER || segment === SOURCE_SCAN_TEST_MARKER)
        return readMarker(path, segment, state, root);
    if (options.kinds.includes(segment))
        return readKind(path, segment, state);
    return readTopic(path, segment, state);
}
function parseSegments(path, segments, root, options) {
    const state = { role: null, topics: [], kinds: [], self: false, sourceScan: false };
    for (const [index, segment] of segments.entries()) {
        const result = readSegment(path, segment, index, state, root, options);
        if (!result.ok)
            return result;
    }
    return { ok: true, value: state };
}
export function parseTestFilename(input) {
    const { path, options } = input;
    const roots = options.roots.filter((root) => rootDepth(path, [root.pattern]) !== undefined);
    const root = roots.at(0);
    if (!root || !testCandidatePattern.test(path))
        return emptyResult();
    if (roots.some((matched) => rootPolicy(matched) !== rootPolicy(root)))
        return violation('test-filename', 'rootConflict', path, 'Matched roots specify conflicting filename policies.');
    const pieces = path.split('/');
    const filename = pieces.at(-1) ?? '';
    const scopeDepth = rootDepth(path, roots.map((matched) => matched.pattern)) ?? 0;
    const scopedParents = pieces.slice(scopeDepth, -1);
    if (options.placement === 'testsDir' &&
        (scopedParents.at(-1) !== '__tests__' ||
            scopedParents.filter((part) => part === '__tests__').length !== 1))
        return violation('test-filename', 'placement', path, 'Place tests directly inside one __tests__ directory.');
    const tokens = filename.split('.');
    const extensionName = tokens.pop();
    const extension = root.extensions.find((format) => format === extensionName);
    if (!extension)
        return violation('test-filename', 'extension', path, 'Use a test extension permitted by this root.');
    if (tokens.pop() !== 'test')
        return violation('test-filename', 'filename', path, 'Use the final .test suffix.');
    const target = tokens.shift() ?? '';
    if (!hasValidTarget(target, root))
        return violation('test-filename', 'target', path, `Target ${target} does not use the configured form.`);
    const ordinarySegments = [
        target,
        ...tokens.filter((token) => token !== SELF_TEST_MARKER && token !== SOURCE_SCAN_TEST_MARKER),
    ];
    for (const pattern of options.forbiddenPatterns) {
        const expression = new RegExp(`^(?:${pattern})$`, 'u');
        const forbidden = ordinarySegments.find((segment) => expression.test(segment));
        if (forbidden !== undefined)
            return violation('test-filename', 'forbiddenFragment', path, `Filename fragment ${forbidden} is forbidden.`);
    }
    const parsed = parseSegments(path, tokens, root, options);
    if (!parsed.ok)
        return parsed;
    const { role } = parsed.value;
    return {
        ok: true,
        value: {
            target,
            targetStem: role === null ? target : `${target}.${role}`,
            ...parsed.value,
            extension,
        },
    };
}
function isForbiddenDirectory(directory, options) {
    return (directory === 'helpers' ||
        directory === '__mocks__' ||
        options.forbiddenNames.includes(directory));
}
export function checkDirectoryName(input) {
    const { path, options } = input;
    const depth = rootDepth(path, options.roots);
    if (depth === undefined)
        return emptyResult();
    const pieces = path.split('/');
    const filename = pieces.at(-1) ?? '';
    const directories = pieces.slice(0, -1);
    const scopedDirectories = directories.slice(depth);
    for (const [offset, directory] of scopedDirectories.entries()) {
        if (isForbiddenDirectory(directory, options))
            return violation('directory-name-case', 'directoryNameCase', path, `Directory ${directory} is forbidden.`);
        const index = depth + offset;
        if (directory === '__tests__') {
            if (!isDirectTestFile(filename, index === directories.length - 1))
                return violation('directory-name-case', 'nonTestInTestsDir', path, '__tests__ must contain test files directly.');
            continue;
        }
        if (!kebabPattern.test(directory))
            return violation('directory-name-case', 'directoryNameCase', path, `Directory ${directory} must use kebab-case.`);
        if (directory === 'test-utils' &&
            !hasMatch(directories.slice(0, index + 1).join('/'), options.allowTestUtils))
            return violation('directory-name-case', 'testUtilsLocation', path, 'The test-utils directory is not allowed at this location.');
    }
    return emptyResult();
}
function nameWords(name) {
    return name
        .replaceAll(/([a-z0-9])([A-Z])/gu, '$1 $2')
        .replaceAll(/([A-Z])([A-Z][a-z])/gu, '$1 $2')
        .split(/[-_\s]+/u);
}
function isDirectTestFile(filename, isLastDirectory) {
    return isLastDirectory && testFilePattern.test(filename) && !declarationPattern.test(filename);
}
export function checkFilenameRoleSuffix(input) {
    const { path, options } = input;
    const filename = path.split('/').at(-1) ?? '';
    if (!path.includes('/') ||
        filename.startsWith('.') ||
        testFilePattern.test(filename) ||
        declarationPattern.test(filename))
        return emptyResult();
    const pieces = filename.split('.');
    pieces.pop();
    const base = pieces.shift() ?? '';
    const words = nameWords(base);
    if (bareHelperPattern.test(base) && !hasMatch(path, options.allowFiles))
        return violation('filename-role-suffix', 'bareHelperName', path, `Bare filename ${base} does not identify a subject.`);
    if (words.length > 1 && bareHelperPattern.test(words.at(-1) ?? ''))
        return violation('filename-role-suffix', 'joinedHelperName', path, `Use a dot role suffix instead of joining a helper word to ${base}.`);
    if (pieces.length > 1)
        return violation('filename-role-suffix', 'multipleRoleSuffixes', path, 'Use at most one role suffix.');
    const role = pieces.at(0);
    if (role !== undefined && !options.roleSuffixes.includes(role))
        return violation('filename-role-suffix', 'unknownRoleSuffix', path, `Role ${role} is not registered.`);
    if (path.split('/').includes('test-utils') &&
        (role === 'helpers' || words.some((word) => word.toLowerCase() === 'helpers')))
        return violation('filename-role-suffix', 'helpersInTestUtils', path, 'Files inside test-utils must not repeat the helpers role.');
    return emptyResult();
}
export function checkFilenameExportMatch(input) {
    const { path, exports } = input;
    const stem = path.split('/').at(-1)?.split('.', 1).at(0) ?? '';
    if (/^[A-Z][A-Za-z0-9]*$/u.test(stem) &&
        exports.every((fact) => fact.name !== stem || !fact.isValue))
        return violation('filename-export-match', 'missingExport', path, `File ${stem} must export a value named ${stem}.`);
    const capitalized = stem.charAt(0).toUpperCase() + stem.slice(1);
    return /^[a-z][A-Za-z0-9]*$/u.test(stem) &&
        exports.some((fact) => fact.name === capitalized &&
            fact.isValue &&
            (fact.kind === 'function' || fact.kind === 'class'))
        ? violation('filename-export-match', 'mismatchedExport', path, `Use ${capitalized} as the filename for its function or class export.`)
        : emptyResult();
}
