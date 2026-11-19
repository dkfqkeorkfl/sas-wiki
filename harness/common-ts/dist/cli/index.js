import { collectAliasSources } from '../core/collect/aliasSources.js';
import { checkAliasSources } from '../core/pure/aliasSources.js';
import { collectDeclarationComments, } from '../core/collect/declarationComments.js';
import { collectCitationFacts, } from '../core/collect/citationFacts.js';
import { checkCitations } from '../core/pure/citations.js';
import { validateDocumentation } from '../core/pure/citationValidation.js';
import { checkCommentPatterns } from '../core/pure/commentPatterns.js';
import { selectReferencePatterns, validateReferencePatterns, } from '../core/pure/commentValidation.js';
import { hasAliasOwner, hasAliasTool } from './arguments.js';
import { renderStrykerDetails } from './strykerChecks.js';
import { renderTestTargetDetails } from './testTargetDetails.js';
import { escapeTextField } from './text.js';
export { parseCliArguments } from './arguments.js';
export { runSuppressionGrantCheck, runSuppressionInvocationCheck, runSuppressionArtifactCheck, } from './suppressionChecks.js';
export { runSuppressionSettingsCheck } from './suppressionToolChecks.js';
export { runTestTargetCheck, runCaseIdCheck } from './repositoryChecks.js';
export { runFilenameTokenCheck } from './filenameTokenChecks.js';
export { runMutationFloorCheck, runMutationTargetExtraction, runSourceScanCheck, runStrykerConfigCheck, } from './strykerChecks.js';
function internalError(checkId) {
    return {
        checkId,
        status: 'error',
        diagnostics: [
            { code: `${checkId}/internal`, path: '', message: 'The check could not complete.' },
        ],
    };
}
/**
@sourceScan
*/
export async function runCitationCheck(options) {
    return runCitationCheckFromReader(options, collectCitationFacts);
}
export async function runCitationCheckFromReader(options, read) {
    const checkId = 'common-ts/citations';
    try {
        const patterns = Array.isArray(options.patterns) && options.patterns.length === 0
            ? { ok: true, value: [] }
            : validateReferencePatterns(options.patterns);
        if (!patterns.ok)
            return { checkId, status: 'error', diagnostics: patterns.diagnostics };
        const documentation = validateDocumentation(options.documentation, patterns.value);
        if (!documentation.ok)
            return { checkId, status: 'error', diagnostics: documentation.diagnostics };
        const collected = await read({
            ...options,
            documentation: documentation.value,
            patterns: selectReferencePatterns(patterns.value, documentation.value.patternIds),
        });
        if (!collected.ok)
            return { checkId, status: 'error', diagnostics: collected.diagnostics };
        const checked = checkCitations(collected.value);
        if (checked.ok)
            return { checkId, status: 'pass', diagnostics: [] };
        const violationCodes = new Set([
            'common-ts/comments/forbidden',
            ...['missing-path', 'missing-symbol', 'missing-heading'].map((kind) => `${checkId}/${kind}`),
        ]);
        return {
            checkId,
            status: checked.diagnostics.every((diagnostic) => violationCodes.has(diagnostic.code))
                ? 'violation'
                : 'error',
            diagnostics: checked.diagnostics,
        };
    }
    catch {
        return internalError(checkId);
    }
}
/**
@sourceScan
*/
export async function runDeclarationCheck(options) {
    return runDeclarationCheckFromReader(options, collectDeclarationComments);
}
export async function runDeclarationCheckFromReader(options, read) {
    const checkId = 'common-ts/declarations';
    try {
        const patterns = validateReferencePatterns(options.patterns);
        if (!patterns.ok)
            return { checkId, status: 'error', diagnostics: patterns.diagnostics };
        const collected = await read(options);
        if (!collected.ok)
            return { checkId, status: 'error', diagnostics: collected.diagnostics };
        const checked = checkCommentPatterns({ comments: collected.value, patterns: patterns.value });
        if (checked.ok)
            return { checkId, status: 'pass', diagnostics: [] };
        return {
            checkId,
            status: checked.diagnostics.every((diagnostic) => diagnostic.code === 'common-ts/comments/forbidden')
                ? 'violation'
                : 'error',
            diagnostics: checked.diagnostics,
        };
    }
    catch {
        return internalError(checkId);
    }
}
/**
@sourceScan
*/
export async function runAliasCheck(options) {
    return runAliasCheckFromReader(options, collectAliasSources);
}
export async function runAliasCheckFromReader(options, read) {
    const checkId = 'common-ts/aliases';
    try {
        if (!hasAliasOwner(options.source) || options.tools.some((tool) => !hasAliasTool(tool)))
            return {
                checkId,
                status: 'error',
                diagnostics: [
                    {
                        code: `${checkId}/options`,
                        path: '',
                        message: 'Provide a supported alias owner and explicit consumers.',
                    },
                ],
            };
        const collected = await read(options);
        if (!collected.ok)
            return { checkId, status: 'error', diagnostics: collected.diagnostics };
        const checked = checkAliasSources(collected.value);
        return {
            checkId,
            status: checked.ok ? 'pass' : 'violation',
            diagnostics: checked.ok ? [] : checked.diagnostics,
        };
    }
    catch {
        return internalError(checkId);
    }
}
export function exitCodeFor(result) {
    if (result.status === 'pass')
        return 0;
    return result.status === 'violation' ? 1 : 2;
}
export function renderCheckResult(result, format) {
    if (format === 'json')
        return `${JSON.stringify(result)}\n`;
    const lines = [
        `${escapeTextField(result.checkId)}: ${escapeTextField(result.status)}`,
        ...renderStrykerDetails(result),
        ...renderTestTargetDetails(result),
        ...result.diagnostics.map((diagnostic) => {
            const path = escapeTextField(diagnostic.path);
            const location = diagnostic.line === undefined ? path : `${path}:${String(diagnostic.line)}`;
            return `${escapeTextField(diagnostic.code)} ${location}: ${escapeTextField(diagnostic.message)}`;
        }),
    ];
    return `${lines.join('\n')}\n`;
}
export { runLintBypassCheck, runRuleDecisionCheck } from './lintDecisionChecks.js';
export { runRestrictedMessageCheck } from './restrictedMessages.js';
