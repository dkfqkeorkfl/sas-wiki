# no-far-relative-import

📝 Use aliases for distant relative imports and imports across zones.

<!-- end auto-generated rule header -->

Report relative imports that move up two or more directories, or cross configured
zones. Normalize dot segments before measuring distance. The most specific zone
root owns a path when roots are nested.

Example zones and imports:

```text
zones: ['source/app', 'source/shared']
Allowed within one zone: ./value.ts and one-parent imports
Reported from source/app/main.ts: ../../value.ts and ../shared/value.ts
```

Package imports and aliases are left unchanged.

## Options

<!-- begin auto-generated rule options list -->

| Name        | Description                                                   | Type     | Default | Required |
| :---------- | :------------------------------------------------------------ | :------- | :------ | :------- |
| `aliasHint` |                                                               | String   | ``      | Yes      |
| `basePath`  | The absolute configuration directory used as the path origin. | String   | ``      | Yes      |
| `zones`     |                                                               | String[] | `[]`    | Yes      |

<!-- end auto-generated rule options list -->

Pass one object with absolute `basePath`, relative directory roots in `zones`, and
an `aliasHint` used in diagnostics. The hint is guidance, not an alias mapping.
`basePath` is the configuration directory, independently of the caller's cwd.

## Project values

Supply the project's zone boundaries and preferred alias notation. An empty zone
list still checks relative distance. No application directory names are built in.

## Prerequisites

ESLint 10 and actual filenames. TypeScript syntax needs a compatible parser, but
this rule does not require a TypeScript Program. `createPathConfig` applies the
rule to configured product, test, and test-support files.

## Known limitations

The rule measures the written relative path; it does not resolve an alias or
follow the dependency graph. It reports without changing the import. The consumer's
existing `no-restricted-imports` rules remain independent.

Supported sites include import/export-from, dynamic import, literal require calls,
TypeScript import-equals/import-type, and supported `vi` module-mock methods.
Official `createRequire` imports with directly initialized loaders are recognized.
Dynamic expressions and arbitrary loader aliases are not evaluated.

## When not to use

Choose zones that represent actual boundaries. Keep generated or externally
specified module layouts outside the selected scope when their paths are fixed.
