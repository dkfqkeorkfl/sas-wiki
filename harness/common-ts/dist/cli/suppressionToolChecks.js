import { checkSuppressionSettings, } from '../core/pure/suppressionSettings.js';
const checkId = 'common-ts/suppression-settings';
const violationCodes = new Set([
    'common-ts/grants/missing',
    'common-ts/grants/unused',
    'common-ts/grants/count',
    'common-ts/grants/anchor',
]);
export function runSuppressionSettingsCheck(options) {
    try {
        const checked = checkSuppressionSettings(options);
        if (checked.ok)
            return { checkId, status: 'pass', diagnostics: [] };
        return {
            checkId,
            status: checked.diagnostics.every(({ code }) => violationCodes.has(code))
                ? 'violation'
                : 'error',
            diagnostics: checked.diagnostics,
        };
    }
    catch {
        return {
            checkId,
            status: 'error',
            diagnostics: [
                {
                    code: `${checkId}/input`,
                    path: '',
                    message: 'Settings check could not complete.',
                },
            ],
        };
    }
}
