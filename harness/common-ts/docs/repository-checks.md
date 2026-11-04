# Repository checks

Repository checks compare facts across tracked files. Consumers own their paths, policy options,
ESLint configuration and independent ledgers. No shared project configuration file is required.
Existing aliases, declarations and citations commands continue to use their existing arguments.

## Public entries

| Check          | Pure function in `/core/pure` | Collector in `/core`   | Runner in `/cli`       |
| -------------- | ----------------------------- | ---------------------- | ---------------------- |
| Test targets   | `checkTestTargets`            | `collectTestTargets`   | `runTestTargetCheck`   |
| Case IDs       | `checkCaseIds`                | `collectCaseIds`       | `runCaseIdCheck`       |
| Lint bypass    | `checkLintBypass`             | `collectLintBypass`    | `runLintBypassCheck`   |
| Rule decisions | `checkRuleDecisions`          | `collectRuleDecisions` | `runRuleDecisionCheck` |

Pure functions accept facts without filesystem access. File collectors accept an absolute `repoRoot`
and an absolute `basePath` inside that repository. Selected paths and ledger owner paths are
case-sensitive, canonical POSIX paths relative to `basePath`. Git routing variables inherited
from a caller do not replace the explicit repository root. Symlinks, unresolved index stages,
deleted selected files and empty selections produce errors. Collectors never execute tests.
Rule decisions instead accept ESLint source text and a selective journal. They do not execute
the configuration or require a Git repository through the API.

Runners are silent and return `{ checkId, status, diagnostics }`. CLI exit codes are `0` for
`pass`, `1` for a policy `violation`, and `2` for invalid input or collection `error`. JSON output
is exactly one result followed by a newline; text output starts with the check ID and status.

## Command arguments

Each command uses `check`, optional `--base-path <directory>`, and `--format json|text`.
Commands other than rule decisions also use `--options '<JSON>'` as an inline feature object,
not a filename or a project-config
loader. It cannot replace repository paths, selection arguments, ledgers or the ESLint host.
`--base-path` resolves from the invocation's current working directory; the CLI discovers the
containing Git root independently.

| Command                | Required separate arguments     | Repeatable optional arguments                                    |
| ---------------------- | ------------------------------- | ---------------------------------------------------------------- |
| `test-targets check`   | `--include`, `--source-include` | `--include`, `--exclude`, `--source-include`, `--source-exclude` |
| `case-ids check`       | `--include`, `--ledger`         | `--include`, `--exclude`                                         |
| `lint-bypass check`    | `--include`, `--eslint-config`  | `--include`, `--exclude`                                         |
| `rule-decisions check` | `--ledger`, `--eslint-config`   | None                                                             |

Ledger and ESLint configuration paths are exact regular files inside `basePath`. Their physical
paths must remain inside that directory. Unused command arguments are errors. Loading an ESLint
configuration for lint bypass executes that explicitly selected module using the consumer's
installed ESLint peer. Rule decisions parse its source with the optional TypeScript peer.
The generic pure and collection entry imports do not load optional peers.
Source syntax collection loads the optional TypeScript peer only when needed.

## Test target ownership

`test-targets` options contain `tests` (the existing test filename options), `sourceExtensions`,
`exclude`, `excludeKinds`, `e2ePatterns`, and optional `mirrorRoots` and `targetOverrides`.
The filename parser supplies the target stem, including a role suffix. Ordinary `testsDir`
placement requires the source beside the parent of `__tests__`; topics do not change that stem.
Test files and declaration files are never sources. Self and source-scan markers do not exempt
tests from ownership judgment. Guard tests are checked unless the consumer explicitly lists
their kind in `excludeKinds`. Explicit path and E2E exclusions remain consumer policy.
The same-name source in the test's own parent directory determines ownership; same-name
sources elsewhere do not make that relationship ambiguous. No ancestor search or automatic
root-folder exception is provided.

