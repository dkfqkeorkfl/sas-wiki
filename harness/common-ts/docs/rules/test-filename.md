# test-filename

📝 Require the configured test filename grammar.

<!-- end auto-generated rule header -->

Require test candidates to follow
`target(.role)(.topic)*(.kind)*(.self)?(.source-scan)?.test.ts(x)`.
Once a kind appears, a later topic is invalid. The two markers are optional,
unique, and ordered. The rule reports names and placement; it does not rename files.

With `contract` as a kind and `helpers` as a role, examples are:

```text
Valid: probe.helpers.subject.contract.self.test.ts
Invalid: probe.self.contract.test.ts, probe.source-scan.self.test.ts
```

## Options

<!-- begin auto-generated rule options list -->

| Name                | Description                                                    | Type     | Choices                            | Default    | Required |
| :------------------ | :------------------------------------------------------------- | :------- | :--------------------------------- | :--------- | :------- |
| `basePath`          | The absolute configuration directory used as the path origin.  | String   |                                    | ``         | Yes      |
| `extensions`        | Supported test source extensions for this root.                | Array    |                                    |            | Yes      |
| `forbiddenPatterns` | An explicit list of policy values.                             | String[] |                                    | `[]`       |          |
| `kinds`             | An explicit list of policy values.                             | String[] |                                    | `[]`       | Yes      |
| `pattern`           |                                                                | String   |                                    |            | Yes      |
| `placement`         | Whether tests live in **tests** or beside their target source. |          | `testsDir`, `mirror`               | `testsDir` | Yes      |
| `roleSuffixes`      | An explicit list of policy values.                             | String[] |                                    | `[]`       | Yes      |
| `roots`             | Directory patterns and their test filename grammar.            | Object[] |                                    | `[]`       | Yes      |
| `selfTail`          |                                                                | Boolean  |                                    |            | Yes      |
| `sourceScanTail`    |                                                                | Boolean  |                                    |            | Yes      |
| `targetCase`        |                                                                |          | `identifier`, `kebabCase`, `mixed` |            | Yes      |

<!-- end auto-generated rule options list -->

Pass one object with `basePath`, `roots`, `placement`, `kinds`, `roleSuffixes`,
and `forbiddenPatterns`. `basePath` is the absolute configuration directory.
Each root declares `pattern`, `extensions`, `targetCase`, `selfTail`, and
`sourceScanTail`. `placement` is `testsDir` or `mirror`.
Patterns in `forbiddenPatterns` match whole dot-separated target, role, topic,
or kind tokens. Regex whitespace is meaningful.

## Project values

Supply root paths, allowed ts/tsx extensions, target spelling, kinds, roles,
and forbidden vocabulary. No application-specific vocabulary is built in.
Empty kinds or roles allow none; they do not disable validation.

## Prerequisites

ESLint 10 and real filenames. Supply normalized values directly or use
`createNamingConfig`. Avoid also enabling `vitest/consistent-test-filename`
with an incompatible grammar on the same scope.

## Known limitations

An unknown kind-shaped token can also be a valid free topic; the name alone
cannot reveal the author's intent. Add retired words to forbiddenPatterns.
The rule does not check target existence, actual source-reading behavior,
or the consumer's test and measurement globs. Virtual processor files are skipped.

## When not to use

Exclude test frameworks or generated filenames whose grammar is defined elsewhere.
Use explicit scopes rather than disabling unrelated rules.
