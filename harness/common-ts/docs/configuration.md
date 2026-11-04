# Configuration

Projects select checks and pass options through their existing ESLint, Stylelint
and Vitest configurations, CLI arguments, or function calls. No shared project
configuration file, loader, folder layout, or framework is required. Each
project's LLM or maintainer owns installation, enforcement tests and gates.
See the [composition guide](composition.md) for the complete feature map,
installation updates and examples with different consumer layouts.

## ESLint

Native rules accept their documented options in normal ESLint rule entries.
Optional factories from the `eslint/config` export return a `ValidationResult`
containing flat config fragments. Each receives an absolute `basePath`, explicit
`files`, optional `ignores`, and options for that feature. Patterns are relative
to that base. Empty file selections do not create a global rule block.

```js
import { createNamingConfig } from '@sas/eslint-plugin-common-ts/eslint/config';
import unicorn from 'eslint-plugin-unicorn';

const naming = createNamingConfig({
  basePath: import.meta.dirname,
  files: ['src/**/*.ts'],
  naming: { filenameCase: { cases: ['camelCase', 'pascalCase'] } },
  unicornPlugin: unicorn,
});
if (!naming.ok) throw new Error(JSON.stringify(naming.diagnostics));
export default naming.value;
```

This is an example scope, not a package default. Consumers choose their own
folders, supported formats and rule options. Factories never discover a project's
source layout or enable unrelated policies.

| Factory                      | Feature options                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------- |
| `createNamingConfig`         | `tests`, `naming`, optional `productFiles` and supplied `unicornPlugin`               |
| `createPathConfig`           | `imports`, role-specific file lists, `repoRoot` and collected `aliasSource`           |
| `createCommentConfig`        | `patterns`, optional `code`, `testFiles`, `titlePatterns` and supplied `vitestPlugin` |
| `createVitestConfig`         | optional `globals`, `restrictedMethods` and supplied `vitestPlugin`                   |
| `createRepositoryScanConfig` | explicit files whose repository enumeration must use tracked paths                    |

The consumer installs and configures its parser. Filename/export matching and
nearby-import analysis require its existing TypeScript Program; other rules do
not create a project. Nearby-import fixes also require proof that type and runtime
targets agree. See individual rule guides for prerequisites and supported syntax.

Filename casing uses the consumer's Unicorn plugin. Title projection and Vitest
method restrictions use its official Vitest ESLint plugin. General `recommended`
and `strict` presets contain only policies that require no project-specific
values or additional parser prerequisites.

## Comments and Stylelint

Pass patterns directly to the feature. Each has an `id`, regex `source`, and
`message`. Invalid or zero-width matching patterns are errors. Consumers decide
whether to reuse a value across tools; the package imposes no shared source.

`createCommentStylelintConfig({patterns})` supplies the standard raw CSS comment
rule fragment. Code comments, test titles, declaration checks and citation checks
receive explicit inputs of their own.

## Test selection

`createHarnessTestPatterns` from `/vitest` runs without Vitest or lint hosts.
Call it in the consumer's existing Vitest configuration with explicit literal
`roots` and `extensions`. Self tests carry `.self`; enforcement tests are the
remaining selected tests. `sourceScan` is an independent selection. Other tests
may use a separate project. The helper does not write tests or choose cleanup
settings. Enable the Vitest lint feature separately and configure runner cleanup
in Vitest itself (`restoreMocks`, `unstubEnvs`, `unstubGlobals`).

Supported extensions are js, mjs, cjs, jsx, ts, mts, cts and tsx. Roots must be
literal repository-relative POSIX directories. Absolute paths, traversal, NUL,
backslashes and empty roots are errors. Pattern characters in roots are escaped.
Vite 8 with Vitest 4 cannot load every module beneath a literal `#` path, even
when its selection pattern matches; consumers own runtime compatibility.

## CLI and function calls

Checks receive explicit feature inputs. Compose the CLI in an enforcement test,
script, hook or CI job using an argument array rather than shell interpolation.
No global configuration file or execution of a tool configuration is required.

See [alias ownership](checks/aliases.md), [declaration comments](checks/declarations.md)
and [documentation citations](checks/citations.md). Function and CLI forms share
the checker and result model: pass 0, violation 1, invalid or incomplete analysis 2. JSON mode prints one result followed by a newline.

The [Stryker checks](stryker-checks.md) use the same result model. Supply the
consumer's mutation report, expected mutation patterns and explicit score
thresholds for the floor check. Source classification receives test/helper
selections, filename options, reader contracts and an explicit TypeScript
configuration. Configuration agreement receives raw Stryker values and coverage
patterns. Consumers obtain these values through their existing configuration
mechanisms; the shared CLI does not execute those configuration files.

Collectors select Git index members and read current working-tree content.
Lexical and physical repository boundaries are checked. Missing, untracked or
unsupported inputs produce errors instead of partial success. Feature validators
check their own inputs without a project-wide schema.

## Approval ledgers

The ledger schema defines approval records, independently of tool configuration.
The ledger API and public JSON Schema remain available. A ledger does not define
source roots, compiler settings or test runner options.

Mutation exceptions and source-scan pending migrations have independent public
schemas at `/schemas/mutation-exceptions.schema.json` and
`/schemas/source-scan-pending.schema.json`. Their check documents define identity,
recovery and stale-entry behavior. These ledgers do not replace tool settings.
