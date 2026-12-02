import { parseArgs } from 'node:util';
export const copyArgumentOptions = {
    dest: { type: 'string' },
    mode: { type: 'string' },
    also: { type: 'string', multiple: true },
    'exclude-submodule': { type: 'string', multiple: true },
    prepare: { type: 'string', multiple: true },
    'prepare-when': { type: 'string', multiple: true },
    collect: { type: 'string', multiple: true },
    'map-paths': { type: 'boolean' },
    'max-size': { type: 'string' },
    format: { type: 'string' },
    output: { type: 'string' },
    'base-path': { type: 'string' },
};
export function readCopyArguments(arguments_) {
    const action = arguments_[1];
    if (action !== 'sync' && action !== 'run')
        throw new Error('Use copy sync or copy run.');
    const parsed = parseArgs({
        args: arguments_.slice(2),
        options: copyArgumentOptions,
        strict: true,
        tokens: true,
        allowPositionals: true,
    });
    const seen = new Set();
    for (const token of parsed.tokens) {
        if (token.kind !== 'option' || Array.isArray(parsed.values[token.name]))
            continue;
        if (seen.has(token.name))
            throw new Error(`Option --${token.name} may appear only once.`);
        seen.add(token.name);
    }
    if (parsed.values['base-path'] !== undefined && !parsed.values['base-path'].trim())
        throw new Error('Use a non-empty base path.');
    return {
        action,
        values: parsed.values,
        tokens: parsed.tokens.filter((token) => token.kind !== 'option' || token.name !== 'base-path'),
    };
}
