# no-test-utilities-import

📝 Prevent product imports of test-utils module segments.

<!-- end auto-generated rule header -->

Report module specifiers containing an exact `test-utils` path segment in product
code. Relative paths, package subpaths, and `#` imports use the same check.
Example module specifiers:

```text
Reported: ../test-utils/value.ts
Allowed: ../contest-utils/value.ts, ../test-utilsKit/value.ts, ../test-utils.ts
```

## Options

<!-- begin auto-generated rule options list -->

| Name       | Description                                                   | Type   | Default | Required |
| :--------- | :------------------------------------------------------------ | :----- | :------ | :------- |
| `basePath` | The absolute configuration directory used as the path origin. | String | ``      | Yes      |

<!-- end auto-generated rule options list -->

Pass one object with absolute `basePath`, the configuration directory.

## Project values

Select product files. `createPathConfig` uses `files.product` and removes declared
test, test-support, and excluded files. When configuring the native rule directly,
the caller owns this scope selection.

## Prerequisites

ESLint 10 and actual filenames. A compatible parser is needed for TypeScript
syntax; a TypeScript Program is not required. Test code may import test support.

## Known limitations

The check inspects the written module specifier, not its resolved filesystem
target. An alias that hides a test-support directory is outside this rule's
guarantee. Query and fragment text are not directory segments.

The rule shares the module-site collector with `docs/rules/no-far-relative-import.md`, including
official `createRequire` loaders and supported Vitest mock methods. It does not
evaluate dynamic expressions or infer arbitrary loader call graphs.

## When not to use

Keep tests and test-support files outside the product scope. Their legitimate
imports do not require disabling this rule for product code.
