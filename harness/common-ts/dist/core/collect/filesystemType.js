import { statfs } from 'node:fs/promises';
export async function readFilesystemType(path) {
    try {
        const stats = await statfs(path);
        return stats.type;
    }
    catch {
        return undefined;
    }
}
