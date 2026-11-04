#!/usr/bin/env node
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { repositoryCommands } from './repositoryArguments.js';
import { executeRepositoryCommand } from './repositoryExecution.js';
import { strykerCommands } from './strykerArguments.js';
import { executeStrykerCommand } from './strykerExecution.js';
import { suppressionToolCommands } from './suppressionToolArguments.js';
import { executeSuppressionToolCommand } from './suppressionToolExecution.js';
import { exitCodeFor, parseCliArguments, renderCheckResult, runAliasCheck, runDeclarationCheck, runCitationCheck, } from './index.js';
const executeFile = promisify(execFile);
const arguments_ = process.argv.slice(2);
const parsed = parseCliArguments(arguments_);
const isJsonRequested = arguments_.some((argument, index) => argument === '--format=json' || (argument === '--format' && arguments_[index + 1] === 'json'));
const fallbackFormat = isJsonRequested ? 'json' : 'text';
const format = parsed.ok ? parsed.value.format : fallbackFormat;
function commandId() {
    if (parsed.ok)
        return `common-ts/${parsed.value.command}`;
    for (const command of [
        'aliases',
        'declarations',
        'citations',
        ...repositoryCommands,
        ...strykerCommands,
        'suppression-grants',
        ...suppressionToolCommands,
    ])
        if (arguments_.includes(command))
            return `common-ts/${command}`;
    return 'common-ts/cli';
}
async function execute() {
    const checkId = commandId();
    if (!parsed.ok)
        return { checkId, status: 'error', diagnostics: parsed.diagnostics };
    const cwd = process.cwd();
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
    const input = {
        repoRoot: repositoryRoot,
        basePath: path.resolve(cwd, parsed.value.basePath ?? '.'),
    };
    switch (parsed.value.command) {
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
const result = await execute();
process.stdout.write(renderCheckResult(result, format));
process.exitCode = exitCodeFor(result);
