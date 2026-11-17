import { sourceScanShellWords } from './sourceScanGit.js';
import { readCopyArguments } from '../pure/copyArguments.js';
import { validateCopyOptions } from '../pure/copyOptions.js';
import { repositoryDiagnostic, repositoryResult } from '../pure/repositoryValidation.js';
const diagnostic = (file, message) => repositoryDiagnostic('suppression-invocations', 'input', file, message);
export function copyWrapperArguments(words) {
    const name = words[0]?.split('/').at(-1);
    if (name === 'common-ts' && words[1] === 'copy')
        return words.slice(1);
    if (name === 'pnpm' &&
        words[1] === 'exec' &&
        words[2]?.split('/').at(-1) === 'common-ts' &&
        words[3] === 'copy')
        return words.slice(3);
    return undefined;
}
function copyWrapperOptions(file, words) {
    try {
        const { action, tokens } = readCopyArguments(words);
        if (action !== 'run')
            throw new Error('Only copy run starts a tool.');
        const result = validateCopyOptions({ action, tokens });
        return result.ok
            ? result
            : {
                ok: false,
                diagnostics: result.diagnostics.map(({ message }) => diagnostic(file, `Invalid copy wrapper: ${message}`)),
            };
    }
    catch (error) {
        return {
            ok: false,
            diagnostics: [
                diagnostic(file, `Invalid copy wrapper: ${error instanceof Error ? error.message : String(error)}`),
            ],
        };
    }
}
export function collectCopyWrapperInvocations(file, words, collectWords, hasAnalyzerLiteral) {
    const result = collectCopyCommands(file, words, collectWords);
    if (!hasAnalyzerLiteral && result.ok && result.value.length === 0)
        return result;
    const options = copyWrapperOptions(file, words);
    return options.ok ? result : options;
}
function copyPreparations(words) {
    const preparations = [];
    for (let index = 2; index < words.length; index++) {
        const word = words[index];
        if (word === '--prepare')
            preparations.push(words[++index] ?? '');
        else if (word.startsWith('--prepare='))
            preparations.push(word.slice('--prepare='.length));
    }
    return preparations;
}
function collectCopyCommands(file, words, collectWords) {
    const terminator = words.indexOf('--');
    const optionWords = terminator === -1 ? words : words.slice(0, terminator);
    const invocations = [];
    // Preparations can start analyzers or package scripts, even when a change condition may skip them.
    for (const prepare of copyPreparations(optionWords)) {
        const prepareWords = sourceScanShellWords(prepare);
        if (!prepareWords)
            return repositoryResult([], [diagnostic(file, 'Copy preparation contains dynamic or unsupported syntax.')]);
        const result = collectWords(prepareWords, true);
        if (!result.ok)
            return result;
        for (const row of result.value)
            invocations.push(row);
    }
    if (terminator === -1)
        return repositoryResult(invocations, []);
    const result = collectWords(words.slice(terminator + 1), false);
    if (!result.ok)
        return result;
    for (const row of result.value)
        invocations.push(row);
    return repositoryResult(invocations, []);
}
