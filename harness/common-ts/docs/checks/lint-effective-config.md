# lint-effective-config

Compare the rule values applied by ESLint and Stylelint with the project's expected values. This catches rules weakened when a preset such as `recommended` or `strict` changes between versions. A `pathClass` selection compares the host's actual ignore decision with the expected state.

## Options

```sh
common-ts lint-effective-config check --options '<JSON>' --format json
```

`--options` takes inline JSON containing only `selections`. Omit `--base-path` for this command. The CLI calls `runLintEffectiveConfigCheck` from `/cli`, which returns `checkId`, `status`, and `diagnostics`. The CLI exits with 0 for a pass, 1 for `weakened` or `ignored` violations, and 2 for input errors or when it cannot resolve the Git repository root.

`checkLintEffectiveConfig` from `/core/pure` takes `{ selections }` and returns a `ValidationResult` with `{ checked: true }` on success. Any additional top-level key or field on a selection row is an input error.

- A selection with `kind: 'config'` supplies `type`, `file`, `targetFile`, a `/rules/<id>` JSON Pointer in `setting`, `nativeValue`, and `expectedValue`.
- A selection with `kind: 'pathClass'` supplies `types`, `class`, `paths`, `targetFile`, `nativeIgnored`, and `expectedIgnored`.
- `file` and each entry of `paths` are relative POSIX paths.
- `targetFile` is the required nonempty path of the file queried. The collector preserves it from the request.

The check compares actual values with expected values regardless of whether the actual values come from project configuration, a preset, or a tool default. A weaker rule value yields `weakened`. A path class ignored when the project expects it to be checked yields `ignored`. Equal or stronger behavior passes. The first invalid selection takes precedence over violations.

`collectLintEffectiveConfig` from `/core` takes explicit `requests` and consumer-supplied `eslint` or `stylelint` hosts. Each `config` request must supply a `/rules/<id>` JSON Pointer in `setting`. The collector obtains rule values with ESLint's `calculateConfigForFile` or Stylelint's `resolveConfig`.

For a `pathClass` request, `types` is a nonempty list containing `eslint`, `stylelint`, or both, with each listed at most once. The collector queries the hosts in the request's `types` order for the same representative `targetFile`. It returns sorted copies of `types` and `paths` in the selection. ESLint uses `isPathIgnored`, and Stylelint uses the `ignored` flag of its `lint` result. A normal Stylelint lint result without that flag counts as checked. The collector sets `nativeIgnored` only when all queried hosts agree.

- A missing host yields a `host` error with `The selected native host is required.`
- An unavailable or non-boolean ignore decision yields an `input` error with `Native ignore result is unavailable.`
- Disagreement between hosts yields an `input` error with `Native hosts disagree about the selected path.`

## Project values

The consumer chooses the target files, settings, path classes, and independent expected values. Express a project exception through the expected rule value or ignore state in the enforcement test.

## Prerequisites

Run the CLI inside a Git work tree. It resolves the repository root before calling the check. The function APIs can run outside a Git work tree: `checkLintEffectiveConfig` takes selections directly, and `collectLintEffectiveConfig` takes requests and lint hosts.

Provide the relevant lint hosts and an absolute `targetFile` per collection request.

## Known limitations

Unknown rule effects and duplicate selections are input errors. Duplicate selections are judged per `targetFile` for both selection kinds.

ESLint fills in default rule options. An expected value with no options, such as `'error'`, `2`, `['error']` or `[2]`, compares severity only. To compare options, supply them as ESLint resolves them, including defaults. If those options differ from the resolved options, only a side that is `off` can be ranked. Any other pair is an input error because a higher severity with different options can still report less.

Stylelint values compare as `[primary, ...options]`, so `true` and `[true]` are equal. `null` or `[null, ...]` is off, and `false` is a primary option, not off. When the options differ, only an off side can be ranked. Any other pair is an input error. In `pathClass` selections passed to the check, `types` and `paths` must be sorted and unique.

## When not to use

Other analyzers and settings outside `/rules/<id>` are input errors. Use [text requirements](text-requirements.md) to check script options and values declared in configuration files.
