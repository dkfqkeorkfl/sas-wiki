import path from 'node:path';
import { selectPaths } from '../pure/paths.js';
import { repositoryDiagnostic, validateRepositoryPatterns } from '../pure/repositoryValidation.js';
import { createValidator, schemaDiagnostics } from '../pure/validation.js';
import { createSourceScanProject } from './sourceScanProject.js';
import { repositoryFiles, repositorySelectionProperties, } from './repositoryFiles.js';
import { sourceScanSyntaxFacts } from './sourceScanSyntax.js';
const hasStructure = createValidator({
    type: 'object',
    additionalProperties: false,
    required: ['repoRoot', 'basePath', 'include', 'exclude', 'tsconfig'],
    properties: {
        ...repositorySelectionProperties,
        helperInclude: { type: 'array', items: { type: 'string', minLength: 1 } },
        helperExclude: { type: 'array', items: { type: 'string', minLength: 1 } },
        tsconfig: { type: 'string', minLength: 1 },
    },
});
function failure(kind, file, message) {
    return { ok: false, diagnostics: [repositoryDiagnostic('source-scan', kind, file, message)] };
}
/**
A single Git snapshot selects both tests and helpers; Compiler APIs stay private to collection.
@sourceScan
*/
export async function collectSourceScanFacts(input) {
    return collectSourceScanFactsFromReader(input, { openFiles: repositoryFiles });
}
export async function collectSourceScanFactsFromReader(input, reader) {
    if (!hasStructure(input))
        return {
            ok: false,
            diagnostics: schemaDiagnostics(hasStructure.errors, 'common-ts/source-scan/input'),
        };
    const helperInclude = input.helperInclude ?? [];
    const helperExclude = input.helperExclude ?? [];
    const patterns = validateRepositoryPatterns({ helperInclude, helperExclude });
    if (patterns.length > 0)
        return { ok: false, diagnostics: patterns };
    const opened = await reader.openFiles(input);
    if (!opened.ok)
        return opened;
    const repository = opened.value;
    const candidates = repository.entries
        .map((entry) => path.posix.relative(repository.prefix, entry.path))
        .filter((file) => file !== '..' && !file.startsWith('../'));
    const tests = selectPaths({ paths: candidates, include: input.include, exclude: input.exclude });
    if (tests.length === 0)
        return failure('empty-selection', '', 'The primary test domain must select tracked tests.');
    const helpers = selectPaths({
        paths: candidates,
        include: helperInclude,
        exclude: helperExclude,
    });
    const sources = new Map();
    const selected = new Set([...tests, ...helpers]);
    for (const file of selected) {
        if (!/\.(?:[cm]?[jt]s|[jt]sx)$/u.test(file))
            return failure('source', file, 'Select only JavaScript or TypeScript sources.');
        const read = await repository.read(path.posix.join(repository.prefix, file));
        if (!read.ok)
            return read;
        sources.set(path.resolve(repository.root, repository.prefix, file), read.value);
    }
    const project = createSourceScanProject({
        basePath: input.basePath,
        tsconfig: input.tsconfig,
        sources,
    });
    if (!project.ok)
        return project;
    const { compiler, program } = project.value;
    const files = new Set(sources.keys());
    const facts = [];
    for (const file of tests) {
        const sourceFile = program.getSourceFile(path.resolve(repository.root, repository.prefix, file));
        if (!sourceFile)
            throw new Error('A validated source file disappeared from the private program.');
        const scanned = sourceScanSyntaxFacts({
            compiler,
            program,
            files,
            basePath: path.resolve(repository.root, repository.prefix),
            sourceFile,
            file,
        });
        if (!scanned.ok)
            return scanned;
        facts.push(scanned.value);
    }
    return { ok: true, value: { files: facts } };
}
