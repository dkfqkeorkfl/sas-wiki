import { ConfigCommentParser } from '@eslint/plugin-kit';
import { normalizedPatterns, selectPaths } from './paths.js';
import { coverageIgnorePrefixes, unknownSuppressionPrefixes } from './suppressionTypes.js';
import { compareText } from './validation.js';
const coverageAffectedDirective = new RegExp(String.raw `^(?:${coverageIgnorePrefixes.join('|')}) ignore (?:next|if|else)\b`, 'u');
const coverageRangeCandidate = new RegExp(String.raw `^(?:${coverageIgnorePrefixes.join('|')})\s+ignore\s+(?:start|stop)(?=\W|$)`, 'u');
const knipIgnoreTag = /^@knip-ignore(?![\w-])/u;
const forbidden = { classification: 'forbidden' };
const nonapproval = { classification: 'nonapproval' };
const unknown = { classification: 'unknown' };
const eslintComments = new ConfigCommentParser();
function forbiddenWithReason(reason) {
    return { classification: 'forbidden', reason };
}
function body(comment) {
    return comment.text.replaceAll(/^\/\/|^\/\*+|\*\/$/gu, '').trim();
}
function lineStarts(source) {
    const starts = [0];
    for (let index = 0; index < source.length; index++)
        if (source[index] === '\n')
            starts.push(index + 1);
    return starts;
}
function lineAt(input, offset) {
    let low = 0;
    let high = input.lineStarts.length;
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if ((input.lineStarts[middle] ?? 0) <= offset)
            low = middle + 1;
        else
            high = middle;
    }
    return low - 1;
}
function firstCode(source, start, end) {
    const offset = source.slice(start, end).search(/\S/u);
    return offset === -1 ? undefined : start + offset;
}
function codeAfterComments(source, comments) {
    const offsets = Array.from({ length: comments.length }, () => source.length);
    let next = source.length;
    for (let index = comments.length - 1; index >= 0; index--) {
        const comment = comments[index];
        const gapEnd = comments[index + 1]?.start ?? source.length;
        next = firstCode(source, comment.end, gapEnd) ?? next;
        offsets[index] = next;
    }
    return offsets;
}
function nextCodeAt(input, offset) {
    const cached = input.nextCodeAtOffset.get(offset);
    if (cached !== undefined)
        return cached;
    let low = 0;
    let high = input.comments.length;
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if ((input.comments[middle]?.end ?? 0) <= offset)
            low = middle + 1;
        else
            high = middle;
    }
    const previous = low === 0 ? undefined : input.comments.at(low - 1);
    const following = input.comments.at(low);
    let result;
    if (previous?.end === offset)
        result = input.nextCodeAfterComment[low - 1];
    else if (!following)
        result = firstCode(input.source, offset, input.source.length) ?? input.source.length;
    else if (offset >= following.start)
        result = input.nextCodeAfterComment[low];
    else
        result = firstCode(input.source, offset, following.start) ?? input.nextCodeAfterComment[low];
    input.nextCodeAtOffset.set(offset, result);
    return result;
}
function targetsAndReason(text, delimiter) {
    const boundary = text.indexOf(delimiter);
    const rawTargets = (boundary === -1 ? text : text.slice(0, boundary)).trim();
    const targets = rawTargets ? rawTargets.split(',').map((part) => part.trim()) : [];
    return { targets, reason: boundary === -1 ? '' : text.slice(boundary + delimiter.length) };
}
function eslintParts(raw) {
    const directive = eslintComments.parseDirective(raw);
    return directive
        ? {
            label: directive.label,
            targets: Object.keys(eslintComments.parseListConfig(directive.value)),
            reason: directive.justification,
        }
        : undefined;
}
function stylelintParts(raw) {
    const label = raw.split(/\s/u, 1)[0] ?? '';
    const after = raw.slice(label.length);
    const separator = /\s-{2,}\s/u.exec(after);
    const ruleText = separator ? after.slice(0, separator.index) : after;
    const targets = ruleText.trim()
        ? ruleText
            .trim()
            .split(',')
            .map((part) => part.trim())
        : [];
    return {
        label,
        targets,
        reason: separator ? after.slice(separator.index + separator[0].length).trim() : '',
    };
}
function rangeDescriptor(comment) {
    const raw = body(comment);
    if (raw.startsWith('jscpd:ignore-start'))
        return { kind: 'open', key: 'jscpd' };
    if (raw === 'jscpd:ignore-end')
        return { kind: 'close', key: 'jscpd' };
    let tool;
    if (raw.startsWith('eslint-') && !comment.text.startsWith('//'))
        tool = 'eslint';
    if (raw.startsWith('stylelint-'))
        tool = 'stylelint';
    if (!tool)
        return undefined;
    const parts = tool === 'eslint' ? eslintParts(raw) : stylelintParts(raw);
    if (!parts || parts.targets.length === 0)
        return undefined;
    let kind;
    if (parts.label === `${tool}-disable`)
        kind = 'open';
    if (parts.label === `${tool}-enable`)
        kind = 'close';
    return kind
        ? { kind, key: `${tool}:${parts.targets.toSorted(compareText).join('\0')}` }
        : undefined;
}
function isMatchingEnd(open, close) {
    const left = rangeDescriptor(open);
    const right = rangeDescriptor(close);
    return left?.kind === 'open' && right?.kind === 'close' && left.key === right.key;
}
function pairedRangeIndexes(comments) {
    const openings = new Map();
    const pairs = new Map();
    for (const [index, comment] of comments.entries()) {
        const descriptor = rangeDescriptor(comment);
        if (!descriptor)
            continue;
        const stack = openings.get(descriptor.key) ?? [];
        if (descriptor.kind === 'open') {
            stack.push(index);
            openings.set(descriptor.key, stack);
            continue;
        }
        const opening = stack.pop();
        if (opening !== undefined)
            pairs.set(opening, index);
    }
    return pairs;
}
function approval(input, comment, raw, type, form, targets, reason, lines, rawOffset) {
    const metadata = /^\[approval:([^\s[\]]+)\]/u.exec(reason);
    if (!metadata && reason.startsWith('[approval:'))
        return forbiddenWithReason('invalid-approval-id');
    if (/[\r\n\u{2028}\u{2029}]/u.test(reason))
        return forbiddenWithReason('multiline-reason');
    const remainder = metadata ? reason.slice(metadata[0].length) : '';
    const separatorLength = remainder.length - remainder.trimStart().length;
    const humanReason = metadata ? remainder.slice(separatorLength) : reason;
    if (!humanReason)
        return forbiddenWithReason('missing-reason');
    if (humanReason.includes('[approval:') || (metadata && separatorLength === 0))
        return forbidden;
    if (humanReason !== humanReason.trim())
        return forbidden;
    const rawStart = rawOffset ?? comment.text.indexOf(raw);
    const reasonStart = raw.lastIndexOf(reason);
    if (metadata && (rawStart === -1 || reasonStart === -1))
        return forbidden;
    const metadataStart = comment.start + rawStart + reasonStart;
    return {
        classification: 'approval',
        ...(metadata && {
            metadataStart,
            metadataEnd: metadataStart + metadata[0].length + separatorLength,
        }),
        observation: {
            kind: 'inline',
            ...(metadata && { approvalId: metadata[1] }),
            type,
            file: input.file,
            form,
            targets: [...new Set(targets)].toSorted(compareText),
            reason: humanReason,
            lines,
            count: 1,
        },
    };
}
function rangeLines(input, open, close) {
    if (!close)
        return 0;
    const openLine = lineAt(input, open.end);
    const closeLine = lineAt(input, close.start);
    const afterOpen = Math.min(input.lineStarts[openLine + 1] ?? input.source.length, close.start);
    const beforeClose = Math.max(input.lineStarts[closeLine] ?? 0, open.end);
    const first = openLine + (hasCode(input, open.end, afterOpen) ? 0 : 1);
    const last = closeLine - (hasCode(input, beforeClose, close.start) ? 0 : 1);
    return Math.max(0, last - first + 1);
}
function hasCode(input, start, end) {
    return nextCodeAt(input, start) < end;
}
function lintDirective(input, comment, pair, tool) {
    const raw = body(comment);
    const parts = tool === 'eslint' ? eslintParts(raw) : stylelintParts(raw);
    let form;
    if (parts?.label === `${tool}-disable-next-line`)
        form = 'next-line';
    if (parts?.label === `${tool}-disable-line`)
        form = 'same-line';
    if (parts?.label === `${tool}-disable`)
        form = 'range';
    if (tool === 'eslint' && comment.text.startsWith('//') && (form === 'range' || !form))
        return nonapproval;
    if (!form || !parts)
        return forbidden;
    const { targets, reason } = parts;
    if (targets.length === 0 || !targets.every(Boolean))
        return forbidden;
    if (form === 'range' && (!pair || !isMatchingEnd(comment, pair)))
        return forbiddenWithReason('unclosed-range');
    const lines = form === 'range' ? rangeLines(input, comment, pair) : 1;
    if (lines === 0)
        return forbidden;
    const justification = reason.trim();
    return justification
        ? approval(input, comment, raw, tool, form, targets, justification, lines)
        : forbiddenWithReason('missing-reason');
}
function strykerDirective(input, comment, raw) {
    const prefix = 'Stryker disable next-line ';
    if (!raw.startsWith(prefix))
        return forbidden;
    const { targets, reason } = targetsAndReason(raw.slice(prefix.length), ': ');
    return targets.length > 0 &&
        targets.every(Boolean) &&
        !targets.includes('all') &&
        reason.length > 0
        ? approval(input, comment, raw, 'stryker', 'next-line', targets, reason, 1)
        : forbidden;
}
function coverageDirective(input, comment, raw) {
    const range = coverageRangeCandidate.exec(raw);
    if (range?.[0].includes('\n'))
        return nonapproval;
    const prefix = coverageIgnorePrefixes.find((name) => raw.startsWith(`${name} ignore `));
    if (!prefix)
        return forbidden;
    const rest = raw.slice(`${prefix} ignore `.length);
    const separator = ' -- @preserve ';
    const boundary = rest.indexOf(separator);
    if (boundary === -1)
        return forbidden;
    const form = rest.slice(0, boundary);
    const reason = rest.slice(boundary + separator.length);
    if (!['next', 'if', 'else'].includes(form) || reason.length === 0)
        return forbidden;
    const lines = comment.affectedStart === undefined || comment.affectedEnd === undefined
        ? 1
        : lineAt(input, comment.affectedEnd - 1) - lineAt(input, comment.affectedStart) + 1;
    return approval(input, comment, raw, 'coverage', form, [], reason, lines);
}
function typescriptDirective(input, comment, directive) {
    const raw = directive.text;
    const marker = /^@ts-(?<kind>check|nocheck|expect-error|ignore)(?<description>.*)$/u.exec(raw);
    if (!marker)
        return forbidden;
    if (marker.groups?.kind === 'check')
        return nonapproval;
    if (marker.groups?.kind !== 'expect-error')
        return forbidden;
    const description = marker.groups.description;
    const reason = (description.startsWith(': ') ? description.slice(2) : description).trim();
    if (!reason)
        return forbidden;
    return input.isTestFile
        ? nonapproval
        : approval(input, comment, raw, 'typescript', 'expect-error', [], reason, 1, directive.offset);
}
function typescriptMarker(comment) {
    const opening = /^\/{2,}|^\/\*+/u.exec(comment.text)?.[0] ?? '';
    const closingLength = comment.text.endsWith('*/') ? 2 : 0;
    const content = comment.text.slice(opening.length, comment.text.length - closingLength).trimEnd();
    const lineStart = content.lastIndexOf('\n') + 1;
    const lastLine = content.slice(lineStart);
    const prefix = /^\s*(?:\/|\*)*\s*/u.exec(lastLine)?.[0] ?? '';
    const marker = lastLine.slice(prefix.length);
    return marker.startsWith('@ts-')
        ? { text: marker, offset: opening.length + lineStart + prefix.length }
        : undefined;
}
function jscpdDirective(input, comment, pair, raw) {
    const prefix = 'jscpd:ignore-start -- ';
    const lines = rangeLines(input, comment, pair);
    const isValid = pair !== undefined &&
        raw.startsWith(prefix) &&
        raw.length > prefix.length &&
        lines > 0 &&
        isMatchingEnd(comment, pair);
    return isValid
        ? approval(input, comment, raw, 'jscpd', 'range', [], raw.slice(prefix.length), lines)
        : forbidden;
}
function knipDirective(input, comment, raw, rawOffset) {
    if (comment.text.startsWith('//')) {
        const previousLineBreak = Math.max(input.source.lastIndexOf('\n', comment.start - 1), input.source.lastIndexOf('\r', comment.start - 1));
        if (/[^ \t]/u.test(input.source.slice(previousLineBreak + 1, comment.start)))
            return nonapproval;
    }
    if (knipIgnoreTag.test(raw))
        return forbidden;
    const tag = /^@(\w+)/u.exec(raw)?.[1];
    if (!tag || !['internal', 'public', 'beta', 'alias', ...(input.customTags ?? [])].includes(tag))
        return nonapproval;
    if (input.projectKind === 'app' && ['public', 'beta'].includes(tag))
        return forbidden;
    const prefix = `@${tag} -- `;
    return raw.startsWith(prefix) && raw.length > prefix.length
        ? approval(input, comment, raw, 'knip', 'tag', [tag], raw.slice(prefix.length), 1, rawOffset)
        : forbidden;
}
function isUnknownPrefix(raw) {
    return unknownSuppressionPrefixes.some((name) => raw.startsWith(name));
}
function classifyCss(input, comment, pair, raw) {
    if (raw.startsWith('stylelint-disable'))
        return lintDirective(input, comment, pair, 'stylelint');
    if (raw.startsWith('jscpd:ignore-'))
        return jscpdDirective(input, comment, pair, raw);
    if (raw.startsWith('eslint-disable') ||
        raw.startsWith('Stryker disable') ||
        raw.startsWith('@ts-') ||
        coverageIgnorePrefixes.some((name) => raw.startsWith(`${name} ignore`)))
        return forbidden;
    if (raw.startsWith('@'))
        return knipIgnoreTag.test(raw) || /^@(?:internal|public|beta|alias)\b/u.test(raw)
            ? forbidden
            : nonapproval;
    return isUnknownPrefix(raw) ? unknown : nonapproval;
}
function classifyJs(input, comment, pair, raw) {
    if (raw.startsWith('eslint-disable'))
        return lintDirective(input, comment, pair, 'eslint');
    if (raw.startsWith('stylelint-disable'))
        return forbidden;
    if (raw.startsWith('eslint '))
        return raw.includes(':') ? forbidden : nonapproval;
    if (raw.startsWith('Stryker disable'))
        return strykerDirective(input, comment, raw);
    if (coverageIgnorePrefixes.some((name) => raw.startsWith(`${name} ignore`)))
        return coverageDirective(input, comment, raw);
    const tsMarker = typescriptMarker(comment);
    if (tsMarker)
        return { ...typescriptDirective(input, comment, tsMarker), markerOffset: tsMarker.offset };
    if (raw.startsWith('@ts-'))
        return forbidden;
    if (raw.startsWith('jscpd:ignore-'))
        return jscpdDirective(input, comment, pair, raw);
    if (raw.startsWith('@'))
        return knipDirective(input, comment, raw);
    return isUnknownPrefix(raw) ? unknown : nonapproval;
}
function isSecretlintDirective(raw) {
    return raw.startsWith('secretlint-disable') || raw.startsWith('secretlint-enable');
}
function classifyComment(input, comment, pair, raw) {
    if (raw.startsWith('prettier-ignore'))
        return nonapproval;
    if ((!input.isSecretlintIgnored && isSecretlintDirective(raw)) ||
        raw.startsWith('global ') ||
        raw.startsWith('exported ') ||
        (raw.startsWith('eslint-enable') && !comment.text.startsWith('//')) ||
        raw.startsWith('stylelint-enable'))
        return forbidden;
    return input.file.endsWith('.css')
        ? classifyCss(input, comment, pair, raw)
        : classifyJs(input, comment, pair, raw);
}
function classifyCommentDecisions(input, comment, pair, isPrimaryMarkerSkipped) {
    const raw = body(comment);
    const decision = isPrimaryMarkerSkipped ? undefined : classifyComment(input, comment, pair, raw);
    const whole = decision && {
        ...decision,
        markerOffset: decision.markerOffset ?? comment.text.indexOf(raw),
    };
    if (!comment.text.startsWith('/*') || !comment.text.includes('\n'))
        return whole ? [whole] : [];
    let nextLineOffset = 0;
    const lines = raw.split(/\r?\n/u).map((line) => {
        const text = line.replace(/^\s*\*\s?/u, '').trim();
        const offset = comment.text.indexOf(text, nextLineOffset);
        nextLineOffset = offset + text.length;
        return { text, offset };
    });
    const hasLeadingKnipTag = !input.file.endsWith('.css') &&
        comment.text.startsWith('/**') &&
        lines[0]?.text.startsWith('@') &&
        knipDirective(input, comment, lines[0].text, lines[0].offset).classification !== 'nonapproval';
    const embedded = lines
        .map(({ text: line, offset }, index) => {
        if (index === 0 && !hasLeadingKnipTag && whole?.classification !== 'nonapproval')
            return;
        if (comment.text.startsWith('/**') && line.startsWith('@')) {
            const decision = knipDirective(input, comment, line, offset);
            return decision.classification === 'nonapproval'
                ? undefined
                : { ...decision, markerOffset: offset };
        }
        if ((!input.isSecretlintIgnored && isSecretlintDirective(line)) ||
            line.startsWith('eslint-enable') ||
            line.startsWith('stylelint-enable') ||
            line.startsWith('global ') ||
            line.startsWith('exported '))
            return { ...forbidden, markerOffset: offset };
        return isUnknownPrefix(line) ? { ...unknown, markerOffset: offset } : undefined;
    })
        .filter((decision) => decision !== undefined);
    if (hasLeadingKnipTag || !whole)
        return embedded;
    if (whole.classification === 'nonapproval')
        return embedded.length > 0 ? embedded : [whole];
    return [whole, ...embedded];
}
function areCommentOffsetsValid(input, ordered) {
    return ordered.every((comment, index) => comment.file === input.file &&
        comment.start >= 0 &&
        comment.end <= input.source.length &&
        comment.start < comment.end &&
        comment.start >= (ordered[index - 1]?.end ?? 0) &&
        (comment.affectedStart === undefined
            ? comment.affectedEnd === undefined
            : comment.affectedEnd !== undefined &&
                comment.affectedStart >= comment.end &&
                comment.affectedEnd > comment.affectedStart &&
                comment.affectedEnd <= input.source.length) &&
        input.source.slice(comment.start, comment.end) === comment.text);
}
function isRequiredAffectedSpanMissing(input, comment) {
    return (Boolean(input.requireAffectedSpan) &&
        coverageAffectedDirective.test(body(comment)) &&
        (comment.affectedStart === undefined ||
            comment.affectedEnd === undefined ||
            comment.affectedStart < comment.end ||
            comment.affectedEnd <= comment.affectedStart ||
            comment.affectedEnd > input.source.length));
}
function hasSafeCommentOffsets(comments) {
    return comments.every((comment) => Number.isSafeInteger(comment.start) &&
        Number.isSafeInteger(comment.end) &&
        (comment.affectedStart === undefined || Number.isSafeInteger(comment.affectedStart)) &&
        (comment.affectedEnd === undefined || Number.isSafeInteger(comment.affectedEnd)));
}
function prepareInput(input, isTestFile) {
    if (Object.hasOwn(input, 'mode'))
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/suppression/options',
                    path: input.file,
                    message: 'The suppression parser does not accept a form mode.',
                },
            ],
        };
    const hasSafeOffsets = hasSafeCommentOffsets(input.comments);
    const ordered = hasSafeOffsets
        ? [...input.comments].toSorted((left, right) => left.start - right.start)
        : [];
    if (!hasSafeOffsets || !areCommentOffsetsValid(input, ordered))
        return {
            ok: false,
            diagnostics: [
                {
                    code: 'common-ts/suppression/comment',
                    path: input.file,
                    message: 'Comment offsets must match non-overlapping comments in the supplied source.',
                },
            ],
        };
    if (isTestFile === undefined) {
        const diagnostics = [];
        const testFiles = normalizedPatterns(input.testFiles, '/testFiles', diagnostics);
        if (diagnostics.length > 0)
            return { ok: false, diagnostics };
        isTestFile = selectPaths({ paths: [input.file], include: testFiles }).length > 0;
    }
    return {
        ok: true,
        value: {
            ...input,
            isTestFile,
            comments: ordered,
            lineStarts: lineStarts(input.source),
            nextCodeAfterComment: codeAfterComments(input.source, ordered),
            nextCodeAtOffset: new Map(),
        },
    };
}
export function inspectRawSuppressionOccurrences(input) {
    return inspectRawOccurrences(input);
}
export function inspectRawSuppressionOccurrencesForFile(input, isTestFile, spanDiagnostics) {
    return inspectRawOccurrences(input, {
        isTestFile,
        shouldIncludeMarkerStart: true,
        spanDiagnostics,
    });
}
function rawOccurrence(classified, comment, pair, shouldIncludeMarkerStart) {
    const { metadataStart, metadataEnd, markerOffset, ...decision } = classified;
    return {
        decision,
        ...(metadataStart !== undefined && { metadataStart }),
        ...(metadataEnd !== undefined && { metadataEnd }),
        ...(shouldIncludeMarkerStart &&
            markerOffset !== undefined && {
            markerStart: comment.start + markerOffset,
        }),
        start: comment.start,
        end: comment.end,
        ...(pair && { closingStart: pair.start, closingEnd: pair.end }),
        ...(comment.affectedEnd !== undefined && { affectedEnd: comment.affectedEnd }),
        ...(comment.affectedStart !== undefined && { affectedStart: comment.affectedStart }),
    };
}
function inspectRawOccurrences(input, { isTestFile, shouldIncludeMarkerStart = false, spanDiagnostics, } = {}) {
    const preparedResult = prepareInput(input, isTestFile);
    if (!preparedResult.ok)
        return preparedResult;
    const prepared = preparedResult.value;
    const ordered = prepared.comments;
    const occurrences = [];
    const pairs = pairedRangeIndexes(ordered);
    const pairedEnds = new Set(pairs.values());
    for (let index = 0; index < ordered.length; index++) {
        if (pairedEnds.has(index))
            continue;
        const comment = ordered[index];
        const hasMissingSpan = isRequiredAffectedSpanMissing(input, comment);
        if (hasMissingSpan) {
            const diagnostic = {
                code: 'common-ts/suppression/span',
                path: input.file,
                message: 'This coverage hint needs a parser-confirmed affected syntax span.',
            };
            if (!spanDiagnostics)
                return { ok: false, diagnostics: [diagnostic] };
            spanDiagnostics.push(diagnostic);
        }
        const closingIndex = pairs.get(index);
        const pair = closingIndex === undefined ? undefined : ordered[closingIndex];
        for (const classified of classifyCommentDecisions(prepared, comment, pair, hasMissingSpan))
            occurrences.push(rawOccurrence(classified, comment, pair, shouldIncludeMarkerStart));
    }
    return { ok: true, value: occurrences };
}
export function inspectSuppressionOccurrences(input) {
    const inspected = inspectRawSuppressionOccurrences(input);
    if (!inspected.ok)
        return inspected;
    return {
        ok: true,
        value: inspected.value.map((item) => {
            const { decision } = item;
            const span = {
                start: item.start,
                end: item.end,
                ...(item.closingStart !== undefined && { closingStart: item.closingStart }),
                ...(item.closingEnd !== undefined && { closingEnd: item.closingEnd }),
                ...(item.affectedStart !== undefined && { affectedStart: item.affectedStart }),
                ...(item.affectedEnd !== undefined && { affectedEnd: item.affectedEnd }),
            };
            if (decision.classification !== 'approval') {
                const { classification, reason } = decision;
                return { ...span, decision: { classification, ...(reason && { reason }) } };
            }
            const observation = decision.observation;
            if (!observation?.approvalId)
                return {
                    ...span,
                    decision: {
                        classification: 'forbidden',
                        ...(observation && { missingApproval: observation }),
                    },
                };
            return {
                ...span,
                decision: {
                    classification: 'approval',
                    observation: { ...observation, approvalId: observation.approvalId },
                },
            };
        }),
    };
}
export function inspectSuppressionComments(input) {
    const inspected = inspectSuppressionOccurrences(input);
    return inspected.ok
        ? { ok: true, value: inspected.value.map((item) => item.decision) }
        : inspected;
}
