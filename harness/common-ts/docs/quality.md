# Package quality

Package self tests check the shared implementation with synthetic inputs.
Consumer enforcement tests apply the public functions and rules to a particular
repository. Keep these evidence types separate: a consumer's passing files do
not establish that the checker detects violations.

## Reproduce

Run commands from the sas-devc producer checkout with its declared Node and pnpm
versions and development dependencies installed.

| Purpose                        | Command                                                                                | Scope                                                                          |
| ------------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Ordinary regression            | `pnpm test`                                                                            | Build and all configured unit/integration projects, without coverage           |
| Shared self tests              | `pnpm run test:harness:self`                                                           | Build and synthetic `harness-self` project                                     |
| Consumer enforcement           | `pnpm run test:harness:enforce`                                                        | Build and this repository's [`src/harness`](../../../src/harness) checks       |
| Self coverage measurement      | `pnpm exec vitest run --config vitest.config.strict-harness.ts --project harness-self` | Shared implementation measured through self tests, including source-scan tests |
| Workspace mutation measurement | `pnpm run test:mutation`                                                               | Root Stryker scope: production files under src and harness                     |
| Shared mutation measurement    | `pnpm run test:harness:mutation`                                                       | Existing Stryker harness scope and ordinary self tests                         |

The self coverage command uses existing coverage settings and thresholds and
selects only the self project. It is a deliberate quality measurement, separate
from ordinary regression. Keep normal regression free of coverage collection.
A failing threshold remains a failure; do not lower it to report
a measurement as passing.

Coverage generates its reports under logs/coverage-harness/. Workspace mutation
generates mutation-report.json and HTML under logs/mutation/; the dedicated
shared scope uses logs/mutation-harness/. These are generated
outputs, not tracked source references. Incremental state, if explicitly requested,
is separate from the normal report.

## Run location

The producer's eight batch test and mutation scripts run through
[`common-ts copy run`](checks/copy.md) (`test:watch` keeps running in the source because file watching does not follow a copy), which starts the tool in a copy of the
working tree on the container's own disk when the source is on a slow `v9fs`
bind mount. On any other filesystem the tool runs in the source folder, with no
copy and nothing to collect. Each script first runs `build:harness` in the
source, and the copy receives the fresh `harness/*/dist` output through `--also`.

| Script                                                              | Copy folder                      | Returned to the source  |
| ------------------------------------------------------------------- | -------------------------------- | ----------------------- |
| `test`, `test:harness`, `test:harness:enforce`, `test:harness:self` | `/tmp/sas-devc/test`             | Nothing                 |
| `test:strict`                                                       | `/tmp/sas-devc/test`             | `logs/coverage`         |
| `test:harness:strict`                                               | `/tmp/sas-devc/test`             | `logs/coverage-harness` |
| `test:mutation`                                                     | `/tmp/sas-devc/mutation`         | `logs/mutation`         |
| `test:harness:mutation`                                             | `/tmp/sas-devc/mutation-harness` | `logs/mutation-harness` |

What a run checks:

- The copy holds the working tree at that moment, not a commit: tracked files
  with uncommitted edits and untracked files that Git does not ignore. Other
  ignored files are absent unless a script names them.
- Dependencies are installed in the copy with `pnpm install --offline` from the
  source's pnpm store, and only when `pnpm-lock.yaml` changes. The Stryker
  sandbox inside the copy uses the same store through `pnpm_config_store_dir`
  (see `stryker.config.mjs`).
