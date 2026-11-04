# directory-name-case

📝 Require directory names and test-support placement.

<!-- end auto-generated rule header -->

Require kebab-case parent directories, with the reserved `__tests__` exception.
Disallow `helpers` and `__mocks__`, restrict `test-utils` locations, and keep
non-test files and nested directories out of `__tests__`.

Example paths:

```text
Valid: src/feature/__tests__/probe.test.ts
Invalid: src/badFolder/probe.ts, src/__mocks__/probe.ts
```

## Options

<!-- begin auto-generated rule options list -->

| Name             | Description                                                   | Type     | Default | Required |
| :--------------- | :------------------------------------------------------------ | :------- | :------ | :------- |
| `allowTestUtils` | An explicit list of policy values.                            | String[] | `[]`    |          |
| `basePath`       | The absolute configuration directory used as the path origin. | String   | ``      | Yes      |
| `forbiddenNames` | An explicit list of policy values.                            | String[] | `[]`    |          |
| `roots`          | Directory patterns below which names are checked.             | String[] | `[]`    | Yes      |

<!-- end auto-generated rule options list -->

Pass `basePath`, `roots`, `allowTestUtils`, and `forbiddenNames` in one object.
`basePath` is the absolute configuration directory. `roots` select directory
scopes. `allowTestUtils` matches the test-utils directory itself, not its files.
`forbiddenNames` adds forbidden names; it does not replace mandatory restrictions.

## Project values

Declare the directory roots and exact or globbed test-utils locations.
An empty allowTestUtils list permits no such location.

## Prerequisites

ESLint 10 and explicit path options or the naming configuration helper.
Only directories inside a matched root are checked.

## Known limitations

Only parents of linted files are observed. Empty directories and directories
containing only ignored files are not scanned. Only the first offending parent
is reported. Synthetic fixture strings are not filesystem entries.

## When not to use

Limit the scope when a framework or external generator owns directory names.
Do not use this rule as a full repository directory crawler.
