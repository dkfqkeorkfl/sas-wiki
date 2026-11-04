# Documentation citation check

Check existing local path, declaration and section citations in tracked Markdown
and source comments. This check preserves custom citations; it does not migrate
documents to Markdown links or renderer-specific heading hashes.

```sh
common-ts citations check --document 'docs/**/*.md' --heading-root docs --pattern '{"id":"durable-reference","regex":"legacy-anchor","message":"Use a durable reference."}' --format json
```

## Configuration

The function receives `repoRoot`, `basePath`, `documentation` and `patterns`.
The documentation options select Markdown `documents` and/or JS/TS
`configComments`, `patternIds`, literal `headingRoots`, `exclude`,
and `historicalMarkers` with `historicalPrefixLength`. Select at least one source
group. Each include must match a tracked source after exclusions.
Source selectors and heading roots are relative to the explicit `basePath`.

```json
{
  "documents": ["docs/**/*.md"],
  "configComments": ["tool.config.ts"],
  "exclude": [],
  "headingRoots": ["docs"],
  "patternIds": ["durable-reference"],
  "historicalMarkers": [],
  "historicalPrefixLength": 0
}
```

Pass pattern values directly through `patterns`; this check does not inherit code
exclusions or lint ignores. CLI flags `--document`, `--config-comment`, `--exclude`,
`--heading-root`, `--historical-marker` and `--pattern` are repeatable. The CLI
derives selected pattern IDs from supplied patterns and accepts
`--historical-prefix-length`. Its base defaults to cwd or `--base-path`.

## Supported citations

A Markdown inline-code token contains the whole request, including Unicode or
spaces. Source comments also accept bare requests without spaces or whole
requests wrapped in backticks or quotes. Example declaration requests:

```text
owner.ts:Name
owner.ts:Owner.member
owner.ts:run()
```

The optional call suffix is normalized. Quote a path and its symbol together.

A path followed on the same line by `「Section title」`, optionally preceded by
`의`, requests a heading. ATX and Setext headings use standard Markdown syntax;
the documented blockquote callout form also supplies a title. Comparison
normalizes whitespace and accepts an exact title or a prefix ending at a
whitespace, em dash, parenthesis or equals boundary. Heading targets must remain
within the configured roots.

Explicit `./` and `../` paths resolve from the citing file without escaping the
repository. Other requests prefer an exact tracked path, then a unique suffix
or basename, with extension omission supported. Missing or ambiguous paths are
violations. Literal tracked bracket routes and placeholder filenames take
precedence over unresolved example or glob forms.

Fenced or indented code and HTML AST regions are excluded. URLs, mailto,
network ports, package names, private import aliases, home and absolute paths
are outside local citation lookup and policy text. Local numeric file references
remain visible to the injected forbidden policy; numbers do not become symbols.

## Prerequisites and public APIs

`runCitationCheck({repoRoot, basePath, documentation, patterns})` from `/cli` returns the existing
`CheckResult` with `checkId: 'common-ts/citations'`. The function stays silent,
does not change files or process exit state, and shares the binary renderer.
JSON output contains exactly one result followed by a newline.

`collectCitationFacts({repoRoot, basePath, documentation, patterns})` from `/core`
returns `Promise<ValidationResult<CitationFacts>>`. `checkCitations(facts)` from
`/core/pure` applies policy to plain facts without IO. Facts preserve raw UTF16
source spans and repository-relative lexical identities. Git index membership
defines selection; conflicts, symlinks, gitlinks, deleted or unreadable inputs,
and physical repository escapes produce errors rather than partial success.

Markdown-only collection requires no TypeScript, ESLint or Stylelint peer.
JS/TS comment or symbol analysis loads the optional TypeScript peer lazily and
uses the memory-only syntax helper. Configurations are never executed.

| Exit | Status      | Meaning                                                                      |
| ---- | ----------- | ---------------------------------------------------------------------------- |
| 0    | `pass`      | Complete facts satisfy the configured policy.                                |
| 1    | `violation` | Forbidden text or an analyzable missing/ambiguous path, name or heading.     |
| 2    | `error`     | Configuration, syntax, peer, IO, index, containment or unsupported analysis. |

## Known limitations

Symbol facts describe written top-level bindings and one direct member edge.
Merged declarations union their direct names. TS accessibility modifiers and
constructor parameter properties retain their written names; ordinary constructor
parameters, imports, nested locals and export-star graphs do not create names.
Known members remain usable beside opaque computed/spread ownership, but missing
members of such an owner cannot be decided and produce an unsupported error.
ECMAScript private names, deep chains, bracket forms and numeric members are
unsupported. There is no semantic type or inheritance resolution.

Selected comment sources support the JS/TS extensions documented by the
[declaration check](declarations.md); JSONC, YAML, shell and MDX are unsupported.
CSS and other tracked regular files can be plain path targets, but do not supply
JS/TS symbol facts. The history marker window suppresses only existence checks;
raw forbidden policy still applies. Analysis failures take precedence over
ordinary violations.
