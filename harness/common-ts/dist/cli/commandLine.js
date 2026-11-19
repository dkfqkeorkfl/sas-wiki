import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { repositoryCommands } from './repositoryArguments.js';
import { executeRepositoryCommand } from './repositoryExecution.js';
import { strykerCommands } from './strykerArguments.js';
import { executeStrykerCommand } from './strykerExecution.js';
import { suppressionToolCommands } from './suppressionToolArguments.js';
import { executeSuppressionToolCommand } from './suppressionToolExecution.js';
import { exitCodeFor, parseCliArguments, renderCheckResult, runAliasCheck, runDeclarationCheck, runCitationCheck, } from './index.js';
import { requestedCommand } from './arguments.js';
import { argumentsBeforeTerminator, copyResultArguments } from './copyArguments.js';
import { executeCopyCommand, renderCopyResult } from './copyCliExecution.js';
import { newOutputFile } from './outputFiles.js';
const executeFile = promisify(execFile);
export async function runCommandLine(arguments_, cwd, streams) {
    const resultArguments = argumentsBeforeTerminator(arguments_);
    const parsed = parseCliArguments(arguments_);
    const isJsonRequested = resultArguments.some((argument, index) => argument === '--format=json' ||
        (argument === '--format' && resultArguments[index + 1] === 'json'));
    const fallbackFormat = isJsonRequested ? 'json' : 'text';
    const format = parsed.ok ? parsed.value.format : fallbackFormat;
    const isCopyRequested = requestedCommand(resultArguments) === 'copy';
    const copyRouting = isCopyRequested ? copyResultArguments(resultArguments) : undefined;
    function commandId() {
        if (parsed.ok)
            return `common-ts/${parsed.value.command}`;
        const command = requestedCommand(resultArguments);
        const knownCommands = [
            'aliases',
            'declarations',
            'citations',
            'copy',
            ...repositoryCommands,
            ...strykerCommands,
            'suppression-grants',
            ...suppressionToolCommands,
        ];
        return command !== undefined && knownCommands.includes(command)
            ? `common-ts/${command}`
            : 'common-ts/cli';
    }
    function outputFailure() {
        return {
            checkId: 'common-ts/copy',
            status: 'error',
            diagnostics: [
                {
                    code: 'common-ts/copy/output',
                    path: copyRouting?.output ?? '',
                    message: 'Cannot create a new output file inside basePath without symlinks or overwrites.',
                },
            ],
        };
    }
    async function execute() {
        const checkId = commandId();
        if (!parsed.ok && copyRouting?.output === undefined)
            return { result: { checkId, status: 'error', diagnostics: parsed.diagnostics } };
        let repositoryRoot;
        try {
            const { stdout } = await executeFile('git', ['rev-parse', '--show-toplevel'], {
                cwd,
                encoding: 'utf8',
                timeout: 10_000,
                maxBuffer: 1024 * 1024,
            });
            repositoryRoot = stdout.endsWith('\n') ? stdout.slice(0, -1) : stdout;
        }
        catch {
            return {
                result: {
                    checkId,
                    status: 'error',
                    diagnostics: [
                        {
                            code: `${checkId}/repository`,
                            path: cwd,
                            message: 'Cannot determine the Git repository root.',
                        },
                    ],
                },
            };
        }
        const input = {
            repoRoot: repositoryRoot,
            basePath: path.resolve(cwd, (parsed.ok ? parsed.value.basePath : copyRouting?.basePath) ?? '.'),
        };
        let output;
        if (copyRouting?.output !== undefined) {
            try {
                await newOutputFile(input, copyRouting.output);
                output = { ...input, file: copyRouting.output };
            }
            catch {
                return { result: outputFailure() };
            }
        }
        return { result: await executeCommand(input), output };
    }
    async function executeCommand(input) {
        if (!parsed.ok)
            return { checkId: commandId(), status: 'error', diagnostics: parsed.diagnostics };
        switch (parsed.value.command) {
            case 'copy': {
                return executeCopyCommand(input.repoRoot, parsed.value.options);
            }
            case 'suppression-grants': {
                const { runSuppressionGrantCheck } = await import('./suppressionChecks.js');
                const flags = parsed.value;
                return runSuppressionGrantCheck({
                    ...input,
                    include: flags.include,
                    exclude: flags.exclude,
                    grantFiles: flags.grantFiles,
                    assignedTypes: flags.assignedTypes,
                    forbiddenTypes: flags.forbiddenTypes,
                    completeKinds: flags.completeKinds,
                    mode: flags.mode,
                    ...(flags.snapshot && { snapshot: flags.snapshot }),
                    ...(flags.now && { now: flags.now }),
                    ...(flags.base && { base: flags.base }),
                    ...(flags.head && { head: flags.head }),
                    ...(flags.previousGrantFiles && { previousGrantFiles: flags.previousGrantFiles }),
                    ...(flags.testGlobs && { testGlobs: flags.testGlobs }),
                    ...(flags.projectKind && { projectKind: flags.projectKind }),
                });
            }
            case 'suppression-settings':
            case 'suppression-invocations':
            case 'suppression-artifacts': {
                return executeSuppressionToolCommand(parsed.value, input);
            }
            case 'mutation-floor':
            case 'mutation-targets':
            case 'source-scan':
            case 'stryker-config': {
                return executeStrykerCommand(parsed.value, input);
            }
            case 'test-targets':
            case 'filename-tokens':
            case 'case-ids':
            case 'lint-bypass':
            case 'rule-decisions': {
                return executeRepositoryCommand(parsed.value, input);
            }
            case 'restricted-messages': {
                return executeRepositoryCommand(parsed.value, input);
            }
            case 'aliases': {
                return runAliasCheck({ ...input, source: parsed.value.source, tools: parsed.value.tools });
            }
            case 'declarations': {
                return runDeclarationCheck({
                    ...input,
                    include: parsed.value.include,
                    exclude: parsed.value.exclude,
                    patterns: parsed.value.patterns,
                });
            }
            case 'citations': {
                return runCitationCheck({
                    ...input,
                    documentation: parsed.value.documentation,
                    patterns: parsed.value.patterns,
                });
            }
        }
    }
    const execution = await execute();
    let result = execution.result;
    let copyOutput = execution.output;
    if (copyOutput !== undefined) {
        try {
            const output = await newOutputFile(copyOutput, copyOutput.file);
            await writeFile(output, renderCopyResult(result, format), { encoding: 'utf8', flag: 'wx' });
        }
        catch {
            copyOutput = undefined;
            result = outputFailure();
        }
    }
    if (copyOutput === undefined) {
        // Keep stdout available for the tool's own output, including machine-readable reports.
        const stream = isCopyRequested && arguments_[1] === 'run' ? streams.stderr : streams.stdout;
        stream.write(isCopyRequested ? renderCopyResult(result, format) : renderCheckResult(result, format));
    }
    return exitCodeFor(result);
}
