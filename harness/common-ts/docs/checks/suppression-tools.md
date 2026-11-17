# Suppression tool observations

These checks connect native analyzer settings, invocation arguments, and explicit reports to the consumer's policy. The consumer owns its analyzer configuration, selected files, approval tables, and test runner. There is no shared project configuration file or automatic discovery of those inputs.

Use the [grant checks](suppression-grants.md) for approval matching and the [Git collector](suppression-grants-cli.md) for source introductions. These observation APIs do not write approvals, prove that a reason is appropriate for the code, or replace approval-file protection.

## Public entry points

| Input            | `/core/pure`                  | `/core` collection              | `/cli` result wrapper           |
| ---------------- | ----------------------------- | ------------------------------- | ------------------------------- |
| Native settings  | `checkSuppressionSettings`    | `collectSuppressionSettings`    | `runSuppressionSettingsCheck`   |
| Invocation facts | `checkSuppressionInvocations` | `collectSuppressionInvocations` | `runSuppressionInvocationCheck` |
| Explicit reports | `checkSuppressionArtifacts`   | `collectSuppressionArtifacts`   | `runSuppressionArtifactCheck`   |

Pure functions return a `ValidationResult`. CLI wrappers return `checkId`, `status`, and `diagnostics`. `exitCodeFor` maps `pass` to `0`, `violation` to `1`, and `error` to `2`; `renderCheckResult` supports text and one-line JSON output. Invalid or unsupported evidence is an input error rather than proof that the analyzer ran correctly.

The native commands use feature-specific inline JSON:

```sh
common-ts suppression-settings check --options '<JSON>' --format json
common-ts suppression-invocations check --options '<JSON>' --format json
common-ts suppression-artifacts check --options '<JSON>' --base-path . --format json
```

`--options` is the input to one function call. It does not load a JSON file or establish a repository-wide configuration format. The CLI determines the Git repository root from its current directory; `--base-path` selects a directory within that repository. The artifact command reads only its explicit `reportPath`.

## Native settings

`checkSuppressionSettings` accepts `selections`, `grants`, `assignedTypes`, and `completeKinds`. A config selection supplies `kind: 'config'`, `type`, `file`, a JSON Pointer `setting`, `nativeValue`, `expectedValue`, and an optional `directOverrideValue`. A path-class selection supplies `kind: 'pathClass'`, `types`, `class`, `paths`, `nativeIgnored`, `expectedIgnored`, and `directOverridePaths`.

The expected values are the consumer's independently chosen policy. Equal or stronger native defaults do not automatically become exceptions. A direct weakening becomes an observation for the current approval reconciliation. Unknown setting effects, mismatched direct overrides, duplicate selections, and ambiguous ignore-pattern ordering fail as input errors.

The native settings analyzers are ESLint, Stylelint, Secretlint, Vitest, Stryker, jscpd, and Knip. This list does not add those tools to the approvable inline analyzer list. `kind` continues to distinguish config, path-class, and inline approvals.

`collectSuppressionSettings` takes explicit `requests` and consumer-supplied `eslint` or `stylelint` hosts. It asks those hosts for the effective rule configuration and ignored state of each absolute `targetFile`. It does not pretend that other analyzers expose an equivalent resolved-config API. Consumers pass the actual loaded values for those tools.

Config and path-class reasons belong to the approval entry; native JSON need not contain an approval ID or reason. Collection does not validate historical JavaScript configurations. Consumers supply baseline or introduction evidence to the existing history checks when needed.

## Invocation arguments and failure propagation

Each invocation supplies `analyzer`, `file`, `cwd`, `gate`, `argv`, and `policy`. The policy contains `requiredArgv` and optional `requiredTargets`. `argv` contains analyzer arguments without the executable. Gates are `lint`, `typecheck`, `test`, `coverage`, `mutation`, or `report`.

```ts
import { checkSuppressionInvocations } from '@sas/eslint-plugin-common-ts/core/pure';

const result = checkSuppressionInvocations({
  invocations: [
    {
      analyzer: 'eslint',
      file: 'package.json',
      cwd: '.',
      gate: 'lint',
      argv: ['src', 'harness', '--max-warnings=0'],
      policy: { requiredArgv: ['src', 'harness', '--max-warnings=0'] },
    },
  ],
});
```

The check preserves tool-specific boolean and string values, repeatable project selections, and numeric directions. A more restrictive threshold is not rejected as a weakening. It checks the supplied policy and supported native options; it does not infer the project's intended test or file scope.

`failurePropagation` may be `proven`, `swallowed`, or `unknown`. Omitting it checks arguments without claiming to prove a caller's failure handling. `swallowed` is a violation and `unknown` is an input error.

