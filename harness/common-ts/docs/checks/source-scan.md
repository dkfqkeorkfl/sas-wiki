# source-scan

Check that source-reading tests use the source-scan filename marker and guard tests collect files. Reading source text and collecting files are separate facts.

## Options

```sh
common-ts source-scan check --include 'source/**/*.test.ts' \
  --helper-include 'helpers/**/*.ts' --tsconfig tsconfig.json \
  --options '<feature JSON>' --format json
```

The options JSON contains `testFilenameOptions` using the existing test-filename options and `readerContracts`. Include/exclude and helper-include/helper-exclude flags repeat. `--ledger` optionally selects an independent pending-migration JSON ledger. Common `--base-path` and `--format` retain their normal meaning.

`collectSourceScanFacts` from `/core` accepts absolute `repoRoot`, `basePath`, test and helper include/exclude arrays, an explicit TypeScript configuration path and `readerContracts`. It returns `{files: [{file, textReadReasons, collectsFiles}]}`. `checkSourceScan({facts, testFilenameOptions, pending})` from `/core/pure` performs policy checks. CLI exit 0 means policy pass, 1 violation, 2 invalid input or collection error.

`runSourceScanCheck` from `/cli` combines collection and policy checking. Pass the collection fields together with `testFilenameOptions` and optional `pending`. Omitting `pending` supplies an empty migration ledger. The runner returns the result without printing or changing the process exit state.

## Project values

The consumer supplies its real test domain, helper domain, filename options and TypeScript configuration. A reader contract is `{module, exportName, textRead, collectsFiles}` for an opaque dependency whose effect the consumer has established. Normal import aliases and re-exports are followed using module and export identity.

Each collection creates a fresh compiler project. Module resolutions and successful symbol lookups are reused only within that collection, so a later call reads the current configuration and source snapshot.

Filesystem path literals use the validated physical `basePath`; relative data imports use their module directory. Resolved JSON imports and filesystem observations share the same file identity, so observing one file in two ways does not prove collection of multiple files.

Pending migrations use `$schema` and `items` containing `{id, file, rule, reason}`. Rules are missing-source-scan or non-collecting-guard. Exact file/rule matches temporarily permit a registered policy violation. Missing, duplicate and resolved entries fail the bidirectional comparison. Invalid filename grammar and collection errors cannot be waived by a migration entry.

## Prerequisites

Install the optional TypeScript peer for source collection. The explicit project configuration must resolve runtime value imports in their actual module mode. A helper module or requested value export that cannot be resolved is a collection error. Type-only correctness remains the project's type-checking responsibility.

Tests and helpers come from the Git index and must resolve to regular files inside the selected repository boundary. The test selection cannot be empty; helper patterns may match no files. Consumers keep source-scan tests in normal and strict runs and exclude them from mutation runs using their native runner configuration.

## Known limitations

The collector analyzes static syntax and bindings. It recognizes supported fs imports and aliases, text reads, raw imports, file collection, Git output modes and supported transparent argv forwarding, including directly called exported helpers. Unknown arguments and escaped function values retain conservative read classification. It does not execute shell commands or arbitrary program dataflow to discover behavior. Comments and string examples are not executable read evidence.

An unknown-path read passed directly into an unshadowed `JSON.parse` is treated as structured data. A known source-code path remains a text read even inside that parser. Raw results, custom parsers and intermediate-variable flows retain the normal conservative handling.

The collector follows supported helper imports and re-exports by exact module/export identity. A pure import from a barrel does not acquire the effects of unrelated collector exports. Resolved JSON data imports are not executable helpers, including when reached through an import alias. Uncertain Git text-output candidates retain conservative reasons; uncertainty alone does not prove file collection. This check does not automatically load a test runner configuration or reproduce arbitrary bundler plugins.

## When not to use

The feature is useful when source-text tests must be separated from mutation execution. Projects that have no such test-layer policy can use the other common-ts features independently. The static checker does not certify that a test executes every possible branch.
