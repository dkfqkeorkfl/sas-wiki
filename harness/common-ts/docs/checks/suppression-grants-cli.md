# Suppression grant Git check

`runSuppressionGrantCheck` reads selected source files and grant tables from a Git index, worktree, or commit tree. The CLI command is `common-ts suppression-grants check`. JSON output has `checkId`, `status`, and `diagnostics`; exit codes are pass `0`, policy violation `1`, and invalid input or read failure `2`. The command reads approvals but never creates them.

## Options and modes

The API requires absolute `repoRoot` and `basePath`, relative `include`, `exclude`, and `grantFiles` globs, `assignedTypes`, and `mode`. The CLI derives the repository root and defaults the base path to its current directory. Repeatable options are `--include`, `--exclude`, `--grant`, and `--assigned-type`. Use `--test-glob` and `--project-kind app|library` to select comment policy and `--format json|text` to select output.

`--project-kind app` forbids Knip `@public` and `@beta` comments. With `--project-kind library` or when the option is omitted, these tags can be used with a matching approval. Pass `--project-kind app` to use the same policy as the ESLint factory's default.

- `full`: `--mode full --snapshot index|worktree` reconciles current observations and grants. The default snapshot is the index. Existing timed grants remain valid after their introduction window ends.
- `pre-commit`: `--mode pre-commit --now <timestamp with seconds and an explicit UTC offset>` reads staged source and staged grant blobs. It compares approval contracts with `HEAD` and checks new or changed grants at the supplied time.
- `range`: `--mode range --base <ref> --head <ref>` walks the commit range by topology. Each snapshot uses its own source and approval tables. New or changed grants are checked at that commit's committer time; a later approval cannot excuse an earlier violating snapshot.

Each baseline item carries its own nested `baseline.commit`. There is no separate baseline batch table or `--baseline-ref` option. The collector verifies matching exception scope in the fixed tree and that the anchor is an ancestor of checked history. It does not require current code to retain the anchor's location or contents. `--previous-grant` explicitly selects earlier table paths when they differ from current paths. Historical reads are restricted to selected grant paths, including `previousGrantFiles` where provided; the collector does not discover unrelated tables.

In `pre-commit` mode, the collector allows new or changed `baseline` contracts only if the selected grant tables at `HEAD` contain no approval items. `range` mode applies the same rule to the checked commit's parents. If any selected parent table already has an approval item, the check requires a timed `grant` for each new or changed contract. An unchanged baseline can stay in the table.

Baseline evidence reads the exact approved source files from the anchor, including literal filenames containing glob characters. Only valid approval candidates with affected source can establish matching scope. Unrelated historical markers do not become evidence or trigger a baseline-wide policy census. Current snapshots and each checked range snapshot retain their full selected-source policy checks.

The collector enumerates all inline suppression comments in the selected files. The file selection sets the scan scope; `assignedTypes` declares which analyzers have an approving consumer and is used to validate each approval's analyzer. `assignedTypes` accepts `eslint`, `stylelint`, `stryker`, `coverage`, `typescript`, `jscpd`, and `knip`. Supported text files include Markdown, YAML, JSON, plain text, and `.env` files as well as JS, TS, and CSS. Without a forbidden analyzer selection, a snapshot with no selected supported file is an input error.

`--forbidden-type secretlint` additionally rejects Secretlint suppression controls
in selected files regardless of extension. The scan applies Secretlint's built-in
ignore patterns and the repository-root `.secretlintignore` using gitignore syntax.
An explicit ignore or re-include from `.secretlintignore` takes precedence over
the built-in patterns for each path. Excluding a directory skips everything
under it, even if a rule re-includes a file there. Gitlinks are evaluated as
directories for ignore matching.
Patterns are relative to the repository root, even with a nested `basePath`.
The index, worktree, or commit tree supplies both the scanned content and its
ignore file. Nested `.secretlintignore` files are outside this configuration scope.
Paths used only by the Secretlint scan are skipped before validating the file
type, checking its size, or reading it when an ignore applies. When approval
types are assigned, supported files remain subject to approval and other
forbidden-marker checks even if Secretlint ignores them.

