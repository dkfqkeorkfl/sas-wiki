# Declaration comment check

Check injected text policy in tracked declaration comments without relying on
ESLint file selection or inline disable comments.

```sh
common-ts declarations check --include 'types/**/*.d.ts' --pattern '{"id":"unstable-reference","regex":"legacy-anchor","message":"Use a durable named reference."}' --format json
```

## Configuration

Pass declaration paths and pattern values directly to the check:

```json
{
  "include": ["types/**/*.d.{ts,mts,cts}"],
  "exclude": [],
  "patterns": [
    {
      "id": "unstable-reference",
      "regex": "legacy-anchor",
      "message": "Use a durable named reference."
    }
  ]
}
```

The function receives `repoRoot`, `basePath`, `include`, `exclude` and `patterns`.
Repeat `--include`, `--exclude` and `--pattern` CLI flags as needed. Each include
must select at least one tracked file after exclusions. Paths are relative to
`basePath`; the CLI defaults to its working directory or accepts `--base-path`.
Host lint ignores do not alter this selection. Declaration
inputs must use `.d.ts`, `.d.mts` or `.d.cts`.

## Prerequisites

Install the optional supported TypeScript peer when running source or declaration
analysis. Importing `/core`, pure matching, configuration validation and CSS
comment collection do not load that peer.

The collector uses a memory-only compiler host with the supplied source as its
only file. Public syntactic diagnostics validate the input; there is no project
configuration, import graph, default library, type checking or emit. Unresolved
imports and referenced declaration paths therefore do not require external files.

## Public APIs and results

`runDeclarationCheck({repoRoot, basePath, include, exclude, patterns})` from `/cli` returns
`CheckResult` with `checkId: 'common-ts/declarations'`. It does not print, change
files, exit, or modify `process.exitCode`. The binary uses the same renderer:
JSON contains one result followed by a newline.

| Exit | Status      | Meaning                                                                          |
| ---- | ----------- | -------------------------------------------------------------------------------- |
| 0    | `pass`      | All selected declarations are analyzable and their comments satisfy the policy.  |
| 1    | `violation` | Actual comment text matches a forbidden pattern.                                 |
| 2    | `error`     | Configuration, peer, syntax, selection or file access prevents a complete check. |

`collectDeclarationComments({repoRoot, basePath, include, exclude})` from `/core`
returns `Promise<ValidationResult<CommentFact[]>>`. It selects Git index members,
rejects conflicts, symlinks and gitlinks, verifies lexical and physical repository
containment, and reads current working-tree content on each call. Deleted or
unreadable selected files are errors. Facts are ordered by repository-relative
file path and source offset. A selected valid file without comments returns no
facts and may pass; an empty selected source set is an error.

`collectSourceComments({file, source})` from `/core` synchronously returns
`ValidationResult<CommentFact[]>`. It accepts `.js`, `.mjs`, `.cjs`, `.jsx`,
`.ts`, `.mts`, `.cts` and `.tsx`, including declaration variants. It performs no
filesystem reads. Each fact contains `{file, text, start, end}`: complete raw
comment text with delimiters, and UTF16 offsets with an inclusive start and
exclusive end. JSDoc is one comment; strings, regex literals, template text,
JSX text and the hashbang do not produce comment facts.

## Known limitations

This check applies reference text policy, not JSDoc grammar or citation
resolution. JSONC, YAML, shell, MDX and CSS are unsupported source-comment inputs;
use the separate raw CSS collector for standard CSS comments.

Analysis failures take precedence over forbidden matches. Diagnostic suffixes
include `configuration`, `empty-selection`, `unsupported-source`, `syntax`,
`peer`, `read`, `common-ts/declarations/index` and `outside`. Forbidden text uses
`common-ts/comments/forbidden`; invalid or zero-width pattern matches use
`common-ts/comments/configuration` and exit 2. Diagnostic locations use
repository-relative paths and UTF16 offsets where available.
