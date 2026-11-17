import { lstat } from 'node:fs/promises';
export class CopyFailure extends Error {
    diagnostic;
    constructor(code, path, message) {
        super(message);
        this.diagnostic = { code: `common-ts/copy-${code}`, path, message };
    }
}
export function hasErrorCode(error, code) {
    return error instanceof Error && 'code' in error && error.code === code;
}
export async function copyStats(file) {
    try {
        return await lstat(file);
    }
    catch (error) {
        if (hasErrorCode(error, 'ENOENT') || hasErrorCode(error, 'ENOTDIR'))
            return;
        throw error;
    }
}
