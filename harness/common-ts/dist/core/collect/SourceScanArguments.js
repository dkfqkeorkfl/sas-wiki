import { sourceScanShellWords } from './sourceScanGit.js';
/**
 * Extract Class keeps static argv interpretation separate from effect propagation.
 * The active helper call context is shared without evaluating code.
 */
export class SourceScanArguments {
    bindings;
    helperCalls;
    constructor(bindings, helperCalls) {
        this.bindings = bindings;
        this.helperCalls = helperCalls;
    }
    isGitArgument(identifier) {
        const node = this.bindings.argumentOwner(identifier);
        const call = node.parent;
        if (!this.bindings.compiler.isCallExpression(call) || call.arguments[1] !== node)
            return false;
        const binding = this.bindings.imported(call.expression);
        return (binding?.module.replace(/^node:/u, '') === 'child_process' &&
            ['execFileSync', 'execFile', 'spawnSync', 'spawn'].includes(binding.exportName) &&
            this.bindings.literal(call.arguments[0]) === 'git');
    }
    arrayLiteral(node) {
        const result = [];
        for (const element of node.elements) {
            if (this.bindings.compiler.isSpreadElement(element)) {
                result.push(undefined);
                break;
            }
            result.push(this.bindings.literal(element));
        }
        return result;
    }
    forwardedArrays(parameter) {
        const c = this.bindings.compiler;
        const function_ = parameter.parent;
        if (!c.isFunctionDeclaration(function_) ||
            !function_.name ||
            !c.isSourceFile(function_.parent) ||
            function_.body?.statements.length !== 1)
            return undefined;
        const statement = function_.body.statements[0];
        if ((!c.isReturnStatement(statement) && !c.isExpressionStatement(statement)) ||
            !statement.expression ||
            !c.isCallExpression(statement.expression))
            return undefined;
        const symbol = this.bindings.symbol(function_.name);
        const parameterSymbol = this.bindings.symbol(parameter.name);
        if (!symbol ||
            !parameterSymbol ||
            this.bindings
                .references(parameterSymbol, function_.getSourceFile())
                .some((reference) => reference !== parameter.name && !this.isGitArgument(reference)))
            return undefined;
        const call = this.helperCalls.get(function_);
        if (call)
            return this.arrays(call.arguments[function_.parameters.indexOf(parameter)], call);
        if (function_.modifiers?.some((modifier) => modifier.kind === c.SyntaxKind.ExportKeyword))
            return undefined;
        const candidates = [];
        for (const reference of this.bindings.references(symbol, function_.getSourceFile())) {
            if (reference === function_.name)
                continue;
            if (!c.isCallExpression(reference.parent) || reference.parent.expression !== reference)
                return undefined;
            const argument = this.bindings.unwrap(reference.parent.arguments[function_.parameters.indexOf(parameter)]);
            if (!argument || !c.isArrayLiteralExpression(argument))
                return undefined;
            candidates.push(this.arrayLiteral(argument));
        }
        return candidates.length > 0 ? candidates : undefined;
    }
    appendArrayUses(symbol, declaration, call, values) {
        const c = this.bindings.compiler;
        for (const reference of this.bindings.references(symbol, declaration.getSourceFile())) {
            if (reference === declaration.name || this.isGitArgument(reference))
                continue;
            const access = reference.parent;
            if (!c.isPropertyAccessExpression(access) ||
                access.expression !== reference ||
                access.name.text !== 'push')
                return false;
            const append = access.parent;
            if (!c.isCallExpression(append) ||
                append.expression !== access ||
                !this.isStraightAppend(append, declaration, call))
                return false;
            if (append.pos < call.pos)
                for (const argument of append.arguments)
                    values.push(this.bindings.literal(argument));
        }
        return true;
    }
    isStraightAppend(append, declaration, call) {
        const c = this.bindings.compiler;
        const statement = append.parent;
        if (!c.isExpressionStatement(statement) || statement.expression !== append)
            return false;
        const declarationStatement = declaration.parent.parent;
        if (!c.isVariableStatement(declarationStatement) ||
            this.executionContainer(declaration) !== this.executionContainer(call))
            return false;
        const callStatement = c.findAncestor(call, (node) => c.isStatement(node));
        return (statement.parent === declarationStatement.parent && callStatement?.parent === statement.parent);
    }
    executionContainer(node) {
        const c = this.bindings.compiler;
        return c.findAncestor(node, (ancestor) => c.isFunctionLike(ancestor) ||
            c.isSourceFile(ancestor) ||
            c.isPropertyDeclaration(ancestor) ||
            c.isClassStaticBlockDeclaration(ancestor));
    }
    constantArray(symbol, declaration, call) {
        const c = this.bindings.compiler;
        if (!c.isVariableDeclaration(declaration) ||
            !c.isVariableDeclarationList(declaration.parent) ||
            (declaration.parent.flags & c.NodeFlags.Const) === 0)
            return undefined;
        const initializer = this.bindings.unwrap(declaration.initializer);
        if (!initializer || !c.isArrayLiteralExpression(initializer))
            return undefined;
        const statement = declaration.parent.parent;
        if (c.isVariableStatement(statement) &&
            statement.modifiers?.some((modifier) => modifier.kind === c.SyntaxKind.ExportKeyword))
            return undefined;
        const values = this.arrayLiteral(initializer);
        return this.appendArrayUses(symbol, declaration, call, values) ? values : undefined;
    }
    arrays(expression, call) {
        const c = this.bindings.compiler;
        const node = this.bindings.unwrap(expression);
        if (!node)
            return [[]];
        if (c.isArrayLiteralExpression(node))
            return [this.arrayLiteral(node)];
        if (!c.isIdentifier(node))
            return [undefined];
        const symbol = this.bindings.symbol(node);
        const declaration = symbol?.valueDeclaration;
        if (!symbol || !declaration)
            return [undefined];
        if (c.isParameter(declaration))
            return this.forwardedArrays(declaration) ?? [undefined];
        return [this.constantArray(symbol, declaration, call)];
    }
    shellPrefix(expression) {
        const node = this.bindings.unwrap(expression);
        if (!node)
            return undefined;
        if (this.bindings.compiler.isStringLiteralLike(node))
            return node.text;
        if (this.bindings.compiler.isTemplateExpression(node))
            return node.head.text;
        if (this.bindings.compiler.isBinaryExpression(node) &&
            node.operatorToken.kind === this.bindings.compiler.SyntaxKind.PlusToken)
            return this.shellPrefix(node.left);
        return undefined;
    }
    shellCandidates(expression) {
        const prefix = this.shellPrefix(expression);
        if (prefix === undefined)
            return undefined;
        const literal = this.bindings.literal(expression);
        const words = literal === undefined ? undefined : sourceScanShellWords(literal);
        if (words?.[0] !== 'git' && !/^git(?:\s|$)/u.test(prefix))
            return undefined;
        return [words?.[0] === 'git' ? words.slice(1) : undefined];
    }
    shellOptions(expression) {
        const c = this.bindings.compiler;
        const options = this.bindings.unwrap(expression);
        if (!options)
            return 'direct';
        if (!c.isObjectLiteralExpression(options))
            return 'unknown';
        let mode = 'direct';
        for (const property of options.properties) {
            if (c.isSpreadAssignment(property)) {
                mode = 'unknown';
                continue;
            }
            const name = this.staticPropertyName(property.name);
            if (name === undefined)
                mode = 'unknown';
            else if (name === 'shell')
                mode = this.shellProperty(property);
        }
        return mode;
    }
    staticPropertyName(name) {
        const c = this.bindings.compiler;
        if (c.isComputedPropertyName(name))
            return this.bindings.literal(name.expression);
        return c.isIdentifier(name) || c.isStringLiteralLike(name) || c.isNumericLiteral(name)
            ? name.text
            : undefined;
    }
    shellProperty(property) {
        if (!this.bindings.compiler.isPropertyAssignment(property))
            return 'unknown';
        const shell = this.bindings.unwrap(property.initializer);
        if (shell?.kind === this.bindings.compiler.SyntaxKind.FalseKeyword)
            return 'direct';
        return shell?.kind === this.bindings.compiler.SyntaxKind.TrueKeyword ||
            this.bindings.literal(shell) !== undefined
            ? 'shell'
            : 'unknown';
    }
    processCandidates(call, binding) {
        if (['execSync', 'exec'].includes(binding.exportName))
            return this.shellCandidates(call.arguments[0]);
        if (!['execFileSync', 'execFile', 'spawnSync', 'spawn'].includes(binding.exportName) ||
            this.bindings.literal(call.arguments[0]) !== 'git')
            return undefined;
        const candidates = this.arrays(call.arguments[1], call);
        const mode = this.shellOptions(call.arguments[2]);
        if (mode === 'direct')
            return candidates;
        if (mode === 'unknown')
            return [undefined];
        return candidates.map((values) => values?.every((value) => value !== undefined)
            ? sourceScanShellWords(values.join(' '))
            : undefined);
    }
}
