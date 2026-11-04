import { readFileSync } from 'node:fs';
import { explicitRuleDiagnostic, validateExplicitRulePolicy, } from '../pure/explicitRuleValidation.js';
import { createValidator, schemaDiagnostics } from '../pure/validation.js';
import { isExactRepositoryPath } from '../pure/repositoryValidation.js';
import { parseSourceSyntax } from './sourceSyntax.js';
import { explicitApplicability, explicitProperty, explicitPropertyName, explicitRuleSyntax, exportedExplicitBlocks, hasAmbiguousExplicitProperties, hasUnsafeExplicitReferences, resolveExplicitExpression, } from './explicitRuleSyntax.js';
const hasInput = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['policy', 'source', 'fileName', 'targetFiles'],
    properties: {
        policy: {},
        source: { type: 'string' },
        fileName: { type: 'string', minLength: 1 },
        targetFiles: {
            type: 'array',
            minItems: 1,
            uniqueItems: true,
            items: { type: 'string', minLength: 1 },
        },
    },
});
export function loadExplicitRulePolicy(file) {
    try {
        const input = JSON.parse(readFileSync(file, 'utf8'));
        const result = validateExplicitRulePolicy(input);
        return result.ok
            ? result
            : {
                ok: false,
                diagnostics: result.diagnostics.map((row) => ({
                    ...row,
                    path: `${String(file)}${row.path}`,
                })),
            };
    }
    catch {
        return {
            ok: false,
            diagnostics: [
                explicitRuleDiagnostic('file', String(file), 'Read a valid explicit-rule policy JSON file.'),
            ],
        };
    }
}
function hasExplicitSeverity(expression, syntax) {
    const { compiler } = syntax;
    let value = resolveExplicitExpression(expression, syntax);
    if (!value)
        return false;
    if (compiler.isArrayLiteralExpression(value))
        value =
            value.elements.length > 0 ? resolveExplicitExpression(value.elements[0], syntax) : undefined;
    return (value !== undefined &&
        ((compiler.isStringLiteral(value) && ['off', 'warn', 'error'].includes(value.text)) ||
            (compiler.isNumericLiteral(value) && [0, 1, 2].includes(Number(value.text)))));
}
function ruleName(entry, block, syntax) {
    if (entry.plugin === 'eslint')
        return entry.rule;
    const expression = explicitProperty(block, 'plugins', syntax);
    const plugins = expression && resolveExplicitExpression(expression, syntax);
    if (!plugins ||
        !syntax.compiler.isObjectLiteralExpression(plugins) ||
        hasAmbiguousExplicitProperties(plugins, syntax))
        return undefined;
    const names = plugins.properties.flatMap((property) => {
        if (!syntax.compiler.isPropertyAssignment(property) &&
            !syntax.compiler.isShorthandPropertyAssignment(property))
            return [];
        const name = explicitPropertyName(property.name, syntax.compiler);
        const binding = syntax.compiler.isPropertyAssignment(property)
            ? property.initializer
            : property.name;
        return name &&
            syntax.compiler.isIdentifier(binding) &&
            syntax.providers.get(binding.text) === entry.plugin
            ? [name]
            : [];
    });
    return names.length === 1 ? `${names[0]}/${entry.rule}` : undefined;
}
function observe(entry, blocks, targets, syntax) {
    const { compiler } = syntax;
    const named = blocks.filter((block) => {
        const name = explicitProperty(block, 'name', syntax);
        const value = name && resolveExplicitExpression(name, syntax);
        return value && compiler.isStringLiteral(value) && value.text === entry.scope;
    });
    const observation = {
        scope: entry.scope,
        plugin: entry.plugin,
        rule: entry.rule,
        blockCount: named.length,
        applicable: false,
        declared: false,
    };
    if (named.length !== 1)
        return observation;
    const block = named[0];
    const selected = ['name', 'files', 'ignores', 'rules', 'plugins']
        .map((key) => explicitProperty(block, key, syntax))
        .filter((expression) => expression !== undefined);
    if (hasUnsafeExplicitReferences([block, ...selected], syntax))
        return {
            ...observation,
            limitation: 'Keep selected configuration values and their containers in immutable const initializers, direct exports or defineConfig arguments; avoid mutations, member aliases and calls that expose them.',
        };
    if (hasAmbiguousExplicitProperties(block, syntax))
        return {
            ...observation,
            limitation: 'Use an unambiguous named block without spreads, computed keys or accessors.',
        };
    const applicable = explicitApplicability(block, targets, syntax);
    if (applicable === undefined)
        return {
            ...observation,
            limitation: 'Use literal string arrays (or same-file constants) for files/ignores and omit basePath or use import.meta.dirname.',
        };
    observation.applicable = applicable;
    const name = ruleName(entry, block, syntax);
    if (!name)
        return {
            ...observation,
            limitation: 'Register this provider directly in the named block plugins using an imported package binding.',
        };
    const expression = explicitProperty(block, 'rules', syntax);
    if (!expression)
        return observation;
    const rules = resolveExplicitExpression(expression, syntax);
    if (!rules ||
        !compiler.isObjectLiteralExpression(rules) ||
        hasAmbiguousExplicitProperties(rules, syntax))
        return {
            ...observation,
            limitation: 'Use a direct rules object (or same-file constant) without spreads, computed keys or accessors.',
        };
    const setting = explicitProperty(rules, name, syntax);
    if (!setting)
        return observation;
    if (hasUnsafeExplicitReferences([setting], syntax))
        return {
            ...observation,
            limitation: 'Keep the selected rule setting immutable without mutations or escaped aliases.',
        };
    if (!hasExplicitSeverity(setting, syntax))
        return {
            ...observation,
            limitation: 'Use a literal off, warn, error, 0, 1 or 2 severity, optionally in an array or same-file constant.',
        };
    return { ...observation, declared: true };
}
export function collectExplicitRules(input) {
    return Promise.resolve(collect(input));
}
function collect(input) {
    if (!hasInput(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasInput.errors, 'common-ts/explicit-rules'),
        };
    const policy = validateExplicitRulePolicy(input.policy);
    if (!policy.ok)
        return policy;
    if (!input.targetFiles.every(isExactRepositoryPath))
        return {
            ok: false,
            diagnostics: [
                explicitRuleDiagnostic('targets', '/targetFiles', 'Supply exact paths relative to the configuration directory.'),
            ],
        };
    const parsed = parseSourceSyntax({ file: input.fileName, source: input.source });
    if (!parsed.ok)
        return parsed;
    const syntax = explicitRuleSyntax(parsed.value);
    const blocks = exportedExplicitBlocks(syntax);
    return {
        ok: true,
        value: {
            policy: policy.value,
            observations: policy.value.rules.map((entry) => observe(entry, blocks, input.targetFiles, syntax)),
        },
    };
}
