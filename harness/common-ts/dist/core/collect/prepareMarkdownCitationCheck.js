import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { validateHeadingRoots } from '../pure/citationValidation.js';
import { lineAtOffset } from '../pure/textLines.js';
import { CitationFiles, citationFailure } from './CitationFiles.js';
import { indexWikiNoteNames, resolveWikiCitation } from './citationFacts.js';
import { collectMarkdownCitations } from './citationText.js';
import { prepareCommentRepository } from './commentRepository.js';
import { isWithin } from './isWithin.js';
import { prepareFileCitationCheck, } from './prepareCommentCitationCheck.js';
function prepareMarkdownCitationCollector(files) {
    const noteNames = indexWikiNoteNames(files);
    return (input) => {
        const parsed = collectMarkdownCitations(input, (citation) => resolveWikiCitation(files, noteNames, citation, lineAtOffset(input.lineStarts, citation.start)), false);
        return {
            citations: parsed.value.citations,
            diagnostics: parsed.ok ? [] : parsed.diagnostics,
        };
    };
}
/**
 * Prepares tracked targets for Markdown citations found by a comment reader.
 * @sourceScan
 */
export async function prepareMarkdownCitationCheck({ headingRoots, basePath = '.' }, repository) {
    const roots = validateHeadingRoots(headingRoots);
    if (!roots.ok)
        return roots;
    const prepared = repository
        ? { ok: true, value: repository }
        : await prepareCommentRepository();
    if (!prepared.ok)
        return prepared;
    const { root, entries, invalidPathDiagnostics } = prepared.value;
    const base = path.resolve(root, basePath);
    if (!isWithin(root, base))
        return citationFailure('outside', '', 'basePath must remain inside repoRoot.');
    let vault;
    try {
        vault = base === root ? root : await realpath(base);
    }
    catch {
        return citationFailure('read', '', 'Cannot resolve basePath.');
    }
    if (!isWithin(root, vault))
        return citationFailure('outside', '', 'basePath must remain inside repoRoot.');
    const prefix = path.relative(root, base).split(path.sep).join('/');
    const files = prefix
        ? new CitationFiles(root, prefix, entries, invalidPathDiagnostics)
        : prepared.value;
    const collect = prepareMarkdownCitationCollector(files);
    const check = prepareFileCitationCheck(files, { headingRoots: roots.value, vault, repository: prepared.value }, collect);
    return { ok: true, value: check };
}
