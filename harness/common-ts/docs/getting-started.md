# Getting started

Develop this package with Node `>=24.15.0 <25` and the repository's Corepack-managed pnpm.

```sh
pnpm install
pnpm run build:harness
pnpm run test:harness:self
pnpm run test:harness:strict
pnpm run test:harness:mutation
```

In this repository the batch test and mutation scripts (every `test*` script except
`test:watch`, which keeps running in the source) go through
[`common-ts copy run`](checks/copy.md). When the checkout is on a slow `v9fs` bind
mount, the tool runs in a copy of the current working tree (not a commit) under
`/tmp/sas-devc/<name>`; otherwise it runs in place. Coverage and mutation reports
return to `logs/`. The copy is never removed automatically; delete it with
`rm -rf /tmp/sas-devc/<name>`. See [package quality](quality.md#run-location) for
the script table.

The developer build regenerates schema-derived TS types, formats them, and emits
ESM JS, declarations, and JSON into `dist/`. Generated types are tracked for review;
`dist/` is untracked. No consumer TS loader or install-time compiler is required.

For a local delivery test, build first and run `pnpm --dir harness/common-ts pack`
with a scratch pack destination. Install the resulting tarball into a separate
temporary project with scripts disabled, then execute Node against its exports
and `common-ts` binary. Keep tarballs outside the repository. A source `file:` link
without a fresh build is not an installation workflow. A consumer either runs
`install.sh typescript`, which builds and places the package directory, or installs a
revision-specific artifact from a pinned sas-devc commit; see
[installation and updates](composition.md#install-and-update).
Nothing is published to a registry. Quality measurement is separate from ordinary
regression; see [package quality](quality.md).

```js
import commonTs from '@sas/eslint-plugin-common-ts';

export default [...commonTs.configs.recommended];
```

The ESLint entry supports ESLint 10; the stylelint entry supports stylelint 17.
Install the relevant host only when using that entry. Core and CLI usage require
neither host. The general presets register the plugin without assuming project
values. Compose naming rules with the configuration helper:

```js
import { createNamingConfig } from '@sas/eslint-plugin-common-ts/eslint/config';
import { loadFolderFilenameCase } from '@sas/eslint-plugin-common-ts/core';
import unicorn from 'eslint-plugin-unicorn';

const folderFilenameCase = loadFolderFilenameCase();
if (!folderFilenameCase.ok) throw new Error(JSON.stringify(folderFilenameCase.diagnostics));
const naming = createNamingConfig({
  basePath: import.meta.dirname,
  files: ['src/**/*.ts'],
  folderFilenameCase: folderFilenameCase.value,
  naming: { filenameCase: { cases: ['camelCase', 'pascalCase'] } },
  unicornPlugin: unicorn,
});
if (!naming.ok) throw new Error(JSON.stringify(naming.diagnostics));
export default naming.value;
```

This example assumes the configuration directory is the current directory.
Supply its absolute path as `basePath` when that differs. Add the consumer's
TypeScript parser and program configuration before enabling `checkExportMatch`;
see [filename-export-match](rules/filename-export-match.md). Filename casing uses
Unicorn 79 with ESLint >=10.4. The remaining rules support ESLint >=10.0.

folderFilenameCase is required even when no naming feature is enabled.
The loader supplies the shared declarations (the e2e region and the package's rule
folders as kebabCase); pass `additionalFile` to merge a required project table. Enable test and spec filename checks with
`tests: { extensions: ['ts'] }` and loaded filenameTokens. See the
[filename policy](configuration.md#filename-policy) for folder globs and precedence.

Projects compose their own enforcement tests, scripts, hooks, and CI checks.
The shared package ships checkers and synthetic self tests. In this repository,
[`src/harness`](../../../src/harness) holds separate consumer tests for native configuration wiring and
multi-file public checks. Native lint and project-owned static checks enforce
the repository's source policies.

See [configuration](configuration.md) and [architecture](architecture.md) for
contracts and limitations. No shared project JSON is required. Path policies use
`createPathConfig` from the same configuration entry; nearby-import fixes require
the current typed parser Program, while boundary and test-utilities rules do not.
Use [aliases check](checks/aliases.md) to verify one alias owner and its consumers.
