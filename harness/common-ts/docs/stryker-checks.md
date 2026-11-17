# Stryker checks

Consumers retain their Stryker and Vitest configurations, thresholds, ledgers and execution flow. The shared package provides individual checks, source analysis and report extraction.

- [mutation-floor](checks/mutation-floor.md): per-file scores, floors, advisories, exact expected report scope and exception recovery.
- [source-scan](checks/source-scan.md): direct tagged calls, bidirectional source-scan markers and pending migrations.
- [stryker-config](checks/stryker-config.md): raw testFiles policy and actual mutation/coverage file-set agreement.
- [mutation-targets](checks/mutation-targets.md): exact target extraction for surviving and uncovered mutants.

The [copy](checks/copy.md) command is not one of these checks. It is an execution helper that the consumer calls explicitly in its own script, for example to run Vitest or Stryker in a copy of the working tree on the container's disk when the source sits on a slow bind mount. It does not start Stryker by itself, take part in the check functions, default configurations or gates, or judge the run. It reports only whether the copy and the tool ran. The consumer still chooses whether, when and with which arguments to run it, and connects the collected report to a check as described below.

Each check document owns its options and limitations. Consumers import public pure/core/cli functions or invoke the CLI with feature arguments. No shared project-config file is required.

Connect successful Stryker execution to a mutation-floor invocation using the consumer's existing script or CI stages. Keep normal JsonReporter output separate from incremental state. Supply expectedMutate from the actual configuration and choose thresholds in the consumer.

Ordinary checker self tests use synthetic reports and repositories. Real product mutation scores are measured at the consumer's chosen cadence. The shared functions do not start Stryker, generate tests or edit configuration automatically; `copy run` starts only the command the consumer gives it.
