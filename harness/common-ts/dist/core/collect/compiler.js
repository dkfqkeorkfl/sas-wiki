import { createRequire } from 'node:module';
export function loadCompiler(feature = 'The filename-export-match rule') {
    try {
        return createRequire(import.meta.url)('typescript');
    }
    catch {
        throw new Error(`${feature} requires the optional TypeScript peer.`);
    }
}
