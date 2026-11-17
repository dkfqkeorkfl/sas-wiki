import { sourceScanShellWords } from './sourceScanGit.js';
import { parseSourceSyntax } from './sourceSyntax.js';
import { collectCopyWrapperInvocations, copyWrapperArguments } from './suppressionCopy.js';
import { isPlainRecord } from '../pure/grants.js';
import { repositoryDiagnostic, repositoryResult } from '../pure/repositoryValidation.js';
const executables = {
    eslint: 'eslint',
    stylelint: 'stylelint',
    secretlint: 'secretlint',
    vitest: 'vitest',
    stryker: 'stryker',
    jscpd: 'jscpd',
    knip: 'knip',
    typescript: 'tsc',
};
const gates = new Set(['lint', 'typecheck', 'test', 'coverage', 'mutation', 'report']);
const packageManagers = new Set(['pnpm', 'npm', 'yarn', 'bun']);
function isPackageCommand(name, words, kind) {
    return !!name && packageManagers.has(name) && words[1] === kind;
}
function isVisibleAnalyzerToken(word, executable) {
    return word.split(/[\s;&|<>$`'"[\]()]+/u).some((part) => part.split('/').at(-1) === executable);
}
function doesLiteralRevealAnalyzer(word, executable, pending) {
    if (word.length > 16_384)
        return isVisibleAnalyzerToken(word, executable);
    const prefix = word.split(/[;&|<>$`]/u, 1)[0].trim();
    const full = sourceScanShellWords(word);
    if (!full && isVisibleAnalyzerToken(word, executable))
        return true;
    const nested = full ?? sourceScanShellWords(prefix);
    if (!nested)
        return isVisibleAnalyzerToken(word, executable);
    if (nested.length !== 1 || nested[0] !== word)
        pending.push(nested);
    return false;
}
function isRelatedAnalyzerLiteral(words, analyzer) {
    const executable = executables[analyzer];
    const pending = [words];
    const seen = new Set();
    while (pending.length > 0) {
        const current = pending.pop() ?? [];
        if (['echo', 'printf'].includes(current[0]?.split('/').at(-1) ?? ''))
            continue;
        if (current.some((word) => word.split('/').at(-1) === executable))
            return true;
        const key = JSON.stringify(current);
        if (seen.has(key))
            continue;
        if (seen.size >= 256)
            return [current, ...pending].some((group) => group.some((word) => isVisibleAnalyzerToken(word, executable)));
        seen.add(key);
        for (const word of current)
            if (doesLiteralRevealAnalyzer(word, executable, pending))
                return true;
    }
    return false;
}
const diagnostic = (file, message) => repositoryDiagnostic('suppression-invocations', 'input', file, message);
function invocation(caller, argv, failurePropagation) {
    return {
        analyzer: caller.analyzer,
        file: caller.file,
        cwd: caller.cwd,
        gate: caller.gate,
        policy: caller.policy,
        argv,
        failurePropagation,
    };
}
function analyzerInvocation(caller, argv, isSwallowed) {
    return repositoryResult([invocation(caller, argv, isSwallowed ? 'swallowed' : 'proven')], []);
}
function appendInvocationResult(result, invocations, diagnostics) {
    if (result.ok) {
        for (const row of result.value)
            invocations.push(row);
    }
    else {
        for (const row of result.diagnostics)
            diagnostics.push(row);
    }
}
function packageExecInvocation(caller, words, isSwallowed) {
    return words[2] === executables[caller.analyzer]
        ? analyzerInvocation(caller, words.slice(3), isSwallowed)
        : repositoryResult([], [diagnostic(caller.file, 'Unsupported package execution wrapper.')]);
}
function unsupportedPackageCommand(caller, name, words, seen, budget) {
    if (isRelatedAnalyzerLiteral(words, caller.analyzer))
        return repositoryResult([], [diagnostic(caller.file, 'Related execution wrapper is unsupported.')]);
    const related = wrappedPackageInvocation(caller, words, seen, budget);
    if (!related.ok)
        return related;
    if (related.value.length > 0)
        return repositoryResult([], [diagnostic(caller.file, 'Related execution wrapper is unsupported.')]);
    if (!name || !packageManagers.has(name) || ['--version', '--help', '-v', '-h'].includes(words[1]))
        return repositoryResult([], []);
    return repositoryResult([], [diagnostic(caller.file, 'Unsupported package command wrapper.')]);
}
function wrappedPackageInvocation(caller, words, seen, budget) {
    if (['echo', 'printf'].includes(words[0]?.split('/').at(-1) ?? ''))
        return repositoryResult([], []);
    for (let index = 1; index < words.length; index++) {
        const command = words.slice(index);
        if (!isPackageCommand(command[0]?.split('/').at(-1), command, 'run'))
            continue;
        const result = wordsInvocation(caller, command, false, new Set(seen), budget);
        if (!result.ok || result.value.length > 0)
            return result;
    }
    return repositoryResult([], []);
}
function packageRunScript(caller, words) {
    if (words.length !== 3)
        return {
            ok: false,
            diagnostics: [
                diagnostic(caller.file, 'Package run requires one script name without extra arguments.'),
            ],
        };
    const script = caller.scripts && Object.hasOwn(caller.scripts, words[2])
        ? caller.scripts[words[2]]
        : undefined;
    if (typeof script !== 'string')
        return {
            ok: false,
            diagnostics: [diagnostic(caller.file, 'Provide the static package script text.')],
        };
    const { words: scriptWords, isSwallowed } = shellWords(script);
    return scriptWords
        ? repositoryResult({ words: scriptWords, isSwallowed }, [])
        : {
            ok: false,
            diagnostics: [
                diagnostic(caller.file, 'Related shell command contains dynamic or unsupported syntax.'),
            ],
        };
}
function shellWords(text) {
    const isSwallowed = /\s\|\|\s(?:true|:)\s*$/u.test(text);
    const command = isSwallowed ? text.replace(/\s\|\|\s(?:true|:)\s*$/u, '') : text;
    return { words: sourceScanShellWords(command.trim()), isSwallowed };
}
function copyWrapperInvocation(caller, words, isSwallowed, seen, budget) {
    return collectCopyWrapperInvocations(caller.file, words, (command, isPreparation) => 
    // Preparations and the tool share ancestors, but each needs its own cycle tracking.
    wordsInvocation(caller, command, isSwallowed, new Set(seen), budget, isPreparation), !words.includes('--') && isRelatedAnalyzerLiteral(words, caller.analyzer));
}
function isInstallationPreparation(words) {
    const name = words[0]?.split('/').at(-1);
    if (name === 'pnpm')
        return words[1] === 'install' || words[1] === 'i';
    if (name === 'npm')
        return words[1] === 'install' || words[1] === 'ci';
    return name === 'yarn' && words[1] === 'install';
}
function wordsInvocation(caller, initialWords, isWrapperSwallowed, seen, budget, isPreparation = false) {
    if (isPreparation && isInstallationPreparation(initialWords))
        return repositoryResult([], []);
    let words = initialWords;
    while (!seen.has(JSON.stringify(words))) {
        if (--budget.remaining < 0)
            return repositoryResult([], [diagnostic(caller.file, 'Analyzer command expansion limit exceeded.')]);
        seen.add(JSON.stringify(words));
        const name = words.at(0)?.split('/').at(-1);
        if (name === executables[caller.analyzer])
            return analyzerInvocation(caller, words.slice(1), isWrapperSwallowed);
        const copyArguments = copyWrapperArguments(words);
        if (copyArguments)
            return copyWrapperInvocation(caller, copyArguments, isWrapperSwallowed, seen, budget);
        if (isPackageCommand(name, words, 'exec'))
            return packageExecInvocation(caller, words, isWrapperSwallowed);
        if (!isPackageCommand(name, words, 'run'))
            return unsupportedPackageCommand(caller, name, words, seen, budget);
        const script = packageRunScript(caller, words);
        if (!script.ok)
            return script;
        isWrapperSwallowed ||= script.value.isSwallowed;
        words = script.value.words;
    }
    return repositoryResult([], [diagnostic(caller.file, 'Package scripts contain a cycle.')]);
}
function shellInvocation(caller, budget) {
    const { words, isSwallowed } = shellWords(caller.text);
    return words
        ? wordsInvocation(caller, words, isSwallowed, new Set(), budget)
        : repositoryResult([], [diagnostic(caller.file, 'Related shell command contains dynamic or unsupported syntax.')]);
}
function isChildProcessApi(name) {
    return ['execFileSync', 'execSync', 'spawnSync'].includes(name);
}
function nativeImportBindings(compiler, moduleName, clause) {
    if (clause?.phaseModifier === compiler.SyntaxKind.TypeKeyword)
        return [];
    const named = clause?.namedBindings;
    if (!named ||
        moduleName !== 'node:child_process' ||
        clause.phaseModifier !== undefined ||
        clause.name ||
        !compiler.isNamedImports(named) ||
        named.elements.length === 0)
        return undefined;
    const runtimeBindings = named.elements.filter((element) => !element.isTypeOnly);
    return runtimeBindings.every((element) => isChildProcessApi(element.propertyName?.text ?? element.name.text))
        ? runtimeBindings
        : undefined;
}
function nodeImports(compiler, source, file) {
    const imports = new Map();
    const diagnostics = [];
    for (const statement of source.statements) {
        if (!compiler.isImportDeclaration(statement) ||
            !compiler.isStringLiteral(statement.moduleSpecifier))
            continue;
        const moduleName = statement.moduleSpecifier.text;
        if (moduleName !== 'node:child_process' && moduleName !== 'child_process')
            continue;
        const bindings = nativeImportBindings(compiler, moduleName, statement.importClause);
        if (!bindings) {
            diagnostics.push(diagnostic(file, 'Unsupported child_process import binding.'));
            continue;
        }
        for (const element of bindings) {
            const original = element.propertyName?.text ?? element.name.text;
            if (isChildProcessApi(original))
                imports.set(element.name.text, original);
        }
    }
    return repositoryResult(imports, diagnostics);
}
function isChildProcessRequire(compiler, node) {
    const moduleName = node.arguments.at(0);
    return (compiler.isIdentifier(node.expression) &&
        node.expression.text === 'require' &&
        !!moduleName &&
        compiler.isStringLiteral(moduleName) &&
        ['child_process', 'node:child_process'].includes(moduleName.text));
}
function isFailureExit(compiler, node) {
    if (compiler.isThrowStatement(node))
        return true;
    if (!compiler.isExpressionStatement(node) || !compiler.isCallExpression(node.expression))
        return false;
    const call = node.expression;
    const target = call.expression;
    const code = call.arguments.at(0);
    return (compiler.isPropertyAccessExpression(target) &&
        compiler.isIdentifier(target.expression) &&
        target.expression.text === 'process' &&
        target.name.text === 'exit' &&
        !!code &&
        compiler.isNumericLiteral(code) &&
        Number.isSafeInteger(Number(code.text)) &&
        Number(code.text) % 256 !== 0);
}
function failurePropagation(compiler, node, isThrown) {
    let failure = node;
    for (let ancestor = node.parent; ancestor.kind !== compiler.SyntaxKind.SourceFile; ancestor = ancestor.parent) {
        if (!compiler.isTryStatement(ancestor))
            continue;
        if (ancestor.finallyBlock)
            return 'unknown';
        if (!isThrown ||
            !ancestor.catchClause ||
            failure.pos < ancestor.tryBlock.pos ||
            failure.end > ancestor.tryBlock.end)
            continue;
        const first = ancestor.catchClause.block.statements.at(0);
        if (!first)
            return 'swallowed';
        if (!isFailureExit(compiler, first))
            return 'unknown';
        failure = first;
        isThrown = compiler.isThrowStatement(first);
    }
    return 'proven';
}
function isResultField(compiler, node, name, field) {
    return (compiler.isPropertyAccessExpression(node) &&
        compiler.isIdentifier(node.expression) &&
        node.expression.text === name &&
        node.name.text === field);
}
function failureGuards(compiler, node, name) {
    if (compiler.isBinaryExpression(node) &&
        node.operatorToken.kind === compiler.SyntaxKind.BarBarToken)
        return new Set([
            ...failureGuards(compiler, node.left, name),
            ...failureGuards(compiler, node.right, name),
        ]);
    if (isResultField(compiler, node, name, 'error'))
        return new Set(['error']);
    if (isResultField(compiler, node, name, 'signal'))
        return new Set(['signal']);
    if (compiler.isBinaryExpression(node) &&
        [
            compiler.SyntaxKind.ExclamationEqualsToken,
            compiler.SyntaxKind.ExclamationEqualsEqualsToken,
        ].includes(node.operatorToken.kind) &&
        isResultField(compiler, node.left, name, 'status') &&
        compiler.isNumericLiteral(node.right) &&
        Number(node.right.text) === 0)
        return new Set(['status']);
    return new Set();
}
function spawnPropagation(compiler, node) {
    const declaration = node.parent;
    if (!compiler.isVariableDeclaration(declaration) ||
        declaration.initializer !== node ||
        !compiler.isIdentifier(declaration.name))
        return 'unknown';
    const declarationList = declaration.parent;
    if (!compiler.isVariableDeclarationList(declarationList) ||
        declarationList.declarations.length !== 1)
        return 'unknown';
    const declarationStatement = declarationList.parent;
    if (!compiler.isVariableStatement(declarationStatement))
        return 'unknown';
    const scope = declarationStatement.parent;
    if (!compiler.isSourceFile(scope) && !compiler.isBlock(scope))
        return 'unknown';
    const next = scope.statements.at(scope.statements.indexOf(declarationStatement) + 1);
    if (!next || !compiler.isIfStatement(next))
        return 'unknown';
    const guards = failureGuards(compiler, next.expression, declaration.name.text);
    const body = compiler.isBlock(next.thenStatement)
        ? next.thenStatement.statements
        : [next.thenStatement];
    const failure = body.at(0);
    return failure !== undefined &&
        ['error', 'signal', 'status'].every((field) => guards.has(field)) &&
        isFailureExit(compiler, failure)
        ? failurePropagation(compiler, failure, compiler.isThrowStatement(failure))
        : 'unknown';
}
function isSafeNodeOption(compiler, property) {
    if (!compiler.isPropertyAssignment(property) ||
        (!compiler.isIdentifier(property.name) && !compiler.isStringLiteral(property.name)))
        return false;
    const { name, initializer } = property;
    if (name.text === 'shell')
        return initializer.kind === compiler.SyntaxKind.FalseKeyword;
    if (name.text === 'stdio')
        return (compiler.isStringLiteral(initializer) &&
            ['inherit', 'pipe', 'ignore'].includes(initializer.text));
    if (name.text === 'encoding')
        return compiler.isStringLiteral(initializer) && initializer.text === 'utf8';
    return false;
}
function nodeOptionsError(compiler, node, api, caller) {
    const index = api === 'execSync' ? 1 : 2;
    if (node.arguments.length > index + 1)
        return diagnostic(caller.file, 'Unsupported extra Node child_process arguments.');
    const options = node.arguments.at(index);
    if (!options)
        return undefined;
    if (!compiler.isObjectLiteralExpression(options) ||
        !options.properties.every((property) => isSafeNodeOption(compiler, property)))
        return diagnostic(caller.file, 'Node child_process options have an unverified execution effect.');
    return undefined;
}
function unsupportedNodeExecutable(compiler, node, executable, caller) {
    const argumentsNode = node.arguments.at(1);
    const literalArguments = argumentsNode && compiler.isArrayLiteralExpression(argumentsNode)
        ? argumentsNode.elements
            .map((element) => (compiler.isStringLiteral(element) ? element.text : undefined))
            .filter((argument) => argument !== undefined)
        : [];
    return repositoryResult([], isRelatedAnalyzerLiteral([executable, ...literalArguments], caller.analyzer)
        ? [diagnostic(caller.file, 'Related Node execution wrapper is unsupported.')]
        : []);
}
function nodeFact(compiler, node, imports, caller, budget) {
    if (!compiler.isIdentifier(node.expression))
        return repositoryResult([], []);
    const api = imports.get(node.expression.text);
    if (!api)
        return repositoryResult([], []);
    const executable = node.arguments.at(0);
    if (!executable || !compiler.isStringLiteral(executable))
        return repositoryResult([], [diagnostic(caller.file, 'Node analyzer executable is dynamic.')]);
    if (api === 'execSync') {
        const shell = shellInvocation({ ...caller, text: executable.text }, budget);
        if (!shell.ok)
            return shell;
        if (shell.value.length === 0)
            return shell;
        const optionsError = nodeOptionsError(compiler, node, api, caller);
        if (optionsError)
            return repositoryResult([], [optionsError]);
        const propagation = failurePropagation(compiler, node, true);
        return repositoryResult(shell.value.map((row) => ({
            ...row,
            failurePropagation: row.failurePropagation === 'swallowed' ? 'swallowed' : propagation,
        })), []);
    }
    if (executable.text.split('/').at(-1) !== executables[caller.analyzer])
        return unsupportedNodeExecutable(compiler, node, executable.text, caller);
    const optionsError = nodeOptionsError(compiler, node, api, caller);
    if (optionsError)
        return repositoryResult([], [optionsError]);
    const argumentsNode = node.arguments.at(1);
    if (!argumentsNode || !compiler.isArrayLiteralExpression(argumentsNode))
        return repositoryResult([], [diagnostic(caller.file, 'Node analyzer arguments are dynamic.')]);
    const argv = argumentsNode.elements.map((element) => compiler.isStringLiteral(element) ? element.text : undefined);
    if (!argv.every((element) => element !== undefined))
        return repositoryResult([], [diagnostic(caller.file, 'Node analyzer arguments are dynamic.')]);
    const propagation = api === 'spawnSync'
        ? spawnPropagation(compiler, node)
        : failurePropagation(compiler, node, true);
    return repositoryResult([invocation(caller, argv, propagation)], []);
}
function nodeInvocations(caller, budget) {
    const parsed = parseSourceSyntax({ file: caller.file, source: caller.text });
    if (!parsed.ok)
        return repositoryResult([], [
            diagnostic(caller.file, parsed.diagnostics[0]?.message ?? 'Source syntax could not be parsed.'),
        ]);
    const { compiler, sourceFile: source } = parsed.value;
    const resolvedImports = nodeImports(compiler, source, caller.file);
    if (!resolvedImports.ok)
        return repositoryResult([], resolvedImports.diagnostics);
    const imports = resolvedImports.value;
    const facts = [];
    const diagnostics = [];
    const visit = (node) => {
        if (budget.remaining < 0)
            return;
        if (compiler.isCallExpression(node)) {
            if (isChildProcessRequire(compiler, node))
                diagnostics.push(diagnostic(caller.file, 'CommonJS child_process caller is unsupported.'));
            else {
                const result = nodeFact(compiler, node, imports, caller, budget);
                appendInvocationResult(result, facts, diagnostics);
            }
        }
        compiler.forEachChild(node, visit);
    };
    visit(source);
    return repositoryResult(facts, diagnostics);
}
export function collectSuppressionInvocations(input) {
    const diagnostics = [];
    const invocations = [];
    if (!isPlainRecord(input) || !Array.isArray(input.callers))
        return repositoryResult({ invocations }, [diagnostic('', 'Provide callers.')]);
    const budget = { remaining: 1024 };
    for (const caller of input.callers) {
        if (!isPlainRecord(caller) ||
            typeof caller.analyzer !== 'string' ||
            !Object.hasOwn(executables, caller.analyzer) ||
            typeof caller.gate !== 'string' ||
            !gates.has(caller.gate) ||
            typeof caller.text !== 'string' ||
            typeof caller.file !== 'string' ||
            typeof caller.cwd !== 'string' ||
            !isPlainRecord(caller.policy) ||
            !Array.isArray(caller.policy.requiredArgv) ||
            caller.policy.requiredArgv.some((argument) => typeof argument !== 'string')) {
            diagnostics.push(diagnostic('', 'Invalid caller facts.'));
            continue;
        }
        let result;
        if (/\.[cm]?[jt]s$/u.test(caller.file))
            result = nodeInvocations(caller, budget);
        else if (caller.file.endsWith('package.json') || /\.(?:sh|bash)$/u.test(caller.file))
            result = shellInvocation(caller, budget);
        else
            result = repositoryResult([], []);
        appendInvocationResult(result, invocations, diagnostics);
        if (budget.remaining < 0)
            break;
    }
    return repositoryResult({ invocations }, diagnostics);
}
