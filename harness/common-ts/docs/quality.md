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
| Consumer enforcement           | `pnpm run test:harness:enforce`                                                        | Build and this repository's `src/harness` checks                               |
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

## Evidence record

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
