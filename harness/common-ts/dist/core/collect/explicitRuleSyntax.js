import { minimatch } from 'minimatch';
import { SourceScanBindings } from './SourceScanBindings.js';
function explicitConstants(syntax) {
    const { compiler, sourceFile } = syntax;
    const constants = new Map();
    for (const statement of sourceFile.statements) {
        if (compiler.isVariableStatement(statement) &&
            statement.declarationList.flags & compiler.NodeFlags.Const)
            for (const declaration of statement.declarationList.declarations)
                if (compiler.isIdentifier(declaration.name) && declaration.initializer)
                    constants.set(declaration.name.text, declaration.initializer);
    }
    return constants;
}
function registerExplicitImport(statement, syntax) {
    const { compiler, providers, wrappers } = syntax;
    if (!compiler.isStringLiteral(statement.moduleSpecifier))
        return;
    const provider = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (!clause || compiler.isTypeOnlyImportDeclaration(clause))
        return;
    if (clause.name)
        providers.set(clause.name.text, provider);
    const bindings = clause.namedBindings;
    if (!bindings || !compiler.isNamedImports(bindings))
        return;
    for (const binding of bindings.elements) {
        if (binding.isTypeOnly)
            continue;
        providers.set(binding.name.text, provider);
        if (provider === 'eslint/config' &&
            (binding.propertyName ?? binding.name).text === 'defineConfig')
            wrappers.add(binding.name.text);
    }
}
export function explicitRuleSyntax(syntax) {
    const result = {
        ...syntax,
        constants: explicitConstants(syntax),
        providers: new Map(),
        wrappers: new Set(),
        bindings: new SourceScanBindings(syntax.compiler, syntax.program),
        references: new Map(),
    };
    for (const statement of syntax.sourceFile.statements) {
        if (!syntax.compiler.isImportDeclaration(statement))
            continue;
        registerExplicitImport(statement, result);
    }
    const visit = (node) => {
        if (syntax.compiler.isIdentifier(node)) {
            const symbol = syntax.compiler.isShorthandPropertyAssignment(node.parent)
                ? result.bindings.checker.getShorthandAssignmentValueSymbol(node.parent)
                : result.bindings.symbol(node);
            if (symbol) {
                const references = result.references.get(symbol) ?? [];
                references.push(node);
                result.references.set(symbol, references);
            }
        }
        syntax.compiler.forEachChild(node, visit);
    };
    visit(syntax.sourceFile);
    return result;
}
export function hasUnsafeExplicitReferences(expressions, syntax) {
    const { compiler, bindings } = syntax;
    const seen = new Set();
    const symbols = new Set();
    function isSafeConstant(declaration) {
        if (!compiler.isIdentifier(declaration.name) ||
            !compiler.isVariableDeclarationList(declaration.parent) ||
            !(declaration.parent.flags & compiler.NodeFlags.Const))
            return false;
        const symbol = bindings.symbol(declaration.name);
        if (!symbol)
            return false;
        if (symbols.has(symbol))
            return true;
        symbols.add(symbol);
        return (syntax.references.get(symbol) ?? []).every((reference) => reference === declaration.name || isSafeUse(reference));
    }
    function isSafeUse(input) {
        let node = input;
        for (;;) {
            if (seen.has(node))
                return true;
            seen.add(node);
            const parent = node.parent;
            if (compiler.isParenthesizedExpression(parent) ||
                compiler.isAsExpression(parent) ||
                compiler.isSatisfiesExpression(parent) ||
                compiler.isArrayLiteralExpression(parent) ||
                compiler.isSpreadElement(parent)) {
                node = parent;
                continue;
            }
            if ((compiler.isPropertyAssignment(parent) && parent.initializer === node) ||
                compiler.isShorthandPropertyAssignment(parent)) {
                node = parent.parent;
                continue;
            }
            if (compiler.isVariableDeclaration(parent))
                return isSafeConstant(parent);
            if (compiler.isExportAssignment(parent))
                return !parent.isExportEquals;
            if (compiler.isCallExpression(parent) &&
                compiler.isIdentifier(parent.expression) &&
                syntax.wrappers.has(parent.expression.text) &&
                parent.arguments.some((argument) => argument === node)) {
                node = parent;
                continue;
            }
            // Member access, calls, assignments and other escapes cannot prove immutability.
            return false;
        }
    }
    function isSafeValue(input) {
        let expression = input;
        const ancestors = new Set();
        for (;;) {
            if (ancestors.has(expression) || !isSafeUse(expression))
                return false;
            ancestors.add(expression);
            const resolved = bindings.unwrap(expression);
            if (!resolved)
                return false;
            if (resolved !== expression) {
                expression = resolved;
                continue;
            }
            if (!compiler.isIdentifier(resolved))
                return true;
            const symbol = compiler.isShorthandPropertyAssignment(resolved.parent)
                ? bindings.checker.getShorthandAssignmentValueSymbol(resolved.parent)
                : bindings.symbol(resolved);
            const declaration = symbol?.valueDeclaration;
            if (!declaration ||
                !compiler.isVariableDeclaration(declaration) ||
                !isSafeConstant(declaration) ||
                !declaration.initializer)
                return false;
            expression = declaration.initializer;
        }
    }
    return expressions.some((expression) => !isSafeValue(expression));
}
export function resolveExplicitExpression(expression, syntax) {
    const { compiler } = syntax;
    const seen = new Set();
    let current = expression;
    for (;;) {
        if (compiler.isParenthesizedExpression(current) ||
            compiler.isAsExpression(current) ||
            compiler.isSatisfiesExpression(current)) {
            current = current.expression;
            continue;
        }
        if (!compiler.isIdentifier(current))
            return current;
        const name = current.text;
        const value = syntax.constants.get(name);
        if (!value || seen.has(name))
            return undefined;
        seen.add(name);
        current = value;
    }
}
export function explicitPropertyName(name, compiler) {
    return compiler.isIdentifier(name) || compiler.isStringLiteral(name) ? name.text : undefined;
}
export function explicitProperty(object, name, syntax) {
    const { compiler } = syntax;
    const rows = object.properties.filter((property) => !compiler.isSpreadAssignment(property) &&
        explicitPropertyName(property.name, compiler) === name);
    if (rows.length !== 1)
        return undefined;
    const row = rows[0];
    if (compiler.isPropertyAssignment(row))
        return row.initializer;
    return compiler.isShorthandPropertyAssignment(row) ? row.name : undefined;
}
export function exportedExplicitBlocks(syntax) {
    const { compiler } = syntax;
    const blocks = [];
    function visit(input, ancestors = new Set()) {
        const expression = resolveExplicitExpression(input, syntax);
        if (!expression || ancestors.has(expression))
            return;
        const next = new Set([...ancestors, expression]);
        if (compiler.isObjectLiteralExpression(expression))
            blocks.push(expression);
        else if (compiler.isArrayLiteralExpression(expression))
            for (const item of expression.elements)
                visit(compiler.isSpreadElement(item) ? item.expression : item, next);
        else if (compiler.isCallExpression(expression) &&
            compiler.isIdentifier(expression.expression) &&
            syntax.wrappers.has(expression.expression.text))
            for (const argument of expression.arguments)
                visit(argument, next);
    }
    for (const statement of syntax.sourceFile.statements)
        if (compiler.isExportAssignment(statement) && !statement.isExportEquals)
            visit(statement.expression);
    return blocks;
}
function explicitStringList(expression, syntax) {
    const { compiler } = syntax;
    const resolved = resolveExplicitExpression(expression, syntax);
    if (!resolved || !compiler.isArrayLiteralExpression(resolved))
        return undefined;
    const strings = [];
    for (const entry of resolved.elements) {
        const value = resolveExplicitExpression(entry, syntax);
        if (!value || !compiler.isStringLiteral(value))
            return undefined;
        strings.push(value.text);
    }
    return strings;
}
function hasProperty(object, name, syntax) {
    return object.properties.some((entry) => !syntax.compiler.isSpreadAssignment(entry) &&
        explicitPropertyName(entry.name, syntax.compiler) === name);
}
export function explicitApplicability(block, targetFiles, syntax) {
    const files = explicitProperty(block, 'files', syntax);
    const ignores = explicitProperty(block, 'ignores', syntax);
    const basePath = explicitProperty(block, 'basePath', syntax);
    if ((!files && hasProperty(block, 'files', syntax)) ||
        (!ignores && hasProperty(block, 'ignores', syntax)))
        return undefined;
    if (basePath) {
        const value = resolveExplicitExpression(basePath, syntax);
        if (!value || value.getText(syntax.sourceFile) !== 'import.meta.dirname')
            return undefined;
    }
    const include = files ? explicitStringList(files, syntax) : ['**/*'];
    const exclude = ignores ? explicitStringList(ignores, syntax) : [];
    return !include ||
        !exclude ||
        [...include, ...exclude].some((pattern) => !pattern.trim() || pattern.startsWith('!') || pattern.startsWith('/'))
        ? undefined
        : targetFiles.some((file) => include.some((pattern) => doesExplicitGlobMatch(file, pattern)) &&
            exclude.every((pattern) => !doesExplicitGlobMatch(file, pattern)));
}
function doesExplicitGlobMatch(file, pattern) {
    const normalized = pattern.startsWith('./') ? pattern.slice(2) : pattern;
    return minimatch(file, normalized, { dot: true });
}
export function hasAmbiguousExplicitProperties(object, syntax) {
    const seen = new Set();
    return object.properties.some((entry) => {
        if (syntax.compiler.isSpreadAssignment(entry))
            return true;
        const name = explicitPropertyName(entry.name, syntax.compiler);
        if (name === undefined || seen.has(name))
            return true;
        seen.add(name);
        return (!syntax.compiler.isPropertyAssignment(entry) &&
            !syntax.compiler.isShorthandPropertyAssignment(entry));
    });
}
