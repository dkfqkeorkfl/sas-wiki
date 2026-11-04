# Alias ownership check

Keep alias values in one explicit owner: a TypeScript configuration's `paths`,
or a Node `package.json` file's `imports`. Other tools should reference that owner
instead of independently declaring the same values. Conditional branches inside
one Node imports table belong to the same owner.

```sh
common-ts aliases check --source '{"kind":"packageImports","file":"package.json"}' --tool '{"kind":"node","file":"package.json"}' --format json
```

The function entry is `runAliasCheck({repoRoot, basePath, source, tools})` from `/cli`.
It returns the existing `CheckResult` envelope with `checkId: 'common-ts/aliases'`.
It does not print, terminate the process, or change `process.exitCode`.

| Exit | Status      | Meaning                                                                                                 |
| ---- | ----------- | ------------------------------------------------------------------------------------------------------- |
| 0    | `pass`      | The supported inputs establish one owner referenced by the tools.                                       |
| 1    | `violation` | Collected facts prove independent definitions or a mismatch.                                            |
| 2    | `error`     | Missing files, invalid configuration, unsupported syntax, or unavailable analysis prevented a decision. |

The JSON renderer emits exactly one result followed by a newline. An opaque
configuration is not silently accepted and is not reported as a proven violation.

## Configuration

Pass `source` and at least one `tools` entry directly. Every entry
has `kind` and `file`. Source kinds are tsconfig and `packageImports`; tool kinds
are `node`, `typescript`, `vite`, `vitest`, and `stryker`.

Input paths are relative to the explicit absolute `basePath`. The CLI uses its
working directory unless `--base-path` is supplied. Repeat `--tool` for additional
consumers; the JSON flags encode individual entries, not a project configuration.
Owner, tool, and followed declaration files must
be tracked, readable, and inside the repository's lexical and physical boundary.
Collected paths are repository-relative.

For a Node-only project, `package.json` can be both the `packageImports` owner and
the declared `node` consumer. No Vite or browser framework is required.

## Static support

TypeScript configurations use the compiler's public configuration reader for
JSONC and inheritance. Declaration provenance distinguishes one inherited owner
from independently repeated declarations, including equal values.

Tool configurations are inspected without importing or executing them. Supported
forms include direct object exports, recognized official `defineConfig(object)`
calls, literal alias values, local constants, and explicit static imports.
Only the relevant resolution settings are projected; an unrelated function in
test settings does not by itself require evaluating the configuration.

Function-returned configurations, unknown wrappers, computed alias keys,
unresolved spreads, and dynamic alias targets are analysis errors. This is not a
general JavaScript evaluator or a reproduction of every bundler plugin.

## Function-level facts

`collectAliasSource` reads one owner. `collectAliasSources` reads the owner and
declared tools. Both return `ValidationResult`; `checkAliasSources` applies the
pure ownership policy to collected facts.

Consumers can also supply facts observed through a tool's official effective
configuration API. They own the connection to the actual tool version, mode,
conditions, and input configuration. Results distinguish `assurance: 'static'`
from `assurance: 'effective'`. Effective values do not erase an independently
observed duplicate declaration.

An empty owner, no declared tools, deleted or untracked input, and unsupported
provenance cannot establish ownership. Facts are collected afresh on each call.
