import { collectSuppressionGit, } from '../core/collect/suppressionGit.js';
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