For `mirror` placement, provide exact `{ testRoot, sourceRoot }` mappings. Duplicate or overlapping
roots are rejected. Individual external targets use
`{ test, targets: ["scripts/tool.mjs"], reason }`; both test and targets must be selected tracked
files with exact case. All targets must exist. Empty reasons, globs, repeated correspondence,
stale tests and unnecessary default correspondence fail. No camel-to-kebab conversion is inferred.

```ts
import { runTestTargetCheck } from '@sas/eslint-plugin-common-ts/cli';

const result = await runTestTargetCheck({
  repoRoot,
  basePath,
  include: ['source/**/__tests__/*.test.ts'],
  exclude: [],
  sourceInclude: ['source/**/*.ts'],
  sourceExclude: [],
  options: {
    tests: {
      roots: [
        {
          pattern: 'source',
          extensions: ['ts'],
          targetCase: 'mixed',
          selfTail: true,
          sourceScanTail: true,
        },
      ],
      placement: 'testsDir',
      kinds: ['guard'],
      roleSuffixes: ['helpers'],
      forbiddenPatterns: [],
    },
    sourceExtensions: ['ts'],
    exclude: [],
    excludeKinds: [],
    e2ePatterns: [],
  },
});
```

Pass the same options object as JSON to `common-ts test-targets check --options '<JSON>'
--include 'source/**/__tests__/*.test.ts' --source-include 'source/**/*.ts' --format json`.

## Static case ID ownership

Case options are `{ idPattern: "^REG-[0-9]+", callNames: ["describe", "it", "test", "suite"] }`.
The pattern must begin with `^`, remain anchored across alternatives and consume characters in
every actual match. Include an end boundary in the supplied expression when the ID format requires
one. The collector supports a closed table of bare call roots and their modifier chains, including
`.each`, tagged `.each`, `.skipIf` and `.runIf`. Imports are not resolved to discover aliases; add
the bare alias explicitly to `callNames`. Unrelated member roots, comments, ordinary strings and
non-head IDs do not count.

Literal titles and the static prefix of template titles are analyzed through TypeScript syntax.
Dynamic titles are not executed; interpolation values and each table's expanded row titles are
outside the guarantee. Unsupported syntax, read failures and syntax errors produce `error`.

The independent ledger is:

```json
{
  "$schema": "https://sas-devc.local/common-ts/case-ids.schema.json",
  "items": [
    {
      "id": "REG-13",
      "files": ["tests/one.test.ts", "tests/two.test.ts"],
      "reason": "The same contract is checked through two adapters."
    }
  ]
}
```

Repetition inside one file is allowed. Multiple owners require that exact distinct file set;
missing, additional and substituted owners fail. Unused approvals also fail. IDs are unique within
the ledger; owner paths are exact, and reasons and optional `rechallenge` values are nonblank
single-line text. The schema is exported at
`@sas/eslint-plugin-common-ts/schemas/case-ids.schema.json`.

## Lint bypass observations

Options contain `blockedRuleIds`, `blockedRulePrefixes` and explicit
`callers: [{ file, text, cwd }]`. API consumers additionally provide their ESLint instance as
`eslint`; CLI consumers use `--eslint-config`. Existing host ignore decisions and parser options
define the observed source set. An independent probe uses disabled inline configuration and does
not apply bulk suppressions or depend on the original host's lint rules, fixes or cache.

Include the installed enforcement rules themselves in the protected IDs or prefixes. For example,
a consumer using both this plugin and eslint-comments can protect `common-ts/` and
`@eslint-community/eslint-comments/`. Protecting only the rules being enforced leaves their
directive monitors outside this independent check.

When a Vitest consumer already imports its real configuration through the test runner's module
loader, pass that same configuration object to the host. This preserves the actual rules and
avoids loading a source-conditioned configuration again through Node's separate native loader:

```ts
import { ESLint } from 'eslint';
import config from './eslint.config.mjs';

const eslint = new ESLint({ cwd: basePath, overrideConfigFile: true, overrideConfig: config });
```

The CLI runs under native Node and loads the explicit `--eslint-config` file itself. Neither
approach changes the configured parser, rules or ignored paths.

