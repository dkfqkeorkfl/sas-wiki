import { grantAuthorizationKey } from './grants.js';
export function matchSuppressionDecisions(input) {
    const protectedRules = new Set(input.coreRules);
    const available = new Map();
    for (const grant of input.grants) {
        if (grant.kind !== 'inline' || grant.file !== input.file)
            continue;
        const key = grantAuthorizationKey(grant);
        available.set(key, (available.get(key) ?? 0) + grant.count);
    }
    return input.decisions.map((decision) => {
        if (decision.classification === 'nonapproval')
            return;
        const observation = decision.observation;
        const isProtected = observation?.kind === 'inline' &&
            observation.targets.some((target) => protectedRules.has(target));
        if (isProtected)
            return 'A protected rule cannot be disabled.';
        if (!observation || observation.kind !== 'inline' || decision.classification !== 'approval')
            return 'This suppression form is forbidden or unknown.';
        const key = grantAuthorizationKey(observation);
        const remaining = available.get(key) ?? 0;
        if (remaining === 0)
            return 'This suppression has no matching grant.';
        available.set(key, remaining - 1);
    });
}
