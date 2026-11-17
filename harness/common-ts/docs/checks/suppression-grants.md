# Suppression grants

The pure core validates approval tables and compares them with observations supplied by a consumer. It does not read files, inspect Git, or create approvals. Import the functions from `@sas/eslint-plugin-common-ts/core/pure` and the Draft-07 schema from `@sas/eslint-plugin-common-ts/schemas/grants.schema.json`.

## Approval table

A table contains `$schema` and `items[]`. Each item has a unique `id`, a `kind` string (`"inline"`, `"config"`, or `"pathClass"`), an exact single-line `reason`, and exactly one approval envelope:

- `baseline: { "commit": "<fixed Git OID>" }` records an existing exception proven against that commit. It has no approval clock or timeout.
- `grant: { "approvedAt": "<timestamp>", "timeoutSeconds": <number> }` authorizes an introduction during a positive interval of at most 3600 seconds. The timestamp requires calendar date, time through seconds, and `Z` or a `+HH:mm`/`-HH:mm` UTC offset; an optional decimal fraction follows the seconds. Fractional seconds are compared exactly after UTC offset normalization, including fractions below one millisecond. Leap seconds and offsets with seconds are outside this accepted format. The host supplies time; the pure core never reads a clock.

An inline item names one analyzer `type`, a relative POSIX `file`, sorted unique `targets[]`, positive physical `lines`, and a positive safe-integer `count`. The native comment form is absent from grants. Coverage, TypeScript, and jscpd hints may have empty targets because their native markers have no target ID. A config item names `type`, `file`, JSON Pointer `setting`, and JSON `value`. A path class names sorted unique `types[]`, `class`, and relative POSIX `paths[]`. `rechallenge` is optional approval metadata.

An inline observation includes `approvalId` from its code comment. The ID must match the grant ID; type, file, targets, exact human reason, and physical lines must also match. Different IDs cannot share count capacity even if their other fields are equal. `form` records native syntax for diagnostics and host policy but does not select an approval. Config and path-class observations retain their respective scope fields without an inline ID.

`validateSuppressionGrants` checks unknown input and returns entries sorted by ID. `mergeSuppressionGrantTables` rejects duplicate IDs across tables. Different IDs may share a reason, scope, or approval window. `reconcileSuppressionGrants` compares current use for the supplied `assignedTypes` and `completeKinds`. An inline approval with `count: 2` permits one or two matching occurrences; three occurrences fail. An unused approval fails when its kind is completely observed. Unobserved kinds are not reported as unused. Config JSON values retain type, object properties, and array order.

`checkSuppressionBaseline` takes `current` and `anchors[]` of `{ commit, observations }`. Each baseline item requires a matching exception scope at its own fixed commit. Historical inline evidence needs an approval ID; an ID-less occurrence is not evidence. The anchor's ID does not bind the current approval. The baseline proves existing scope, while `count` limits current use. The consumer must supply actual evidence for each anchor.

`checkSuppressionGrantWindow` checks introduction of a new or changed approval contract against its timed interval, including both endpoints. An unchanged, normally introduced contract does not expire. Code moves, content changes, and deletion followed by reappearance within the same approved conditions do not consume historical capacity or restart the window. There is no lifetime ID-use registry or binding to source line numbers, nearby code, or code hashes.

All entry functions return `ValidationResult<T>` with diagnostics for invalid input or policy violations. Public input is limited to 16,777,216 expanded JSON units and 256 nesting levels. Cycles, non-JSON values, and nonfinite numbers are rejected. These are input safety limits, separate from approval duration and count policy.

## Consumer responsibilities

The consumer chooses source and grant files, assigned analyzers, complete observation kinds, test globs, project kind, fixed baseline commits, and introduction times. It collects observations from the repository state being checked and enables native analyzer rules alongside the common approval checks. This package does not infer those choices from file names or directories. Grant files use the `<name>.grants.json` suffix.

The pure functions cannot prove that a Git OID exists, that observations came from its tree, or that a comment suppresses a native analyzer. The Git collector and native lint hosts supply those checks. A partial census must mark only fully observed kinds as complete. Reconciliation of an existing snapshot does not reapply time windows to previously committed suppressions. The existing protected-file approval contract governs approval-table changes. Exact reason matching does not establish whether the explanation is appropriate for the code; that remains a user and review decision.
