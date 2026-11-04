# common-ts

Private shared checks for TypeScript and Node projects. The package provides pure
checks, ESLint rules, configuration helpers, and a CLI. Projects supply their own
paths, naming vocabulary, ledgers, and enforcement tests.

Pass feature options in existing tool configurations, CLI arguments or function
calls. No shared project configuration file or standard project layout is required.

Development uses TypeScript. Consumers use the built JavaScript and declarations;
they do not build the package during installation. See [getting started](docs/getting-started.md)
and [configuration](docs/configuration.md). The [composition guide](docs/composition.md)
maps features to consumer values, installation and update steps, and script,
frontend and server examples. [Package quality](docs/quality.md) records measured
evidence and its limits.

## Rules

<!-- begin auto-generated rules list -->

🔧 Automatically fixable by the [`--fix` CLI option](https://eslint.org/docs/user-guide/command-line-interface#--fix).

| Name                                                                   | Description                                                                                  | 🔧  |
| :--------------------------------------------------------------------- | :------------------------------------------------------------------------------------------- | :-- |
| [directory-name-case](docs/rules/directory-name-case.md)               | Require directory names and test-support placement.                                          |     |
| [filename-export-match](docs/rules/filename-export-match.md)           | Match filename identity to TypeScript value exports.                                         |     |
| [filename-role-suffix](docs/rules/filename-role-suffix.md)             | Require explicit filename role suffixes.                                                     |     |
| [no-far-relative-import](docs/rules/no-far-relative-import.md)         | Use aliases for distant relative imports and imports across zones.                           |     |
| [no-reference-patterns](docs/rules/no-reference-patterns.md)           | Reject injected reference patterns in actual source comments.                                |     |
| [no-repository-enumeration](docs/rules/no-repository-enumeration.md)   | Use tracked repository paths instead of filesystem or glob enumeration in repository checks. |     |
| [no-test-utilities-import](docs/rules/no-test-utilities-import.md)     | Prevent product imports of test-utils module segments.                                       |     |
| [no-unapproved-suppressions](docs/rules/no-unapproved-suppressions.md) | Require a reviewed grant for each supported inline suppression.                              |     |
| [relative-near-import](docs/rules/relative-near-import.md)             | Use nearby relative imports when type and runtime resolution preserve the target.            | 🔧  |
| [test-filename](docs/rules/test-filename.md)                           | Require the configured test filename grammar.                                                |     |
| [vitest-fake-lifecycle](docs/rules/vitest-fake-lifecycle.md)           | Install spies and environment or global stubs only within their restored test lifetime.      |     |
| [vitest-no-hoisted-imports](docs/rules/vitest-no-hoisted-imports.md)   | Keep imports and async factories outside vi.hoisted callbacks.                               |     |

<!-- end auto-generated rules list -->

## Configurations

<!-- begin auto-generated configs list -->

|     | Name          |
| :-- | :------------ |
| ✅  | `recommended` |
| 🔒  | `strict`      |

<!-- end auto-generated configs list -->

`recommended` and `strict` contain only rules that can run without project values
or additional parser prerequisites. Use the `eslint/config` export to assemble
project-specific naming and path rules. The optional [filename case fragment](docs/configs/filename-case.md)
uses the consumer's Unicorn plugin.

Synthetic `.self` tests verify check behavior. A consumer's enforcement tests
invoke these APIs, ESLint, or the CLI against that consumer's actual repository.
Repository enforcement and hooks are not installed by this package.

The consuming workspace owns the Vitest configuration and selects self tests
in a Node project. When testing source files, enable the `sas-harness-source`
SSR resolution condition. The tests do not import the workspace's configuration
or source files. The TypeScript build configuration remains local to this package.

The [restriction-message check](docs/checks/restricted-messages.md) validates each
selected active ESLint restriction item's nonblank `message` using effective
per-file configurations. Consumers supply an independent JSON policy and ESLint
host through `restricted-messages check` or `runRestrictedMessageCheck`; the pure
and collector APIs are also public. It does not lint source or enforce activation.

Path policies use explicit project zones and an alias owner. Nearby-import fixes
require the consumer's existing typed analysis and proof that execution targets
remain the same. The [alias check](docs/checks/aliases.md) verifies ownership
through the CLI or the same function API without executing tool configurations.

The optional [comment policy](docs/rules/no-reference-patterns.md) shares one
pattern table across source comments, Vitest titles and raw standard CSS comments.
The `/core/pure` entry exposes matching, comment checks and safe title projection;
`/core` additionally exposes CSS comment collection. None of these requires a
TypeScript Program. Host factories validate feature options and normalize values
passed to rules.

The [declaration check](docs/checks/declarations.md) applies that pattern table
to tracked declaration files through `declarations check` or
`runDeclarationCheck`. `/core` also exposes source and declaration comment
collectors. These collectors load the optional TypeScript peer only when called
and use syntax analysis without reading a client project or dependency graph.

The [documentation citation check](docs/checks/citations.md) preserves custom
local path, direct lexical symbol and section references in selected Markdown
and JS/TS comments. `citations check` and `runCitationCheck` share one result
protocol. `/core` collects the facts and `/core/pure` checks them; Markdown-only
use does not require the optional TypeScript or lint hosts.

The [Stryker checks](docs/stryker-checks.md) provide file-level mutation floors,
source-reading test classification, configuration agreement and exact mutation
target extraction. Consumers retain their native configurations and connect
report checks after successful mutation execution. Source classification loads
the optional TypeScript peer; report checks do not require it.

The [suppression grant checks](docs/checks/suppression-grants.md) validate ID-linked
inline approvals and fixed baseline evidence without reading a clock in the pure
core. The [Git check](docs/checks/suppression-grants-cli.md) verifies introductions
against actual repository history. Consumers compose the
[ESLint and Stylelint rules](docs/rules/no-unapproved-suppressions.md) with their
own native form policies and choose the files, grants, and test scopes.
The [tool observation checks](docs/checks/suppression-tools.md) compare native
settings, invocation arguments and explicit reports with consumer-supplied policy.
They provide separate API and CLI functions without managing project configurations.

The `/vitest` entry provides `createHarnessTestPatterns` for explicit harness
roots. It derives self, enforcement and source-scan patterns without loading
Vitest or lint hosts. See [test selection](docs/configuration.md) for project
composition, supported formats and module-loader limits.

The optional Vitest profile combines hoisted-setup and fake-lifecycle rules with
the supplied official plugin's restoration restrictions. Configure the runner's
automatic cleanup from the same policy and compose title patterns through
`createCommentConfig`; see [configuration](docs/configuration.md).

The optional repository-scan profile limits directory/glob enumeration in
explicitly selected tests. Consumers reuse public `listTrackedFiles` for fresh
Git-index membership and keep temporary filesystem fixtures outside that scope.
See [the enumeration rule](docs/rules/no-repository-enumeration.md).
