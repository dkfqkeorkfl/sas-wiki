# filename-export-match

📝 Match filename identity to TypeScript value exports.

<!-- end auto-generated rule header -->

A PascalCase file must export a value with the same name. Type declarations alone
do not satisfy this contract. A camelCase file must not export the corresponding
capitalized function or class.

Example filenames and exports:

```text
Calendar.ts + class Calendar: valid
Calendar.ts + interface Calendar only: invalid
calendar.ts + function Calendar: invalid
```

Other PascalCase constants do not trigger the reverse check.

## Options

This rule has no rule options. Enable it explicitly, or set naming.checkExportMatch
in the consumer's configuration. It is not automatically enabled by the general presets.

## Project values

The rule needs no application names. The consumer selects the product and
test-support file scope.

## Prerequisites

ESLint 10, the consumer's TypeScript compiler, and a parser that supplies the
TypeScript program and node maps. Configure projectService, project, or programs
as supported by the parser. Missing analysis is a configuration error, not a pass.
The compiler is loaded only when this rule runs; core and the other naming rules
do not require it. See package peer metadata for the supported compiler range.

Run this typed check without ESLint's file cache: an unchanged file's result can
change when a referenced module changes. Editors may require an ESLint server
restart after such external changes.

## Known limitations

Named aliases use their public export name. Default exports use their actual
declaration or identifier name; anonymous defaults are not assigned the file's name.
Functions and classes are recognized from declarations and transparent expression
wrappers. A callable object or a value returned by an arbitrary factory is not
reclassified as a declared function. Tests, declaration files, and virtual processor
files are outside this rule's filename policy.

## When not to use

Leave this optional rule disabled for projects that do not provide TypeScript
analysis or intentionally use another file/export convention. Do not substitute
a syntax-only fallback that guesses whether external exports are values.
