# Architecture

The private package `@sas/eslint-plugin-common-ts` contains four modules with one
namespace, `common-ts`.

| Entry                                      | Responsibility                                           |
| ------------------------------------------ | -------------------------------------------------------- |
| package root                               | ESLint plugin object and recommended/strict flat configs |
| `/eslint/config`                           | Project-value naming and path configuration factories    |
| `/core/pure`                               | Feature option validation, matching, ledger comparison   |
| `/core`                                    | Pure exports plus explicit file/git collectors           |
| `/stylelint`                               | Host-specific plugin array and config fragments          |
| `/cli`                                     | Check APIs, rendering, arguments, exit-code mapping      |
| `common-ts` binary                         | Command execution, output, process exit code             |
| `/schemas/ledger.schema.json`              | Approval ledger JSON schema                              |
| `/schemas/mutation-exceptions.schema.json` | File-level mutation exceptions                           |
| `/schemas/source-scan-pending.schema.json` | Source-scan migration records                            |

Pure checks receive values, return discriminated results, and do not read files,
launch processes, access the clock, or exit. Collectors own IO and expose errors
as diagnostics. Importing a collector does not execute git. Core entry points do
not import ESLint or stylelint, and both hosts are optional peers.

`listTrackedEntries({repoRoot})` preserves index mode, object ID, stage, and path.
It parses NUL records and the first metadata TAB, preserving tabs and newlines
inside paths. `listTrackedFiles` rejects unresolved index conflicts and projects
regular files. Collection uses the index, including staged files before the first
commit, and does not recursively scan submodules or include untracked files.

`compareLedger` compares observed counts and registered counts in both directions.
It reports missing, unused, duplicate, invalid-count, and count mismatch cases.
Duplicate records are errors, never additive approvals. Structured identities use
stable serialization; values containing delimiters and reason whitespace remain
distinct. The common helper does not implement approval windows or tool policy.

The general presets provide module wiring without choosing project values.
Naming and path rules are available through ESLint; filename casing uses an injected
Unicorn plugin. The separate configuration factory selects only configured policy
groups and nonempty file scopes from direct feature options. ESLint option schemas
use Draft-04, independently of the Draft-07 ledger schema validated by Ajv.
Each consumer connects features through its existing tool configurations, CLI
arguments or function calls; no project-wide configuration file is required.

Export matching collects plain export facts through the consumer's TypeScript
program, then passes them to the pure checker. TypeScript is an optional peer,
loaded lazily by features that use it. Export matching and nearby-import analysis
reuse the supplied Program; alias-source collection uses public configuration
APIs. Unavailable required analysis is an explicit error. Merely importing core
does not load the compiler, and B1/B4 do not require a Program.

Path rules share one module-specifier collector. Nearby-import fixes additionally
compare actual runtime resolution with TypeScript resolution; matching type
targets alone do not establish a safe fix. The alias CLI separates static or
caller-observed provenance from the pure ownership decision. It never executes
arbitrary tool configuration code.

Stryker report checks separate validation, pure scoring/extraction and explicit
report collection. Source classification creates a private TypeScript Program
from an explicit consumer project and follows supported value bindings. No
compiler types leak through the public result contracts. Configuration agreement
compares selected tracked file sets without executing native tool settings.
The binary alone handles an explicitly requested extraction output file; APIs
return data and artifact text without writing them.

Self tests live directly in the tested module's `__tests__` directory and use
`*.self.test.ts`. Tests that inspect actual source text or built artifacts use
`*.self.source-scan.test.ts`; dedicated mutation measurement selects regular self
tests only. Coverage includes both. Synthetic parser and configuration fixtures
remain regular self tests.

Delivery self tests compile into separate temporary package directories. Each
suite runs its own emitted CLI, declaration consumer, and package checks, then
removes its fixture. Parallel suites never write or consume a shared build output.

Consumer enforcement tests and gate composition belong to each consuming project.
This repository keeps its own consumer checks under `src/harness`, outside
the shared package. They exercise completed public checks against actual project
files and are excluded from self coverage and mutation measurements.

The [composition guide](composition.md) describes pinned producer revisions,
built local package delivery and consumer-owned configuration. The
[quality record](quality.md) keeps self measurements, integration evidence and
unverified environments distinct.
