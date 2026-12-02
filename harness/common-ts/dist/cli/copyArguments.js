import { parseArgs } from 'node:util';
import { copyArgumentOptions, readCopyArguments } from '../core/pure/copyArguments.js';
import { validateCopyOptions } from '../core/pure/copyOptions.js';
export function argumentsBeforeTerminator(arguments_) {
    const terminator = arguments_.indexOf('--');
    return terminator === -1 ? arguments_ : arguments_.slice(0, terminator);
}
// Preserve result routing even when strict argument validation fails.
export function copyResultArguments(arguments_) {
    try {
        const { values } = parseArgs({
            args: argumentsBeforeTerminator(arguments_).slice(2),
            options: copyArgumentOptions,
            strict: false,
            allowPositionals: true,
        });
        return {
            ...(typeof values['base-path'] === 'string' && { basePath: values['base-path'] }),
            ...(typeof values.output === 'string' && { output: values.output }),
        };
    }
    catch {
        return {};
    }
}
export function parseCopyArguments(arguments_) {
    try {
        const { action, values, tokens } = readCopyArguments(arguments_);
        const validated = validateCopyOptions({ action, tokens });
        if (!validated.ok)
            return validated;
        return {
            ok: true,
            value: {
                command: 'copy',
                options: validated.value,
                format: validated.value.format,
                ...(validated.value.output !== undefined && { output: validated.value.output }),
                ...(values['base-path'] !== undefined && { basePath: values['base-path'] }),
            },
        };
    }
    catch (error) {
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/copy/arguments',
                    path: '',
                    message: error instanceof Error ? error.message : String(error),
                },
            ],
        };
    }
}
