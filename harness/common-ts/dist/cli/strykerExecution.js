import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isWithin } from '../core/collect/isWithin.js';
import { isExactRepositoryPath } from '../core/pure/repositoryValidation.js';
import { runMutationFloorCheck, runMutationTargetExtraction, runSourceScanCheck, runStrykerConfigCheck, } from './strykerChecks.js';
async function regularDirectory(root, directory) {
    if (!path.isAbsolute(root) || !path.isAbsolute(directory) || !isWithin(root, directory))
        throw new Error('Invalid base path.');
    let current = root;
    for (const segment of ['', ...path.relative(root, directory).split(path.sep).filter(Boolean)]) {
        current = path.join(current, segment);
        const metadata = await lstat(current);
        if (!metadata.isDirectory() || metadata.isSymbolicLink())
            throw new Error('Use directories without symlinks.');
    }
    const physical = await realpath(directory);
    if (!isWithin(await realpath(root), physical))
        throw new Error('Directory resolves outside root.');
    return physical;
}
async function explicitFile(location, file) {
    if (!isExactRepositoryPath(file))
        throw new Error('Use an exact relative path.');
    const base = await regularDirectory(location.repoRoot, location.basePath);
    const absolute = path.resolve(base, file);
    if (!isWithin(base, absolute))
        throw new Error('Path escapes base.');
    await regularDirectory(base, path.dirname(absolute));
    return absolute;
}
async function readPending(location, file) {
    const absolute = await explicitFile(location, file);
    const metadata = await lstat(absolute);
    if (!metadata.isFile() || metadata.isSymbolicLink())
        throw new Error('Use a regular JSON ledger.');
    return JSON.parse(await readFile(absolute, 'utf8'));
}
export async function executeStrykerCommand(arguments_, location) {
    const checkId = `common-ts/${arguments_.command}`;
    try {
        switch (arguments_.command) {
            case 'mutation-floor': {
                return await runMutationFloorCheck({
                    ...location,
                    ...arguments_.options,
                    reportPath: arguments_.report,
                    ...(arguments_.ledger !== undefined && { exceptionsPath: arguments_.ledger }),
                });
            }
            case 'stryker-config': {
                return await runStrykerConfigCheck({ ...location, ...arguments_.options });
            }
            case 'source-scan': {
                return await runSourceScanCheck({
                    ...location,
                    ...arguments_.options,
                    include: arguments_.include,
                    exclude: arguments_.exclude,
                    helperInclude: arguments_.helperInclude,
                    helperExclude: arguments_.helperExclude,
                    tsconfig: arguments_.tsconfig,
                    ...(arguments_.ledger !== undefined && {
                        pending: await readPending(location, arguments_.ledger),
                    }),
                });
            }
            case 'mutation-targets': {
                const result = await runMutationTargetExtraction({
                    ...location,
                    reportPath: arguments_.report,
                    targets: arguments_.targets,
                });
                if (result.status !== 'pass' || arguments_.output === undefined)
                    return result;
                const output = await explicitFile(location, arguments_.output);
                if (result.artifact === undefined)
                    throw new Error('Extraction produced no artifact.');
                // Exclusive creation protects reports, ledgers, tracked inputs and symlinks from overwrites.
                await writeFile(output, result.artifact, { encoding: 'utf8', flag: 'wx' });
                return result;
            }
        }
    }
    catch {
        return {
            checkId,
            status: 'error',
            diagnostics: [
                {
                    code: `${checkId}/input`,
                    path: '',
                    message: 'Cannot load the explicit ledger or create a new output file inside basePath without symlinks or overwrites.',
                },
            ],
        };
    }
}
