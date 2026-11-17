import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { checkSuppressionArtifacts, } from '../pure/suppressionArtifacts.js';
import { isPlainRecord } from '../pure/grants.js';
import { isWithin } from './isWithin.js';
function failure(at, message) {
    return {
        ok: false,
        diagnostics: [{ code: 'common-ts/suppression-artifacts/input', path: at, message }],
    };
}
async function isRegularWithin(root, file, isDirectory) {
    if (!isWithin(root, file))
        return false;
    let current = root;
    for (const part of ['', ...path.relative(root, file).split(path.sep).filter(Boolean)]) {
        current = path.join(current, part);
        const metadata = await lstat(current);
        if (metadata.isSymbolicLink())
            return false;
        if (current !== file && !metadata.isDirectory())
            return false;
    }
    const metadata = await lstat(file);
    return isDirectory ? metadata.isDirectory() : metadata.isFile();
}
/**
@sourceScan
*/
export async function collectSuppressionArtifacts(input) {
    if (!isPlainRecord(input) ||
        typeof input.repoRoot !== 'string' ||
        typeof input.basePath !== 'string' ||
        typeof input.reportPath !== 'string' ||
        !input.reportPath ||
        !path.isAbsolute(input.repoRoot) ||
        !path.isAbsolute(input.basePath))
        return failure('/reportPath', 'Explicit report path and absolute repository/base paths are required.');
    let report;
    try {
        const root = path.resolve(input.repoRoot);
        const base = path.resolve(input.basePath);
        if (!(await isRegularWithin(root, base, true)))
            return failure('/basePath', 'Base path must be a directory inside the repository without symlinks.');
        const physicalRoot = await realpath(root);
        const physicalBase = await realpath(base);
        if (!isWithin(physicalRoot, physicalBase))
            return failure('/basePath', 'Base path resolves outside the repository.');
        const file = path.resolve(physicalBase, input.reportPath);
        if (!(await isRegularWithin(physicalBase, file, false)))
            return failure('/reportPath', 'Report must be a regular file inside the base path without symlinks.');
        const physicalFile = await realpath(file);
        if (!isWithin(physicalBase, physicalFile))
            return failure('/reportPath', 'Report resolves outside the base path.');
        report = JSON.parse(await readFile(physicalFile, 'utf8'));
    }
    catch {
        return failure('/reportPath', 'Cannot resolve or read the explicit regular JSON report.');
    }
    // Report file keys and caller observations are projected relative to the supplied basePath.
    return checkSuppressionArtifacts({
        tool: input.tool,
        report,
        selectedFiles: input.selectedFiles,
        gate: input.gate,
        source: input.source,
        inline: input.inline,
        settings: input.settings,
    });
}