Disable/enable directives affecting protected rules or all rules, and inline rule configuration,
are violations. Directives affecting only unrelated rules are allowed. Ordinary comments and
strings are distinct from directives. Missing source APIs, probe execution or parsed source is
an error. Tracked [eslint-suppressions.json](https://eslint.org/docs/latest/use/suppressions)
names anywhere in the repository are checked without
case sensitivity; untracked local defaults are checked only at the explicit caller directories.
Supplied caller text is checked for suppression flags. This does not interpret arbitrary shell
expansion, follow every program entry point, or search arbitrary untracked directories. Text-only
flag detection can also match explanatory text supplied as a caller; consumers own that boundary.

## Direct rule decisions

This is a selective explanation journal for reviewed choices such as overlapping rules,
conflicts and false positives. It does not duplicate every project rule or require an explanation
for ordinary defaults. The collection and runner API accept `{ ledger, source, fileName? }`.
`source` is the ESLint configuration's source text; `fileName` identifies its JavaScript or
TypeScript syntax and defaults to `eslint.config.mjs`. Recorded scopes refer to the actual `name`
of directly written configuration objects. No independent scope list or representative-file map
is needed.

The ledger contains `items`, with an optional `$schema` reference. Each item has four fields:

```json
{
  "scope": "app/renderer",
  "rule": "no-console",
  "setting": ["warn", { "allow": ["warn", "error"] }],
  "content": "불필요한 일반 로그는 경고하되 장애 진단용 warn과 error 출력은 허용한다."
}
```

The unique key is `scope` plus `rule`. Content must be nonblank and may span multiple lines;
reasons, references and reconsideration conditions belong in that one field. Its substantive
validity is a review responsibility. The ledger records current decisions; Git preserves earlier
versions. There are no separate decision IDs, numbering, status transitions or citation contracts.

Only recorded rules are compared. A missing recorded block or rule, ambiguous matching block,
duplicate record, or changed setting fails. **Unrecorded rules and scopes are allowed**, including
ordinary path guards. An empty ledger is valid. This checks that explanations still describe the
recorded declarations; it is not an approval lock or a census of all lint decisions.

Compare source expressions without importing or executing the config, following variables,
calculating paths, or resolving imported presets. Comments, whitespace and quote style do not
change the setting. Literal object key order is irrelevant; option array order remains significant.
Equivalent literal severities and scalar/one-element array forms are normalized. An explicit
`off` is distinct from an absent rule. Named blocks and recorded rules must be directly identifiable
in the supplied source. This check does not reconstruct arbitrary dynamic configurations or the
merged runtime configuration for individual files.
It reads object literals in the default export's array or call arguments, such as
`export default defineConfig({ name: "app/main", rules: { /* reviewed choices */ } })`.
It does not follow an exported variable to its definition or load another configuration module.

For literal settings, use the usual JSON rule value shown above. For a variable-containing
expression, the same `setting` field can hold the full JavaScript expression as text:

```json
{
  "scope": "app/main",
  "rule": "example/reviewed-rule",
  "setting": "['error', { basePath }]",
  "content": "검토한 이 옵션은 선언된 프로젝트 기준 경로 변수를 사용하도록 유지한다."
}
```

Here `basePath` is compared as an identifier, not as its calculated path. Changing that identifier
changes the setting; changing the variable's definition is a review responsibility. A literal
string `'basePath'` stays distinct from the variable. Ordinary records need no expression notation.

For a project keeping reviewed decisions alongside its enforcement tests:

```sh
pnpm exec common-ts rule-decisions check \
  --ledger src/harness/rule-decisions.json \
  --eslint-config eslint.config.mjs
```

The configuration module remains the source used to run ESLint. When a recorded rule changes,
review and update its ledger setting and explanation together. The check detects disagreement; review
assesses changes made to both files. The structural schema is exported at
`@sas/eslint-plugin-common-ts/schemas/rule-decisions.schema.json`.
