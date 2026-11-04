# relative-near-import

📝 Use nearby relative imports when type and runtime resolution preserve the target.

🔧 This rule is automatically fixable by the [`--fix` CLI option](https://eslint.org/docs/latest/user-guide/command-line-interface#--fix).

<!-- end auto-generated rule header -->

Report declared aliases whose resolved target is in the same directory or one
parent directory within the same configured zone. Apply an automatic fix only
when both TypeScript resolution and the declared runtime select the same target
before and after the change.

Example adjacent target and executable spelling:

```text
Node package import: #local/value
Adjacent target: value.ts
Possible replacement: ./value.ts
```

The replacement requires proof under the selected runtime. TypeScript selecting
one source file does not by itself prove that an emitted `.js` path executes the
same code.

## Options

| Option                     | Type     | Required         | Meaning                                                             |
| -------------------------- | -------- | ---------------- | ------------------------------------------------------------------- |
| `basePath`                 | string   | Yes              | Absolute configuration directory used as the path origin.           |
| `repoRoot`                 | string   | Yes              | Absolute repository boundary.                                       |
| `zones`                    | string[] | Yes              | Relative policy zone roots.                                         |
| `exclude`                  | string[] | Yes              | Explicit exclusion patterns; use an empty array when none apply.    |
| `aliasKeys`                | string[] | Yes              | Nonempty declared alias keys projected from the selected owner.     |
| `runtime`                  | object   | Yes              | Runtime proof settings with the nested fields below.                |
| `runtime.kind`             | string   | Within `runtime` | `rawNodeTS`, `nodeEmitted`, `bundler`, or `unknown`.                |
| `runtime.conditions`       | string[] | Within `runtime` | Actual custom execution conditions.                                 |
| `runtime.preserveSymlinks` | boolean  | No               | Whether runtime resolution preserves symlinks; defaults to `false`. |

The runtime metadata default is the object
`{ "kind": "unknown", "conditions": [], "preserveSymlinks": false }`.
`conditions`, `kind` and `preserveSymlinks` are nested inside `runtime`, not
top-level rule options. Required project paths and alias values must still be
supplied; empty metadata placeholders are not a project policy.

Supply absolute `basePath` and `repoRoot`, relative `zones`, exclusion patterns,
owner-projected `aliasKeys`, and `runtime`. `createPathConfig` accepts collected
`aliasSource` facts and projects the keys; keep alias values in the owner file.

`runtime.kind` is `rawNodeTS`, `nodeEmitted`, `bundler`, or `unknown`.
`runtime.conditions` declares the actual custom execution conditions;
TypeScript's custom conditions do not automatically describe Node execution.
`runtime.preserveSymlinks` defaults to false.

## Project values

Supply repository boundaries, zone roots, exclusions, an explicit alias owner,
and the runtime used by the project. The rule does not invent a source layout,
alias map, build step, or loader requirement.

## Prerequisites

ESLint 10, the optional supported TypeScript peer, and a compatible typed parser.
The rule requires the parser's current Program and ESTree-to-TypeScript node map.
Configure typed linting through the consumer's parser, for example with
typescript-eslint's project service. Missing or stale analysis is a configuration
error; manually adding type annotations is not a substitute.

The rule reuses the supplied analysis. It does not create another Program, parse
the source again, or reload tsconfig for each module site. Other path rules can
run without typed analysis.

## Known limitations

Unknown runtimes and unverified bundler behavior can produce a diagnostic without
a fix. Node output must actually exist before an emitted-path fix is verified;
an output filename calculation alone is insufficient. The consumer is not asked
to build merely to make this rule run.

External targets, nested package boundaries, unsupported assets or virtual
modules, and unverified resolution conditions are not rewritten. Custom loaders
and arbitrary bundler plugins are outside the default runtime proof.

## When not to use

Enable this rule only in scopes with typed parser analysis. Keep a separate
runtime configuration for code that uses different execution conditions or
output layouts.
