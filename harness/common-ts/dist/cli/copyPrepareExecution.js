import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { CopyFailure, copyStats } from '../core/collect/copyFilesystem.js';
import { writeCopyRecord } from '../core/collect/copyRecord.js';
import { sourceScanShellWords } from '../core/collect/sourceScanGit.js';
import { planCopySync, shouldRunPrepare, } from '../core/pure/copySync.js';
import { selectPaths } from '../core/pure/paths.js';
import { runCopyProcess } from './copyProcessExecution.js';
export function parseCopyPrepare(options) {
    return options.prepare.map((prepare) => {
        const words = sourceScanShellWords(prepare.command);
        if (!words?.[0])
            throw new CopyFailure('run/prepare-command', prepare.command, 'Use executable words without shell expansion or operators.');
        return { ...prepare, words };
    });
}
function isPrepareRecord(value) {
    return (typeof value === 'object' &&
        value !== null &&
        'command' in value &&
        typeof value.command === 'string' &&
        'succeeded' in value &&
        typeof value.succeeded === 'boolean' &&
        'entries' in value &&
        Array.isArray(value.entries) &&
        planCopySync({ entries: value.entries, previous: [] }).ok);
}
async function readPrepareRecords(file) {
    const stats = await copyStats(file);
    if (!stats)
        return [];
    if (!stats.isFile())
        throw new CopyFailure('run/prepare', file, 'Prepare records must be a regular file.');
    const records = JSON.parse(await readFile(file, 'utf8'));
    if (!Array.isArray(records) || !records.every(isPrepareRecord))
        throw new CopyFailure('run/prepare', file, 'Invalid prepare records.');
    return records;
}
async function writePrepareRecords(file, records) {
    await writeCopyRecord(file, JSON.stringify(records));
}
function createPrepareRecord(prepare, entries) {
    const matched = new Set(selectPaths({ paths: entries.map((entry) => entry.path), include: prepare.when }));
    return {
        command: prepare.command,
        succeeded: false,
        entries: entries.filter((entry) => matched.has(entry.path)),
    };
}
export async function runCopyPrepare(input) {
    if (input.commands.length === 0)
        return;
    const file = path.join(input.destination, 'prepare.json');
    const records = await readPrepareRecords(file);
    for (const [index, prepare] of input.commands.entries()) {
        const { command, when } = prepare;
        if (!shouldRunPrepare({
            command,
            when,
            entries: input.entries,
            isNewCopy: input.isNew,
            previous: records[index],
        })) {
            input.statuses.push({ command, status: 'skipped' });
            continue;
        }
        const record = createPrepareRecord(prepare, input.entries);
        records[index] = record;
        // Persist failure first so an interrupted prepare is retried.
        await writePrepareRecords(file, records);
        try {
            const exitCode = await runCopyProcess({ ...input.process, command: prepare.words });
            if (exitCode !== 0)
                throw new CopyFailure('run/prepare', command, 'Prepare command failed.');
            record.succeeded = true;
            await writePrepareRecords(file, records);
            input.statuses.push({ command, status: 'ran' });
        }
        catch (error) {
            input.statuses.push({ command, status: 'failed' });
            throw error;
        }
    }
}
