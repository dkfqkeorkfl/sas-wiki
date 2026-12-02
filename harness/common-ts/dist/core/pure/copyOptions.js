import { normalizedPatterns } from './paths.js';
import { createValidator, schemaDiagnostics } from './validation.js';
const stringListSchema = { type: 'array', items: { type: 'string', minLength: 1 } };
function optionsValidator(action) {
    const runOnlyLimit = action === 'sync' ? { maxItems: 0 } : {};
    return createValidator({
        type: 'object',
        additionalProperties: false,
        required: [
            'action',
            'dest',
            'mode',
            'format',
            'also',
            'excludeSubmodule',
            'prepare',
            'collect',
            'mapPaths',
            'command',
        ],
        properties: {
            action: { const: action },
            dest: { type: 'string', minLength: 1 },
            mode: { enum: ['auto', 'copy', 'in-place'] },
            maxBytes: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
            format: { enum: ['text', 'json'] },
            output: { type: 'string', minLength: 1 },
            also: stringListSchema,
            excludeSubmodule: stringListSchema,
            prepare: {
                type: 'array',
                ...runOnlyLimit,
                items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['command', 'when'],
                    properties: {
                        command: { type: 'string', minLength: 1 },
                        when: stringListSchema,
                    },
                },
            },
            collect: { ...stringListSchema, ...runOnlyLimit },
            mapPaths: action === 'sync' ? { const: false } : { type: 'boolean' },
            command: {
                type: 'array',
                ...runOnlyLimit,
                minItems: action === 'run' ? 1 : 0,
                items: [{ type: 'string', minLength: 1 }],
                additionalItems: { type: 'string' },
            },
        },
    }, false);
}
const validators = { sync: optionsValidator('sync'), run: optionsValidator('run') };
function appendOption(options, token, diagnostics) {
    switch (token.name) {
        case 'dest': {
            options.dest = token.value;
            break;
        }
        case 'mode': {
            options.mode = token.value;
            break;
        }
        case 'max-size': {
            options.maxBytes = /^\d+$/u.test(token.value ?? '') ? Number(token.value) : 0;
            break;
        }
        case 'format': {
            options.format = token.value;
            break;
        }
        case 'output': {
            options.output = token.value ?? '';
            break;
        }
        case 'also':
        case 'collect': {
            options[token.name].push(token.value ?? '');
            break;
        }
        case 'exclude-submodule': {
            options.excludeSubmodule.push(token.value ?? '');
            break;
        }
        case 'map-paths': {
            options.mapPaths = true;
            break;
        }
        case 'prepare': {
            options.prepare.push({ command: token.value ?? '', when: [] });
            break;
        }
        case 'prepare-when': {
            const prepare = options.prepare.at(-1);
            if (prepare)
                prepare.when.push(token.value ?? '');
            else
                diagnostics.push({
                    code: 'common-ts/copy-options/prepare-order',
                    path: '/prepare',
                    message: 'A prepare condition must follow a prepare command.',
                });
            break;
        }
    }
}
export function validateCopyOptions(input) {
    const options = {
        action: input.action,
        mode: 'auto',
        format: 'text',
        also: [],
        excludeSubmodule: [],
        prepare: [],
        collect: [],
        mapPaths: false,
        command: [],
    };
    const diagnostics = [];
    let isCommand = false;
    for (const token of input.tokens) {
        if (token.kind === 'option-terminator')
            isCommand = true;
        else if (token.kind === 'option')
            appendOption(options, token, diagnostics);
        else if (isCommand)
            options.command.push(token.value);
        else
            diagnostics.push({
                code: 'common-ts/copy-options/command',
                path: '/command',
                message: 'The tool command must follow --.',
            });
    }
    const hasStructure = validators[input.action];
    if (!hasStructure(options))
        return {
            ok: false,
            diagnostics: [
                ...diagnostics,
                ...schemaDiagnostics(hasStructure.errors, 'common-ts/copy-options'),
            ],
        };
    if (!options.dest.startsWith('/'))
        diagnostics.push({
            code: 'common-ts/copy-options/absolute',
            path: '/dest',
            message: 'The destination must be an absolute path.',
        });
    options.also = normalizedPatterns(options.also, '/also', diagnostics);
    options.excludeSubmodule = normalizedPatterns(options.excludeSubmodule, '/excludeSubmodule', diagnostics);
    options.collect = normalizedPatterns(options.collect, '/collect', diagnostics);
    for (const [index, prepare] of options.prepare.entries())
        prepare.when = normalizedPatterns(prepare.when, `/prepare/${String(index)}/when`, diagnostics);
    return diagnostics.length > 0 ? { ok: false, diagnostics } : { ok: true, value: options };
}
export function selectCopyMode(input) {
    if (input.mode !== 'auto')
        return input.mode;
    return input.filesystemType === 0x01_02_19_97 ? 'copy' : 'in-place';
}
