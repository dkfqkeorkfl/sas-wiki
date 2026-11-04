import { isExactRepositoryPath, repositoryDiagnostic, repositoryResult, } from './repositoryValidation.js';
const analyzers = new Set([
    'eslint',
    'stylelint',
    'secretlint',
    'vitest',
    'stryker',
    'jscpd',
    'knip',
    'typescript',
]);
const gates = new Set([
    'lint',
    'typecheck',
    'test',
    'coverage',
    'mutation',
    'report',
]);
const valueOptions = new Set([
    '--project',
    '--config',
    '--suppress-rule',
    '--suppressions-location',
    '--suppress-location',
    '--ignore-path',
    '--ignore-pattern',
    '--rcfile',
    '--output',
    '--min-tokens',
    '--threshold',
    '--mutate',
    '--testNamePattern',
    '--max-issues',
    '--max-warnings',
    '--rule',
    '--ext',
    '--coverage.enabled',
    '--strict',
    '--noCheck',
    '--skipLibCheck',
    '--dryRunOnly',
    '--ignoreStatic',
    '--allowEmpty',
    '--allowOnly',
    '--passWithNoTests',
    '--dangerouslyIgnoreUnhandledErrors',
]);
const booleans = new Set([
    '--strict',
    '--noCheck',
    '--skipLibCheck',
    '--dryRunOnly',
    '--ignoreStatic',
    '--allowEmpty',
    '--allowOnly',
    '--passWithNoTests',
    '--dangerouslyIgnoreUnhandledErrors',
    '--coverage.enabled',
    '--suppress-all',
    '--suppress',
    '--pass-on-unpruned-suppressions',
    '--no-exit-code',
    '--no-inline-config',
    '--no-ignore',
    '--no-warn-ignored',
    '--ignore-disables',
]);
const aliases = { '-p': '--project' };
const forbiddenNames = {
    knip: new Set(['--no-hints']),
    stryker: new Set(['--excludedMutations']),
};
const weaken = {
    eslint: {
        '--suppress-all': ['lint'],
        '--suppress-rule': ['lint'],
        '--suppressions-location': ['lint'],
        '--pass-on-unpruned-suppressions': ['lint'],
        '--ignore-pattern': ['lint'],
    },
    stylelint: {
        '--suppress': ['lint'],
        '--suppress-location': ['lint'],
        '--ignore-path': ['lint'],
        '--ignore-pattern': ['lint'],
        '--quiet': ['lint'],
    },
    secretlint: { '--output': ['lint'], '--ignore-path': ['lint'], '--rcfile': ['lint'] },
    vitest: {
        '--allowOnly': ['test'],
        '--passWithNoTests': ['test'],
        '--dangerouslyIgnoreUnhandledErrors': ['test'],
        '--coverage.enabled': ['coverage'],
    },
    stryker: {
        '--dryRunOnly': ['mutation'],
        '--ignoreStatic': ['mutation'],
        '--allowEmpty': ['mutation'],
        '--mutate': ['mutation'],
    },
    jscpd: {
        '--ignore': ['report'],
        '--ignore-pattern': ['report'],
        '--min-tokens': ['report'],
        '--threshold': ['report'],
    },
    knip: { '--no-exit-code': ['report'], '--max-issues': ['report'] },
    typescript: {
        '--noCheck': ['typecheck'],
        '--skipLibCheck': ['typecheck'],
        '--strict': ['typecheck'],
    },
};
const invocationDiagnostic = (kind, file, message) => repositoryDiagnostic('suppression-invocations', kind, file, message);
function readOption(argv, index) {
    const token = argv[index];
    const equal = token.indexOf('=');
    const rawName = equal === -1 ? token : token.slice(0, equal);
    const name = aliases[rawName] ?? rawName;
    let value = equal === -1 ? undefined : token.slice(equal + 1);
    if (value === undefined && valueOptions.has(name) && index + 1 < argv.length) {
        const next = argv[index + 1];
        if (!next.startsWith('-')) {
            value = next;
            index++;
        }
    }
    return { name, value: value ?? 'true', hasValue: value !== undefined, index };
}
function isVitestSubcommand(analyzer, index, token) {
    return analyzer === 'vitest' && index === 1 && ['run', 'watch', 'related'].includes(token);
}
function isTarget(token, isSeparator) {
    return isSeparator || (token !== '--' && !token.startsWith('-'));
}
function isInvalidNumericOption(name, value) {
    return (['--min-tokens', '--threshold', '--max-issues'].includes(name) &&
        (!/^\d+(?:\.\d+)?$/u.test(value) || !Number.isFinite(Number(value))));
}
function isMissingValue(name, hasValue) {
    return !hasValue && valueOptions.has(name) && !booleans.has(name);
}
function parse(argv, analyzer) {
    const options = new Map();
    const targets = [];
    const diagnostics = [];
    let isSeparator = false;
    let index = 0;
    while (index < argv.length) {
        const token = argv[index];
        index++;
        if (/[$`]/u.test(token)) {
            diagnostics.push('Dynamic argument.');
            continue;
        }
        if (isVitestSubcommand(analyzer, index, token))
            continue;
        if (isTarget(token, isSeparator)) {
            targets.push(token);
            continue;
        }
        if (token === '--') {
            isSeparator = true;
            continue;
        }
        const parsed = readOption(argv, index - 1);
        const { name, value } = parsed;
        index = parsed.index + 1;
        if (forbiddenNames[analyzer]?.has(name))
            diagnostics.push(`Unsupported ${analyzer} option ${name}.`);
        if (isMissingValue(name, parsed.hasValue))
            diagnostics.push(`Missing value for ${name}.`);
        if (isInvalidNumericOption(name, value))
            diagnostics.push(`Invalid numeric value for ${name}.`);
        options.set(name, [...(options.get(name) ?? []), value]);
    }
    return { options, targets, diagnostics };
}
function isEnabled(value) {
    return value !== undefined && value !== 'false';
}
function isViolation(analyzer, gate, name, value) {
    if (!weaken[analyzer]?.[name]?.includes(gate))
        return false;
    if (analyzer === 'vitest' && name === '--coverage.enabled')
        return value === 'false';
    if (analyzer === 'typescript' && name === '--strict')
        return value === 'false';
    if (analyzer === 'typescript' && ['--noCheck', '--skipLibCheck'].includes(name))
        return isEnabled(value);
    if (analyzer === 'jscpd' && ['--min-tokens', '--threshold'].includes(name))
        return false;
    if (analyzer === 'knip' && name === '--max-issues')
        return Number(value) > 0;
    if (analyzer === 'stryker' && name === '--mutate')
        return false;
    if (!booleans.has(name))
        return true;
    return isEnabled(value);
}
function isRequiredValueSatisfied(analyzer, name, observed, expected) {
    if (analyzer === 'vitest' && name === '--project')
        return expected.every((value) => observed.includes(value));
    if (analyzer === 'eslint' && name === '--rule')
        return (observed.length === expected.length &&
            observed.every((value, index) => value === expected[index]));
    const actualValue = observed.at(-1);
    const requiredValue = expected.at(-1);
    if (actualValue === requiredValue)
        return true;
    if (analyzer === 'jscpd' && ['--min-tokens', '--threshold'].includes(name))
        return Number(actualValue) <= Number(requiredValue);
    if (analyzer === 'knip' && name === '--max-issues')
        return Number(actualValue) <= Number(requiredValue);
    return false;
}
function compareRequired(actual, required, row) {
    const problems = [];
    if (row.analyzer === 'eslint' && actual.options.has('--rule') && !required.options.has('--rule'))
        problems.push('Option --rule differs from the required gate.');
    for (const [name, expected] of required.options) {
        const observed = actual.options.get(name);
        if (observed === undefined) {
            problems.push(`Required option ${name} is absent.`);
            continue;
        }
        if (isRequiredValueSatisfied(row.analyzer, name, observed, expected))
            continue;
        problems.push(`Option ${name} differs from the required gate.`);
    }
    for (const target of [...required.targets, ...(row.policy.requiredTargets ?? [])])
        if (!actual.targets.includes(target))
            problems.push(`Required target ${target} is absent.`);
    return problems;
}
export function checkSuppressionInvocations(input) {
    if (!input ||
        typeof input !== 'object' ||
        !('invocations' in input) ||
        !Array.isArray(input.invocations))
        return repositoryResult({ checked: true }, [
            invocationDiagnostic('input', '', 'Provide invocations.'),
        ]);
    const diagnostics = [];
    for (const candidate of input.invocations) {
        if (!isInvocation(candidate)) {
            diagnostics.push(invocationDiagnostic('input', '', 'Invalid invocation facts or explicit policy.'));
            continue;
        }
        diagnostics.push(...inspectInvocation(candidate));
    }
    return repositoryResult({ checked: true }, diagnostics);
}
function inspectInvocation(row) {
    const diagnostics = [];
    const actual = parse(row.argv, row.analyzer);
    const required = parse(row.policy.requiredArgv, row.analyzer);
    for (const message of [...actual.diagnostics, ...required.diagnostics])
        diagnostics.push(invocationDiagnostic('input', row.file, message));
    if (row.failurePropagation === 'unknown')
        diagnostics.push(invocationDiagnostic('input', row.file, 'Caller failure propagation is unknown.'));
    else if (row.failurePropagation === 'swallowed')
        diagnostics.push(invocationDiagnostic('failure', row.file, 'Caller can swallow analyzer failure.'));
    for (const message of compareRequired(actual, required, row))
        diagnostics.push(invocationDiagnostic('gate', row.file, message));
    for (const [name, values] of actual.options)
        if (isViolation(row.analyzer, row.gate, name, values.at(-1) ?? ''))
            diagnostics.push(invocationDiagnostic('gate', row.file, `${row.analyzer} ${name} weakens the ${row.gate} gate.`));
    return diagnostics;
}
function isInvocation(candidate) {
    if (!candidate || typeof candidate !== 'object')
        return false;
    const row = candidate;
    return (typeof row.analyzer === 'string' &&
        analyzers.has(row.analyzer) &&
        typeof row.gate === 'string' &&
        gates.has(row.gate) &&
        typeof row.file === 'string' &&
        isExactRepositoryPath(row.file) &&
        typeof row.cwd === 'string' &&
        row.cwd.length > 0 &&
        Array.isArray(row.argv) &&
        row.argv.every((value) => typeof value === 'string') &&
        !!row.policy &&
        Array.isArray(row.policy.requiredArgv) &&
        row.policy.requiredArgv.every((value) => typeof value === 'string') &&
        (row.policy.requiredTargets === undefined || Array.isArray(row.policy.requiredTargets)) &&
        (row.failurePropagation === undefined ||
            ['proven', 'swallowed', 'unknown'].includes(row.failurePropagation)));
}
