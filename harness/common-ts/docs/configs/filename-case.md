# Filename case fragment

Use `createNamingConfig` from `@sas/eslint-plugin-common-ts/eslint/config`
with direct `files` and `naming.filenameCase` options, an absolute `basePath`,
and the consumer's Unicorn plugin.
The helper returns a ValidationResult containing flat configuration fragments.

## Options

Set naming.filenameCase.cases explicitly, for example camelCase and pascalCase.
Use naming.filenameCase.allowFiles for narrow external-name exceptions.
The engine uses checkDirectories:false and multipleFileExtensions:true.
The injected plugins.unicorn object is reused unchanged.

## Project values

Supply cases and file scopes. The helper does not adopt Unicorn's default case
when no filenameCase group was configured. A configured group without an injected
Unicorn plugin is a configuration error.

## Prerequisites

Unicorn 79 and ESLint 10.4 or newer within the supported major. Other rules retain
their own lower host requirement. Install Unicorn in the consumer; the core and
default plugin do not import it.

## Known limitations

This uses the upstream rule directly. Its special handling of entry filenames,
route segments, virtual filenames, and extensions remains upstream behavior.
It does not inspect value exports or parent directory case.

## When not to use

Omit the fragment or scope it away from names owned by another tool. For rule
source files whose names follow public kebab-case IDs, compose a separate
Unicorn block for that scope.
