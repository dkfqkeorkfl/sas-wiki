# mutation-floor

Calculate per-file mutation scores and reject files below a consumer-selected floor. Run the check after a successful Stryker execution against its normal JSON report.

## Options

`runMutationFloorCheck` from `/cli` accepts absolute `repoRoot` and `basePath`, `reportPath`, optional `exceptionsPath`, and required `expectedMutate`, `floor`, `recommended`. Report paths may be relative to `basePath` or absolute inside it. Explicit files must be regular files without symlink traversal. Omitting the exception path supplies an empty ledger; an explicitly missing file is an error.

```sh
common-ts mutation-floor check --report logs/mutation/report.json \
  --options '{"floor":65,"recommended":70,"expectedMutate":["source/**/*.ts","!source/**/*.test.ts"]}' \
  --format json
```

The numbers and source paths above are example consumer values. The library supplies no score thresholds. `floor` and `recommended` are finite values from 0 through 100 with `floor <= recommended`. The expected mutate array must match `report.config.mutate` in order and content.

`validateMutationReport`, `evaluateMutationFloor` and `checkMutationFloor` are available from `/core/pure`; `collectMutationReport` is available from `/core`. Runners return a silent result with a per-file `summary`; JSON output retains that summary even for a policy violation. CLI exits are 0 pass, 1 policy violation, 2 invalid input or collection error.

## Project values

The consumer owns report paths, the actual Stryker configuration's mutate array, thresholds and an optional independent exception ledger. A ledger has `$schema` and `items` containing `{id, reason, score, rechallenge}`. `id` is an exact relative file path; `reason` and `rechallenge` are nonblank single-line text. The recorded score is the baseline: a lower non-null current score fails with `common-ts/mutation-floor/score-regression`; an equal or higher score passes the baseline check. Record the measured score rounded down to one decimal place (for example, 33.333 becomes 33.3). Current scores retain their full precision for comparisons. New files never have an exception and always face the floor.

An observed exception that reaches the floor must be removed. A file can produce both score-regression and stale-exception diagnostics. Exceptions belonging to another report are allowed to remain when inspecting one report. A null-score exception is neither a regression nor declared recovered. The summary exposes regressing paths in `scoreRegressions`, including in JSON output. Diagnostics are ordered by below-floor, score-regression, then stale-exception, with paths sorted within each group.

The repository command accepts `--scope .|<name> --floor <number> --recommended <number> [--ledger <path>]`. The optional ledger path is relative to the repository root and is passed as `exceptionsPath`; omitting it uses an empty ledger, and an explicitly missing ledger is an error.

## Prerequisites

Use a schemaVersion 1.0 report produced by a normal Stryker JsonReporter run. Keep its output path separate from incremental state. The consumer connects successful execution to this check with a command chain or successive successful CI steps. The check does not start Stryker.

The score is `100 * (Killed + Timeout) / (Killed + Timeout + Survived + NoCoverage)`. CompileError, RuntimeError, Ignored and Pending are recognized but unscored. Pending remains visible in counts. No valid mutants gives `score: null`; zero files actually checked against the floor is an input error. Recommended-only misses are advisory and do not fail the check.

## Known limitations

Expected-scope comparison detects reports produced with a different mutate array, including a narrowed CLI override. It does not certify freshness or complete execution from JSON alone. Normal zero-mutant files can be absent from Stryker reports. Pending is accepted as an unscored state, preserving the original scoring contract. Other report schema versions are unsupported.

## When not to use

Use the target extractor for exploratory inspection without an expected full scope. Choose the consumer's execution and gate policy before enabling a product threshold. Ordinary test runs should verify this checker with synthetic reports rather than require a new mutation measurement.
