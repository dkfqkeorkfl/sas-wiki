import path from 'node:path';
import { escape } from 'minimatch';
import { validateReferencePatterns } from '../core/pure/commentValidation.js';
import { validatePatterns } from '../core/pure/paths.js';
import { createValidator, schemaDiagnostics } from '../core/pure/validation.js';
import { plugins } from './plugins.js';
import { validateSuppressionGrants } from '../core/pure/grants.js';
const hasSuppressionOptions = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['basePath', 'files', 'grants'],
    properties: {
        basePath: { type: 'string', minLength: 1 },
        files: { type: 'array', items: { type: 'string' } },
        grants: { type: 'array', items: { type: 'object' } },
        coreRules: { type: 'array', items: { type: 'string', minLength: 1 } },
        coreRuleSettings: { type: 'object' },
    },
});
function protectedSetting(name, settings) {
    const values = settings;
    const value = values?.[name];
    const primary = Array.isArray(value) ? value[0] : value;
    if (primary === undefined || primary === false || (typeof primary === 'object' && !primary))
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/suppression/coreRule',
                    path: `/coreRuleSettings/${name}`,
                    message: 'A protected rule needs its active native rule setting.',
                },
            ],
        };
    const secondary = Array.isArray(value) ? value[1] : undefined;
    if (secondary !== undefined &&
        (typeof secondary !== 'object' || secondary === null || Array.isArray(secondary)))
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/suppression/coreRule',
                    path: `/coreRuleSettings/${name}`,
                    message: 'A protected rule secondary option must be an object.',
                },
            ],
        };
    return {
        ok: true,
        value: [
            primary,
            { ...secondary, reportDisables: true },
        ],
    };
}
export function createSuppressionStylelintConfig(input) {
    if (!hasSuppressionOptions(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasSuppressionOptions.errors, 'common-ts/config/options'),
        };
    if (!path.isAbsolute(input.basePath))
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/suppression/basePath',
                    path: '/basePath',
                    message: 'basePath must be an absolute configuration directory.',
                },
            ],
        };
    const files = validatePatterns(input.files);
    if (!files.ok)
        return files;
    const validated = validateSuppressionGrants({
        $schema: 'https://json-schema.org/draft-07/schema#',
        items: input.grants,
    });
    if (!validated.ok)
        return validated;
    if (files.value.length === 0)
        return { ok: true, value: { plugins, rules: {}, overrides: [] } };
    const coreRules = [
        ...new Set([...(input.coreRules ?? []), 'common-ts/no-unapproved-suppressions']),
    ].toSorted((left, right) => left.localeCompare(right));
    const rules = {
        'common-ts/no-unapproved-suppressions': [
            true,
            {
                basePath: input.basePath,
                grants: validated.value.items,
                coreRules,
                reportDisables: true,
            },
        ],
    };
    for (const name of coreRules) {
        if (name === 'common-ts/no-unapproved-suppressions')
            continue;
        const setting = protectedSetting(name, input.coreRuleSettings);
        if (!setting.ok)
            return setting;
        Reflect.set(rules, name, setting.value);
    }
    const literalBasePath = escape(input.basePath.replaceAll('\\', '/'), {
        windowsPathsNoEscape: true,
    });
    const scopedFiles = files.value.map((pattern) => path.posix.join(literalBasePath, pattern));
    return {
        ok: true,
        value: {
            plugins,
            rules: {},
            overrides: [
                {
                    files: scopedFiles,
                    rules,
                    reportUnscopedDisables: [true, { severity: 'error' }],
                    reportDescriptionlessDisables: [true, { severity: 'error' }],
                    reportNeedlessDisables: [true, { severity: 'error' }],
                    reportInvalidScopeDisables: [true, { severity: 'error' }],
                },
            ],
        },
    };
}
export function createCommentStylelintConfig(input) {
    const patterns = validateReferencePatterns(input?.patterns);
    if (!patterns.ok)
        return patterns;
    const rules = {
        'common-ts/no-reference-patterns': [true, { patterns: patterns.value }],
    };
    return { ok: true, value: { plugins, rules } };
}