With the Secretlint forbidden scan enabled, selected grant tables and source
files are checked against the read limit (16 MiB by default) before their
contents are read. This includes the `HEAD` grant tables used for pre-commit
comparison and the grant tables of parents outside a checked range. The range
scan checks every selected commit before evaluating marker violations and
reports each oversized path once. Approval-only checks apply the Git read limit
when reading blobs. For a file read only by the Secretlint scan, use the root
`.secretlintignore` to exclude it. For logs
or build output that should be untracked, remove them from Git and list them in
`.gitignore`. For a source file also needed by approval checks, check the file
size or the approval check's include and exclude patterns. Keep grant tables
below the limit, for example by removing a grant together with the suppression
marker it approved. Grants do not expire, so removing one that a marker still
uses fails reconciliation. The root
`.secretlintignore` also has the read limit. Raw scanning includes ASCII
controls after NUL or invalid UTF-8 bytes, and selected file read failures report
the affected path. The API uses
`forbiddenTypes: ['secretlint']` and allows `assignedTypes: []` for this scan.
Secretlint has no inline approval form. Other unsupported analyzer selectors
remain input errors.

Inline comments carry `[approval:<id>]` immediately before the human reason. The collector compares the ID, file, analyzer, targets, exact reason, lines, and current usage count with the approval. Historical baseline evidence requires an approval ID, as does current source. Grant tables in every snapshot must conform to [`grants.schema.json`](../../schemas/grants.schema.json). Native ESLint, TypeScript, and Stylelint form policies remain the consumer responsibility. The collector does not infer approval from a comment's native form or from the age of a grant.

For a missing ID or an unmatched grant, first obtain approval from the user or an authorized approver, then register a grant with matching scope and count. An ID is nonempty and contains no whitespace or brackets. Missing-grant and count diagnostics show the observed ID, type, file, targets, lines, and usage count; the reason must also match exactly, but its text is not included in these diagnostics. An increased count needs approval before registration. Forbidden forms and protected rules must be removed or replaced; registering a grant does not authorize them.

The Git check reports each marker violation found in a checked snapshot. Marker diagnostics use code `common-ts/suppression-grants/marker`, the file path, and the marker's one-based start line. JSON gives the line as `line`, and text output displays it as `path:line`. A file inspection error is reported alongside the marker violations the check was able to collect.

For a malformed marker with a specific cause, JSON includes a `reason` code alongside the marker diagnostic. The specific codes are `multiline-reason`, `unclosed-range`, `invalid-approval-id`, `missing-reason`, and `unsupported-analyzer`. An otherwise valid marker without an approval ID still gets the missing-ID guidance.

## Collection boundaries

Git and the optional TypeScript peer are required for JS and TS inspection. Range mode requires available parent objects and complete history. Selected entries must be regular files without unresolved index stages. Coverage `ignore next|if|else` hints need a parser-confirmed affected syntax span.

Within unchanged approval conditions, moving a marker inside its approved file, changing code, or reintroducing a deleted marker does not require a new grant or restart its time window. Changing an approval's ID or conditions, including its file and count, requires user approval. See [Options and modes](#options-and-modes) for when pre-commit and range modes require a timed grant. The collector does not bind approvals to code hashes or source positions and does not track lifetime use or permanently spent IDs. Full mode checks the selected census and baseline evidence without reading a current clock.

The same text reader is used for full, pre-commit, and range snapshots. A quoted marker or a documentation example can still control a native tool that scans raw text. The collector follows those native effects rather than assuming that strings and fenced examples are inert. Native form restrictions remain separate from approval matching.

The `/core` API also exports `collectSuppressionText`. JS, TS, and CSS input requires parser-confirmed comments and affected spans; plain text input does not require the TypeScript peer. This reader returns raw occurrences for composition and does not by itself reconcile approvals or prove Git history.

Worktree mode can differ from staged content. The caller decides source globs, test globs, analyzer assignments, baseline commits, and when to run the check.

Use [text requirements](text-requirements.md) to check forbidden options in package scripts and whether scripts or hooks swallow failures with `|| true`.
