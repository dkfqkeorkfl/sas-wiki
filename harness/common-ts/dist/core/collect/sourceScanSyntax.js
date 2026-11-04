import path from 'node:path';
import { repositoryDiagnostic, repositoryResult } from '../pure/repositoryValidation.js';
import { compareText } from '../pure/validation.js';
import { classifySourceScanGit } from './sourceScanGit.js';
import { SourceScanArguments } from './SourceScanArguments.js';
import { SourceScanBindings, } from './SourceScanBindings.js';
import { isProjectSpecifier } from './sourceScanProject.js';
const freshEffect = () => ({
    reasons: new Set(),
    paths: new Set(),
    collects: false,
    readsUnknownFile: false,
});
function mergeEffect(target, source) {
    for (const reason of source.reasons)
        target.reasons.add(reason);
    for (const file of source.paths)
        target.paths.add(file);
    target.collects ||= source.collects;
    target.readsUnknownFile ||= source.readsUnknownFile;
}
class SourceScanAnalysis {
    compiler;
    program;
    files;
    basePath;
    contracts;
    bindings;
    arguments;
    diagnostics = [];
    helperCalls = new Map();
    constructor(compiler, program, files, basePath, contracts) {
        this.compiler = compiler;
        this.program = program;
        this.files = files;
        this.basePath = basePath;
        this.contracts = contracts;
        this.bindings = new SourceScanBindings(compiler, program);
        this.arguments = new SourceScanArguments(this.bindings, this.helperCalls);
    }
    gitCall(call, binding, effect) {
        if (binding.module.replace(/^node:/u, '') !== 'child_process')
            return;
        const candidates = this.arguments.processCandidates(call, binding);
        if (!candidates)
            return;
        for (const candidate of candidates) {
            const classified = classifySourceScanGit(candidate);
            if (classified.readsText)
                effect.reasons.add('Git source text output');
            if (classified.unresolved)
                effect.reasons.add('Unresolved Git arguments: conservative source read');
            effect.collects ||= classified.collectsFiles;
        }
    }
    declarationEffect(declaration, active, call) {
        const c = this.compiler;
        if ((c.isFunctionDeclaration(declaration) || c.isMethodDeclaration(declaration)) &&
            declaration.body) {
            if (!call || !c.isFunctionDeclaration(declaration))
                return this.scan(declaration.body, true, active);
            const previous = this.helperCalls.get(declaration);
            this.helperCalls.set(declaration, call);
            try {
                return this.scan(declaration.body, true, active);
            }
            finally {
                if (previous)
                    this.helperCalls.set(declaration, previous);
                else
                    this.helperCalls.delete(declaration);
            }
        }
        if (!c.isVariableDeclaration(declaration))
            return freshEffect();
        const initializer = this.bindings.unwrap(declaration.initializer);
        if (!initializer)
            return freshEffect();
        return c.isArrowFunction(initializer) || c.isFunctionExpression(initializer)
            ? this.scan(initializer.body, true, active)
            : this.helper(initializer, active, call);
    }
    helper(expression, active, call) {
        const node = this.bindings.unwrap(expression);
        const effect = freshEffect();
        if (!node)
            return effect;
        const member = this.bindings.memberAccess(node);
        const namespace = member ? this.projectNamespaceTarget(member) : undefined;
        const symbol = namespace
            ? namespace.symbol
            : this.bindings.target(this.bindings.symbol(member?.location ?? node));
        const declarations = symbol?.declarations ?? [];
        for (const declaration of declarations) {
            // JSON bindings are data, so they do not contribute executable helper effects.
            if (active.has(declaration) || path.extname(declaration.getSourceFile().fileName) === '.json')
                continue;
            if (!this.files.has(declaration.getSourceFile().fileName)) {
                this.checkHelperSnapshot(expression, declaration);
                continue;
            }
            active.add(declaration);
            mergeEffect(effect, this.declarationEffect(declaration, active, call));
            active.delete(declaration);
        }
        return effect;
    }
    projectNamespaceTarget(member) {
        const namespace = this.projectNamespace(member.object);
        if (!namespace)
            return undefined;
        const owner = namespace.source;
        if (!this.files.has(owner.fileName)) {
            this.diagnostics.push(repositoryDiagnostic('source-scan', 'helper-snapshot', owner.fileName, 'The requested project namespace is outside the validated tracked snapshot.'));
            return { symbol: undefined };
        }
        const symbol = this.bindings.target(this.bindings.checker.getPropertyOfType(namespace.type, member.name));
        if (!symbol?.declarations?.length)
            this.diagnostics.push(repositoryDiagnostic('source-scan', 'binding', member.object.getSourceFile().fileName, `Cannot resolve requested project namespace binding ${member.name} from ${owner.fileName}.`));
        return { symbol };
    }
    projectNamespace(expression) {
        const type = this.bindings.checker.getTypeAtLocation(expression);
        const namespace = this.bindings.target(type.getSymbol());
        const source = !namespace || (namespace.flags & this.compiler.SymbolFlags.Module) === 0
            ? undefined
            : namespace.declarations
                ?.map((declaration) => declaration.getSourceFile())
                .find((candidate) => path.extname(candidate.fileName) !== '.json' &&
                (this.files.has(candidate.fileName) ||
                    (!candidate.isDeclarationFile &&
                        !this.program.isSourceFileFromExternalLibrary(candidate))));
        return source ? { source, type } : undefined;
    }
    checkHelperSnapshot(expression, declaration) {
        const binding = this.bindings.imported(expression);
        if (!binding || !isProjectSpecifier(binding.module, this.program.getCompilerOptions()))
            return;
        this.diagnostics.push(repositoryDiagnostic('source-scan', 'helper-snapshot', declaration.getSourceFile().fileName, `The requested helper binding ${binding.exportName} from ${binding.module} is outside the validated tracked snapshot.`));
    }
    lintFiles(call) {
        const c = this.compiler;
        if (!c.isPropertyAccessExpression(call.expression) || call.expression.name.text !== 'lintFiles')
            return false;
        const object = this.bindings.unwrap(call.expression.expression);
        if (!object || !c.isIdentifier(object))
            return false;
        const declaration = this.bindings.symbol(object)?.valueDeclaration;
        const initializer = declaration && c.isVariableDeclaration(declaration)
            ? this.bindings.unwrap(declaration.initializer)
            : undefined;
        return (!!initializer &&
            c.isNewExpression(initializer) &&
            this.bindings.imported(initializer.expression)?.module === 'eslint' &&
            this.bindings.imported(initializer.expression)?.exportName === 'ESLint');
    }
    hasOnlyDirectCalls(name) {
        const symbol = this.bindings.symbol(name);
        if (!symbol)
            return false;
        const references = this.bindings
            .references(symbol, name.getSourceFile())
            .filter((reference) => reference !== name);
        return (references.length > 0 &&
            references.every((reference) => {
                const node = this.bindings.argumentOwner(reference);
                return this.compiler.isCallExpression(node.parent) && node.parent.expression === node;
            }));
    }
    dataImportPath(literal) {
        const jsonSource = this.bindings
            .target(this.bindings.symbol(literal))
            ?.declarations?.map((declaration) => declaration.getSourceFile())
            .find((source) => path.extname(source.fileName) === '.json');
        if (jsonSource)
            return jsonSource.fileName;
        const specifier = literal.text;
        if (!/\.(?:json|css|html|md)$|\?raw$/u.test(specifier))
            return undefined;
        if (!specifier.startsWith('.'))
            return path.posix.normalize(specifier);
        const directory = path.dirname(literal.getSourceFile().fileName);
        const filename = specifier.replace(/\?raw$/u, '');
        return path.resolve(directory, filename);
    }
    importEffect(node, effect, active) {
        const c = this.compiler;
        if (node.importClause?.phaseModifier === c.SyntaxKind.TypeKeyword ||
            !c.isStringLiteralLike(node.moduleSpecifier))
            return;
        const specifier = node.moduleSpecifier.text;
        const filename = this.dataImportPath(node.moduleSpecifier);
        if (filename !== undefined)
            effect.paths.add(filename);
        if (specifier.endsWith('?raw'))
            effect.reasons.add('Raw source import');
        const bindings = node.importClause?.namedBindings;
        if (bindings && c.isNamedImports(bindings))
            for (const binding of bindings.elements)
                if (!binding.isTypeOnly && !this.hasOnlyDirectCalls(binding.name))
                    mergeEffect(effect, this.helper(binding.name, active));
        if (node.importClause?.name && !this.hasOnlyDirectCalls(node.importClause.name))
            mergeEffect(effect, this.helper(node.importClause.name, active));
    }
    isJsonDataRead(node) {
        const c = this.compiler;
        const parse = node.parent;
        if (!c.isCallExpression(parse) ||
            parse.arguments[0] !== node ||
            !c.isPropertyAccessExpression(parse.expression) ||
            parse.expression.name.text !== 'parse')
            return false;
        const object = parse.expression.expression;
        // This program omits default libraries; a lexical JSON binding is a custom parser.
        return c.isIdentifier(object) && object.text === 'JSON' && !this.bindings.symbol(object);
    }
    filesystemEffect(node, binding, effect, isHelper) {
        if (!/^fs(?:\/promises)?$/u.test(binding.module.replace(/^node:/u, '')))
            return;
        if (['readdir', 'readdirSync', 'glob', 'globSync', 'promises.readdir', 'promises.glob'].includes(binding.exportName))
            effect.collects = true;
        if (!['readFile', 'readFileSync', 'promises.readFile'].includes(binding.exportName))
            return;
        const file = this.bindings.literal(node.arguments[0]);
        const isUnknownTextRead = file === undefined && !this.isJsonDataRead(node);
        effect.readsUnknownFile ||= isUnknownTextRead;
        if (file && /\.(?:[cm]?[jt]sx?|css|html|md|json)$/u.test(file))
            effect.paths.add(path.resolve(this.basePath, file));
        if ((isHelper && isUnknownTextRead) || (file && /\.(?:[cm]?[jt]sx?|css|html|md)$/u.test(file)))
            effect.reasons.add('Filesystem source text read');
    }
    contractEffect(binding, effect) {
        for (const contract of this.contracts) {
            if (contract.module !== binding.module || contract.exportName !== binding.exportName)
                continue;
            if (contract.textRead)
                effect.reasons.add('Reader contract ' + contract.module + '#' + binding.exportName);
            effect.collects ||= contract.collectsFiles;
        }
    }
    callEffect(node, effect, isHelper, active) {
        const binding = this.bindings.imported(node.expression);
        if (binding) {
            this.filesystemEffect(node, binding, effect, isHelper);
            this.contractEffect(binding, effect);
            this.gitCall(node, binding, effect);
        }
        if (this.lintFiles(node)) {
            effect.reasons.add('ESLint lintFiles source read');
            effect.collects = true;
        }
        mergeEffect(effect, this.helper(node.expression, active, node));
    }
    namespaceValueEffect(node, effect, active) {
        const owner = this.bindings.argumentOwner(node);
        // Direct calls retain their argv context; escaped values have an unknown caller.
        if (this.compiler.isCallExpression(owner.parent) && owner.parent.expression === owner)
            return;
        const member = this.bindings.memberAccess(node);
        if (!member || !this.projectNamespace(member.object))
            return;
        mergeEffect(effect, this.helper(node, active));
    }
    scan(root, isHelper, active = new Set()) {
        const c = this.compiler;
        const effect = freshEffect();
        const visit = (node) => {
            if (c.isImportDeclaration(node))
                this.importEffect(node, effect, active);
            if (c.isCallExpression(node))
                this.callEffect(node, effect, isHelper, active);
            if (c.isPropertyAccessExpression(node) || c.isElementAccessExpression(node))
                this.namespaceValueEffect(node, effect, active);
            c.forEachChild(node, visit);
        };
        visit(root);
        if (effect.readsUnknownFile && effect.collects)
            effect.reasons.add('Filesystem read with repository file collection');
        effect.collects ||= effect.paths.size >= 2;
        return effect;
    }
}
export function sourceScanSyntaxFacts(input) {
    const analysis = new SourceScanAnalysis(input.compiler, input.program, input.files, input.basePath, input.readerContracts);
    const effect = analysis.scan(input.sourceFile, false);
    return repositoryResult({
        file: input.file,
        textReadReasons: [...effect.reasons].toSorted(compareText),
        collectsFiles: effect.collects,
    }, analysis.diagnostics);
}
