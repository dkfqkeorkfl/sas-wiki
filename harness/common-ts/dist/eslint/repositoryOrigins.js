import { AST_NODE_TYPES } from '@typescript-eslint/types';
import { bindingOrigin, identifierBindingOrigin, immutableDeclaration, isUnshadowed, staticProperty, unwrapExpression, variableFor, } from './bindings.js';
import { isNodeRequireBinding } from './nodeRequire.js';
function isCreateRequireOrigin(origin) {
    if (origin?.module !== 'node:module' && origin?.module !== 'module')
        return false;
    const path = origin.path.at(0) === 'default' ? origin.path.slice(1) : origin.path;
    return path.length === 1 && path.at(0) === 'createRequire';
}
function isRepositoryRequire(sourceCode, expression) {
    let node = unwrapExpression(expression);
    const seen = new Set();
    while (node.type === AST_NODE_TYPES.Identifier) {
        if (isUnshadowed(sourceCode, node))
            return isNodeRequireBinding(sourceCode, node);
        const variable = variableFor(sourceCode, node);
        if (!variable || seen.has(variable))
            return false;
        seen.add(variable);
        const declaration = immutableDeclaration(variable);
        if (!declaration?.init || declaration.id.type !== AST_NODE_TYPES.Identifier)
            return false;
        node = unwrapExpression(declaration.init);
    }
    return (node.type === AST_NODE_TYPES.CallExpression &&
        isCreateRequireOrigin(bindingOrigin(sourceCode, node.callee, false)));
}
function loadedModule(module, isCommonJs) {
    if (module === undefined)
        return undefined;
    return { module, path: isCommonJs && module === 'fast-glob' ? ['default'] : [] };
}
// Loader handling is scoped to repository enumeration. Vitest bindings remain ESM-only.
export function repositoryModuleOrigin(sourceCode, expression, seen = new Set(), isAwaited = false) {
    let node = unwrapExpression(expression);
    let isValueAwaited = isAwaited;
    while (node.type === AST_NODE_TYPES.AwaitExpression) {
        node = unwrapExpression(node.argument);
        isValueAwaited = true;
    }
    if (node.type === AST_NODE_TYPES.Identifier)
        return identifierBindingOrigin(sourceCode, node, seen, (initializer) => repositoryModuleOrigin(sourceCode, initializer, seen, isValueAwaited));
    if (node.type === AST_NODE_TYPES.MemberExpression && !node.optional) {
        const key = staticProperty(node.property, node.computed);
        const owner = repositoryModuleOrigin(sourceCode, node.object, seen);
        return key !== undefined && owner
            ? { module: owner.module, path: [...owner.path, key] }
            : undefined;
    }
    if (isValueAwaited && node.type === AST_NODE_TYPES.ImportExpression)
        return loadedModule(staticProperty(node.source, true), false);
    if (node.type !== AST_NODE_TYPES.CallExpression ||
        node.optional ||
        !isRepositoryRequire(sourceCode, node.callee))
        return undefined;
    const argument = node.arguments.at(0);
    return loadedModule(argument ? staticProperty(argument, true) : undefined, true);
}
export function globMemberPath(origin) {
    return origin.path.at(0) === 'glob' && origin.path.length > 1
        ? origin.path.slice(1)
        : origin.path;
}
export function isGlobInstance(sourceCode, expression) {
    let node = unwrapExpression(expression);
    const seen = new Set();
    while (node.type === AST_NODE_TYPES.Identifier) {
        const variable = variableFor(sourceCode, node);
        if (!variable || seen.has(variable))
            return false;
        seen.add(variable);
        const declaration = immutableDeclaration(variable);
        if (!declaration?.init || declaration.id.type !== AST_NODE_TYPES.Identifier)
            return false;
        node = unwrapExpression(declaration.init);
    }
    if (node.type !== AST_NODE_TYPES.NewExpression)
        return false;
    const origin = repositoryModuleOrigin(sourceCode, node.callee);
    if (origin?.module !== 'glob')
        return false;
    const path = globMemberPath(origin);
    return path.length === 1 && path.at(0) === 'Glob';
}
