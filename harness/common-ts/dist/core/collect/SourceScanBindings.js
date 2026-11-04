/**
 * Extract Class keeps binding resolution separate from effect propagation.
 * Compiler symbols retain lexical shadowing and the exact imported export.
 */
export class SourceScanBindings {
    compiler;
    referencesBySource = new WeakMap();
    symbolsByNode = new WeakMap();
    checker;
    constructor(compiler, program) {
        this.compiler = compiler;
        this.checker = program.getTypeChecker();
    }
    referenceIndex(source) {
        const indexed = this.referencesBySource.get(source);
        if (indexed)
            return indexed;
        const index = { byName: new Map(), bySymbol: new Map() };
        let order = 0;
        const visit = (node) => {
            if (this.compiler.isIdentifier(node)) {
                const identifiers = index.byName.get(node.text) ?? [];
                identifiers.push({ node, order: order++ });
                index.byName.set(node.text, identifiers);
            }
            this.compiler.forEachChild(node, visit);
        };
        visit(source);
        this.referencesBySource.set(source, index);
        return index;
    }
    referenceNames(symbol) {
        if (!symbol.declarations?.length)
            return undefined;
        const c = this.compiler;
        // A named default function has both its local name and the exported `default` spelling.
        const names = new Set([symbol.getName()]);
        for (const declaration of symbol.declarations) {
            if (!c.isImportSpecifier(declaration) &&
                !c.isImportClause(declaration) &&
                !c.isNamespaceImport(declaration) &&
                !c.isParameter(declaration) &&
                !c.isFunctionDeclaration(declaration) &&
                !c.isVariableDeclaration(declaration))
                return undefined;
            const name = declaration.name;
            if (!name || !c.isIdentifier(name))
                return undefined;
            names.add(name.text);
        }
        return names;
    }
    scanReferences(symbol, source) {
        const references = [];
        const visit = (node) => {
            if (this.compiler.isIdentifier(node) && this.symbol(node) === symbol)
                references.push(node);
            this.compiler.forEachChild(node, visit);
        };
        visit(source);
        return references;
    }
    unwrap(node) {
        const c = this.compiler;
        while (node &&
            (c.isParenthesizedExpression(node) ||
                c.isAsExpression(node) ||
                c.isTypeAssertionExpression(node) ||
                c.isSatisfiesExpression(node) ||
                c.isNonNullExpression(node)))
            node = node.expression;
        return node;
    }
    symbol(node) {
        const indexed = this.symbolsByNode.get(node);
        if (indexed)
            return indexed;
        const symbol = this.checker.getSymbolAtLocation(node);
        if (symbol)
            this.symbolsByNode.set(node, symbol);
        return symbol;
    }
    target(symbol) {
        return symbol && (symbol.flags & this.compiler.SymbolFlags.Alias) !== 0
            ? this.checker.getAliasedSymbol(symbol)
            : symbol;
    }
    importDeclarationBinding(declaration) {
        const c = this.compiler;
        if (!c.isImportSpecifier(declaration) &&
            !c.isImportClause(declaration) &&
            !c.isNamespaceImport(declaration))
            return undefined;
        let parent = declaration;
        while (!c.isImportDeclaration(parent))
            parent = parent.parent;
        if (!c.isStringLiteralLike(parent.moduleSpecifier) ||
            parent.importClause?.phaseModifier === c.SyntaxKind.TypeKeyword)
            return undefined;
        if (c.isImportSpecifier(declaration) && declaration.isTypeOnly)
            return undefined;
        let exportName = 'default';
        if (c.isImportSpecifier(declaration))
            exportName = (declaration.propertyName ?? declaration.name).text;
        if (c.isNamespaceImport(declaration))
            exportName = '*';
        return { module: parent.moduleSpecifier.text, exportName };
    }
    declarationBinding(declaration, seen) {
        const c = this.compiler;
        return c.isVariableDeclaration(declaration) &&
            declaration.initializer &&
            c.isVariableDeclarationList(declaration.parent) &&
            (declaration.parent.flags & c.NodeFlags.Const) !== 0
            ? this.imported(declaration.initializer, seen)
            : this.importDeclarationBinding(declaration);
    }
    imported(expression, seen = new Set()) {
        const c = this.compiler;
        const node = this.unwrap(expression);
        if (!node)
            return undefined;
        const member = this.memberAccess(node);
        if (member) {
            const root = this.imported(member.object, seen);
            return root
                ? {
                    module: root.module,
                    exportName: ['*', 'default', 'promises'].includes(root.exportName)
                        ? member.name
                        : root.exportName + '.' + member.name,
                }
                : undefined;
        }
        if (!c.isIdentifier(node))
            return undefined;
        const symbol = this.symbol(node);
        if (!symbol || seen.has(symbol))
            return undefined;
        seen.add(symbol);
        const declarations = symbol.declarations ?? [];
        for (const declaration of declarations) {
            const binding = this.declarationBinding(declaration, seen);
            if (binding)
                return binding;
        }
        return undefined;
    }
    memberAccess(node) {
        const c = this.compiler;
        if (c.isPropertyAccessExpression(node))
            return { object: node.expression, name: node.name.text, location: node.name };
        if (!c.isElementAccessExpression(node))
            return undefined;
        const name = this.literal(node.argumentExpression);
        return name === undefined
            ? undefined
            : { object: node.expression, name, location: node.argumentExpression };
    }
    literal(expression) {
        const node = this.unwrap(expression);
        return node && this.compiler.isStringLiteralLike(node) ? node.text : undefined;
    }
    references(symbol, source) {
        const index = this.referenceIndex(source);
        const indexed = index.bySymbol.get(symbol);
        if (indexed)
            return indexed;
        const names = this.referenceNames(symbol);
        const references = names === undefined
            ? this.scanReferences(symbol, source)
            : [...names]
                .flatMap((name) => index.byName.get(name) ?? [])
                .toSorted((left, right) => left.order - right.order)
                .map(({ node }) => node)
                .filter((node) => this.symbol(node) === symbol);
        // Names narrow candidates; only raw symbol identity establishes a reference.
        index.bySymbol.set(symbol, references);
        return references;
    }
    argumentOwner(expression) {
        let node = expression;
        while (this.compiler.isExpression(node.parent) && this.unwrap(node.parent) === expression)
            node = node.parent;
        return node;
    }
}
