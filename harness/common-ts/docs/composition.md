# Compose a project

The package supplies checks, host rules, a CLI and synthetic self tests. Each
consumer selects features and owns its native configurations, source paths,
approvals, enforcement tests and gates. The examples below are choices for those
consumers; they are not a required directory structure or a shared project JSON.

## Install and update

Use a reviewed sas-devc commit as the source revision. A producer checkout with
its development dependencies builds and packs the module. Consumers install the
resulting JavaScript, declarations and schemas without a compiler or install hook.
Nothing is published to a registry.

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
it does not create `dist` or install the package by itself. `install.sh` handles
sas-devc's agent assets and shared scripts/hooks, not this package's compilation
or the consumer's lint settings.

On update, review the new commit and relevant rule/schema/CLI changes, rebuild and
pack in that checkout, select a new revision-specific artifact path, and update the
dependency and lockfile together. The private package version is currently
`0.0.0`; overwriting an archive at the same path is not an update protocol.
Remove the consumer's ESLint cache or run its entire lint scope without cache
after changing plugin code. Run that consumer's enforcement checks as well.

Direct `file:` installation of a built directory is possible, but its producer
must keep the build fresh. A source `link:` is a development convenience and does
not replace independent installation or install the linked package's dependencies.
See [pnpm package sources](https://pnpm.io/package-sources) and
[link behavior](https://pnpm.io/cli/link).

## Choose hosts and analysis

Node must satisfy the package's `engines` range. Current support is Node
`>=24.15.0`, ESLint 10 and Stylelint 17. Install the host used by a selected adapter.
TypeScript is an optional peer with a declared range in `package.json`; JS/TS
syntax collection, alias configuration analysis and typed rules need it.

Importing `/core`, `/core/pure`, `/cli` or `/vitest` does not itself require ESLint,
Stylelint or TypeScript. Calling a feature can require a peer. Typed filename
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

| Feature                              | Entry or composition                                                                                                                     | Values the consumer chooses                                              |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| A1 test filename grammar             | [test-filename](rules/test-filename.md), `createNamingConfig`                                                                            | Roots, formats, kinds, suffixes, forbidden fragments                     |
| A2 filename case                     | [filename case](configs/filename-case.md)                                                                                                | Selected files, cases and its Unicorn plugin                             |
| A3 directory names                   | [directory-name-case](rules/directory-name-case.md)                                                                                      | Banned names and allowed test-support locations                          |
| A4 role suffixes                     | [filename-role-suffix](rules/filename-role-suffix.md)                                                                                    | Closed suffix list and exceptions                                        |
| A5 filename/export identity          | [filename-export-match](rules/filename-export-match.md)                                                                                  | Selected typed files and parser Program                                  |
| A6 test target exists                | [test targets](repository-checks.md#test-target-ownership)                                                                               | Source/test selections, formats, kinds and exact overrides               |
| B1 far relative imports              | [no-far-relative-import](rules/no-far-relative-import.md)                                                                                | Zones and alias hint                                                     |
| B2 nearby relative imports           | [relative-near-import](rules/relative-near-import.md)                                                                                    | Alias owner, zones, runtime resolution and Program                       |
| B3 one alias owner                   | [aliases](checks/aliases.md)                                                                                                             | tsconfig paths or package imports owner and declared consuming tools     |
| B4 product/test-support boundary     | [no-test-utilities-import](rules/no-test-utilities-import.md)                                                                            | Product file scope                                                       |
| C1/C3 suppression approval           | [grants](checks/suppression-grants.md), [Git runner](checks/suppression-grants-cli.md), [tool observations](checks/suppression-tools.md) | IDs, grants, analyzer assignments, paths, native policy and history mode |
| C2 independent lint bypass check     | [lint bypass](repository-checks.md#lint-bypass-observations)                                                                             | Protected rules/prefixes, caller observations and actual ESLint host     |
| C4 per-file mutation floor           | [mutation floor](checks/mutation-floor.md)                                                                                               | Report, expected scope, floor, recommendation and exception ledger       |
| C5 reviewed rule decisions           | [rule decisions](repository-checks.md#direct-rule-decisions)                                                                             | Selective explanations matched to recorded source expressions            |
| D1 comment/title patterns            | [no-reference-patterns](rules/no-reference-patterns.md), [declarations](checks/declarations.md)                                          | Patterns and code/test/CSS/declaration selections                        |
| D2 local citations                   | [citations](checks/citations.md)                                                                                                         | Documents, source facts and citation syntax                              |
| E1 self/enforcement selection        | [configuration](configuration.md#test-selection), `/vitest`                                                                              | Harness roots, formats and runner project names                          |
| E2 Vitest hoisted setup/title policy | [vitest-no-hoisted-imports](rules/vitest-no-hoisted-imports.md), `createCommentConfig`                                                   | Selected tests and official Vitest plugin/title patterns                 |
| E3 tracked repository members        | [no-repository-enumeration](rules/no-repository-enumeration.md), `listTrackedFiles`                                                      | Repository root and repository-scanning test scope                       |
| Fake installation lifetime           | [vitest-fake-lifecycle](rules/vitest-fake-lifecycle.md), `createVitestConfig`                                                            | Tests, official plugin and matching automatic runner restoration         |
| F1 source-reading test layer         | [source-scan](checks/source-scan.md)                                                                                                     | Tests/helpers, reader contracts, filename grammar and pending ledger     |
| F2 case ID uniqueness                | [case IDs](repository-checks.md#static-case-id-ownership)                                                                                | ID grammar, call roots, selected tests and exact shared-owner ledger     |
| F4 Stryker agreement                 | [Stryker config](checks/stryker-config.md)                                                                                               | Actual Stryker values and coverage selections                            |
| Mutation strengthening targets       | [mutation targets](checks/mutation-targets.md)                                                                                           | Report, selected files and optional output path                          |

`recommended` and `strict` register policies that need no project values or
additional parser prerequisites. They do not choose all rows above. Compose
project-dependent rules explicitly. A consumer's `lint:strict` script is separate
from preset names and from approval matching; approval matching does not forbid
native range forms.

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

## CLI or consumer enforcement test

The script-only consumer can connect the installed binary directly:

```sh
pnpm exec common-ts suppression-grants check --mode full --snapshot index --include 'tasks/**/*.ts' --grant 'policy/inline.grants.json' --assigned-type eslint --complete-kind inline --format json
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
    completeKinds: ['inline'],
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

This test belongs to the consumer and has no `.self` marker. Projects without
Vitest can use the CLI or a Node script and propagate its failure. The package
does not generate or install this test or its gate. Function runners return a
result silently; the binary prints one JSON result with `--format json` and uses
exit `0` for pass, `1` for violation and `2` for incomplete/invalid analysis.
Do not convert errors into pass, append unconditional success, or swallow an
analyzer failure in shell/catch wrappers.

## Approvals and caches

Comments reference the current approval ID immediately before the exact reason,
using the analyzer's existing comment syntax. File, analyzer, targets, reason,
lines and count must match. Duplicate IDs, missing approvals, unused approvals
and excess current use fail. Duplicate reasons are allowed.

Baseline entries prove an existing exception in their own `baseline.commit`.
New or changed contracts use `grant.approvedAt` and `timeoutSeconds`. Full mode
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
