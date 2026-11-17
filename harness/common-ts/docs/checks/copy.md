# copy

Run a test or mutation tool in a copy of the working tree that lives on the container's own disk. This is an explicitly invoked execution helper, not a check: it reports no policy result about the code and is never part of a default configuration or gate.

## Why

A source repository on a slow host bind mount makes test and mutation runs slow enough to time out. `copy run` keeps a synchronized copy of the working tree under a destination folder and starts the tool there. When the source filesystem is not `v9fs`, `--mode auto` runs the tool in the source folder and creates no copy.

## Commands

```sh
common-ts copy sync --dest /tmp/<name>/test
common-ts copy run --dest /tmp/<name>/test \
  --prepare "pnpm install --offline --frozen-lockfile" --prepare-when "pnpm-lock.yaml" \
  --collect "logs/coverage/**" --map-paths -- vitest run
```

`copy sync` creates or updates the copy and names its root. `copy run` does the same, then runs the tool command after `--` in the copy root, optionally preparing the copy first and collecting result files afterwards. The source is the Git repository that contains the current directory. The tool starts without a shell, so quoting and expansion are the caller's responsibility. Each option except the repeatable ones may appear once.

A consumer normally wraps its test script in `copy run`, as in the `package.json` example below.

```json
{
  "scripts": {
    "test": "common-ts copy run --dest /tmp/<name>/test --prepare \"pnpm install --offline --frozen-lockfile\" --prepare-when \"pnpm-lock.yaml\" --collect \"logs/coverage/**\" --map-paths -- vitest run"
  }
}
```

The command is available through the `common-ts` binary only; no function API is exported.

## Options

