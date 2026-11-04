import { runSuppressionArtifactCheck, runSuppressionInvocationCheck } from './suppressionChecks.js';
import { runSuppressionSettingsCheck } from './suppressionToolChecks.js';
export function executeSuppressionToolCommand(arguments_, context) {
    switch (arguments_.command) {
        case 'suppression-settings': {
            return runSuppressionSettingsCheck(arguments_.options);
        }
        case 'suppression-invocations': {
            return runSuppressionInvocationCheck(arguments_.options);
        }
        case 'suppression-artifacts': {
            return runSuppressionArtifactCheck({ ...arguments_.options, ...context });
        }
    }
}
