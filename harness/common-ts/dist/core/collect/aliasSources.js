import path from 'node:path';
import { isAliasMap } from '../pure/aliasSources.js';
import { compareText } from '../pure/validation.js';
import { AliasFiles } from './AliasFiles.js';
import { readPackageImports, readTsconfig } from './aliasOwners.js';
import { AliasToolConfig } from './AliasToolConfig.js';
import { listTrackedEntries } from './trackedFiles.js';
function failure(file, error) {
    return {
        ok: false,
        diagnostics: [
            {
                code: 'common-ts/aliases/analysis',
                path: file,
                message: error instanceof Error ? error.message : 'Alias configuration collection failed.',
            },
        ],
    };
}
function sourceFacts(files, source) {
    const file = files.resolve(source.file);
    const facts = source.kind === 'tsconfig' ? readTsconfig(files, file) : readPackageImports(files, file);
    if (Object.keys(facts.aliases).length === 0)
        throw new Error('The selected owner must declare at least one alias.');
    return facts;
}
export async function collectAliasSource(input) {
    const entries = await listTrackedEntries(input);
    if (!entries.ok)
        return entries;
    try {
        return {
            ok: true,
            value: sourceFacts(new AliasFiles(input.repoRoot, input.basePath, entries.value), input.source),
        };
    }
    catch (error) {
        return failure(input.source.file, error);
    }
}
function observeSource(facts, source, owner) {
    const references = new Set([...facts.references, source.file]);
    if (source.file === owner.file ||
        (source.declarationFiles.length > 0 &&
            source.declarationFiles.every((entry) => owner.declarationFiles.includes(entry))))
        references.add(owner.file);
    else
        facts.definitions = { ...facts.definitions, ...source.aliases };
    facts.references = [...references].toSorted(compareText);
}
function observeResolve(files, config, expression, facts, basePath, references) {
    const options = config.object(expression);
    const alias = options.get('alias');
    if (alias) {
        const definitions = config.value(alias);
        if (!isAliasMap(definitions))
            throw new Error('Static aliases must use an object mapping.');
        facts.definitions = definitions;
    }
    const tsconfigPaths = options.get('tsconfigPaths');
    if (!tsconfigPaths)
        return;
    const enabled = config.value(tsconfigPaths);
    if (typeof enabled !== 'boolean')
        throw new TypeError('resolve.tsconfigPaths must be a static boolean.');
    if (enabled)
        references.add(files.resolve('tsconfig.json', basePath));
}
function staticToolReferences(files, config, root, basePath) {
    const references = new Set();
    const plugins = root.get('plugins');
    if (plugins) {
        const projects = config.plugins(plugins, basePath);
        for (const reference of projects)
            references.add(reference);
    }
    for (const key of ['tsconfigFile', 'tsconfig']) {
        const property = root.get(key);
        if (!property)
            continue;
        const value = config.value(property);
        if (typeof value !== 'string')
            throw new TypeError(`${key} must be an explicit static filename.`);
        references.add(files.resolve(value, basePath));
    }
    return references;
}
function configTool(files, tool, owner) {
    const file = files.resolve(tool.file);
    const facts = {
        kind: tool.kind,
        file: files.relative(file),
        references: [],
        definitions: {},
        evidence: 'static',
    };
    if (tool.kind === 'typescript' || tool.kind === 'node') {
        const source = tool.kind === 'typescript' ? readTsconfig(files, file) : readPackageImports(files, file);
        observeSource(facts, source, owner);
        return facts;
    }
    const config = new AliasToolConfig(files);
    const root = config.root(file);
    const basePath = path.dirname(file);
    const references = staticToolReferences(files, config, root, basePath);
    const resolve = root.get('resolve');
    if (resolve)
        observeResolve(files, config, resolve, facts, basePath, references);
    for (const reference of references)
        observeSource(facts, readTsconfig(files, reference), owner);
    facts.references.sort(compareText);
    return facts;
}
export async function collectAliasSources(input) {
    const entries = await listTrackedEntries(input);
    if (!entries.ok)
        return entries;
    try {
        if (input.tools.length === 0)
            throw new Error('At least one explicit alias consumer is required.');
        const files = new AliasFiles(input.repoRoot, input.basePath, entries.value);
        const source = sourceFacts(files, input.source);
        const tools = input.tools.map((tool) => configTool(files, tool, source));
        return { ok: true, value: { source, tools } };
    }
    catch (error) {
        return failure(input.source.file, error);
    }
}
