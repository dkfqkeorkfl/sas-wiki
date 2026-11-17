import { readFileSync } from 'node:fs';
import path from 'node:path';
import defaultPolicy from '#common-ts/schemas/explicit-rules' with { type: 'json' };
import { explicitRuleDiagnostic, validateExplicitRulePolicy, } from '../pure/explicitRuleValidation.js';
import { createValidator, schemaDiagnostics } from '../pure/validation.js';
import { collectEffectiveExplicitRules } from './explicitRuleRuntime.js';
const hasInput = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['basePath'],
    properties: {
        basePath: { type: 'string', minLength: 1 },
        configFile: { type: 'string', minLength: 1 },
        policy: {},
    },
});
export function loadExplicitRulePolicy(file) {
    try {
        const input = file === undefined ? structuredClone(defaultPolicy) : JSON.parse(readFileSync(file, 'utf8'));
        const result = validateExplicitRulePolicy(input);
        return file === undefined || result.ok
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
// Collect final ESLint settings in a fresh Node module graph.
/**
@sourceScan
*/
export async function collectExplicitRules(input) {
    if (!hasInput(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasInput.errors, 'common-ts/explicit-rules'),
        };
    const policy = input.policy === undefined
        ? loadExplicitRulePolicy()
        : validateExplicitRulePolicy(input.policy);
    if (!policy.ok)
        return policy;
    try {
        if (!path.isAbsolute(input.basePath))
            throw new Error('Supply an absolute project basePath.');
        return {
            ok: true,
            value: {
                policy: policy.value,
                observations: await collectEffectiveExplicitRules(input, policy.value.rules),
            },
        };
    }
    catch (error) {
        return {
            ok: false,
            diagnostics: [
                explicitRuleDiagnostic('analysis', input.basePath, error instanceof Error
                    ? error.message
                    : 'Could not analyze the selected ESLint configuration.'),
            ],
        };
    }
}
