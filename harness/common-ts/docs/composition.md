# Compose a project

The package supplies checks, host rules, a CLI and synthetic self tests. Each
consumer selects features and owns its native configurations, source paths,
approvals, enforcement tests and gates. The examples below are choices for those
consumers; they are not a required directory structure or a shared project JSON.

## Install and update

Use a reviewed sas-devc commit as the source revision. Consumers install the
resulting JavaScript, declarations and schemas without a compiler or install hook.
Nothing is published to a registry. Two placements exist; a consumer uses one.

### Installer placement

`install.sh typescript` builds and packs this package in the sas-devc checkout
(which needs its development dependencies) and extracts it, `dist` included, into
the consumer's [`harness/common-ts`](..). It never changes the consumer's manifest,
lockfile or tool configuration, so the consumer connects the directory itself:

- Declare `"@sas/eslint-plugin-common-ts": "file:harness/common-ts"` in the
  consumer [`package.json`](../../../package.json), run `pnpm install` and commit the lockfile.
  `pnpm add -D ./harness/common-ts` records `link:` instead, which does not
  install the package's own dependencies.
- After running the installer again, run `pnpm install`. Whether a rebuilt
  directory dependency is refreshed depends on the pnpm version, so use the pnpm
  in sas-devc's root `packageManager` or newer.
- When it finishes, the installer warns about an ignored `harness/common-ts/dist`
  and missing executable bits. Resolve those in the consumer; a consumer that
  commits the installed copy needs the `dist` directory to stay tracked.
- It also lists files absent from the current installation in a tree, including
  local settings and excluded test files. Only folders managed by this invocation
  are compared; `common-ts` uses the packaged file list. These are review notices,
  not deletion requests, and no files are removed. The report reads paths only
  and does not follow symlinks. Without Node, installation continues with a notice
  that this comparison was skipped.

### Archive placement

A producer checkout with its development dependencies builds and packs the module.
For example, from a producer checkout with Corepack-managed pnpm:

```sh
pnpm install --frozen-lockfile
pnpm run build:harness
revision=$(git rev-parse HEAD)
artifactDirectory="$PWD/artifacts/common-ts/$revision"
mkdir -p "$artifactDirectory"
pnpm --dir harness/common-ts pack --pack-destination "$artifactDirectory"
```

Keep artifacts outside source control unless the consuming project deliberately
vendors them. Copy the archive to a consumer-owned, revision-specific location,
then install that exact path:

```sh
pnpm add -D --ignore-scripts './vendor/common-ts/REVISION/ARCHIVE.tgz'
```

`REVISION` and `ARCHIVE` are placeholders for the actual revision and archive
name printed by pack. Record the sas-devc commit alongside the dependency path
and commit the consumer lockfile. A Git submodule can retain the producer revision;
it does not create `dist` or install the package by itself.

On update, review the new commit and relevant rule/schema/CLI changes, rebuild and
pack in that checkout, select a new revision-specific artifact path, and update the
dependency and lockfile together. The private package version is currently
`0.0.0`; overwriting an archive at the same path is not an update protocol.
Remove the consumer's ESLint cache or run its entire lint scope without cache
after changing plugin code. Run that consumer's enforcement checks as well.

