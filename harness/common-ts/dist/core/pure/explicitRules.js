import { repositoryResult } from './repositoryValidation.js';
import { explicitRuleDiagnostic, explicitRuleKey, validateExplicitRuleFacts, } from './explicitRuleValidation.js';
export { validateExplicitRulePolicy, } from './explicitRuleValidation.js';
export function checkExplicitRules(input) {
    const checked = validateExplicitRuleFacts(input);
    if (!checked.ok)
        return checked;
    const { policy, observations } = checked.value;
    const diagnostics = [];
    for (const entry of policy.rules) {
        const path = `${entry.scope}/${entry.plugin}/${entry.rule}`;
        const rows = observations.filter((row) => explicitRuleKey(row) === explicitRuleKey(entry));
        const row = rows.length === 1 ? rows[0] : undefined;
        if (row?.limitation)
            diagnostics.push(explicitRuleDiagnostic('unsupported', path, row.limitation));
        else if (!row || row.blockCount !== 1)
            diagnostics.push(explicitRuleDiagnostic('scope', path, 'Select exactly one exported named configuration block.'));
        else if (!row.applicable)
            diagnostics.push(explicitRuleDiagnostic('scope', path, 'The named block must apply to a supplied representative target file.'));
        else if (!row.declared)
            diagnostics.push(explicitRuleDiagnostic('missing', path, `Write an explicit off, warn or error setting in this block. ${entry.reason}`));
    }
    return repositoryResult({ checked: policy.rules.length }, diagnostics);
}
