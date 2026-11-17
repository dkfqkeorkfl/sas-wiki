import { randomUUID } from 'node:crypto';
import { link, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { copyLockName } from './copyDestination.js';
import { copyStats, hasErrorCode } from './copyFilesystem.js';
function isAlive(pid) {
    if (!Number.isSafeInteger(pid) || pid <= 0)
        return false;
    try {
        process.kill(pid, 0);
        return true;
    }
    catch (error) {
        if (hasErrorCode(error, 'ESRCH'))
            return false;
        if (hasErrorCode(error, 'EPERM'))
            return true;
        throw error;
    }
}
async function isLockLinked(temporary, lock) {
    try {
        await link(temporary, lock);
        return true;
    }
    catch (error) {
        if (hasErrorCode(error, 'EEXIST'))
            return false;
        throw error;
    }
}
async function readHolder(lock) {
    try {
        return Number(await readFile(lock, 'utf8'));
    }
    catch (error) {
        if (hasErrorCode(error, 'ENOENT'))
            return;
        throw error;
    }
}
async function ownLock(lock, temporary) {
    const held = await copyStats(temporary);
    let isReleased = false;
    return async () => {
        if (isReleased)
            return;
        isReleased = true;
        const current = await copyStats(lock);
        if (current && current.ino === held?.ino && current.dev === held.dev)
            await unlink(lock);
    };
}
async function claimLock(input) {
    while (!(await isLockLinked(input.temporary, input.lock))) {
        const pid = await readHolder(input.lock);
        if (pid === undefined)
            continue;
        if (isAlive(pid)) {
            input.onWait?.({ pid });
            await setTimeout(input.retryMs);
            continue;
        }
        // Each dead guard is reclaimed under its own guard, using the same protocol.
        const releaseGuard = await claimLock({
            ...input,
            lock: `${input.lock}.reclaim`,
            temporary: input.guardTemporary,
            onWait: undefined,
            beforeReclaim: undefined,
        });
        try {
            await input.beforeReclaim?.();
            const holder = await readHolder(input.lock);
            if (holder !== undefined && !isAlive(holder))
                await unlink(input.lock);
        }
        finally {
            await releaseGuard();
        }
    }
    return ownLock(input.lock, input.temporary);
}
export async function acquireCopyLock(input) {
    const lock = path.join(input.destination, copyLockName);
    const temporary = `${lock}.${randomUUID()}.tmp`;
    const guardTemporary = `${lock}.${randomUUID()}.tmp`;
    await writeFile(temporary, String(input.pid ?? process.pid), { flag: 'wx', mode: 0o600 });
    try {
        await writeFile(guardTemporary, String(input.pid ?? process.pid), { flag: 'wx', mode: 0o600 });
        return await claimLock({
            lock,
            temporary,
            guardTemporary,
            retryMs: input.retryMs ?? 100,
            onWait: input.onWait,
            beforeReclaim: input.beforeReclaim,
        });
    }
    finally {
        await rm(temporary, { force: true });
        await rm(guardTemporary, { force: true });
    }
}
