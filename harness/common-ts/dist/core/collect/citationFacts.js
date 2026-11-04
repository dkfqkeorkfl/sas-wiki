import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { hasUnsupportedCitationLanguage, localTarget, pathCandidates, resolveTarget, } from '../pure/citations.js';
import { compareText } from '../pure/validation.js';
import { CitationFiles, citationFailure } from './CitationFiles.js';
import { collectCitationHeadings, collectCommentCitations, collectMarkdownCitations, } from './citationText.js';
import { collectCitationSymbols } from './citationSymbols.js';
import { collectSourceComments } from './sourceComments.js';
import { isWithin } from './isWithin.js';
import { listTrackedEntries } from './trackedFiles.js';
async function collectSourceFile(files, input, source, resolution) {
    const { kind, file } = source;
    if (kind === 'documents' && !file.endsWith('.md'))
        return citationFailure('unsupported-source', file, 'Document sources must use standard Markdown.');
    const read = await files.read(file);
    if (!read.ok)
        return read;
    const context = { file, source: read.value, documentation: input.documentation, ...resolution };
    if (kind === 'documents')
        return collectMarkdownCitations(context);
    const comments = collectSourceComments({ file, source: read.value });
    return comments.ok ? collectCommentCitations(context, comments.value) : comments;
}
async function collectSources(files, input, facts, resolution) {
    for (const kind of ['documents', 'configComments']) {
        const selected = files.select(input.documentation[kind], input.documentation.exclude);
        if (!selected.ok)
            return selected;
        for (const file of selected.value) {
            const collected = await collectSourceFile(files, input, { kind, file }, resolution);
            if (!collected.ok)
                return collected;
            facts.sources.push(...collected.value.sources);
            facts.citations.push(...collected.value.citations);
        }
    }
    return { ok: true, value: facts };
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
            return citationFailure('unsupported-citation', citation.target, 'Heading targets must remain within headingRoots.');
    }
    return { ok: true, value: undefined };
}
async function collectTarget(files, facts, citation, target) {
    if (citation.kind === 'path' && files.entries.every((entry) => entry.path !== target))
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
            .filter((entry) => entry.kind === 'file' && entry.stage === 0)
            .map((entry) => entry.path)),
    ];
    const unsafePaths = entries.value
        .filter((entry) => entry.kind !== 'file' || entry.stage !== 0)
        .map((entry) => entry.path);
    const candidates = [...new Set([...pathCandidates(trackedPaths), ...unsafePaths])].toSorted(compareText);
    const literalPaths = [...new Set(entries.value.map((entry) => entry.path))];
    const facts = {
        sources: [],
        citations: [],
        trackedPaths,
        declarations: [],
        headings: [],
        patterns: input.patterns.map((pattern) => ({ ...pattern })),
    };
    const collected = await collectSources(files, input, facts, { literalPaths, candidates });
    if (!collected.ok)
        return collected;
    for (const citation of facts.citations) {
        const resolved = resolveTarget(citation, candidates);
        const indexed = files.inspectIndex(resolved ?? []);
        if (!indexed.ok)
            return indexed;
        const domain = validateTargetDomain(files, input, citation, resolved ?? []);
        if (!domain.ok)
            return domain;
        if (citation.historical || resolved?.length !== 1)
            continue;
        const result = await collectTarget(files, facts, citation, resolved[0]);
        if (!result.ok)
            return result;
    }
    return { ok: true, value: facts };
}
export async function collectCitationFacts(input) {
    try {
        return await collectWithin(input, await realpath(input.repoRoot));
    }
    catch {
        return citationFailure('read', '', 'Cannot resolve citation input paths.');
    }
}
