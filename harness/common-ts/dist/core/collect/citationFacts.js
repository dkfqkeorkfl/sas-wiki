import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { hasUnsupportedCitationLanguage, localTarget } from '../pure/citations.js';
import { sortDiagnostics } from '../pure/validation.js';
import { CitationFiles, citationFailure } from './CitationFiles.js';
import { collectCitationHeadings, collectCommentCitations, collectMarkdownCitations, } from './citationText.js';
import { collectCitationSymbols } from './citationSymbols.js';
import { collectSourceComments } from './sourceComments.js';
import { isWithin } from './isWithin.js';
import { listTrackedEntries } from './trackedFiles.js';
async function collectSourceFile(files, source) {
    const { kind, file } = source;
    if (kind === 'documents' && !file.endsWith('.md'))
        return citationFailure('unsupported-source', file, 'Document sources must use standard Markdown.');
    const read = await files.read(file);
    if (!read.ok)
        return read;
    const context = { file, source: read.value };
    if (kind === 'documents')
        return collectMarkdownCitations(context);
    const comments = collectSourceComments({ file, source: read.value });
    return comments.ok ? collectCommentCitations(context, comments.value) : comments;
}
async function collectSources(files, input, facts) {
    const diagnostics = [];
    for (const kind of ['documents', 'configComments']) {
        const selected = files.select(input.documentation[kind], input.documentation.exclude);
        if (!selected.ok) {
            diagnostics.push(...selected.diagnostics);
            continue;
        }
        for (const file of selected.value) {
            const collected = await collectSourceFile(files, { kind, file });
            if (!collected.ok)
                diagnostics.push(...collected.diagnostics);
            // A document with parse failures still contributes its valid citations,
            // so their targets are checked and reported together with the parse failures.
            if (!('value' in collected))
                continue;
            facts.sources.push(...collected.value.sources);
            facts.citations.push(...collected.value.citations);
        }
    }
    return diagnostics.length > 0
        ? { ok: false, diagnostics: sortDiagnostics(diagnostics) }
        : { ok: true, value: facts };
}
function validateTargetDomain(files, input, citation, resolved) {
    if (citation.kind === 'path')
        return { ok: true, value: undefined };
    if (hasUnsupportedCitationLanguage(citation, resolved))
        return citationFailure('unsupported-citation', citation.target, 'The requested semantic target uses an unsupported source language.');
    if (citation.kind === 'heading') {
        const requested = localTarget(citation);
        const targets = resolved.length === 1 ? [...resolved] : [];
        if (resolved.length === 0 && requested?.includes('/'))
            targets.push(requested);
        const isOutsideRoots = targets.some((target) => !input.documentation.headingRoots.some((root) => {
            const directory = path.posix.join(files.prefix, root);
            return directory === '.' || target.startsWith(`${directory}/`);
        }));
        if (isOutsideRoots)
            return citationFailure('unsupported-citation', `${citation.file}:${String(citation.start)}`, 'Heading targets must remain within headingRoots.');
    }
    return { ok: true, value: undefined };
}
async function collectTarget(files, facts, citation, target) {
    if (citation.kind === 'path' &&
        files.entries.some((entry) => entry.path === target && entry.kind === 'gitlink' && entry.stage === 0))
        return { ok: true, value: undefined };
    if (citation.kind === 'symbol' && facts.declarations.some((row) => row.file === target))
        return { ok: true, value: undefined };
    if (citation.kind === 'heading' && facts.headings.some((row) => row.file === target))
        return { ok: true, value: undefined };
    const read = await files.read(target);
    if (!read.ok)
        return read;
    if (citation.kind === 'symbol') {
        const declarations = collectCitationSymbols(target, read.value);
        if (!declarations.ok)
            return declarations;
        facts.declarations.push(declarations.value);
    }
    else if (citation.kind === 'heading')
        facts.headings.push(collectCitationHeadings(target, read.value));
    return { ok: true, value: undefined };
}
async function collectCitationTarget(files, input, facts, citation) {
    const target = localTarget(citation);
    const requested = target === undefined ? [] : [target];
    const resolved = requested.filter((file) => files.entries.some((entry) => entry.path === file));
    const indexed = files.inspectIndex(requested, true);
    if (!indexed.ok)
        return indexed;
    if (citation.kind !== 'path' &&
        files.entries.some((entry) => entry.kind === 'gitlink' && entry.stage === 0 && resolved.includes(entry.path)))
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/citations/index',
                    path: `${citation.file}:${String(citation.start)}`,
                    message: 'Cannot read symbols or headings inside a gitlink target.',
                },
            ],
        };
    const domain = validateTargetDomain(files, input, citation, resolved);
    if (!domain.ok)
        return domain;
    if (resolved.length !== 1)
        return { ok: true, value: undefined };
    return collectTarget(files, facts, citation, resolved[0]);
}
async function collectWithin(input, root) {
    const lexicalRoot = path.resolve(input.repoRoot);
    const lexicalBase = path.resolve(input.basePath);
    if (!isWithin(lexicalRoot, lexicalBase) || !isWithin(root, await realpath(lexicalBase)))
        return citationFailure('outside', '', 'basePath must remain inside repoRoot.');
    const entries = await listTrackedEntries({ repoRoot: root });
    if (!entries.ok)
        return entries;
    if (input.documentation.documents.length + input.documentation.configComments.length === 0)
        return citationFailure('empty-selection', '', 'Declare at least one citation source.');
    const files = new CitationFiles(root, path.relative(lexicalRoot, lexicalBase).split(path.sep).join('/'), entries.value);
    const trackedPaths = [
        ...new Set(entries.value
            .filter((entry) => entry.kind !== 'symlink' && entry.stage === 0)
            .map((entry) => entry.path)),
    ];
    const facts = {
        sources: [],
        citations: [],
        trackedPaths,
        declarations: [],
        headings: [],
        patterns: input.patterns.map((pattern) => ({ ...pattern })),
    };
    const diagnostics = [];
    const collected = await collectSources(files, input, facts);
    if (!collected.ok)
        diagnostics.push(...collected.diagnostics);
    for (const citation of facts.citations) {
        const result = await collectCitationTarget(files, input, facts, citation);
        if (!result.ok)
            diagnostics.push(...result.diagnostics);
    }
    return diagnostics.length > 0
        ? { ok: false, diagnostics: sortDiagnostics(diagnostics) }
        : { ok: true, value: facts };
}
/**
@sourceScan
*/
export async function collectCitationFacts(input) {
    try {
        return await collectWithin(input, await realpath(input.repoRoot));
    }
    catch {
        return citationFailure('read', '', 'Cannot resolve citation input paths.');
    }
}
