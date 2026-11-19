import { collectSuppressionGit, } from '../core/collect/suppressionGit.js';
import { collectSuppressionArtifacts, } from '../core/collect/suppressionArtifacts.js';
import { checkSuppressionInvocations, } from '../core/pure/suppressionInvocations.js';
const checkId = 'common-ts/suppression-grants';
const violationCodes = new Set([
    'common-ts/grants/missing',
    'common-ts/grants/unused',
    'common-ts/grants/count',
    'common-ts/grants/anchor',
    `${checkId}/marker`,
    `${checkId}/introduction`,
    `${checkId}/baseline`,
]);
/**
@sourceScan
*/
export async function runSuppressionGrantCheck(options) {
    return runSuppressionGrantCheckFromReader(options, collectSuppressionGit);
}
export async function runSuppressionGrantCheckFromReader(options, read) {
    const checked = await read(options);
    if (checked.ok)
        return { checkId, status: 'pass', diagnostics: [] };
    return {
        checkId,
        status: checked.diagnostics.every((item) => violationCodes.has(item.code))
            ? 'violation'
            : 'error',
        diagnostics: checked.diagnostics,
    };
}
export function runSuppressionInvocationCheck(options) {
    const invocationCheckId = 'common-ts/suppression-invocations';
    const checked = checkSuppressionInvocations(options);
    if (checked.ok)
        return { checkId: invocationCheckId, status: 'pass', diagnostics: [] };
    return {
        checkId: invocationCheckId,
        status: checked.diagnostics.every(({ code }) => code === `${invocationCheckId}/gate` || code === `${invocationCheckId}/failure`)
            ? 'violation'
            : 'error',
        diagnostics: checked.diagnostics,
    };
}
/**
@sourceScan
*/
export async function runSuppressionArtifactCheck(options) {
    return runSuppressionArtifactCheckFromReader(options, collectSuppressionArtifacts);
}
export async function runSuppressionArtifactCheckFromReader(options, read) {
    const artifactCheckId = 'common-ts/suppression-artifacts';
    try {
        const checked = await read(options);
        if (checked.ok)
            return { checkId: artifactCheckId, status: 'pass', diagnostics: [] };
        return {
            checkId: artifactCheckId,
            status: checked.diagnostics.every(({ code }) => code === `${artifactCheckId}/violation`)
                ? 'violation'
                : 'error',
            diagnostics: checked.diagnostics,
        };
    }
    catch {
        return {
            checkId: artifactCheckId,
            status: 'error',
            diagnostics: [
                {
                    code: `${artifactCheckId}/input`,
                    path: '',
                    message: 'Artifact check could not complete.',
                },
            ],
        };
    }
}
