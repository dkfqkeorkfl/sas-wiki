# no-repository-enumeration

📝 Use tracked repository paths instead of filesystem or glob enumeration in repository checks.

<!-- end auto-generated rule header -->

Use the Git index to obtain repository paths in selected repository-scanning
tests. The rule recognizes enumeration API origins and calls; importing an API,
reading a known file or matching an existing path is allowed.

## Options

This rule takes no options. Select its files with
`createRepositoryScanConfig` and the optional `repositoryScan` policy group.
The scope is explicit; other test fixtures retain their normal filesystem APIs.

```js
{
  files: ['checks/repository/**/*.test.ts'],
  rules: { 'common-ts/no-repository-enumeration': 'error' },
}
```

## Project values

`repositoryScan.include` is a nonempty glob list selecting code subject to this
policy. Its optional `exclude` defaults to an empty list. The factory also
respects `files.exclude` and the absolute configuration `basePath`. It does not
require a Vitest plugin or replace generic import/syntax restrictions.

These selectors identify the scanning tests; the repository files those tests
inspect are separate consumer values. Use public `listTrackedFiles` and
`selectPaths` for those target paths. The Git helper uses fresh index membership,
projects regular files only, and rejects conflicts rather than silently ignoring
them. It does not add untracked files or a process-wide cache.

## Prerequisites

Use ESLint 10 with a compatible syntax parser. A TypeScript Program is not
required. Executing the public Git helper requires Node and Git; this rule does
not execute a module or enumerate directories during analysis.

Recognized Node modules are fs and fs/promises with or without the node prefix.
The fs family includes readdir/readdirSync, opendir/opendirSync and glob/globSync;
the promises module has only readdir, opendir and glob. Default/namespace/named
imports, immutable aliases, supported destructuring, actual require/createRequire
bindings and literal dynamic imports with await are supported.

Package API knowledge is checked against glob 14.0.3, fast-glob 3.3.3 and
tinyglobby 0.2.17. Documented function aliases normalize to canonical enumeration
methods. Pure helpers such as hasMagic, path escaping and minimatch remain allowed.

## Known limitations

A proven glob Glob instance is reported at its six traversal methods, direct
well-known iterator calls, for-of or for-await-of consumption. Constructor
preparation alone is allowed. An unrelated class, local function, shadowed
Symbol or ordinary same-named property is not inferred to be that API.

The adapter reports the original call or iterable expression once. It follows
the documented static alias/loader forms, rather than executing arbitrary
loaders, resolving computed module names or proving escaped runtime graphs.
Spread/destructuring/Array.from consumption of an escaped Glob iterable is
outside this closed iterator analysis. No automatic fix or guarantee about all
past/future package versions is provided.

## When not to use

Select repository-scanning checks deliberately. Temporary pack outputs and
process-fixture directories may need filesystem enumeration and belong outside
that scope. This policy does not prohibit file reads or all filesystem test setup.