| Option                        | Applies to | Meaning                                                                                                                                                          |
| ----------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--dest <path>`               | sync, run  | Required absolute destination folder. The copy root is `<dest>/worktree`.                                                                                        |
| `--mode auto\|copy\|in-place` | sync, run  | `auto` (default) copies when the source filesystem is `v9fs` and runs in place otherwise. `copy` and `in-place` force one choice. `sync` always copies.          |
| `--also <glob>`               | sync, run  | Repeatable. Also copies Git-ignored files that match this relative POSIX glob.                                                                                   |
| `--prepare <command>`         | run        | Repeatable. A command run in the copy root before the tool, split into words without a shell.                                                                    |
| `--prepare-when <glob>`       | run        | Repeatable. Attaches a condition to the preceding `--prepare`; it is an error before the first `--prepare`.                                                      |
| `--collect <glob>`            | run        | Repeatable. Result files copied from the copy back to the source after the tool ends. The glob needs a fixed leading folder.                                     |
| `--map-paths`                 | run        | Replaces the copy root with the source root in the tool's standard output and error.                                                                             |
| `--max-size <bytes>`          | sync, run  | Positive integer limit on the total size of the files to copy. The default is 1 GiB (1073741824 bytes).                                                          |
| `--format text\|json`         | sync, run  | Result format for `copy`'s own result. The default is `text`.                                                                                                    |
| `--output <path>`             | sync, run  | Writes `copy`'s own result to a new file inside the base path instead of a stream. The parent folder must exist; existing files, symlinks and path escapes fail. |
| `--base-path <path>`          | sync, run  | Folder, relative to the current directory, that `--output` resolves against. It defaults to the current directory.                                               |
| `-- <command> [args...]`      | run        | Required. The tool and its arguments, passed unchanged. Options after `--` belong to the tool, including `--format` and `--output`.                              |

`sync` rejects `--prepare`, `--prepare-when`, `--collect`, `--map-paths` and a tool command. Unknown options, a missing or relative `--dest`, a non-positive or non-integer `--max-size` and a tool command that does not follow `--` are argument errors.

### Prepare commands

A prepare command is split by a small tokenizer that understands quotes and backslash escapes. Commands containing `$`, backticks, `;`, `&`, `|`, `<`, `>` or a newline outside single quotes are rejected before anything runs.

A prepare command runs when the copy is new, when its previous run did not finish successfully, or when the command text changed. After a success it is skipped while its `--prepare-when` files are unchanged. A condition-less command runs once per copy. The runner compares each matching file's path, type, size, modification time and mode. A prepare command that exits nonzero ends the run with code 2, so neither the tool nor collection runs. The next run retries it.

### Collect patterns

The leading path segments without glob characters name the result folder, for example `logs/coverage` for `logs/coverage/**`. A pattern with no glob characters names one file. Before the tool starts, and again after it ends, each target must satisfy these rules:

- The target is inside the source and is not the source root.
- The target and its parents are real directories without symlinks.
- Git ignores the target, and it holds no tracked file. A folder target also holds no untracked file that Git does not ignore.

Collection runs after a failing tool and after a tool ended by a signal. It replaces the target in the source with the matching regular files from the copy; a target that is absent from the copy is removed from the source. Anything other than regular files in a collected folder is an error.

## Exit codes and output

| Exit code | Meaning                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------ |
| 0         | `sync` finished, or the tool exited with 0.                                                                              |
| 1         | The tool failed: it exited nonzero, was ended by a signal, or the runner received a signal.                              |
| 2         | The copy could not be prepared or collected, the prepare command or tool could not start, or the arguments were invalid. |

`copy run` prints only the tool's output on standard output and standard error. `copy`'s own result goes to standard error after the tool ends, or to `--output`. `copy sync` prints its result on standard output, or to `--output`. The text result shows `common-ts/copy` and its status, then any diagnostics, and for a copy run the copy root on its own line. The JSON result carries `data.exitCode`, `data.mode` and, when a copy was used, `data.copyRoot`. The tool's exact exit code is not reported; every failure is `1`.

The runner forwards `SIGINT` and `SIGTERM` to the running tool or prepare command, waits for it, collects results, releases the lock and returns the exit code. A tool failure does not hide a copy or collection failure: the latter wins with code 2.

`--map-paths` also handles a path split across output chunks. It replaces only whole path occurrences, bounded by whitespace, quotes or `file://`-style prefixes, so a longer path that merely starts with the copy root is untouched. Prepare command output is not mapped.

## What the copy contains

The copy is of the working tree, not of a commit.

Included:

- Tracked files, with their uncommitted modifications.
- Untracked files that Git does not ignore.
- The whole `.git` folder.
- Ignored files that match `--also`.

Not copied: files Git ignores, such as `node_modules`, `dist` and `logs`, unless `--also` names them. Tracked files deleted in the working tree are removed from the copy. Nested repositories and submodules are an error.

Copying is incremental: a file is rewritten when its type, size, modification time, mode or symlink target changed. Files that were synchronized earlier and are now gone from the source are removed. The copy never deletes ignored files it did not create, so installed dependencies and build output in the copy survive across runs. File modes and symlinks are preserved; only regular files and symlinks can be copied.

The copy is rejected when its `.git` would depend on another location: `.git` that is not a folder, `commondir`, `objects/info/alternates`, `core.worktree`, or an `includeIf "gitdir:"` condition.

The destination holds the copy root and the runner's own records outside it:

| Entry              | Purpose                                                         |
| ------------------ | --------------------------------------------------------------- |
| `worktree/`        | The copy root, where the tool runs.                             |
| `source`           | Marker naming the source this destination belongs to.           |
| `manifest.json`    | Entries of the last completed synchronization.                  |
| `in-progress.json` | Present while a synchronization runs; the next run finishes it. |
| `prepare.json`     | Outcome of each prepare command.                                |
| `lock`             | Holder of the destination lock.                                 |

## Safety rules

The runner stops with exit code 2 and a diagnostic, before it writes anything it should not, in these cases:

| Case                                  | Rule                                                                                                                                                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Destination is a symlink              | Rejected.                                                                                                                                                                                                  |
| Destination overlaps the source       | Rejected when equal, inside the source or containing it; paths are compared after resolving links.                                                                                                         |
| Destination belongs to another user   | Rejected.                                                                                                                                                                                                  |
| Marker names another source           | Rejected, so one destination serves one source.                                                                                                                                                            |
| Nonempty destination without a marker | Rejected, so an unrelated folder is never used as a destination.                                                                                                                                           |
| Destination permissions               | The destination folder is created or set to mode `0700`.                                                                                                                                                   |
| Size limit                            | The total size of the files to copy is checked before any file is copied; above the limit it fails. `sync` checks it before the destination is created, `run` after it created and locked the destination. |
| Source changes during copying         | A file that changes between listing and copying stops the run with `copy-source/changed`.                                                                                                                  |
| Symlink parents in the copy           | Every parent of a copied entry must be a real directory.                                                                                                                                                   |

Only one command works on a destination at a time. A second command waits and prints `Waiting for copy destination lock (pid <n>).` on standard error. A lock whose process no longer exists is reclaimed.

### Environment of the tool

Before the tool starts, the runner changes its environment so that it sees the copy and not the source:

- Variables that route Git to a repository (those from `git rev-parse --local-env-vars`) are removed, so Git in the copy uses the copy's `.git`.
- `PATH` begins with the copy's `node_modules/.bin`, and any `PATH` entry inside the source moves to the same place in the copy.
- `INIT_CWD`, `npm_package_json`, `PNPM_SCRIPT_SRC_DIR` and `npm_lifecycle_*` values that point into the source are moved to the copy.
- A Node loader or module path in `NODE_OPTIONS` (`--require`, `-r`, `--import`, `--loader`, `--experimental-loader`) or `NODE_PATH` that reaches the source is rejected, because it would load source files into the copy's process.
- When the source has `pnpm-lock.yaml` or `pnpm-workspace.yaml`, the source's pnpm store path, from `pnpm store path`, is passed as `pnpm_config_store_dir`. A prepare command such as an offline `pnpm install` then reuses the existing store.

## Project values

The consumer chooses the destination, the prepare commands and their conditions, the collected result folders, the extra ignored files and the tool command. The package supplies no default destination, no default tool and no Git hook.

## Constraints

- Do not commit to, check out in or otherwise change Git state of the source while a copy runs. A synchronization is not an atomic snapshot.
- The runner has no way to delete a copy. Remove the destination folder yourself when it is no longer needed.
- Absolute paths inside collected files, such as the file paths in a coverage JSON report, name the copy and not the source. `--map-paths` covers only the tool's console output.
- A run in place, chosen by `--mode in-place` or by `auto` on a source that is not `v9fs`, does not prepare, collect or create the destination. `--dest` is still required.
- The runner reads the working tree through Git, so it needs the `git` executable. `pnpm` is needed only when the source has a pnpm file.

## When not to use

Use the tool directly when the source is already on a fast disk and `auto` selects in-place execution anyway; the wrapper adds nothing there. Use [mutation-floor](mutation-floor.md) and [mutation-targets](mutation-targets.md) on the report that a Stryker run in the copy collected; `copy` does not score or inspect it.
