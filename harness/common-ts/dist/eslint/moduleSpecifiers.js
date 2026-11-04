import { AST_NODE_TYPES } from '@typescript-eslint/types';
import { variableFor } from './bindings.js';
import { isNodeRequireBinding } from './nodeRequire.js';
const mockMethods = new Set(['mock', 'doMock', 'unmock', 'doUnmock', 'importActual', 'importMock']);
function isVitestBinding(sourceCode, identifier) {
    const variable = variableFor(sourceCode, identifier);
    return (variable?.defs.some((definition) => definition.type === 'ImportBinding' &&
        definition.parent.source.value === 'vitest' &&
        definition.node.type === 'ImportSpecifier' &&
        definition.node.imported.type === 'Identifier' &&
        definition.node.imported.name === 'vi') ?? false);
}
function callUsage(sourceCode, node) {
    const callee = node.callee;
    if (callee.type === AST_NODE_TYPES.Identifier && isNodeRequireBinding(sourceCode, callee))
        return 'require';
    if (callee.type === AST_NODE_TYPES.MemberExpression &&
        !callee.computed &&
        callee.object.type === AST_NODE_TYPES.Identifier &&
        callee.property.type === AST_NODE_TYPES.Identifier &&
        mockMethods.has(callee.property.name) &&
        isVitestBinding(sourceCode, callee.object))
        return 'import';
    return undefined;
}
// ESLint's JavaScript visitor declarations omit TypeScript nodes. The host parser owns
// node construction; narrowing that boundary keeps all syntax handling on its official AST.
function isSyntaxNode(node) {
    return typeof node === 'object' && node !== null && 'type' in node;
}
export function moduleSpecifierVisitor(sourceCode, onSpecifier) {
    function emit(owner, node, usage, isTypeOnly = false) {
        if (node?.type === AST_NODE_TYPES.Literal && typeof node.value === 'string')
            onSpecifier({ owner, node, specifier: node.value, usage, isTypeOnly });
        else if (node?.type === AST_NODE_TYPES.TemplateLiteral && node.expressions.length === 0) {
            const specifier = node.quasis[0]?.value.cooked;
            if (typeof specifier === 'string')
                onSpecifier({ owner, node, specifier, usage, isTypeOnly });
        }
    }
    function visit(node) {
        if (!isSyntaxNode(node))
            return;
        switch (node.type) {
            case AST_NODE_TYPES.ImportDeclaration: {
                emit(node, node.source, 'import', node.importKind === 'type');
                break;
            }
            case AST_NODE_TYPES.ExportNamedDeclaration:
            case AST_NODE_TYPES.ExportAllDeclaration: {
                emit(node, node.source ?? undefined, 'import', node.exportKind === 'type');
                break;
            }
            case AST_NODE_TYPES.ImportExpression: {
                emit(node, node.source, 'import');
                break;
            }
            case AST_NODE_TYPES.TSImportType: {
                emit(node, node.source, 'import', true);
                break;
            }
            case AST_NODE_TYPES.TSImportEqualsDeclaration: {
                if (node.moduleReference.type === AST_NODE_TYPES.TSExternalModuleReference)
                    emit(node, node.moduleReference.expression, 'require', node.importKind === 'type');
                break;
            }
            case AST_NODE_TYPES.CallExpression: {
                const usage = callUsage(sourceCode, node);
                if (usage)
                    emit(node, node.arguments[0], usage);
                break;
            }
        }
    }
    return {
        ImportDeclaration: visit,
        ExportNamedDeclaration: visit,
        ExportAllDeclaration: visit,
        ImportExpression: visit,
        TSImportType: visit,
        TSImportEqualsDeclaration: visit,
        CallExpression: visit,
    };
}
