# Suppression grant Git check

`runSuppressionGrantCheck` reads selected source files and grant tables from a Git index, worktree, or commit tree. The CLI command is `common-ts suppression-grants check`. JSON output has `checkId`, `status`, and `diagnostics`; exit codes are pass `0`, policy violation `1`, and invalid input or read failure `2`. The command reads approvals but never creates them.

## Options and modes

The API requires absolute `repoRoot` and `basePath`, relative `include`, `exclude`, and `grantFiles` globs, `assignedTypes`, `completeKinds`, and `mode`. The CLI derives the repository root and defaults the base path to its current directory. Repeatable options are `--include`, `--exclude`, `--grant`, `--assigned-type`, and `--complete-kind`. `--test-glob` and `--project-kind app|library` select comment policy; `--format json|text` selects output.

- `full`: `--mode full --snapshot index|worktree` reconciles current observations and grants. The default snapshot is the index. Existing timed grants remain valid after their introduction window ends.
- `pre-commit`: `--mode pre-commit --now <timestamp with seconds and an explicit UTC offset>` reads staged source and staged grant blobs. It compares approval contracts with `HEAD` and checks new or changed grants at the supplied time.
- `range`: `--mode range --base <ref> --head <ref>` walks the commit range by topology. Each snapshot uses its own source and approval tables. New or changed grants are checked at that commit's committer time; a later approval cannot excuse an earlier violating snapshot.

Each baseline item carries its own nested `baseline.commit`. There is no separate baseline batch table or `--baseline-ref` option. The collector verifies matching exception scope in the fixed tree and that the anchor is an ancestor of checked history. It does not require current code to retain the anchor's location or contents. `--previous-grant` explicitly selects earlier table paths when they differ from current paths. Historical reads are restricted to selected grant paths, including `previousGrantFiles` where provided; the collector does not discover unrelated tables.

Baseline evidence reads the exact approved source files from the anchor, including literal filenames containing glob characters. Only valid approval candidates with affected source can establish matching scope. Unrelated historical markers do not become evidence or trigger a baseline-wide policy census. Current snapshots and each checked range snapshot retain their full selected-source policy checks.

The collector performs a complete inline census only. Set `completeKinds` to `['inline']`; requesting config or path-class completeness is an input error. `assignedTypes` accepts `eslint`, `stylelint`, `stryker`, `coverage`, `typescript`, `jscpd`, and `knip`. Supported text files include Markdown, YAML, JSON, plain text, and `.env` files as well as JS, TS, and CSS. A snapshot with no selected supported file is an input error.

`--forbidden-type secretlint` additionally rejects Secretlint suppression controls. It does not make Secretlint an approvable inline analyzer. The API option is `forbiddenTypes: ['secretlint']`. `assignedTypes: []` is valid when this forbidden-only check is selected. Other unsupported analyzer selectors remain input errors.

Inline comments carry `[approval:<id>]` immediately before the human reason. The collector compares the ID, file, analyzer, targets, exact reason, lines, and current usage count with the approval. Historical baseline evidence requires an approval ID, as does current source. Grant tables in every snapshot must conform to [`grants.schema.json`](../../schemas/grants.schema.json). Native ESLint, TypeScript, and Stylelint form policies remain the consumer responsibility. The collector does not infer approval from a comment's native form or from the age of a grant.

## Collection boundaries

Git and the optional TypeScript peer are required for JS and TS inspection. Range mode requires available parent objects and complete history. Selected entries must be regular files without unresolved index stages. Coverage `ignore next|if|else` hints need a parser-confirmed affected syntax span.

Within unchanged approval conditions, moving a marker inside its approved file, changing code, or reintroducing a deleted marker does not require a new grant or restart its time window. An approval's ID or conditions, including its file and count, require user approval and a new timed grant when changed. The collector does not bind approvals to code hashes or source positions and does not track lifetime use or permanently spent IDs. Full mode checks the selected census and baseline evidence without reading a current clock; pre-commit and range modes enforce introduction timing.

The same text reader is used for full, pre-commit, and range snapshots. A quoted marker or a documentation example can still control a native tool that scans raw text. The collector follows those native effects rather than assuming that strings and fenced examples are inert. Native form restrictions remain separate from approval matching.

The `/core` API also exports `collectSuppressionText`. JS, TS, and CSS input requires parser-confirmed comments and affected spans; plain text input does not require the TypeScript peer. This reader returns raw occurrences for composition and does not by itself reconcile approvals or prove Git history.

Configuration exceptions and path classes use separate observation sources. Worktree mode can differ from staged content. The caller decides source globs, test globs, analyzer assignments, baseline commits, and when to run the check.