`collectSuppressionInvocations` accepts explicit `callers` with source text, file, working directory, analyzer, gate, policy, and optional package-script definitions. It supports bounded static shell/package-script wrappers, the [`copy run`](copy.md) wrapper, and named synchronous calls imported from `node:child_process`. Node parsing loads the optional TypeScript peer. Named import aliases retain the original API identity; unsupported builtin import shapes return input errors, including in files with supported imports.

Package-script expansion supports `pm run <script>` without trailing arguments and reads only the script table's own string entries. Additional forwarded arguments are an input error; supply their actual analyzer arguments directly when needed. A `spawnSync` failure proof requires the same result binding and an immediately following supported guard in its block. Other control flow remains unknown.

`common-ts copy run [options] -- <tool words>`, with or without `pnpm exec`, is a transparent execution wrapper for the [copy command](copy.md). The collector validates its options with the same rules as the CLI. An unknown option, a missing or relative `--dest`, a repeated single-value option, or a `--prepare-when` before its `--prepare` is an input error. Interpretation continues with the words after the first `--` under the existing rules: a direct analyzer call, `pnpm exec`, or a `pnpm run` script. Those words belong to the tool even when they look like copy options, so `-- vitest run --mode test` passes `run --mode test` to the analyzer. Each `--prepare` command is interpreted the same way, so an analyzer it starts cannot hide a weakening option. Only package-manager install commands (`pnpm install`, `pnpm i`, `npm ci`, `npm install`, `yarn install`) are skipped as preparations that start no analyzer.

The wrapper exits with `1` when the tool fails and `2` when preparation fails, so a wrapped call has `failurePropagation: 'proven'`, or `swallowed` when the script ends with `|| true`. When an analyzer is involved, a `copy sync` command, a run without `--`, invalid options, an unsupported wrapper after `--` such as `env`, and a `--prepare` command that runs a package script without its script text are input errors. A copy command whose tool words and prepare commands reach no analyzer, such as a plain `copy sync`, adds no invocation even when its options are invalid. Script expansion through the wrapper has a per-call budget; exceeding it is an input error, so scripts that fan out through prepare and tool words cannot grow without bound.

The collector is not a general JavaScript or shell interpreter. Related dynamic arguments, unsupported execution contexts, and uncertain failure handling return diagnostics. Supported static Node options are limited to safe `stdio`/`encoding` values and `shell: false`; explicit unsupported `cwd`, `env`, shell execution, or dynamic options are rejected. Complex callers can supply their actual argument facts directly and validate failure propagation in their own integration tests.

Compound shell commands are outside this collector's grammar. A consumer can validate its own fixed preparation/gate composition and then pass the selected analyzer's actual arguments. In that arrangement the consumer validates the surrounding shell flow; the argument check does not claim to have interpreted the complete script.

## Explicit report evidence

`checkSuppressionArtifacts` takes `tool`, `report`, `selectedFiles`, `gate`, `source`, `inline`, and `settings`. `collectSuppressionArtifacts` replaces `report` with an explicit `reportPath` and absolute `repoRoot`/`basePath`. Report and observation file keys are relative to the supplied base path. The collector rejects paths outside that base and symlinked report paths; it does not discover reports or execute analyzers.

Supply source text and observations from the same run as the report. Source spans connect current report evidence to current directives; they never bind an approval permanently to a line or code hash. Settings and inline facts still need the corresponding approval checks.

| Tool    | Evidence and limits                                                                                                                                                                                                                                                                                                                                                                                         |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stryker | Uses the mutation gate. Compares current source with each native report file's source, validates 1-based report locations, and checks ignored mutants against matching inline directives or exact excluded-mutator settings. English `statusReason`, `ignoreStatic`, or a plugin name alone does not identify the cause. One pragma can affect multiple mutants and still represents one inline occurrence. |
| jscpd   | Uses the report gate. Validates native report structure, selected file paths, integer counts, and coherent UTF-8 byte coordinates. Those positions are not JavaScript UTF-16 offsets. The report contains found clones rather than an inventory of excluded clones.                                                                                                                                         |
| Knip    | Uses the report gate. Accepts the native `issues` array with file/category entries. Its issue list does not enumerate suppressed exports or prove that no settings or tags hid findings.                                                                                                                                                                                                                    |

Success is limited to `selected-current-source-only` evidence. Empty issues or duplicates do not prove a complete suppression census, approval validity, or Git introduction timing. Run the native analyzer and compose source, settings, arguments, and approval checks where the consumer needs those guarantees.
