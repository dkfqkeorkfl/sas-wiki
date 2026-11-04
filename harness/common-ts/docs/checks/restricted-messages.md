# Restriction messages

`checkRestrictedMessages` checks that each selected, active ESLint restriction item
has its own nonblank string `message`. It does not decide whether imports, globals,
properties, or selectors are forbidden: ESLint remains responsible for those checks.
People review whether each explanation and suggested alternative is appropriate.

Select rules in an independent JSON policy. Empty `rules` is valid. The consumer owns
the policy, ESLint configuration, and file selection; no shared approval table or
workspace layout is required.

```json
{
  "rules": [
    { "provider": "eslint", "rule": "no-restricted-imports" },
    {
      "provider": "eslint-plugin-import-x",
      "namespace": "boundaries",
      "rule": "no-restricted-paths"
    }
  ]
}
```

| Provider                 | Supported rule             | Items requiring a message                            |
| ------------------------ | -------------------------- | ---------------------------------------------------- |
| `eslint`                 | `no-restricted-imports`    | Direct module objects, `paths[*]`, and `patterns[*]` |
| `eslint`                 | `no-restricted-globals`    | Direct global objects or `globals[*]`                |
| `eslint`                 | `no-restricted-syntax`     | Selector objects                                     |
| `eslint`                 | `no-restricted-properties` | Property restriction objects                         |
| `eslint-plugin-import`   | `no-restricted-paths`      | `zones[*]`                                           |
| `eslint-plugin-import-x` | `no-restricted-paths`      | `zones[*]`                                           |

Replace string shortcuts with ESLint's message-bearing object forms, such as
`{name, message}`, `{selector, message}`, `{group: [...], message}`, or
`{regex, message}`. Strings inside a pattern group, import-name lists, property
allow lists, or `globalObjects` are options of a restriction, not separate items.

Only selected warn/error rules are inspected. Off and absent rules do not require
installation of their providers. An active plugin rule requires its configured
namespace's `meta.name` to match the selected provider package. Aliases are allowed;
package identity is never inferred from the alias. Unsupported targets, malformed
policies, and duplicate effective rule IDs are input errors. Deprecated
`no-restricted-modules`, `no-restricted-exports`, and `no-internal-modules` are not adapters.

```sh
common-ts restricted-messages check --policy restriction-messages.json \
  --eslint-config eslint.config.mjs --include 'src/**/*.ts' --format json
```

`--include` and `--exclude` may repeat. Policy and ESLint configuration must be
regular relative files inside `--base-path` (default: current directory). File
selection includes tracked repository files and respects ESLint ignores. Selecting
no applicable files or failing to calculate a configuration is an error.

```js
import { ESLint } from 'eslint';
import { runRestrictedMessageCheck } from '@sas/eslint-plugin-common-ts/cli';

const root = process.cwd();
const result = await runRestrictedMessageCheck({
  repoRoot: root,
  basePath: root,
  include: ['src/**/*.ts'],
  exclude: ['**/generated/**'],
  policy: { rules: [{ provider: 'eslint', rule: 'no-restricted-imports' }] },
  eslint: new ESLint({ cwd: root, overrideConfigFile: 'eslint.config.mjs' }),
});
console.log(result);
```

The core entry exports `collectRestrictedMessageFacts`; the core/pure entry exports
`checkRestrictedMessages` and the fact, policy, target, and file types. The collector
calls only ESLint's ignore and effective-config APIs, without reading source text or
running lint rules. The pure checker accepts `{policy, files}`; each file contains
`file`, a selected `rules` map, and a namespace-to-package `providers` map. Diagnostic
paths identify the file, rule, and item; messages describe the object form or field
to fix. The JSON result uses check ID `common-ts/restricted-messages`, with exit codes
0 (pass), 1 (message violation), or 2 (input/host error).

The independent policy schema is exported as
`@sas/eslint-plugin-common-ts/schemas/restricted-messages.schema.json`.