- Coverage and mutation reports return to the source paths above, so tools that
  read them there keep working. After Stryker succeeds, `test:mutation` and
  `test:harness:mutation` each check the returned report against a per-file floor
  of 65 (fails) and recommended score of 75 (warns). Because the floor check is
  the last command of each script, set the Stryker worker count with an
  environment variable instead of a trailing flag, for example
  `STRYKER_CONCURRENCY=7 pnpm run test:mutation`. Absolute paths inside a
  collected report may name the copy; see the constraints in
  [copy](checks/copy.md#constraints).
- The self coverage command in the table above calls `vitest` directly and runs
  in the source folder, not in a copy.

The runner never deletes a copy. Remove one yourself when it is no longer
needed, for example `rm -rf /tmp/sas-devc/mutation`; the next run rebuilds it.

## Evidence record

The measurements below record the state at revision `c09bec0`; producer-specific
revisions are identified separately in the source revision column.

| Evidence                            | Source revision / scope                                                                                     | Result                                                                                                                                                                                   |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ordinary regression                 | Committed revision `c09bec0`, isolated workspace; configured src, harness-self and harness-enforce projects | 175 files, 3,501 tests passed in 376.73s; worker count 2, no coverage, no skipped tests                                                                                                  |
| Three installed synthetic consumers | `b64ee6e` plus shared peer declarations; script/frontend/server and independent server-history fixture      | 1 file, 4 tests passed in 61.72s; real offline scripts-disabled installs, native ESLint/Stylelint, disk cache, approvals and API/CLI 0/1/2                                               |
| Self-only coverage                  | Committed revision `c09bec0`; self project only                                                             | 151 files, 3,128 tests passed in 202.11s; lines 89.57% (6342/7080), branches 83.20% (6109/7342), functions 92.84% (1310/1411), statements 86.66% (7178/8282); existing thresholds passed |
| Project-specific hardcoding review  | 133 production TS files under core/cli/eslint/stylelint, excluding generated types and tests                | No consumer-specific path/zone/project literal identified within the review criteria below; separate composition tests passed                                                            |
| Final workspace mutation            | Final pre-PR audit; production src and harness scope                                                        | Instrumentation stopped before testing mutants; no completed score claimed                                                                                                               |

Record the command, tested revision, file/test counts, measured denominator,
failures and limitations with each result. Older partial-module coverage or
mutation scores are not current whole-package measurements. The project has
existing tool thresholds; no new numerical quality target is inferred from this
table. Final mutation is scheduled once using the workspace scope, which includes
the shared package and project-owned tooling, followed by necessary defect fixes
and revalidation. The dedicated shared command is an alternative scope, not an
additional whole run required for that evidence record.

The hardcoding review searched production files for original project names,
workspace paths, source roots, zones and path defaults, then traced CLI context,
repository selection and configuration option boundaries. Matches for the
producer's rule-documentation URLs are package metadata, not consumer path
selection. Rule grammar such as `__tests__` and deliberately documented defaults
is distinct from a particular consumer's layout. This is a source review with
explicit search criteria, not a proof over every possible runtime input.

## Interpretation limits

Coverage includes the selected shared production implementation and excludes
tests, test support, generated declarations/types and build output according to
the existing runner configuration. Mutation omits `.source-scan` tests under the
current test classification policy. This includes source-reading native-tool
fixtures as well as checks that inspect original file text. Native fixtures can
also exercise implementation functions, but their assertions do not contribute
to this mutation run. Those tests still run in normal regression and coverage.

Subprocess and native-tool round trips can prove a delivered command's behavior
without necessarily contributing coverage or killing mutants in the runner's
own process. Do not infer mutation strength from integration test counts alone.
Survivors, uncovered mutants, timeouts and runtime errors need separate
interpretation; a survivor is not automatically an equivalent mutant.
When an import-time value is reported as `Survived`, use the
[static and hybrid mutant troubleshooting steps](checks/mutation-floor.md#static-and-hybrid-mutants).

The recorded measurements ran on Linux with Node 24.22.1 and pnpm 12.16.1.
The dependency audit of the same frozen graph reported one Low advisory
([deepmerge](https://github.com/advisories/GHSA-gcqx-w48m-w2h4)) and one Moderate
advisory ([minimatch](https://github.com/advisories/GHSA-g3hv-75wg-m249)), with
zero High or Critical findings. These are existing development dependency
findings; no dependency was added for the consumer composition tests.

Synthetic script/frontend/server consumers verify package installation and
configuration composition. They do not establish production framework behavior,
browser UI, operating-system integrations or every supported host version.
Run and record those checks in the actual consumer environment when applicable.
