import path from 'node:path';
import { loadCompiler } from './compiler.js';
export function parseSourceSyntax(input) {
    if (!/\.(?:[cm]?[jt]s|[jt]sx)$/u.test(input.file))
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/comments/unsupported-source',
                    path: input.file,
                    message: 'Select a supported JavaScript or TypeScript source.',
                },
            ],
        };
    let compiler;
    try {
        compiler = loadCompiler('Source comment analysis');
    }
    catch {
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/declarations/peer',
                    path: input.file,
                    message: 'Source analysis requires the optional TypeScript peer.',
                },
            ],
        };
    }
    const file = path.resolve('/', input.file);
    const sourceFile = compiler.createSourceFile(file, input.source, compiler.ScriptTarget.Latest, true);
    // Only the supplied source exists in this host. Syntax analysis never reads a project or libraries.
    const host = {
        getSourceFile: (name) => (name === file ? sourceFile : undefined),
        getDefaultLibFileName: () => '',
        writeFile: () => { },
        getCurrentDirectory: () => '/',
        getDirectories: () => [],
        fileExists: (name) => name === file,
        readFile: (name) => (name === file ? input.source : undefined),
        getCanonicalFileName: (name) => name,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => '\n',
    };
    const program = compiler.createProgram([file], { noLib: true, noResolve: true, types: [], allowJs: true, jsx: compiler.JsxEmit.Preserve }, host);
    const diagnostics = program.getSyntacticDiagnostics(sourceFile).map((diagnostic) => ({
        code: 'common-ts/comments/syntax',
        path: `${input.file}:${String(diagnostic.start)}`,
        message: compiler.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
    }));
    return diagnostics.length > 0
        ? { ok: false, diagnostics }
        : { ok: true, value: { compiler, sourceFile, program } };
}
