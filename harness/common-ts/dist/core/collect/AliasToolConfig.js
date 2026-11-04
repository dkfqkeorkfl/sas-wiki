import path from 'node:path';
import { loadCompiler } from './compiler.js';
export class AliasToolConfig {
    files;
    compiler = loadCompiler('Static alias configuration collection');
    modules = new Map();
    constructor(files) {
        this.files = files;
    }
    source(file) {
        const text = this.files.read(file);
        // The public single-file compiler reports parser errors without executing or loading imports.
        const syntax = this.compiler.transpileModule(text, {
            fileName: file,
            reportDiagnostics: true,
            compilerOptions: {
                target: this.compiler.ScriptTarget.ESNext,
                module: this.compiler.ModuleKind.ESNext,
            },
        });
        if (syntax.diagnostics?.some((diagnostic) => diagnostic.category === this.compiler.DiagnosticCategory.Error))
            throw new Error('The tool configuration contains invalid TypeScript syntax.');
        return this.compiler.createSourceFile(file, text, this.compiler.ScriptTarget.Latest, true);
    }
    readImport(statement, module, ancestors) {
        if (!this.compiler.isStringLiteral(statement.moduleSpecifier))
            throw new Error('Configuration imports must use literal module specifiers.');
        const specifier = statement.moduleSpecifier.text;
        const clause = statement.importClause;
        if (clause?.name)
            module.imports.set(clause.name.text, { file: specifier, name: 'default' });
        if (clause?.namedBindings && this.compiler.isNamedImports(clause.namedBindings))
            for (const binding of clause.namedBindings.elements)
                module.imports.set(binding.name.text, {
                    file: specifier,
                    name: binding.propertyName?.text ?? binding.name.text,
                });
        if (specifier.startsWith('.'))
            this.read(this.files.resolve(specifier, path.dirname(module.file)), [
                ...ancestors,
                module.file,
            ]);
    }
    readVariables(statement, module) {
        if (!(statement.declarationList.flags & this.compiler.NodeFlags.Const))
            throw new Error('Static configuration bindings must use const.');
        const isExported = statement.modifiers?.some((modifier) => modifier.kind === this.compiler.SyntaxKind.ExportKeyword);
        for (const declaration of statement.declarationList.declarations) {
            if (!this.compiler.isIdentifier(declaration.name) || !declaration.initializer)
                continue;
            module.locals.set(declaration.name.text, declaration.initializer);
            if (isExported)
                module.exports.set(declaration.name.text, declaration.initializer);
        }
    }
    readStatement(statement, module, ancestors) {
        if (this.compiler.isImportDeclaration(statement)) {
            this.readImport(statement, module, ancestors);
            return;
        }
        if (this.compiler.isVariableStatement(statement)) {
            this.readVariables(statement, module);
            return;
        }
        if (this.compiler.isExportAssignment(statement) && !statement.isExportEquals) {
            module.exports.set('default', statement.expression);
            return;
        }
        if (!this.compiler.isEmptyStatement(statement))
            throw new Error('Executable configuration statements are outside the static alias boundary.');
    }
    read(file, ancestors = []) {
        if (ancestors.includes(file))
            throw new Error('Static configuration imports must not be cyclic.');
        const cached = this.modules.get(file);
        if (cached)
            return cached;
        const source = this.source(file);
        const module = {
            file,
            locals: new Map(),
            imports: new Map(),
            exports: new Map(),
        };
        for (const statement of source.statements)
            this.readStatement(statement, module, ancestors);
        this.modules.set(file, module);
        for (const expression of [...module.locals.values(), ...module.exports.values()])
            this.checkInitialization(expression);
        return module;
    }
    checkInitialization(node) {
        // Function-valued settings are not run while constructing a static configuration object.
        if (this.compiler.isArrowFunction(node) || this.compiler.isFunctionExpression(node))
            return;
        if (this.compiler.isCallExpression(node) &&
            !this.officialCall(node, 'defineConfig', ['vite', 'vitest/config']) &&
            !this.officialCall(node, 'default', ['vite-tsconfig-paths']))
            throw new Error('Unknown configuration calls cannot prove static alias ownership.');
        if (this.compiler.isNewExpression(node) ||
            this.compiler.isDeleteExpression(node) ||
            this.compiler.isPostfixUnaryExpression(node) ||
            (this.compiler.isPrefixUnaryExpression(node) &&
                [this.compiler.SyntaxKind.PlusPlusToken, this.compiler.SyntaxKind.MinusMinusToken].includes(node.operator)) ||
            (this.compiler.isBinaryExpression(node) &&
                node.operatorToken.kind >= this.compiler.SyntaxKind.FirstAssignment &&
                node.operatorToken.kind <= this.compiler.SyntaxKind.LastAssignment))
            throw new Error('Configuration mutations cannot prove static alias ownership.');
        this.compiler.forEachChild(node, (child) => {
            this.checkInitialization(child);
        });
    }
    moduleFor(expression) {
        const module = this.modules.get(expression.getSourceFile().fileName);
        if (!module)
            throw new Error('Cannot determine the static expression source.');
        return module;
    }
    resolve(expression, ancestors = []) {
        if (ancestors.includes(expression))
            throw new Error('Static configuration values must not be cyclic.');
        if (this.compiler.isParenthesizedExpression(expression) ||
            this.compiler.isAsExpression(expression) ||
            this.compiler.isSatisfiesExpression(expression))
            return this.resolve(expression.expression, [...ancestors, expression]);
        if (!this.compiler.isIdentifier(expression))
            return expression;
        const module = this.moduleFor(expression);
        const local = module.locals.get(expression.text);
        if (local)
            return this.resolve(local, [...ancestors, expression]);
        const imported = module.imports.get(expression.text);
        if (imported?.file.startsWith('.')) {
            const target = this.read(this.files.resolve(imported.file, path.dirname(module.file)));
            const value = target.exports.get(imported.name);
            if (value)
                return this.resolve(value, [...ancestors, expression]);
        }
        throw new Error('An alias-related configuration value is not statically resolvable.');
    }
    officialCall(expression, name, packages) {
        if (!this.compiler.isIdentifier(expression.expression))
            return false;
        const imported = this.moduleFor(expression).imports.get(expression.expression.text);
        return imported !== undefined && imported.name === name && packages.includes(imported.file);
    }
    projectFiles(expression, basePath) {
        const projects = this.resolve(expression);
        if (!this.compiler.isArrayLiteralExpression(projects))
            throw new Error('tsconfigPaths projects must be explicit filenames.');
        return projects.elements.map((element) => {
            const filename = this.resolve(element);
            if (!this.compiler.isStringLiteralLike(filename))
                throw new Error('tsconfigPaths projects must be explicit filenames.');
            return this.files.resolve(filename.text, basePath);
        });
    }
    pluginReferences(expression, basePath) {
        const plugin = this.resolve(expression);
        if (!this.compiler.isCallExpression(plugin) ||
            !this.officialCall(plugin, 'default', ['vite-tsconfig-paths']))
            throw new Error('An unrecognized plugin may alter aliases.');
        if (plugin.arguments.length === 0)
            return [this.files.resolve('tsconfig.json', basePath)];
        if (plugin.arguments.length !== 1)
            throw new Error('Unsupported tsconfigPaths plugin arguments.');
        const options = this.object(plugin.arguments[0]);
        if (options.keys().some((key) => key !== 'projects'))
            throw new Error('Only explicit projects are supported in static tsconfigPaths plugin options.');
        const projects = options.get('projects');
        return projects
            ? this.projectFiles(projects, basePath)
            : [this.files.resolve('tsconfig.json', basePath)];
    }
    object(expression) {
        let resolved = this.resolve(expression);
        if (this.compiler.isCallExpression(resolved) &&
            this.officialCall(resolved, 'defineConfig', ['vite', 'vitest/config']) &&
            resolved.arguments.length === 1)
            resolved = this.resolve(resolved.arguments[0]);
        if (!this.compiler.isObjectLiteralExpression(resolved))
            throw new Error('Alias configuration must be a static object or official defineConfig object.');
        const properties = new Map();
        for (const property of resolved.properties) {
            if (this.compiler.isSpreadAssignment(property)) {
                for (const [key, value] of this.object(property.expression))
                    properties.set(key, value);
            }
            else if (this.compiler.isShorthandPropertyAssignment(property))
                properties.set(property.name.text, property.name);
            else if (this.compiler.isPropertyAssignment(property) &&
                (this.compiler.isIdentifier(property.name) ||
                    this.compiler.isStringLiteral(property.name) ||
                    this.compiler.isNumericLiteral(property.name)))
                properties.set(property.name.text, property.initializer);
            else
                throw new Error('Computed keys and methods are unsupported in alias-related objects.');
        }
        return properties;
    }
    // eslint-disable-next-line sonarjs/function-return-type -- [approval:alias-json-value-union] Static JSON projection preserves the JSON value union.
    value(expression) {
        const resolved = this.resolve(expression);
        if (this.compiler.isStringLiteralLike(resolved))
            return resolved.text;
        if (this.compiler.isNumericLiteral(resolved))
            return Number(resolved.text);
        if (resolved.kind === this.compiler.SyntaxKind.TrueKeyword)
            return true;
        if (resolved.kind === this.compiler.SyntaxKind.FalseKeyword)
            return false;
        // eslint-disable-next-line unicorn/no-null -- [approval:alias-json-null-value] JSON null is data and must remain distinct from a missing value.
        if (resolved.kind === this.compiler.SyntaxKind.NullKeyword)
            return null;
        if (this.compiler.isArrayLiteralExpression(resolved))
            return resolved.elements.map((element) => this.value(element));
        const object = {};
        for (const [key, value] of this.object(resolved))
            object[key] = this.value(value);
        return object;
    }
    root(file) {
        const expression = this.read(file).exports.get('default');
        if (!expression)
            throw new Error('The tool must have a static default configuration export.');
        return this.object(expression);
    }
    plugins(expression, basePath) {
        const resolved = this.resolve(expression);
        if (!this.compiler.isArrayLiteralExpression(resolved))
            throw new Error('Alias plugins must be a static array.');
        return resolved.elements.flatMap((element) => this.pluginReferences(element, basePath));
    }
}
