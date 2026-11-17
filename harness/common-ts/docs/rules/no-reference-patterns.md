# no-reference-patterns

📝 Reject injected reference patterns in actual source comments.

<!-- end auto-generated rule header -->

Use the project's reference policy to reject temporary or unstable references in
actual comments. The rule checks only the patterns explicitly passed to it. A shared JSON policy
is available through the optional loader described below. Strings, regular
expressions, template text, JSX text and the source hashbang are not comments.
The rule does not modify source text.

## Options

The ESLint rule takes one closed object containing a nonempty `patterns` array.
Each pattern has a unique nonblank `id`, a Unicode regular expression `regex`
without flags, and a nonblank `message`.

```js
{
  rules: {
    'common-ts/no-reference-patterns': ['error', {
      patterns: [{
        id: 'unstable-reference',
        regex: 'legacy-anchor',
        message: 'Use a durable named reference.',
      }],
    }],
  },
}
```

The Stylelint rule uses the same name and pattern objects, with options
`[true, { patterns }]`. It checks raw standard CSS comment tokens, including
selector, value, at-rule and source-map comments. `false` disables that rule.
Do not also enable the builtin comment rule for the same policy.

## Project values

### Shared JSON and project additions

`loadCommentPatterns` loads the distributed shared policy JSON. It
contains the existing work-history markers, numeric file-line references and
project planning and memory-document paths. The pattern shape is `{ id, regex, message }`;
the former `source` field is no longer accepted by rules, factories or CLI pattern
arguments. Regular expressions use Unicode matching without configurable flags.

The work-history marker reports standalone numbered labels: a phase, step or
task word followed by a number, a single P, W or T letter followed by digits,
and the names of the red, green and refactor cycle written in capitals. It
accepts a letter-digit token that is part of a URL host or a hyphenated name, so
`https://www.w3.org/TR/WCAG22/` and `display-p3` are not reported. A token
joined to a preceding letter by a dot or a hyphen, or placed directly after two
slashes, is treated as part of that name. A token that follows a digit, such as
the second label in a range of two labels, and a token in a URL path whose last
segment is such a label, are still reported. Public specification URLs cannot be reworded, which is why the
distributed pattern, not each project, makes this distinction.

Keep project additions in a separate JSON file:

```json
{
  "patterns": [
    {
      "id": "obsolete-project-name",
      "regex": "OldProjectName",
      "message": "Use the current project name."
    }
  ]
}
```

Connect the loader once in each native configuration:

```js
import { loadCommentPatterns } from '@sas/eslint-plugin-common-ts/core';
import { createCommentConfig } from '@sas/eslint-plugin-common-ts/eslint/config';

const policy = loadCommentPatterns({
  optionalAdditionalFile: new URL('./comment-restrictions.local.json', import.meta.url),
});
if (!policy.ok) throw new Error(JSON.stringify(policy.diagnostics));
const comments = createCommentConfig({
  basePath: import.meta.dirname,
  files: ['src/**/*.{js,ts}'],
  patterns: policy.value,
});
if (!comments.ok) throw new Error(JSON.stringify(comments.diagnostics));
export default comments.value;
```

The same loader and `policy.value` work with
`createCommentStylelintConfig({ patterns: policy.value })`. For Vitest title
checks, pass `titlePatterns: policy.value`, `testFiles` and the consumer's
`vitestPlugin` to `createCommentConfig`. Existing title-only additions can be
appended separately. The caller selects actual JS/TS and CSS files; factories do
not enumerate the repository or read JSON implicitly.

`optionalAdditionalFile` ignores only an absent file. Use `additionalFile`
instead when the file is mandatory. Supplying both is a configuration error.
Relative filesystem strings resolve from the process working directory; use a
URL relative to `import.meta.url` for configuration-relative paths. The suffix
`local` does not imply Git exclusion: commit shared project policy as needed.

Additions can only append patterns, not replace or remove defaults. Duplicate
IDs within or across documents, unknown fields, invalid or empty-matching
regular expressions and malformed JSON fail with configuration diagnostics.
An empty additional `patterns` array is allowed. Every invocation rereads the
additional file; the loader has no additional-file cache. The bundled defaults
are imported as immutable package policy and changing them requires installing
a new package revision (and reloading the process).

The default JSON and its JSON Schema are public package exports and ship with
the built package. Import them using the package specifiers below:

```js
import defaults from '@sas/eslint-plugin-common-ts/comment-restrictions.json' with { type: 'json' };
import schema from '@sas/eslint-plugin-common-ts/schemas/comment-restrictions.schema.json' with { type: 'json' };
```

A missing bundled default is a package
loading error, never an empty policy. Consumers may still supply their own
validated pattern arrays directly when they do not select the shared policy.

## Prerequisites

Use ESLint 10 with a parser that supports the selected language; a TypeScript
Program is not required. Title projection additionally requires the consumer's
Vitest plugin with its `valid-title` rule. It does not install that plugin or
change its TypeScript peer requirements.

Use Stylelint 17 for CSS. The CSS host needs a complete standard CSS Root and
its original raw source. Embedded Documents, missing or remapped source ranges,
and non-CSS filenames are unsupported. No runtime PostCSS import is required
by the shared package.

## Known limitations

Every non-overlapping match is reported per pattern. Invalid patterns and
zero-length matches are configuration failures, never forbidden-text reports.
Offsets are UTF16 positions in the original source, including comment delimiters.

Title patterns use the official Unicode `valid-title` option. A single pattern
retains its capture semantics. Multiple patterns containing backreferences or
named captures cannot be safely composed and return a title-projection error.
This limitation does not restrict ordinary comment matching.

The CSS collector reports lexical tokenization errors and does not certify the
entire stylesheet grammar. SCSS, Less and embedded/custom language semantics
are outside the raw standard CSS guarantee. Source-map comments are included.

## When not to use

Use a documentation-comment tool for JSDoc/TSDoc tag or markup validation.
This rule applies injected text policy; it does not validate those grammars,
resolve citations, configure suppression governance or follow external links.
