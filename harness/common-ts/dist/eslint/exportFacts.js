import { loadCompiler } from '../core/collect/compiler.js';
function analysisError(message) {
    return {
        ok: false,
        diagnostics: [
            {
                code: 'common-ts/filename-export-match/analysis',
                path: '',
                message,
            },
        ],
    };
}
function resolvedSymbol(checker, symbol, compiler) {
    const resolved = symbol.flags & compiler.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    if (checker.isUnknownSymbol(resolved))
        throw new Error('Cannot resolve an unknown or cyclic export alias.');
    return resolved;
}
function unwrapExpression(expression, compiler) {
    while (expression &&
        (compiler.isParenthesizedExpression(expression) ||
            compiler.isAsExpression(expression) ||
            compiler.isTypeAssertionExpression(expression) ||
            compiler.isSatisfiesExpression(expression) ||
            compiler.isNonNullExpression(expression)))
        expression = expression.expression;
    return expression;
}
function declarationExpression(declaration, compiler) {
    if (compiler.isVariableDeclaration(declaration))
        return unwrapExpression(declaration.initializer, compiler);
    if (compiler.isExportAssignment(declaration))
        return unwrapExpression(declaration.expression, compiler);
    return undefined;
}
function defaultValueSymbol(symbol, checker, compiler) {
    const visited = new Set();
    let current = symbol;
    while (!visited.has(current)) {
        visited.add(current);
        const declaration = current.valueDeclaration;
        if (!declaration || !compiler.isExportAssignment(declaration))
            return current;
        const expression = declarationExpression(declaration, compiler);
        if (!expression || !compiler.isIdentifier(expression))
            return current;
        const valueSymbol = checker.getSymbolAtLocation(expression);
        if (!valueSymbol)
            throw new Error('Cannot resolve a default export identifier.');
        current = resolvedSymbol(checker, valueSymbol, compiler);
    }
    throw new Error('Cannot resolve a cyclic default export identifier.');
}
function declarationKind(symbol, compiler, checker) {
    const value = defaultValueSymbol(symbol, checker, compiler);
    if (value.flags & compiler.SymbolFlags.Class)
        return 'class';
    if (value.flags & compiler.SymbolFlags.Function)
        return 'function';
    const declarations = value.getDeclarations() ?? [];
    for (const declaration of declarations) {
        const expression = declarationExpression(declaration, compiler);
        if (expression && compiler.isClassExpression(expression))
            return 'class';
        if (expression &&
            (compiler.isFunctionExpression(expression) || compiler.isArrowFunction(expression)))
            return 'function';
    }
    return 'other';
}
function expressionName(expression, compiler) {
    if (!expression)
        return undefined;
    if (compiler.isIdentifier(expression))
        return expression.text;
    if (compiler.isClassExpression(expression) || compiler.isFunctionExpression(expression))
        return expression.name?.text;
    return undefined;
}
function declaredDefaultName(declaration, compiler) {
    if ((compiler.isClassDeclaration(declaration) || compiler.isFunctionDeclaration(declaration)) &&
        declaration.name)
        return declaration.name.text;
    if (compiler.isExportAssignment(declaration))
        return expressionName(declarationExpression(declaration, compiler), compiler);
    if (compiler.isExportSpecifier(declaration) &&
        declaration.propertyName &&
        compiler.isIdentifier(declaration.propertyName))
        return declaration.propertyName.text;
    return undefined;
}
function exportName(symbol, target, compiler) {
    if (symbol.getName() !== 'default')
        return symbol.getName();
    const declarations = [
        ...(symbol.getDeclarations() ?? []),
        ...(target === symbol ? [] : (target.getDeclarations() ?? [])),
    ];
    for (const declaration of declarations) {
        const name = declaredDefaultName(declaration, compiler);
        if (name !== undefined && name !== 'default')
            return name;
    }
    return target.getName();
}
function moduleStatements(declaration, compiler) {
    if (compiler.isSourceFile(declaration))
        return declaration.statements;
    if (compiler.isModuleDeclaration(declaration) &&
        declaration.body &&
        compiler.isModuleBlock(declaration.body))
        return declaration.body.statements;
    return [];
}
function directExportModules(symbol, checker, compiler) {
    const modules = [];
    const declarations = symbol.getDeclarations() ?? [];
    for (const declaration of declarations) {
        const statements = moduleStatements(declaration, compiler);
        for (const statement of statements) {
            if (!compiler.isExportDeclaration(statement) || !statement.moduleSpecifier)
                continue;
            const sourceModule = checker.getSymbolAtLocation(statement.moduleSpecifier);
            if (!sourceModule || checker.isUnknownSymbol(sourceModule))
                throw new Error('Cannot resolve an export source module.');
            modules.push(sourceModule);
        }
    }
    return modules;
}
function validateExportSources(moduleSymbol, checker, compiler) {
    const pending = [moduleSymbol];
    const visited = new Set();
    while (pending.length > 0) {
        const module = pending.pop();
        if (!module || visited.has(module))
            continue;
        visited.add(module);
        pending.push(...directExportModules(module, checker, compiler));
    }
}
export function collectExportFacts(input) {
    if (input.program.getSourceFile(input.sourceFile.fileName) !== input.sourceFile)
        return analysisError('The source file does not belong to the supplied TypeScript program.');
    try {
        const compiler = loadCompiler();
        const checker = input.program.getTypeChecker();
        const moduleSymbol = checker.getSymbolAtLocation(input.sourceFile);
        if (!moduleSymbol)
            return { ok: true, value: [] };
        validateExportSources(moduleSymbol, checker, compiler);
        const moduleType = checker.getTypeOfSymbolAtLocation(moduleSymbol, input.sourceFile);
        const facts = new Map();
        for (const symbol of checker.getExportsOfModule(moduleSymbol)) {
            const target = resolvedSymbol(checker, symbol, compiler);
            const property = checker.getPropertyOfType(moduleType, symbol.getName());
            // A module value lookup filters type-only stars; identity rejects Object prototype fallback.
            const isValue = property !== undefined &&
                resolvedSymbol(checker, property, compiler) === target &&
                (target.flags & compiler.SymbolFlags.Value) !== 0;
            const name = exportName(symbol, target, compiler);
            const kind = isValue ? declarationKind(target, compiler, checker) : 'other';
            const previous = facts.get(name);
            if (!previous || isValue)
                facts.set(name, { name, isValue, kind });
        }
        return {
            ok: true,
            value: facts
                .values()
                .toArray()
                .toSorted((left, right) => (left.name < right.name ? -1 : Number(left.name > right.name))),
        };
    }
    catch (error) {
        return analysisError(error instanceof Error ? error.message : 'Cannot analyze the module export symbols.');
    }
}
