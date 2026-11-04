# vitest-fake-lifecycle

📝 Install spies and environment or global stubs only within their restored test lifetime.

<!-- end auto-generated rule header -->

Install `vi.spyOn`, `vi.stubEnv` and `vi.stubGlobal` in `beforeEach` or a test
callback, and use configured automatic restoration. Module, suite, `beforeAll`
and after-hook installation is reported. Ordinary mock creation, module mock
registration, `mockClear` and `mockReset` are separate operations and remain allowed.

```js
import { beforeEach, vi } from 'vitest';

beforeEach(() => {
  vi.stubEnv('MODE', 'test');
});
```

## Options

The optional closed object accepts:

- `globals`: boolean, default `false`; enables unshadowed global Vitest names.
- `globalRestoreOwner`: `custom` or `vitest`, default `custom`.

Standalone `custom` mode reports global restoration as well as proven individual
spy restoration. Use `vitest` mode only when the official
`vitest/no-restricted-vi-methods` rule owns the three global cleanup methods in
the same scope. `createVitestConfig` validates that host capability and registers
the merged method map before selecting this ownership mode.

The official rule owns supported direct calls. Namespace, extracted alias,
wrapped calls and references shadowed by type-only declarations outside its
tested coverage remain this rule's responsibility.
An individual `mockRestore` is reported only for a proven spy; mixed known and
unknown writes report unsupported provenance instead of claiming certainty.

## Project values

The normalized `vitest.mockLifecycle` group requires `restoreMocks`, `unstubEnvs`
and `unstubGlobals` to be explicitly `true`. The consumer must apply those same
values to its actual Vitest runner. ESLint configuration alone does not configure
the runner. `clearMocks` remains a runner choice, separate from restoration.

The optional `restrictedMethods` map adds restrictions to the official global
cleanup prohibitions in one place. String values provide messages; `null` keeps
a restriction with the official default message. The factory does not change
generic import restrictions or the title-pattern owner's options.

## Prerequisites

Use ESLint 10, a compatible parser and the automatic restoration flags above.
The standalone rule needs no Vitest runtime import or TypeScript Program. Full
profile composition requires the consumer's official Vitest plugin; 1.6.28 is
the tested parser and ownership boundary.

Vitest 4.1.12 restores before each test, so installation in `beforeAll` can be
undone before use. The official `require-hook` rule permits all four hook kinds
and has initializer/Vitest-call exceptions, so it does not implement this exact
placement convention. Vitest 5 changes project inheritance and `clearMocks`
defaults, while the three restoration flags still require explicit selection.

## Known limitations

Supported callback modifiers and local helper calls contribute a finite union
of execution contexts. Ordinary nested callbacks inherit the surrounding test
context, while explicit hooks form their own boundary. Mixed allowed and
forbidden callers report placement; unknown module helpers and extended test
fixtures report unsupported execution.

Spy provenance covers immutable aliases, static arrays and for-of bindings, and
mutable bindings whose actual writes all produce spies. An uninitialized
declaration is not a foreign write. Arbitrary escaped or mutated graphs are not
proved safe.

Known direct writes to actual environment/global targets are reported as outside
automatic stub tracking. This includes assignment, update, delete and the
documented Object/Reflect write operations. Reads, exit status, shadowed objects
and nested ordinary object mutations are not blanket-prohibited. The rule
does not promise isolation of shared globals in concurrent tests and has no fix.

## When not to use

Select this profile only with automatic cleanup configured. It does not replace
general fixture or filesystem cleanup, and does not treat an unrelated object's
same-named method as a Vitest spy. See [Vitest runner restoration](https://github.com/vitest-dev/vitest/blob/v4.1.12/packages/vitest/src/runtime/runners/test.ts)
and the [official hook rule](https://github.com/vitest-dev/eslint-plugin-vitest/blob/v1.6.28/docs/rules/require-hook.md).
