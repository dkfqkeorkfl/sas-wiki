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
function indexWikiNoteNames(files) {
    const byNoteName = new Map();
    for (const entry of files.entries) {
        if (!entry.path.endsWith('.md') || (files.prefix && !entry.path.startsWith(`${files.prefix}/`)))
            continue;
        const name = path.posix.basename(entry.path);
        const paths = byNoteName.get(name) ?? new Set();
        paths.add(entry.path);
        byNoteName.set(name, paths);
    }
    return byNoteName;
}
function resolveWikiCitation(files, noteNames, citation) {
    const requestedTarget = citation.target;
    const target = requestedTarget.startsWith('./') || requestedTarget.startsWith('../')
        ? localTarget(citation)
        : path.posix.join(files.prefix, requestedTarget);
    if (target === undefined || (files.prefix && !target.startsWith(`${files.prefix}/`)))
        return citationFailure('unsupported-citation', `${citation.file}:${String(citation.start)}`, 'Wiki targets must remain inside the vault basePath.');
    const isBareNote = !requestedTarget.includes('/') && requestedTarget.endsWith('.md');
    const candidates = isBareNote ? [...(noteNames.get(requestedTarget) ?? [])] : [];
    if (candidates.length > 1) {
        // Conflicts and links among the candidates take precedence over ambiguity.
        const indexed = files.inspectIndex(candidates);
        return indexed.ok
            ? citationFailure('ambiguous-path', `${citation.file}:${String(citation.start)}`, `Ambiguous wiki target ${requestedTarget}: ${candidates.join(', ')}. Use a vault-relative folder path.`)
            : indexed;
    }
    const relative = path.posix.relative(path.posix.dirname(citation.file), candidates[0] ?? target);
    return {
        ok: true,
        value: { ...citation, target: relative.startsWith('../') ? relative : `./${relative}` },
    };
}
async function collectSourceFile(files, source, resolveWiki) {
    const { kind, file } = source;
    if (kind === 'documents' && !file.endsWith('.md'))
        return citationFailure('unsupported-source', file, 'Document sources must use standard Markdown.');
    const read = await files.read(file);
    if (!read.ok)
        return read;
    const context = { file, source: read.value };
    if (kind === 'documents')
        return collectMarkdownCitations(context, resolveWiki);
    const comments = collectSourceComments({ file, source: read.value });
    return comments.ok ? collectCommentCitations(context, comments.value) : comments;
}
async function collectSources(files, input, facts, resolveWiki) {
    const diagnostics = [];
    for (const kind of ['documents', 'configComments']) {
        const selected = files.select(input.documentation[kind], input.documentation.exclude);
        if (!selected.ok) {
            diagnostics.push(...selected.diagnostics);
            continue;
        }
        for (const file of selected.value) {
            const collected = await collectSourceFile(files, { kind, file }, resolveWiki);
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
        if (!citation.wiki && resolved.length === 0 && requested?.includes('/'))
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
async function collectTarget(files, facts, citation, target, isGitlink) {
    if (isGitlink)
        return { ok: true, value: undefined };
    if (citation.kind === 'symbol' && facts.declarations.some((row) => row.file === target))
        return { ok: true, value: undefined };
    const heading = citation.kind === 'heading' ? facts.headings.find((row) => row.file === target) : undefined;
    if (heading &&
        citation.kind === 'heading' &&
        (!citation.wiki || heading.wikiTitles !== undefined))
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
    else if (citation.kind === 'heading') {
        const collected = collectCitationHeadings(target, read.value, citation.wiki);
        if (heading)
            Object.assign(heading, collected);
        else
            facts.headings.push(collected);
    }
    return { ok: true, value: undefined };
}
async function verifyWikiTarget(locations, input, citation, target) {
    let physical;
    try {
        physical = await locations.resolvePath(path.join(locations.root, target));
    }
    catch {
        return citationFailure('read', target, 'Cannot resolve the selected wiki target.');
    }
    if (!isWithin(locations.vault, physical))
        return citationFailure('outside', target, 'A wiki target resolves outside the vault basePath.');
    if (citation.kind === 'heading' &&
        input.documentation.headingRoots.every((root) => !isWithin(path.join(locations.vault, root), physical)))
        return citationFailure('outside', target, 'A wiki heading target resolves outside headingRoots.');
    return { ok: true, value: undefined };
}
async function collectCitationTarget(files, input, facts, citation, locations) {
    const target = localTarget(citation);
    const requested = target === undefined ? [] : [target];
    const entries = target === undefined ? [] : files.entriesAt(target);
    const resolved = entries.length > 0 ? requested : [];
    const indexed = files.inspectIndex(requested, true);
    if (!indexed.ok)
        return indexed;
    const isGitlink = entries.some((entry) => entry.kind === 'gitlink' && entry.stage === 0);
    const isWiki = citation.kind !== 'symbol' && citation.wiki;
    if (isGitlink && (isWiki || citation.kind !== 'path'))
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/citations/index',
                    path: `${citation.file}:${String(citation.start)}`,
                    message: isWiki
                        ? 'A wiki target must be a regular file.'
                        : 'Cannot read symbols or headings inside a gitlink target.',
                },
            ],
        };
    const domain = validateTargetDomain(files, input, citation, resolved);
    if (!domain.ok)
        return domain;
    if (resolved.length !== 1)
        return { ok: true, value: undefined };
    if (isWiki) {
        const verified = await verifyWikiTarget(locations, input, citation, resolved[0]);
        if (!verified.ok)
            return verified;
    }
    return collectTarget(files, facts, citation, resolved[0], isGitlink);
}
async function collectWithin(input, root, reader) {
    const lexicalRoot = path.resolve(input.repoRoot);
    const lexicalBase = path.resolve(input.basePath);
    if (!isWithin(lexicalRoot, lexicalBase))
        return citationFailure('outside', '', 'basePath must remain inside repoRoot.');
    const vault = await reader.resolvePath(lexicalBase);
    if (!isWithin(root, vault))
        return citationFailure('outside', '', 'basePath must remain inside repoRoot.');
    const entries = await reader.listEntries({ repoRoot: root });
    if (!entries.ok)
        return entries;
    if (input.documentation.documents.length + input.documentation.configComments.length === 0)
        return citationFailure('empty-selection', '', 'Declare at least one citation source.');
    const files = reader.openFiles(root, path.relative(lexicalRoot, lexicalBase).split(path.sep).join('/'), entries.value);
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
    const noteNames = indexWikiNoteNames(files);
    const collected = await collectSources(files, input, facts, (citation) => resolveWikiCitation(files, noteNames, citation));
    if (!collected.ok)
        diagnostics.push(...collected.diagnostics);
    for (const citation of facts.citations) {
        const result = await collectCitationTarget(files, input, facts, citation, {
            root,
            vault,
            resolvePath: (file) => reader.resolvePath(file),
        });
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
    return collectCitationFactsFromReader(input, {
        resolvePath: realpath,
        listEntries: listTrackedEntries,
        openFiles: (root, prefix, entries) => new CitationFiles(root, prefix, entries),
    });
}
export async function collectCitationFactsFromReader(input, reader) {
    try {
        return await collectWithin(input, await reader.resolvePath(input.repoRoot), reader);
    }
    catch {
        return citationFailure('read', '', 'Cannot resolve citation input paths.');
    }
}
