import { AST_NODE_TYPES } from '@typescript-eslint/types';
import { isUnshadowed, staticProperty, syntaxNodes, unwrapExpression, } from './bindings.js';
import { globMemberPath, isGlobInstance, repositoryModuleOrigin } from './repositoryOrigins.js';
const globAliases = new Map([
    ['sync', 'globSync'],
    ['stream', 'globStream'],
    ['streamSync', 'globStreamSync'],
    ['stream.sync', 'globStreamSync'],
    ['iterate', 'globIterate'],
    ['iterateSync', 'globIterateSync'],
    ['iterate.sync', 'globIterateSync'],
]);
const fastGlobAliases = new Map([
    ['async', 'glob'],
    ['sync', 'globSync'],
    ['stream', 'globStream'],
]);
const instanceMethods = new Set([
    'walk',
    'walkSync',
    'stream',
    'streamSync',
    'iterate',
    'iterateSync',
]);
const canonicalModules = new Map([
    ['fs', 'fs'],
    ['node:fs', 'fs'],
    ['fs/promises', 'fs/promises'],
    ['node:fs/promises', 'fs/promises'],
    ['glob', 'glob'],
    ['fast-glob', 'fast-glob'],
    ['tinyglobby', 'tinyglobby'],
]);
function canonicalModule(module) {
    return canonicalModules.get(module);
}
function defaultMemberPath(origin) {
    return origin.path.at(0) === 'default' ? origin.path.slice(1) : origin.path;
}
function projectedPackageMethod(origin) {
    if (origin.module === 'glob') {
        const path = globMemberPath(origin);
        return globAliases.get(path.join('.')) ?? (path.length === 1 ? path.at(0) : undefined);
    }
    if (origin.module === 'fast-glob') {
        const path = defaultMemberPath(origin);
        if (path.length === 0)
            return origin.path.at(0) === 'default' ? 'glob' : undefined;
        return fastGlobAliases.get(path.join('.')) ?? (path.length === 1 ? path.at(0) : undefined);
    }
    return origin.path.length === 1 ? origin.path.at(0) : undefined;
}
function moduleCallFact(origin, file) {
    if (!origin)
        return undefined;
    const module = canonicalModule(origin.module);
    if (!module)
        return undefined;
    if (module !== 'fs' && module !== 'fs/promises') {
        const method = projectedPackageMethod(origin);
        return method ? { file, module, method } : undefined;
    }
    let path = defaultMemberPath(origin);
    const isPromises = module === 'fs' && path.at(0) === 'promises';
    if (isPromises)
        path = path.slice(1);
    const method = path.length === 1 ? path.at(0) : undefined;
    return method ? { file, module: isPromises ? 'fs/promises' : module, method } : undefined;
}
function symbolIterator(sourceCode, expression) {
    const node = unwrapExpression(expression);
    if (node.type !== AST_NODE_TYPES.MemberExpression || node.optional)
        return undefined;
    const owner = unwrapExpression(node.object);
    if (owner.type !== AST_NODE_TYPES.Identifier ||
        owner.name !== 'Symbol' ||
        !isUnshadowed(sourceCode, owner))
        return undefined;
    const method = staticProperty(node.property, node.computed);
    return method === 'iterator' || method === 'asyncIterator' ? method : undefined;
}
function instanceCallFact(sourceCode, call, file) {
    const callee = unwrapExpression(call.callee);
    if (callee.type !== AST_NODE_TYPES.MemberExpression ||
        callee.optional ||
        !isGlobInstance(sourceCode, callee.object))
        return undefined;
    const method = staticProperty(callee.property, callee.computed);
    if (method !== undefined && instanceMethods.has(method))
        return { file, module: 'glob', method: `Glob.${method}` };
    if (!callee.computed)
        return undefined;
    const iterator = symbolIterator(sourceCode, callee.property);
    return iterator ? { file, module: 'glob', method: `Glob.${iterator}` } : undefined;
}
export function collectRepositoryEnumerationSites(sourceCode, file) {
    const sites = [];
    const nodes = syntaxNodes(sourceCode);
    for (const node of nodes) {
        if (node.type === AST_NODE_TYPES.ForOfStatement && isGlobInstance(sourceCode, node.right)) {
            sites.push({
                node: node.right,
                fact: { file, module: 'glob', method: node.await ? 'Glob.asyncIterator' : 'Glob.iterator' },
            });
            continue;
        }
        if (node.type !== AST_NODE_TYPES.CallExpression || node.optional)
            continue;
        const origin = repositoryModuleOrigin(sourceCode, node.callee);
        const fact = moduleCallFact(origin, file) ?? instanceCallFact(sourceCode, node, file);
        if (fact)
            sites.push({ node, fact });
    }
    return sites;
}
