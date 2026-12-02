import { execFile, spawn } from 'node:child_process';
import { Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { StringDecoder } from 'node:string_decoder';
import { setImmediate as waitForOutputEvents } from 'node:timers/promises';
import { promisify } from 'node:util';
import { CopyFailure } from '../core/collect/copyFilesystem.js';
import { copyPathContext, inspectCopyPathBoundary } from '../core/pure/copyPaths.js';
const executeFile = promisify(execFile);
export function subscribeCopySignals(listener) {
    const interrupt = () => {
        listener('SIGINT');
    };
    const terminate = () => {
        listener('SIGTERM');
    };
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', terminate);
    return () => {
        process.off('SIGINT', interrupt);
        process.off('SIGTERM', terminate);
    };
}
function isPartialSgr(text, start) {
    return text[start] === '\u{1B}' && /^(?:\[[0-9;]*)?$/u.test(text.slice(start + 1));
}
function copyOutputCut(text, start, root) {
    let keep = Math.min(root.length - 1, text.length - start);
    while (keep > 0 && !root.startsWith(text.slice(-keep)))
        keep--;
    const escape = text.lastIndexOf('\u{1B}');
    const cut = text.length - keep;
    return escape >= start && isPartialSgr(text, escape) ? Math.min(cut, escape) : cut;
}
function mapCopyOutput(chunk, roots, state, isFinal) {
    const text = state.context + state.pending + chunk;
    let cursor = state.context.length;
    let match = text.indexOf(roots.copyRoot, cursor);
    const output = [];
    while (match !== -1) {
        const end = match + roots.copyRoot.length;
        const boundary = inspectCopyPathBoundary(text, match, end);
        if (!isFinal && (boundary.after === text.length || isPartialSgr(text, boundary.after)))
            break;
        output.push(text.slice(cursor, match), boundary.matches ? roots.sourceRoot : roots.copyRoot);
        cursor = end;
        match = text.indexOf(roots.copyRoot, cursor);
    }
    let cut = text.length;
    if (!isFinal)
        cut = match === -1 ? copyOutputCut(text, cursor, roots.copyRoot) : match;
    output.push(text.slice(cursor, cut));
    state.pending = text.slice(cut);
    state.context = copyPathContext(text, cut);
    return output.join('');
}
function mappedOutput(roots) {
    const decoder = new StringDecoder('utf8');
    const state = { pending: '', context: '' };
    return new Transform({
        transform(chunk, _encoding, done) {
            done(undefined, mapCopyOutput(decoder.write(chunk), roots, state, false));
        },
        flush(done) {
            done(undefined, mapCopyOutput(decoder.end(), roots, state, true));
        },
    });
}
export async function captureCopyCommand(input) {
    const { stdout } = await executeFile(input.command[0], input.command.slice(1), {
        cwd: input.cwd,
        env: input.environment,
        shell: false,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
    return stdout;
}
function startCopyProcess(input) {
    const environment = { ...input.environment };
    if (input.roots &&
        environment.FORCE_COLOR === undefined &&
        [input.stdout, input.stderr].some((stream) => 'isTTY' in stream && stream.isTTY))
        environment.FORCE_COLOR = '1';
    return spawn(input.command[0], input.command.slice(1), {
        cwd: input.cwd,
        env: environment,
        shell: false,
        stdio: [
            'inherit',
            !input.roots && input.stdout === process.stdout ? 'inherit' : 'pipe',
            !input.roots && input.stderr === process.stderr ? 'inherit' : 'pipe',
        ],
    });
}
async function forwardCopyOutput(readable, writable, roots, onError) {
    // A private writer waits for callbacks without ending the caller's shared stream.
    let pendingWrite = Promise.resolve();
    const forwarding = new Writable({
        write(chunk, encoding, done) {
            pendingWrite = new Promise((resolve) => {
                writable.write(chunk, encoding, (error) => {
                    done(error);
                    resolve();
                });
            });
        },
    });
    const fail = (error) => {
        forwarding.destroy(error);
    };
    writable.on('error', fail);
    try {
        if (roots)
            await pipeline(readable, mappedOutput(roots), forwarding);
        else
            await pipeline(readable, forwarding);
    }
    catch (error) {
        onError(error);
        // A failed pipeline may leave a shared-stream write pending, whose error event
        // can follow its callback. Keep the listener until both have been handled.
        await pendingWrite;
        await waitForOutputEvents();
    }
    finally {
        writable.off('error', fail);
    }
}
function waitForCopyExit(child) {
    return new Promise((resolve) => {
        child.once('error', (error) => {
            resolve({ error });
        });
        child.once('exit', (code, signal) => {
            resolve({ code, signal });
        });
    });
}
export async function runCopyProcess(input) {
    const child = startCopyProcess(input);
    const completed = waitForCopyExit(child);
    let outputFailure;
    const onOutputError = (error) => {
        outputFailure ??= new CopyFailure('run/output', input.cwd, error instanceof Error ? error.message : String(error));
        child.kill('SIGKILL');
        child.stdin?.destroy();
        child.stdout?.destroy();
        child.stderr?.destroy();
    };
    const streams = new Set([input.stdout, input.stderr]);
    for (const stream of streams)
        stream.on('error', onOutputError);
    const outputs = [];
    for (const [readable, writable] of [
        [child.stdout, input.stdout],
        [child.stderr, input.stderr],
    ]) {
        if (readable)
            outputs.push(forwardCopyOutput(readable, writable, input.roots, onOutputError));
    }
    // A handled signal still makes the run fail even if the child exits successfully.
    const signals = { isReceived: false };
    const unsubscribe = input.onSignal?.((signal) => {
        signals.isReceived = true;
        child.kill(signal);
    });
    try {
        const exit = await completed;
        await Promise.all(outputs);
        if (exit.error)
            throw new CopyFailure('run/executable', input.command[0], exit.error.message);
        if (outputFailure)
            throw outputFailure;
        return !signals.isReceived && exit.code === 0 && exit.signal === null ? 0 : 1;
    }
    finally {
        unsubscribe?.();
        for (const stream of streams)
            stream.off('error', onOutputError);
    }
}
