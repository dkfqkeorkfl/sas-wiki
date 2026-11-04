const globalValues = new Set([
    '-C',
    '-c',
    '--git-dir',
    '--work-tree',
    '--namespace',
    '--config-env',
    '--super-prefix',
]);
const globalFlags = new Set([
    '-p',
    '--paginate',
    '-P',
    '--no-pager',
    '--bare',
    '--no-replace-objects',
    '--literal-pathspecs',
    '--glob-pathspecs',
    '--noglob-pathspecs',
    '--icase-pathspecs',
    '--no-optional-locks',
    '--no-lazy-fetch',
]);
const information = new Set([
    '--version',
    '-v',
    '--help',
    '-h',
    '--exec-path',
    '--html-path',
    '--man-path',
    '--info-path',
]);
const commandValues = new Set([
    '--output',
    '--encoding',
    '--date',
    '--since',
    '--until',
    '--after',
    '--before',
    '--since-as-filter',
    '--author',
    '--committer',
    '--grep',
    '--grep-reflog',
    '--max-count',
    '--skip',
    '--diff-filter',
    '--find-object',
    '--unified',
    '--inter-hunk-context',
    '--anchored',
    '--word-diff-regex',
    '--diff-algorithm',
    '--ignore-matching-lines',
    '--src-prefix',
    '--dst-prefix',
    '--line-prefix',
    '-L',
    '-U',
    '-S',
    '-G',
    '-I',
    '-n',
]);
const textCommands = new Set([
    'grep',
    'show',
    'cat-file',
    'diff',
    'diff-tree',
    'log',
    'blame',
    'annotate',
]);
const nameOutput = new Set(['--name-only', '--name-status']);
const metadataOutput = new Set([
    '--stat',
    '--numstat',
    '--shortstat',
    '--summary',
    '--raw',
    '--quiet',
    '-q',
]);
const patchFlags = new Set([
    '-p',
    '--patch',
    '-u',
    '--patch-with-stat',
    '--patch-with-raw',
    '--cc',
    '--dd',
    '-c',
    '-L',
]);
function commandIndex(arguments_) {
    for (let index = 0; index < arguments_.length;) {
        const token = arguments_[index];
        if (token === undefined)
            return undefined;
        if (information.has(token))
            return -1;
        if (!token.startsWith('-'))
            return index;
        if (globalValues.has(token)) {
            if (index + 1 >= arguments_.length)
                return undefined;
            index += 2;
        }
        else if (globalFlags.has(token) ||
            /^--(?:git-dir|work-tree|namespace|config-env|super-prefix|exec-path)=/u.test(token) ||
            /^-C.+/iu.test(token))
            index++;
        else
            return undefined;
    }
    return -1;
}
function outputOptions(arguments_, index) {
    const flags = [];
    const revisions = [];
    let isUnknownOptions = false;
    for (let cursor = index + 1; cursor < arguments_.length; cursor++) {
        const value = arguments_[cursor];
        if (value === '--')
            break;
        if (value === undefined) {
            isUnknownOptions = true;
            break;
        }
        if (!value.startsWith('-')) {
            revisions.push(value);
            continue;
        }
        flags.push(/^-[LUSGIn].+/u.test(value) ? value.slice(0, 2) : value.split('=', 1)[0]);
        if (commandValues.has(value))
            cursor++;
    }
    return { flags, revisions, isUnknownOptions };
}
function knownOutput(command, flags, revisions, hasOptions) {
    const none = { readsText: false, collectsFiles: false, unresolved: false };
    if (command === 'grep')
        return {
            ...none,
            readsText: flags.every((flag) => ![
                '-q',
                '--quiet',
                '-l',
                '--files-with-matches',
                '-L',
                '--files-without-match',
                '--name-only',
                '-c',
                '--count',
            ].includes(flag)),
            collectsFiles: true,
        };
    if (command === 'cat-file')
        return {
            ...none,
            readsText: flags.every((flag) => !['--batch-check', '-t', '-s', '-e'].includes(flag)) && hasOptions,
            unresolved: flags.includes('--batch-command'),
        };
    if (command === 'blame' || command === 'annotate')
        return { ...none, readsText: true };
    return patchOutput(command, flags, revisions);
}
function patchOutput(command, flags, revisions) {
    const isBlob = command === 'show' && revisions.some((revision) => revision.includes(':'));
    const { explicitPatch, isNameOutput, isRawOutput, hasMetadataOutput, isQuiet } = patchFormat(flags);
    const isPatch = !isNameOutput &&
        (command !== 'diff' || !isQuiet) &&
        (explicitPatch ?? ((command === 'diff' || command === 'show') && !hasMetadataOutput));
    return {
        readsText: isBlob || isPatch,
        collectsFiles: !isQuiet &&
            (isNameOutput ||
                isRawOutput ||
                (command === 'diff' && isPatch) ||
                (command === 'diff-tree' && flags.length === 0)),
        unresolved: command === 'show' &&
            !isBlob &&
            revisions.some((revision) => /^[\da-f]{4,64}$/iu.test(revision)),
    };
}
function patchFormat(flags) {
    let explicitPatch;
    let isNameOutput = false;
    let isRawOutput = false;
    let hasMetadataOutput = false;
    let isQuiet = false;
    for (const flag of flags) {
        if (flag === '-s' || flag === '--no-patch') {
            explicitPatch = false;
            isNameOutput = false;
            isRawOutput = false;
            hasMetadataOutput = false;
            continue;
        }
        if (patchFlags.has(flag))
            explicitPatch = true;
        if (nameOutput.has(flag))
            isNameOutput = true;
        if (flag === '--raw')
            isRawOutput = true;
        if (metadataOutput.has(flag))
            hasMetadataOutput = true;
        if (flag === '--quiet' || flag === '-q')
            isQuiet = true;
    }
    return {
        explicitPatch,
        isNameOutput,
        isRawOutput,
        hasMetadataOutput,
        isQuiet,
    };
}
export function classifySourceScanGit(arguments_) {
    const none = { readsText: false, collectsFiles: false, unresolved: false };
    if (arguments_ === undefined)
        return { ...none, unresolved: true };
    const index = commandIndex(arguments_);
    if (index === undefined)
        return { ...none, unresolved: true };
    if (index === -1)
        return none;
    const command = arguments_[index];
    if (command === undefined)
        return { ...none, unresolved: true };
    const { flags, revisions, isUnknownOptions } = outputOptions(arguments_, index);
    const doesList = ['ls-files', 'ls-tree', 'grep'].includes(command);
    if (!textCommands.has(command))
        return { ...none, collectsFiles: doesList };
    if (isUnknownOptions)
        return { ...none, collectsFiles: doesList, unresolved: true };
    return knownOutput(command, flags, revisions, arguments_.length > index + 1);
}
function appendShellCharacter(state, character) {
    if (state.quote) {
        if (character === state.quote)
            state.quote = '';
        else
            state.word += character;
    }
    else if (character === "'" || character === '"') {
        state.quote = character;
        state.isStarted = true;
    }
    else if (/\s/u.test(character)) {
        if (state.isStarted)
            state.words.push(state.word);
        state.word = '';
        state.isStarted = false;
    }
    else {
        state.word += character;
        state.isStarted = true;
    }
}
/**
A deliberately bounded shell tokenizer: quoting and escapes, without expansion or operators.
*/
export function sourceScanShellWords(text) {
    const state = { words: [], word: '', quote: '', isStarted: false };
    for (let index = 0; index < text.length; index++) {
        const character = text[index];
        if (state.quote !== "'" && /[$`;&|<>\r\n]/u.test(character))
            return undefined;
        if (character === '\\' && state.quote !== "'") {
            const next = text.at(++index);
            if (next === undefined)
                return undefined;
            state.word += next;
            state.isStarted = true;
        }
        else
            appendShellCharacter(state, character);
    }
    if (state.quote)
        return undefined;
    if (state.isStarted)
        state.words.push(state.word);
    return state.words;
}
