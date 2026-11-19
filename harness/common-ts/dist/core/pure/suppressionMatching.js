import { grantAuthorizationKey } from './grants.js';
import { forbiddenSuppressionMessage, missingSuppressionApprovalMessage, suppressionGrantMessage, } from './suppressionMessages.js';
export function matchSuppressionDecisions(input) {
    const protectedRules = new Set(input.coreRules);
    const remainingCounts = new Map();
    const observedCounts = new Map();
    for (const grant of input.grants) {
        if (grant.kind !== 'inline' || grant.file !== input.file)
            continue;
        const key = grantAuthorizationKey(grant);
        remainingCounts.set(key, (remainingCounts.get(key) ?? 0) + grant.count);
    }
    for (const decision of input.decisions) {
        const observation = decision.observation;
        if (decision.classification !== 'approval' || observation?.kind !== 'inline')
            continue;
        const key = grantAuthorizationKey(observation);
        observedCounts.set(key, (observedCounts.get(key) ?? 0) + (observation.count ?? 1));
    }
    return input.decisions.map((decision) => {
        if (decision.classification === 'nonapproval')
            return;
        const observation = decision.observation;
        const candidate = observation ?? decision.missingApproval;
        const isProtected = candidate?.kind === 'inline' &&
            candidate.targets.some((target) => protectedRules.has(target));
        if (isProtected)
            return 'A protected rule cannot be disabled.';
        if (decision.missingApproval)
            return missingSuppressionApprovalMessage;
        if (!observation || observation.kind !== 'inline' || decision.classification !== 'approval')
            return forbiddenSuppressionMessage;
        const key = grantAuthorizationKey(observation);
        const remaining = remainingCounts.get(key) ?? 0;
        if (remaining === 0)
            return suppressionGrantMessage(observation, remainingCounts.has(key) ? 'count' : 'missing', remainingCounts.has(key) ? observedCounts.get(key) : observation.count);
        remainingCounts.set(key, remaining - 1);
    });
}
