# Documentation citation check

Check that the local files, declarations and sections that tracked Markdown and
source comments point at still exist. Only explicit notation counts as a
citation: a Markdown link or wiki link in a document, or a JSDoc-style tag in a source comment.
Inline code and plain words are never inferred to be citations.

## Configuration

The Markdown collector receives `repoRoot`, `basePath`, `documentation` and
`patterns`. Each glob in `documents` must match a tracked Markdown file after
`exclude` is applied. Document selectors and literal `headingRoots` are relative
to the explicit `basePath`.

```json
{
  "documents": ["docs/**/*.md"],
  "exclude": [],
  "headingRoots": ["docs"],
  "patternIds": ["durable-reference"]
}
```

Pass the selected pattern objects in `patterns` and their IDs in `patternIds`.
For a citation-only API check, supply `patterns: []` and `patternIds: []`.
This skips forbidden-prose matching while retaining fact validation and all file,
symbol and heading checks.

## Citation notation

Ordinary Markdown links can cite paths, Markdown headings or JS/TS symbols.
Wiki links can cite files or Markdown headings.

Ordinary Markdown links and source-comment paths are relative to the file
that contains the citation. Repository-root paths (a leading slash) and name or
suffix searches are not supported. A citation
exists only when it equals a tracked path or a directory above one exactly;
there is no suffix, basename or omitted-extension matching, so a missing path is
never rescued by a similar one elsewhere. Facts passed straight to
`checkCitations` follow the same rule: a target without a `./` or `../` prefix is
read from the repository root and must match exactly.

### Markdown documents

The destination of a Markdown link or link definition is a citation. Images are
not. The link text stays ordinary prose and is still checked by the forbidden
patterns.

```md
[owner](../source/owner.ts)
[run](../source/owner.ts#run)
[a member](../source/owner.ts#Owner.member)
[setup](guide.md#Setup)
[a spaced title](<guide.md#Setup notes>)
[line range](../source/owner.ts#L12-L20)
```

- A destination without a fragment cites a path. A destination to a directory is
  accepted when the directory contains tracked files.
- A fragment of the form `L12` or `L12-L20` is a line reference and still cites
  only the path.
- Other fragments depend on the target extension. A `.md` target cites a heading:
  the fragment may be the heading title or its GitHub anchor (lowercase,
  punctuation removed, spaces turned into hyphens, and a numeric suffix `-1`,
  `-2` for repeated titles that skips any anchor already taken, so `Notes`,
  `Notes`, `Notes-1` give `notes`, `notes-1`, `notes-1-1`). A `.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts`, `.jsx` or `.tsx` target
  cites a symbol: a top-level name or one direct member, `Owner.member`, without a
  call suffix. A fragment on any other extension is unsupported.
- Fragments are percent-decoded. Use the angle-bracket destination form for a
  title with spaces.
- A destination with a scheme (`https:`, `mailto:`), a network-path prefix (`//host/`),
  or only a fragment is not a local citation. A single leading slash is an
  unsupported repository-root citation; use a path relative to the citing file.
  A query in the path part, before the first
  `#`, is an unsupported citation. A `?` after the `#` belongs to the fragment, so
  `guide.md#Ready?` and `guide.md#Ready%3F` cite the same heading.
- A `./` prefix is optional; `foo.ts` and `./foo.ts` mean the same file.
- Fenced or indented code and HTML blocks are excluded. In inline HTML, only the
  tags are excluded. Markdown links and text between the tags still participate
  in citation and forbidden reference checks.

Heading comparison normalizes whitespace and accepts an exact title or a prefix
ending at a whitespace, em dash, parenthesis or equals boundary. ATX and Setext
headings use standard Markdown syntax; a blockquote callout title also counts,
including foldable callouts. Heading targets must stay within the configured
roots.

### Wiki links

The explicit `basePath` is the note vault; no extra vault option is needed.

```md
[[Note]]
[[Note.md#Setup]]
[[#Local section]]
[[folder/Note|Display alias]]
[[./Sibling]]
[[../Parent#Setup]]
[[assets/config.json]]
```

- An extensionless target adds only `.md`. A bare Markdown note name must match
  one tracked basename within the vault. Multiple matches are an error listing
  the qualified paths; choose a folder path to disambiguate.
- A folder path starts at the vault root. An explicit `./` or `../` path starts
  at the citing file and must stay within the vault. A fragment without a file
  names the citing note. Notes outside the vault do not participate in lookup.