A `file:` dependency on a built directory (the installer placement above)
copies it into `node_modules`; its producer must keep the build fresh and the
consumer must run `pnpm install` after each rebuild. A source `link:` is a development convenience and does
not replace independent installation or install the linked package's dependencies.
See [pnpm package sources](https://pnpm.io/package-sources) and
[link behavior](https://pnpm.io/cli/link).

## Choose hosts and analysis

Node must satisfy the package's `engines` range. Current support is Node
`>=24.15.0 <25`, ESLint 10 and Stylelint 17. Install the host used by a selected adapter.
TypeScript is an optional peer with a declared range in [`package.json`](../../../package.json); JS/TS
syntax collection, alias configuration analysis and typed rules need it.

Importing `/core`, `/core/pure`, `/core/tracked-files`, `/cli`, `/vitest` or `/vitest/change-detector` does
not itself require ESLint, Stylelint or TypeScript. Calling a feature can require a peer. Typed filename
export matching and nearby-import fixes additionally require the consumer's
TypeScript Program; do not treat absence of analysis as a successful check.
The package does not install a TypeScript loader in consuming applications.

| Consumer example | Consumer values                                                 | Features and hosts                                                                                                      |
| ---------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Script-only      | `tasks/`, `policy/`, Node package imports                       | Naming/comments, approvals and CLI/API; ESLint and TypeScript when inspecting JS/TS; no Vitest or Stylelint requirement |
| Web frontend     | `client/`, `checks/`, its own tsconfig aliases                  | Parser/typed prerequisites as needed, naming/imports/approvals, optional CSS comment and Stylelint approval rules       |
| Web server       | `service/`, `verification/`, Node imports or its tsconfig owner | Naming/imports/approvals, API checks in its existing test runner or thin Node scripts                                   |

These are synthetic composition profiles. They do not prove browser rendering,
framework integration or a running HTTP service. A consumer using neither Vitest
nor Stryker leaves those groups unconnected.

## Feature map

Each linked document defines the exact options and limitations. Pass the values
through that feature's existing tool configuration or CLI/API arguments.

| Feature                                     | Entry or composition                                                                                                                                      | Values the consumer chooses                                                         |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A1 test and spec filename grammar and kinds | [test-filename](rules/test-filename.md), [spec-filename](rules/spec-filename.md), [test-filename-kind](rules/test-filename-kind.md), `createNamingConfig` | Extensions, folder formats, roles, forbidden fragments and optional kind extensions |
| A2 filename case                            | [filename case](configs/filename-case.md)                                                                                                                 | Selected files, global cases, folder declarations and its Unicorn plugin            |
| A3 directory names                          | [directory-name-case](rules/directory-name-case.md)                                                                                                       | Banned names and allowed test-support locations                                     |
| A4 role suffixes                            | [filename-role-suffix](rules/filename-role-suffix.md)                                                                                                     | Closed suffix list and exceptions                                                   |
| A5 filename/export identity                 | [filename-export-match](rules/filename-export-match.md)                                                                                                   | Selected typed files and parser Program                                             |
| A6 test target mapping                      | [test targets](repository-checks.md#test-target-ownership)                                                                                                | Source/test selections, filename options and exclusions                             |
| B1 far relative imports                     | [no-far-relative-import](rules/no-far-relative-import.md)                                                                                                 | Zones and alias hint                                                                |
| B2 nearby relative imports                  | [relative-near-import](rules/relative-near-import.md)                                                                                                     | Alias owner, zones, runtime resolution and Program                                  |
| B3 one alias owner                          | [aliases](checks/aliases.md)                                                                                                                              | tsconfig paths or package imports owner and declared consuming tools                |
| B4 product/test-support boundary            | [no-test-utilities-import](rules/no-test-utilities-import.md)                                                                                             | Product file scope                                                                  |
| C1/C3 suppression approval                  | [grants](checks/suppression-grants.md), [Git runner](checks/suppression-grants-cli.md)                                                                    | IDs, grants, analyzer assignments, paths, native policy and history mode            |
| Lint effective configuration                | [lint-effective-config](checks/lint-effective-config.md)                                                                                                  | Expected rule values, path classes and lint hosts                                   |
| C2 independent lint bypass check            | [lint bypass](repository-checks.md#lint-bypass-observations)                                                                                              | Protected rules/prefixes, caller observations and actual ESLint host                |
| C4 per-file mutation floor                  | [mutation floor](checks/mutation-floor.md)                                                                                                                | Report, floor, recommendation and exception ledger                                  |
| C5 reviewed rule decisions                  | [rule decisions](repository-checks.md#direct-rule-decisions)                                                                                              | Selective explanations matched to recorded source expressions                       |
| D1 comment/title patterns                   | [no-reference-patterns](rules/no-reference-patterns.md), [declarations](checks/declarations.md)                                                           | Patterns and code/test/CSS/declaration selections                                   |
| D2 local citations                          | [citations](checks/citations.md)                                                                                                                          | Documents, source facts and citation syntax                                         |
| E1 self/enforcement selection               | [configuration](configuration.md#test-selection), `/vitest`                                                                                               | Separate self/enforcement folder lists, formats and runner project names            |
| E2 Vitest hoisted setup/title policy        | [vitest-no-hoisted-imports](rules/vitest-no-hoisted-imports.md), `createCommentConfig`                                                                    | Selected tests and official Vitest plugin/title patterns                            |
| E3 tracked repository reads                 | `/core`: `listTrackedFiles`, `listTrackedEntries`, `readTrackedFile`; `/core/tracked-files` for the listing functions and `selectPaths` alone             | Repository root and exact tracked file paths                                        |
| Pinned-value test marker                    | [configuration](configuration.md#marking-pinned-value-tests), `/vitest/change-detector`                                                                   | Tests that pin a value and the reason for each                                      |
| Fake installation lifetime                  | [vitest-fake-lifecycle](rules/vitest-fake-lifecycle.md), `createVitestConfig`                                                                             | Tests, official plugin and matching automatic runner restoration                    |
| Text requirements                           | [text-requirements](checks/text-requirements.md), `inspectTextRequirements`, `summarizeTextRequirements`                                                  | Requests grouped by file, disabled subjects and optional project policy             |
| F1 tagged-call test layer                   | [source-scan](checks/source-scan.md)                                                                                                                      | Tests/helpers, JSDoc tags, filename grammar, tsconfig and pending ledger            |
| F2 case ID uniqueness                       | [case IDs](repository-checks.md#static-case-id-ownership)                                                                                                 | ID grammar, call roots, selected tests and exact shared-owner ledger                |
| F4 Stryker agreement                        | [Stryker config](checks/stryker-config.md)                                                                                                                | Actual Stryker values and coverage selections                                       |
| Mutation strengthening targets              | [mutation targets](checks/mutation-targets.md)                                                                                                            | Report, selected files and optional output path                                     |
| Test execution on a copy                    | [copy](checks/copy.md)                                                                                                                                    | Destination, prepare commands, collected result folders and tool command            |

Test names use `target[.role][.kind][.source-scan].test.<ext>`, with at most
one kind. The grammar rule checks shape; the separate kind rule checks the shared
15 shared kinds plus project `type: "test"` entries in a filename token table.
`loadFilenameTokens` merges and validates the shared [`filename-tokens.json`](../schemas/filename-tokens.json) and
project table; `createNamingConfig({ folderFilenameCase, filenameTokens, tests, naming })`
derives the role, kind and restriction options. `tests` accepts only optional
`extensions`. `loadFolderFilenameCase` loads the shared folder formats and merges
an optional or required project table. Its validated value is always a required
factory input, independently of which naming features are enabled. Folder globs
use segment count, literal-segment count and lexical key order for precedence.
Specs use `name[.role].spec.<ext>` with a fixed kebab-case name; spec-filename
reports incompatible folder formats. See the
[token-to-option mapping](configuration.md#filename-token-tables) and
[project table example](rules/test-filename-kind.md#project-values).
Kinds do not change target mapping or mutation selection. Unmatched tests pass
the target check; same-stem sources found elsewhere produce a
`common-ts/test-targets/misplaced` violation. Marked source-scan tests and specs
are exempt from ownership. Marked tests still belong directly inside `__tests__`.

Use `.source-scan` exactly when the test directly calls a function with a standalone
JSDoc `@sourceScan` tag. Bodies, argument values, and temporary-directory origins
are not analyzed. Shared tracked-file wrappers are recommended for repository
reads, but ordinary filesystem and Git APIs are allowed in every test. Exclude
the marker from mutation runs in the consumer's runner configuration; the check
does not configure that exclusion.

`recommended` and `strict` warn about nonempty TypeScript `paths` declarations
on ESLint configuration files through
[prefer-package-imports](rules/prefer-package-imports.md). The default checks
the adjacent [`tsconfig.json`](../../../tsconfig.json); select other tsconfigs explicitly when needed.
Reading a configuration requires the optional TypeScript peer, without a typed
source parser. The presets do not choose all rows above. Compose
project-dependent rules explicitly. A consumer's `lint:strict` script is separate
from preset names and from approval matching; approval matching does not forbid
native range forms.

## Choosing a check

Each condition belongs to exactly one feature, so two checks never judge it differently.

| Condition                                                                                      | Feature                                                                             |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Text written in a configuration file or script: required, recommended or forbidden expressions | [text requirements](checks/text-requirements.md)                                    |
| Rule value ESLint or Stylelint actually applies to a file, and whether that file is ignored    | [lint-effective-config](checks/lint-effective-config.md)                            |
| A caller that turns protected ESLint rules off, observed by running ESLint                     | [lint bypass](repository-checks.md#lint-bypass-observations)                        |
| Inline suppression marker in a selected file                                                   | [suppression grants](checks/suppression-grants.md) and `no-unapproved-suppressions` |
| Mutation score of an executed Stryker run                                                      | [mutation-floor](checks/mutation-floor.md)                                          |

When a new condition could fit two features, choose by what the condition needs: plain text goes to text requirements; a value only the tool can compute, such as inherited configuration, presets or ignore decisions, goes to the tool-based check. Do not add a text rule for a value another feature already judges.

## Native lint configuration

For example, a frontend can load its current approval values in its own flat
configuration. This example enables ordinary ESLint syntax and approval checks;
typed export matching would need its additional Program configuration.

```js
import { readFileSync } from 'node:fs';
import * as parser from '@typescript-eslint/parser';
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments';
import { validateSuppressionGrants } from '@sas/eslint-plugin-common-ts/core/pure';
import { createSuppressionConfig } from '@sas/eslint-plugin-common-ts/eslint/config';

const table = validateSuppressionGrants(
  JSON.parse(readFileSync(new URL('./checks/inline.grants.json', import.meta.url), 'utf8')),
);
if (!table.ok) throw new Error(JSON.stringify(table.diagnostics));
const configured = createSuppressionConfig({
  basePath: import.meta.dirname,
  files: ['client/**/*.{ts,tsx}'],
  testFiles: ['client/**/__tests__/*.test.{ts,tsx}'],
  grants: table.value.items,
  eslintCommentsPlugin: eslintComments,
});
if (!configured.ok) throw new Error(JSON.stringify(configured.diagnostics));
export default [
  { files: ['client/**/*.{ts,tsx}'], languageOptions: { parser } },
  ...configured.value,
  { files: ['client/**/*.{ts,tsx}'], rules: { 'no-console': 'error' } },
];
```

The consumer installs the parser, TypeScript, ESLint and supplied professional
comments plugin. Naming/path/comment factories follow the same explicit scope
pattern; see [configuration](configuration.md). Retain a single plugin object for
the `common-ts` namespace across composed fragments.

When using the official `eslint-comments` recommended preset, apply it before
the suppression fragments. Give both settings the same plugin namespace and
pass the preset's own plugin object to the factory.

```js
import commentsPresets from '@eslint-community/eslint-plugin-eslint-comments/configs';

const preset = commentsPresets.recommended;
const namespace = '@eslint-community/eslint-comments';
const configured = createSuppressionConfig({
  ...projectOptions,
  eslintCommentsNamespace: namespace,
  eslintCommentsPlugin: preset.plugins[namespace],
});
if (!configured.ok) throw new Error(JSON.stringify(configured.diagnostics));
export default [preset, ...configured.value];
```

Use that same namespace in project rule overrides and protected rule prefixes.
The factory uses `eslint-comments` when `eslintCommentsNamespace` is omitted.

## CLI or consumer enforcement test

The script-only consumer can connect the installed binary directly:

```sh
pnpm exec common-ts suppression-grants check --mode full --snapshot index --include 'tasks/**/*.ts' --grant 'policy/inline.grants.json' --assigned-type eslint --format json
```

Source files and the approval table must be Git tracked. The same selected
repository can be checked through `/cli` in a consumer-owned enforcement test:

```ts
import { runSuppressionGrantCheck } from '@sas/eslint-plugin-common-ts/cli';
import { expect, it } from 'vitest';

it('uses only approved inline exceptions', async () => {
  const root = process.cwd(); // This consumer runs tests from its repository root.
  const result = await runSuppressionGrantCheck({
    repoRoot: root,
    basePath: root,
    include: ['service/**/*.ts'],
    exclude: [],
    grantFiles: ['verification/inline.grants.json'],
    assignedTypes: ['eslint'],
    mode: 'full',
    snapshot: 'index',
  });
  expect(result).toEqual({
    checkId: 'common-ts/suppression-grants',
    status: 'pass',
    diagnostics: [],
  });
});
```

This test belongs in the consumer's enforcement folder. Projects without
Vitest can use the CLI or a Node script and propagate its failure. The package
does not generate or install this test or its gate. Function runners return a
result silently; the binary prints one JSON result with `--format json` and uses
exit `0` for pass, `1` for violation and `2` for incomplete/invalid analysis.
Do not convert errors into pass, append unconditional success, or swallow an
analyzer failure in shell/catch wrappers.

## Run tests on a copy

When the working tree sits on a slow host bind mount (`v9fs`), a consumer can run
its test or mutation script through `common-ts copy run`. The command keeps a
synchronized copy of the working tree under a destination folder on the
container's disk and starts the tool there; on any other filesystem it runs the
tool in place. The consumer wraps the existing script and keeps its own
destination, prepare commands, collected folders and tool arguments:

```json
{
  "scripts": {
    "test": "common-ts copy run --dest /tmp/<name>/test --prepare \"pnpm install --offline --frozen-lockfile\" --prepare-when \"pnpm-lock.yaml\" --collect \"logs/coverage/**\" --map-paths -- vitest run"
  }
}
```

Give each script its own destination so that, for example, the test and
mutation runs do not wait for one another's lock. The command is an execution
helper and takes no part in the checks or their gates. A failing tool makes the
command exit with `1`. See [copy](checks/copy.md) for the options, the safety rules and
the constraints, including that Git state must not change in the source while a
copy runs.

## Approvals and caches

Comments reference the current approval ID immediately before the exact reason,
using the analyzer's existing comment syntax. File, analyzer, targets, reason,
lines and count must match. Duplicate IDs, missing approvals, unused approvals
and excess current use fail. Duplicate reasons are allowed.

Baseline entries prove an existing exception in their own `baseline.commit`.
Pre-commit and range modes allow the first baseline when all selected parent
grant tables are empty. Once any selected parent table contains an approval
item, new or changed contracts use `grant.approvedAt` and `timeoutSeconds`. Full mode
checks current correspondence; pre-commit or range mode checks introduction
timing. A valid introduction does not expire later, and an unchanged contract
allows movement or changed code within its approved file. No source hash or
lifetime-spent ID is tracked. User approval and protection of the approval file
remain the existing agent/repository contract. Matching reason text does not
prove that the reason is appropriate for the code.

Pass validated approval **values** into the ESLint rule options, as above. A
path alone would hide changes from the cache. For a newly loaded configuration,
changed values change the effective rule options even if source is unchanged.
Use `ESLint({ cache: true, cacheLocation: ... }).lintFiles(...)` to check real
disk-cache behavior; `lintText` is not a cache test. A long-lived caller must
reload current values and rebuild its configuration after an approval changes.
Clock and Git-history checks run separately without a lint cache.

Plugin code updates require cache removal or a full uncached lint, independently
of approval data changes. ESLint also does not track arbitrary dependencies read
by cross-file rules. See [ESLint cache](https://eslint.org/docs/latest/use/command-line-interface#--cache)
and [Node API cache options](https://eslint.org/docs/latest/integrate/nodejs-api#cache-related).

## Three working practices

1. **Fix → format → check.** In lint-staged, commands for one glob run in array
   order. A final lint catches a next-line directive displaced by formatting
   when a consumer uses that native form. This is a project experience, not a
   common-ts restriction to next-line comments. Different globs can run
   concurrently; overlapping writers need a deliberate concurrency setting.
2. **Warnings fail the gate.** For analyzers supporting it, pass
   `--max-warnings=0` in the actual invocation. A warn-level rule then blocks
   success too. Consumers choose ordinary versus expensive strict checks and
   put each in their own commit/push/CI flow.
3. **Compare executed test names when splitting files.** Collect before and after
   into distinct scratch files with `vitest list --json=<file>`. Vitest 5 defaults
   to static parsing; add `--no-static-parse` to collect executed/table-expanded
   names. Compare normalized names and multiplicities, not just totals. The
   `=` spelling avoids the positional-argument mistake encountered in the
   original project. It is not a claim about every CLI parser/version.

See [lint-staged sequencing](https://github.com/lint-staged/lint-staged#running-multiple-commands-in-a-sequence)
and [Vitest list](https://vitest.dev/guide/cli#vitest-list).

The [quality record](quality.md) separates synthetic pilot evidence, package
self measurements, ordinary regression and checks still awaiting execution.
