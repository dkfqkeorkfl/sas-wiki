import path from 'node:path';
import { matchSuppressionDecisions } from '#common-ts/core/pure/suppressionMatching';
import { inspectSuppressionOccurrences, } from '#common-ts/core/pure/suppressionMarkers';
import { documentationUrl } from '../rulePaths.js';
function astChildren(value) {
    if (Array.isArray(value))
        return value;
    if (typeof value !== 'object' || value === null)
        return [];
    const record = value;
    return typeof record.type === 'string'
        ? Object.entries(record)
            .filter(([key]) => !['parent', 'comments', 'tokens'].includes(key))
            .map(([, child]) => child)
            .filter((child) => typeof child === 'object' && child !== null)
        : [];
}
function astRange(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return undefined;
    const record = value;
    if (!Array.isArray(record.range))
        return undefined;
    const [start, end] = record.range;
    return typeof start === 'number' && typeof end === 'number' ? [start, end] : undefined;
}
const coverageForms = ['next', 'if', 'else'];
function coveredRange(node, form) {
    if (form === 'next')
        return astRange(node);
    if (typeof node !== 'object' || node === null || Array.isArray(node))
        return undefined;
    const record = node;
    const branch = form === 'if' ? 'consequent' : 'alternate';
    return record.type === 'IfStatement' ? astRange(record[branch]) : undefined;
}
function indexCoverageNodes(root, source) {
    const pending = [root];
    const seen = new Set();
    const byStart = {
        next: new Map(),
        if: new Map(),
        else: new Map(),
    };
    while (pending.length > 0) {
        const next = pending.pop();
        if (typeof next !== 'object' || next === null || seen.has(next))
            continue;
        seen.add(next);
        pending.push(...astChildren(next));
        const range = astRange(next);
        if (!range)
            continue;
        const [start, end] = range;
        for (const form of coverageForms) {
            const affected = coveredRange(next, form);
            const previous = byStart[form].get(start);
            if (affected && (!previous || end > previous.affected[1]))
                byStart[form].set(start, { start, affected });
        }
    }
    const nonWhitespacePrefix = new Uint32Array(source.length + 1);
    for (let index = 0; index < source.length; index++)
        nonWhitespacePrefix[index + 1] =
            nonWhitespacePrefix[index] + Number(source[index].trim().length > 0);
    return {
        candidates: {
            next: byStart.next
                .values()
                .toArray()
                .toSorted((left, right) => left.start - right.start),
            if: byStart.if
                .values()
                .toArray()
                .toSorted((left, right) => left.start - right.start),
            else: byStart.else
                .values()
                .toArray()
                .toSorted((left, right) => left.start - right.start),
        },
        nonWhitespacePrefix,
    };
}
function affectedNodeSpan(index, after, form) {
    const candidates = index.candidates[form];
    let left = 0;
    let right = candidates.length;
    while (left < right) {
        const middle = (left + right) >>> 1;
        if (candidates[middle].start < after)
            left = middle + 1;
        else
            right = middle;
    }
    const candidate = candidates.at(left);
    if (!candidate)
        return;
    return index.nonWhitespacePrefix[candidate.start] === index.nonWhitespacePrefix[after]
        ? candidate.affected
        : undefined;
}
function sourceComments(context, file) {
    const source = context.sourceCode.text;
    let coverageIndex;
    return context.sourceCode.getAllComments().map((comment) => {
        if (!comment.range)
            throw new Error('Comment ranges are required for suppression analysis.');
        const [start, end] = comment.range;
        const text = source.slice(start, end);
        const form = /^(?:\/\/|\/\*)\s*(?:v8|c8|istanbul|node:coverage) ignore (next|if|else)\b/u.exec(text)?.[1];
        let span;
        if (form) {
            coverageIndex ??= indexCoverageNodes(context.sourceCode.ast, source);
            span = affectedNodeSpan(coverageIndex, end, form);
        }
        return {
            file,
            text,
            start,
            end,
            ...(span && { affectedStart: span[0], affectedEnd: span[1] }),
        };
    });
}
function reportDecisions(context, occurrences, options, file) {
    const messages = matchSuppressionDecisions({
        decisions: occurrences.map((item) => item.decision),
        grants: options.grants,
        file,
        coreRules: options.coreRules ?? [],
    });
    for (const [index, detail] of messages.entries()) {
        if (detail === undefined)
            continue;
        const occurrence = occurrences[index];
        context.report({
            loc: {
                start: context.sourceCode.getLocFromIndex(occurrence.start),
                end: context.sourceCode.getLocFromIndex(occurrence.end),
            },
            messageId: 'unapproved',
            data: { detail },
        });
    }
}
function checkFile(context, options) {
    const file = path.relative(options.basePath, context.filename).replaceAll('\\', '/');
    if (file.startsWith('../') || path.isAbsolute(file))
        return;
    const inspected = inspectSuppressionOccurrences({
        file,
        source: context.sourceCode.text,
        comments: sourceComments(context, file),
        projectKind: options.projectKind,
        testFiles: options.testFiles,
        customTags: options.customTags,
        requireAffectedSpan: true,
    });
    if (!inspected.ok)
        throw new Error(inspected.diagnostics.map((item) => item.message).join(' '));
    reportDecisions(context, inspected.value, options, file);
}
const defaults = {
    basePath: '/',
    grants: [],
    projectKind: 'app',
    testFiles: [],
};
const rule = {
    meta: {
        type: 'problem',
        docs: {
            description: 'Require a reviewed grant for each supported inline suppression.',
            url: documentationUrl('no-unapproved-suppressions'),
        },
        schema: [
            {
                type: 'object',
                additionalProperties: true,
                required: ['basePath', 'grants'],
                properties: {
                    basePath: {
                        type: 'string',
                        description: 'Absolute path origin for exact grant file identities.',
                    },
                    grants: {
                        type: 'array',
                        description: 'Validated inline grants, included in the lint cache key.',
                    },
                },
            },
        ],
        defaultOptions: [defaults],
        messages: { unapproved: '{{detail}}' },
    },
    create(context) {
        return {
            Program() {
                checkFile(context, context.options[0]);
            },
        };
    },
};
export default rule;
