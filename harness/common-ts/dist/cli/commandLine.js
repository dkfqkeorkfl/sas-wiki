import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runGitProcess } from '../core/collect/gitProcess.js';
import { repositoryCommands } from './repositoryArguments.js';
import { executeRepositoryCommand } from './repositoryExecution.js';
import { strykerCommands } from './strykerArguments.js';
import { executeStrykerCommand } from './strykerExecution.js';
import { runLintEffectiveConfigCheck } from './lintEffectiveConfigChecks.js';
import { exitCodeFor, parseCliArguments, renderCheckResult, runAliasCheck, } from './index.js';
import { requestedCommand } from './arguments.js';
import { argumentsBeforeTerminator, copyResultArguments } from './copyArguments.js';
import { executeCopyCommand, renderCopyResult } from './copyCliExecution.js';
import { newOutputFile } from './outputFiles.js';
function failureCheckId(requested) {
    const commandNames = [
        'aliases',
        'copy',
        ...repositoryCommands,
        ...strykerCommands,
        'lint-effective-config',
    ];
    return requested !== undefined && commandNames.includes(requested)
        ? `common-ts/${requested}`
        : 'common-ts/cli';
}
function fallbackFormat(arguments_) {
    const isJsonRequested = arguments_.some((argument, index) => argument === '--format=json' || (argument === '--format' && arguments_[index + 1] === 'json'));
    return isJsonRequested ? 'json' : 'text';
}
function outputFailure(output) {
    return {
        checkId: 'common-ts/copy',
        status: 'error',
        diagnostics: [
            {
                code: 'common-ts/copy/output',
                path: output,
                message: 'Cannot create a new output file inside basePath without symlinks or overwrites.',
            },
        ],
    };
}
function repositoryFailure(checkId, cwd) {
    return {
        checkId,
        status: 'error',
        diagnostics: [
            {
                code: `${checkId}/repository`,
                path: cwd,
                message: 'Cannot determine the Git repository root.',
            },
        ],
    };
}
async function findRepositoryRoot(cwd) {
    const { stdout } = await runGitProcess(['rev-parse', '--show-toplevel'], {
        cwd,
        encoding: 'utf8',
        timeout: 10_000,
        maxBuffer: 1024 * 1024,
    });
    return stdout.endsWith('\n') ? stdout.slice(0, -1) : stdout;
}
async function executeCommand(command, input) {
    switch (command.command) {
        case 'copy': {
            return executeCopyCommand(input.repoRoot, command.options);
        }
        case 'lint-effective-config': {
            return runLintEffectiveConfigCheck(command.options);
        }
        case 'aliases': {
            return runAliasCheck({ ...input, source: command.source, tools: command.tools });
        }
        case 'mutation-floor':
        case 'mutation-targets':
        case 'source-scan':
        case 'stryker-config': {
            return executeStrykerCommand(command, input);
        }
        default: {
            return executeRepositoryCommand(command, input);
        }
    }
}
async function execute(parsed, checkId, cwd, copyRouting) {
    const outputFile = copyRouting?.output;
    const selection = parsed.ok ? parsed.value : parsed;
    if (outputFile === undefined && !('command' in selection))
        return { result: { checkId, status: 'error', diagnostics: selection.diagnostics } };
    let repositoryRoot;
    try {
        repositoryRoot = await findRepositoryRoot(cwd);
    }
    catch {
        return { result: repositoryFailure(checkId, cwd) };
    }
    const basePath = 'basePath' in selection ? selection.basePath : copyRouting?.basePath;
    const input = { repoRoot: repositoryRoot, basePath: path.resolve(cwd, basePath ?? '.') };
    let output;
    if (outputFile !== undefined) {
        try {
            await newOutputFile(input, outputFile);
            output = { ...input, file: outputFile };
        }
        catch {
            return { result: outputFailure(outputFile) };
        }
    }
    return 'command' in selection
        ? { result: await executeCommand(selection, input), output }
        : { result: { checkId, status: 'error', diagnostics: selection.diagnostics }, output };
}
export async function runCommandLine(arguments_, cwd, streams) {
    const resultArguments = argumentsBeforeTerminator(arguments_);
    const parsed = parseCliArguments(arguments_);
    const requested = requestedCommand(resultArguments);
    const isCopyRequested = requested === 'copy';
    const copyRouting = isCopyRequested ? copyResultArguments(resultArguments) : undefined;
    const format = parsed.ok ? parsed.value.format : fallbackFormat(resultArguments);
    const checkId = parsed.ok ? `common-ts/${parsed.value.command}` : failureCheckId(requested);
    let { result, output: copyOutput } = await execute(parsed, checkId, cwd, copyRouting);
    if (copyOutput !== undefined) {
        try {
            const output = await newOutputFile(copyOutput, copyOutput.file);
            await writeFile(output, renderCopyResult(result, format), { encoding: 'utf8', flag: 'wx' });
        }
        catch {
            result = outputFailure(copyOutput.file);
            copyOutput = undefined;
        }
    }
    if (copyOutput === undefined) {
        // Keep stdout available for the tool's own output, including machine-readable reports.
        const stream = isCopyRequested && arguments_[1] === 'run' ? streams.stderr : streams.stdout;
        stream.write(isCopyRequested ? renderCopyResult(result, format) : renderCheckResult(result, format));
    }
    return exitCodeFor(result);
}