- An explicit non-Markdown extension cites only that exact file path. Extensions
  other than `.md` are never inferred, and directories and gitlinks are not wiki
  file targets. A missing wiki file produces a `missing-path` violation alongside
  other citation violations in the same run. Index conflicts, symbolic links and
  read failures remain errors. A tracked target's real path must stay inside the
  vault and, for heading citations, inside a configured heading root.
- A Markdown fragment always cites a heading, including a title such as `L12`.
  The fragment must match the whole heading title after normalizing whitespace
  and Markdown inline formatting on both sides. `[[Note#**Setup**]]` and
  `[[Note#Setup]]` both match `# **Setup**`. Wiki heading facts use only the
  actual titles (`wikiTitles`). Non-Markdown fragments, block references and
  multiple heading fragments are unsupported.
- Text after `|` is a display alias. An alias can include emphasis and inline
  code. A wiki citation records the target's UTF-16 span from after `[[` to
  the first `|`, or to `]]` when the link has no alias.
- Wiki links are excluded inside code, HTML blocks and inline HTML elements,
  ordinary link labels and image alt text. Embedded notes and escaped openers
  are also excluded. Obsidian `%%` comments are not recognized; see
  [Known limitations](#known-limitations).

The collector resolves wiki targets before returning the existing citation
facts. Passing those facts to `checkCitations` uses exact normalized paths and
does not enable basename lookup for ordinary citations.

### Source comments

[Source comment checks](comments.md#enforcement-test)

## Prerequisites and public APIs

`prepareCommentCitationCheck({ headingRoots })` and
`prepareMarkdownCitationCheck({ headingRoots, basePath? })` from `/core` return
`Promise<ValidationResult<CheckCommentCitations>>`. Pass the comment reader's
visitor input to the returned checker. Both preparations accept the successful
value of `prepareCommentRepository()` as an optional second argument. For
Markdown, `basePath` selects the wiki vault within the repository and defaults to
`.` (the repository root).

`collectCitationFacts({repoRoot, basePath, documentation, patterns})` from `/core`
returns `Promise<ValidationResult<CitationFacts>>`. On success, pass its `value`
to `checkCitations` from `/core` or `/core/pure`. Report the diagnostics from a
failed collection or check. Facts preserve raw UTF16
source spans and repository-relative lexical identities; collected citations
always carry `historical: false`. The collector also records source line starts
for diagnostics. A citation diagnostic uses the citing file's repository-relative
`path` and its one-based `line` when known. A target-file error, such as a read or
parse failure, uses the target's repository-relative `path` and may omit `line`.
Plain facts supplied without line starts still work and report the file path.
Git index membership defines selection;
conflicts, symlinks, deleted or unreadable inputs, and physical repository
escapes produce errors rather than partial success. A gitlink (submodule) path
is an existing target, but a symbol or heading citation into a gitlink cannot be
read and is reported as an index error at that citation. Collection reports
every failure it finds across sources and citations instead of stopping at the
first one.

Markdown path and heading checks require no TypeScript, ESLint or Stylelint host.
JS/TS symbol lookups load the optional TypeScript peer on demand.

## Known limitations

Symbol facts describe written top-level bindings and one direct member edge.
Merged declarations union their direct names. Members come from classes,
interfaces, enums, object literals, and type literals written directly as a type
alias or a variable annotation. The names of a named function or class expression
that is a variable's initializer are top-level names beside the variable. The
declarations written directly in the body of a top-level function, or of a
function expression or block-bodied arrow function that initializes a top-level
variable, are members of that function: cite them as `outer.inner`. Parameters,
nested blocks, deeper functions, callbacks, and method bodies contribute nothing,
and a function without such declarations has no member list, so a member citation
into it is an unsupported error rather than a missing symbol. TS accessibility
modifiers and constructor parameter properties retain their written names;
ordinary constructor parameters, imports and export-star graphs do not create
names. Known members remain usable beside opaque computed/spread ownership, but
missing members of such an owner cannot be decided and produce an unsupported
error. ECMAScript private names, deep chains, bracket forms and numeric members
are unsupported. There is no semantic type or inheritance resolution.

CSS and other tracked regular files are valid path targets. Symbol analysis uses
JS/TS syntax. Collection reports analysis failures before the pure check runs.

Obsidian `%%` comments are not recognized. Obsidian hides text between `%%`
markers in reading view, but the citation check reads it as ordinary Markdown,
so a wiki link written inside such a comment is still checked and a link to a
missing note is reported. Support is left out on purpose: `%%` is not Markdown
syntax, and pairing the markers across code, HTML and link text would add
ambiguous boundaries to the wiki link scan.
