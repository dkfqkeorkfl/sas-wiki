# Explicit rule decisions

Register rules whose severity the project must decide directly. A preset containing the rule is insufficient. Explicit `off`, `warn`, `error`, or numeric equivalents pass; this check does not prescribe the chosen value, inspect preset contents, compare a decision journal, or read Git history.

Keep the list in a separate project JSON file:

```json
{
  "rules": [
    {
      "tool": "eslint",
      "plugin": "eslint",
      "rule": "no-invalid-regexp",
      "scope": "project/source",
      "reason": "Choose the owner of overlapping regular-expression diagnostics."
    }
  ]
}
```

`plugin: "eslint"` identifies core rules. For plugin rules, use the provider package, such as `eslint-plugin-example`, and the unqualified rule name. `scope` identifies one exported configuration block by its `name`; `reason` explains why the project must decide. Duplicate scope/provider/rule entries and blank values are errors.

```js
import { defineConfig } from 'eslint/config';

export default defineConfig({
  name: 'project/source',
  files: ['src/**/*.ts'],
  rules: { 'no-invalid-regexp': 'off' },
});
```

Load the policy and pass the actual project configuration source. Targets are representative paths relative to the configuration directory; the named block must apply to at least one. The caller chooses these paths; they are not an exhaustive source scan.

```js
import { readFileSync } from 'node:fs';
import {
  loadExplicitRulePolicy,
  collectExplicitRules,
  checkExplicitRules,
} from '@sas/eslint-plugin-common-ts/core';

const policy = loadExplicitRulePolicy(new URL('./explicit-rules.json', import.meta.url));
if (!policy.ok) throw new Error(JSON.stringify(policy.diagnostics));
const facts = await collectExplicitRules({
  policy: policy.value,
  source: readFileSync(new URL('./eslint.config.mjs', import.meta.url), 'utf8'),
  fileName: 'eslint.config.mjs',
  targetFiles: ['src/app.ts'],
});
if (!facts.ok) throw new Error(JSON.stringify(facts.diagnostics));
const result = checkExplicitRules(facts.value);
if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
```

## Supported configuration forms

The collector performs static syntax analysis and requires the optional TypeScript peer. It accepts default-exported objects, arrays, and `defineConfig` imported from `eslint/config`, including an import alias. Same-file constants can contain exported blocks, arrays, rules objects, severities and file lists. Unexported objects, conditional exports, arbitrary function calls and declarations inside presets do not count.

Selected blocks and rules objects must have unambiguous direct properties, without spreads, computed keys or accessors. Selected values and their containing objects or arrays must remain in immutable `const` initializers, direct default exports or official `defineConfig` arguments. Property access aliases, destructuring aliases, mutations and calls that expose those values are unsupported; unrelated values and lexically shadowed bindings are outside this check. `files` and `ignores` support literal string arrays or same-file constants. Negated globs, nested file arrays, dynamic patterns and custom `basePath` are reported as unsupported. Omit `basePath` or use `import.meta.dirname`, directly or through a same-file constant. Targets are checked against the named block's local `files`/`ignores`; global ignores, other blocks and filesystem existence remain the native ESLint invocation's responsibility. A passing result does not assert exhaustive effective coverage.

For a plugin rule, register the provider directly in the selected block with an imported binding:

```js
import example from 'eslint-plugin-example';

export default [
  {
    name: 'project/source',
    plugins: { custom: example },
    rules: { 'custom/no-example': 'off' },
  },
];
```

The collector derives `custom` from this registration and verifies the import package. It does not guess namespaces or registrations inherited from presets. Unsupported selected settings produce actionable diagnostics instead of passing silently. The schema is exported as `@sas/eslint-plugin-common-ts/schemas/explicit-rules.schema.json`.
