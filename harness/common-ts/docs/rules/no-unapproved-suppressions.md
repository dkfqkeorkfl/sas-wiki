# no-unapproved-suppressions

📝 Require a reviewed grant for each supported inline suppression.

<!-- end auto-generated rule header -->

The ESLint rule reads parser supplied JS and TS comments. The Stylelint rule reads tokenizer supplied comments from raw standard CSS, including selectors and declaration values. Each rule reports a forbidden or unapproved occurrence at its source span. Ordinary prose, strings, URLs, and Prettier ignore comments do not enter the grant census. The prefixes `oxlint-disable` and `biome-ignore` produce an unsupported-analyzer diagnostic. Other words that merely end in `-disable` or `-ignore`, such as a plain note naming a plugin, are ordinary comments. JS and TS directives do not become CSS exemptions, and Stylelint directives do not become JS or TS exemptions.

## Approval syntax and matching

A current inline comment places `[approval:<id>]` before its nonblank single-line human reason. The parser keeps the ID separate from the reason. The ID must match a grant with the same analyzer `type`, relative `file`, sorted `targets[]`, exact human `reason`, and physical `lines`. The number of current matching occurrences must stay within that grant's `count`; another ID cannot lend capacity. Reason text may be shared by different IDs. The comment `form` records native syntax but is not compared with the approval. Missing, malformed, or ambiguous ID metadata is rejected. A JSDoc with several Knip tags has one independently checked occurrence per supported tag. A matching reason is a string check, not a judgment that the explanation fits the code.

The shared parser recognizes rule-scoped ESLint and Stylelint next-line, same-line, and paired range forms. Native host policy decides which forms a project permits. It also recognizes Stryker next-line mutators, coverage next/if/else hints with `@preserve`, TypeScript `@ts-expect-error`, Knip tags, and paired jscpd ranges. Stryker all/ranges, coverage file/start/stop, Knip ignore, Secretlint disable comments, TypeScript `@ts-ignore` and `@ts-nocheck`, and app `@public`/`@beta` are forbidden.

Diagnostics distinguish a multiline reason, a missing matching `enable` for a lint range, malformed approval ID metadata, and a missing human reason. An otherwise valid marker without an approval ID gets a separate message with the approval procedure.

Knip can omit unused exports tagged `@public` or `@beta` from its report. The app policy forbids these tags so unused exports stay visible. Keep ordinary JSDoc descriptions, remove the `export` if the declaration is only used within its own module, and delete declarations that have no callers. [Knip tag behavior](https://knip.dev/reference/jsdoc-tsdoc-tags)

## Options

`createSuppressionConfig` for ESLint and `createSuppressionStylelintConfig` for Stylelint accept an absolute `basePath`, caller-selected `files`, validated `grants`, and `coreRules`. ESLint also accepts `testFiles`, `projectKind`, `customTags`, and a supplied `eslintCommentsPlugin`. Its `projectKind` defaults to `app`. Test files permit reason-only `@ts-expect-error`; product files require an ID and matching grant. Both factories reject unknown options and return no active suppression rules for an empty file scope.

## Project values

Set `eslintCommentsNamespace` to register the supplied plugin under a different name. It defaults to `eslint-comments`. The factory uses the chosen namespace for its comment rules and their protected rule IDs. When composing with the official preset, set it to `@eslint-community/eslint-comments` and pass the preset's plugin object. See the [composition example](../composition.md).

The ESLint factory keeps native unused directive reports at error severity and registers the supplied comments plugin for its remaining core protections, including restricted or unlimited disables, duplicate directives, and description checks. It does not choose native form policy or install `@typescript-eslint/ban-ts-comment`. On selected files, configure the TypeScript rule and the `no-use` rule under the chosen namespace. Use `@eslint-community/eslint-comments/no-use` with the official preset. Product TypeScript can use the native `descriptionFormat` option to require an ID and a minimum human explanation while test TypeScript retains reason-only syntax. Keep the native `minimumDescriptionLength` option as well. The native rule uses `Intl.Segmenter` to count graphemes in the entire description, including the ID. A `descriptionFormat` regular expression can separately require a human reason of at least 10 UTF-16 code units. These length checks are independent and can differ for non-ASCII text; consumers choose and document their policy.

The Stylelint factory applies its four native disable reporters and sets `reportDisables: true` on protected rules. Pass each protected native setting in `coreRuleSettings`. The consumer can forbid same-line syntax with native `comment-pattern`, for example `/^(?!\s*stylelint-disable-line\b)/`, and include that rule in `coreRules` and `coreRuleSettings` so it cannot be disabled. The scoped override uses absolute patterns rooted at `basePath`; files outside the selected scope do not receive it.

The rule options contain grant values directly so a changed grant changes the lint cache key. Rules never load a grant path. File linting checks only its own comments and cannot report unused grants across the repository. Use the independent Git check for the complete census and introduction history.

## Prerequisites

Install the selected lint host and its peer dependencies. Supply the ESLint comments plugin when constructing the ESLint factory. The ESLint host parser must expose comment ranges; Stylelint needs a complete raw `.css` Root. Validate and merge approval tables before passing their values to either factory.

## Known limitations

SCSS, Less, embedded CSS, and remapped sources are outside the Stylelint profile. Coverage hints need parser-confirmed `affectedStart` and `affectedEnd` offsets. `next` covers the next node; `if` and `else` cover the corresponding branch of the next `IfStatement`. A hint with no unambiguous attached node is rejected. Native lint diagnostics can themselves be suppressed, so a consumer runs an independent source probe with inline configuration and bulk suppressions disabled.

## When not to use

Use [text requirements](../checks/text-requirements.md) for script options and configuration keys, and [lint effective configuration](../checks/lint-effective-config.md) for applied rule values and ignore decisions. Use the [Git grant check](../checks/suppression-grants-cli.md) for the complete census, baseline evidence, and introduction-time checks. The consuming project protects its approval files.
