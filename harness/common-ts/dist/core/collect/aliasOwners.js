import path from 'node:path';
import { compareText } from '../pure/validation.js';
import { loadCompiler } from './compiler.js';
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isJsonValue(value) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean')
        return true;
    if (typeof value === 'number')
        return Number.isFinite(value);
    if (Array.isArray(value))
        return value.every((entry) => isJsonValue(entry));
    return isRecord(value) && Object.values(value).every((entry) => isJsonValue(entry));
}
function hasAliasDeclarations(text, filename) {
    const compiler = loadCompiler('Alias source collection');
    const parsed = compiler.parseConfigFileTextToJson(filename, text);
    const document = parsed.config;
    return (isRecord(document) &&
        isRecord(document.compilerOptions) &&
        Object.hasOwn(document.compilerOptions, 'paths'));
}
export function readTsconfig(files, file) {
    const compiler = loadCompiler('Alias source collection');
    const declarationFiles = new Set();
    const diagnostics = [];
    const parsed = compiler.getParsedCommandLineOfConfigFile(file, {}, {
        ...compiler.sys,
        getCurrentDirectory: () => files.basePath,
        // This collector inspects options, never the project's source-file graph.
        readDirectory: () => [],
        readFile: (filename) => {
            const text = files.read(filename);
            if (hasAliasDeclarations(text, filename))
                declarationFiles.add(files.relative(filename));
            return text;
        },
        onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
            diagnostics.push(compiler.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
        },
    });
    if (!parsed)
        throw new Error(diagnostics.join('\n') || 'Cannot read the TypeScript configuration.');
    // An options-only host deliberately supplies no inputs. All other diagnostics remain errors.
    diagnostics.push(...parsed.errors
        .filter((diagnostic) => diagnostic.code !== 18_003)
        .map((diagnostic) => compiler.flattenDiagnosticMessageText(diagnostic.messageText, '\n')));
    if (diagnostics.length > 0)
        throw new Error(diagnostics.join('\n'));
    return {
        kind: 'tsconfig',
        file: files.relative(file),
        aliases: parsed.options.paths ?? {},
        declarationFiles: [...declarationFiles].toSorted(compareText),
    };
}
function isValidTarget(value) {
    if (value === null)
        return true;
    if (typeof value === 'string') {
        if (!value ||
            value.startsWith('../') ||
            value.startsWith('/') ||
            value.startsWith('#') ||
            value.includes('\\') ||
            /%2f|%5c/iu.test(value))
            return false;
        if (!value.startsWith('./'))
            return !value.includes(':') && !value.startsWith('.');
        return value
            .slice(2)
            .split('/')
            .every((segment) => !['.', '..', 'node_modules'].includes(decodeURIComponent(segment)));
    }
    if (Array.isArray(value))
        return value.every((entry) => isValidTarget(entry));
    if (typeof value !== 'object')
        return false;
    return Object.entries(value).every(([condition, target]) => !condition.startsWith('.') && !/^\d+$/u.test(condition) && isValidTarget(target));
}
export function readPackageImports(files, file) {
    if (path.basename(file) !== 'package.json')
        throw new Error('Node imports must belong to package.json.');
    const document = JSON.parse(files.read(file));
    if (!isRecord(document) || !isRecord(document.imports))
        throw new Error('The package owner must declare an imports object.');
    const aliases = {};
    for (const [key, value] of Object.entries(document.imports)) {
        if (key === '#' ||
            !key.startsWith('#') ||
            key.startsWith('#/') ||
            !isJsonValue(value) ||
            !isValidTarget(value))
            throw new Error('The package imports declaration contains an invalid key or target.');
        aliases[key] = value;
    }
    return {
        kind: 'packageImports',
        file: files.relative(file),
        aliases,
        declarationFiles: Object.keys(aliases).length > 0 ? [files.relative(file)] : [],
    };
}
