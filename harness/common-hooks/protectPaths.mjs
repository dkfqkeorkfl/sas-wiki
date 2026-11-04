/**
 * PreToolUse hook: path-resolution-based credential / integrity guard.
 *
 * Reads config/protectedPaths.json beside this entry and denies a tool call when the
 * REAL path it touches (after ~ / $HOME expansion, `..` normalisation, symlink
 * resolution and brace / shell-glob expansion) matches a protected entry.
 * File/shell paths use the event cwd; Serena relative_path uses the project root.
 * Because it compares resolved paths rather
 * than command text, unrelated names that merely contain a protected substring
 * (`locker.secret.tsx`, a variable called `id_rsa_backup`) are not blocked.
 *
 * Shipped as `.mjs` so Node always loads it as an ES module, whatever `type`
 * the host project's package.json declares — a `.js` file would be read as
 * CommonJS in one project and as ESM in another, and a hook that fails to load
 * does not block anything.
 *
 * Entry `path` patterns (gitignore / settings.json Read() convention):
 *   ~/x   home        /x   absolute        ./x  project root (fixed)
 *   bare  any depth   *,?  never cross `/`  **   anything
 *   Every pattern matches the path it names and everything below it
 *   (`~/.ssh`, `~/.ssh/`, `~/.ssh/**` are equivalent).
 * Bare filename patterns can collide with a symbol name typed in a shell
 * command, so on shell channels they require the file to actually exist.
 * Patterns containing a slash explicitly describe paths and also protect
 * directories and files that do not exist yet.
 *
 * Covered channels
 *   read  : Read, Grep, Glob, Serena read tools
 *   write : Write, Edit, MultiEdit, NotebookEdit, Serena write tools, and
 *           Codex CLI's apply_patch (tool_name "apply_patch"; paths are
 *           parsed out of the patch envelope body in tool_input.command —
 *           see classify() and APPLY_PATCH_PATH_RE below)
 *   bash  : Bash, plus code-execution MCP tools (their code string is scanned
 *           the same way a shell command is). Codex CLI's own shell tool and
 *           its unified exec_command both report tool_name "Bash" with the
 *           same tool_input.command (string) shape as Claude Code, so no
 *           separate branch is needed for them — this was verified against
 *           developers.openai.com/codex/hooks (Tool coverage table) and
 *           codex-rs/hooks/src/events/pre_tool_use.rs.
 *
 * The policy can protect this script and its configuration against writes.
 * Entries that block write+bash retain Read access; there is no
 * Bash-channel carve-out (`cat` included), since `bash` does not distinguish
 * a read from a write and a narrower carve-out is easy to get wrong (a prior
 * version of this exact carve-out let `cat x >> this-file` through).
 *
 * Identified targets of tree-walking commands (grep -r, rg --hidden/--no-ignore,
 * cp -r, zip -r, rm -r, tar, rsync) are checked for protected descendants.
 * Fixed paths first use an ancestor check; a bounded metadata walk then checks
 * all Bash-blocking rules, including symlink targets. File contents are never read.
 * The shell operand parser is conservative, not a complete command parser;
 * complex option combinations may leave a command's implicit target unidentified.
 *
 * Known residual classes (Bash is not a security boundary — see Claude Code
 * docs). These cannot be closed by path matching and are left documented;
 * the literal-text backstop rules in .claude/settings.json (Bash(*.secret/*)
 * etc.) cover the first class whenever the name is still spelled out:
 *   - indirection the hook does not evaluate: string concatenation inside
 *     code (open('.secret' '/token')), encoded spellings ($'\x2e'secret),
 *     values from anything other than a plain assignment or echo/printf
 *     (X=$(basename ...); cat $X/token)
 *   - encoded/decoded payloads: base64 (or similar) decoded and piped into
 *     eval/sh/bash, or `source`/`.` of a script file whose own path is
 *     computed at runtime rather than spelled out
 *   - find ... -exec cat {} or find ... | xargs cat (the target only exists,
 *     or is only named, after find runs)
 *   - whole-project Grep / Serena search with no path (relies on .gitignore +
 *     ripgrep's default hidden-file skipping)
 *
 * Fail-closed: any internal error, or a config file that fails to load or
 * validate, denies every governed tool call with an explanatory reason instead
 * of silently passing it through. A brace or glob expansion that overflows its
 * bound (BRACE_LIMIT, GLOB_LIMIT), or a glob pattern `fs.globSync` itself
 * cannot evaluate, throws rather than silently returning a truncated or empty
 * candidate set, so it is denied the same way.
 *
 * Accepts a PreToolUse event on stdin and emits a deny decision on stdout.
 * Regression tests: pnpm exec vitest run --project harness-self harness/common-hooks/__tests__/protectPaths.self.source-scan.test.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadPolicy } from './core/pathPolicy.mjs';
import { OPERATORS, shellCandidates as collectShellCandidates } from './core/shellCandidates.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const CONFIG_PATH = path.join(__dirname, 'config', 'protectedPaths.json');
// Fixed project root derived from this file's location — never from
// $CLAUDE_PROJECT_DIR (observed missing) or the live cwd (moves with `cd`).
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const HOME = os.homedir();

const CATEGORIES = new Set(['read', 'write', 'bash']);
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob']);
const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const SERENA_READ = new Set([
  'find_symbol',
  'find_declaration',
  'find_implementations',
  'find_referencing_symbols',
  'get_symbols_overview',
  'get_diagnostics_for_file',
  'search_for_pattern',
  'read_file',
  'list_dir',
]);
const SERENA_WRITE = new Set([
  'insert_after_symbol',
  'insert_before_symbol',
  'replace_content',
  'replace_symbol_body',
  'safe_delete_symbol',
  'rename_symbol',
  'replace_in_files',
  'create_text_file',
  'delete_file',
]);
// Serena may be registered directly (mcp__serena__x) or via plugin
// (mcp__plugin_serena_serena__x); accept both spellings.
const SERENA_TOOL = /^mcp__(.*)$/;
// MCP tools that execute a free-text code string: scanned like a Bash command.
const CODE_EXEC_TOOLS = { mcp__ide__executeCode: 'code' };
// Codex CLI's file-edit tool. Its PreToolUse payload always reports
// tool_name "apply_patch" (never Write/Edit, even though those are accepted
// matcher aliases) and puts the raw patch envelope in tool_input.command —
// confirmed against developers.openai.com/codex/hooks and Codex's own patch
// parser (codex-rs/apply-patch/src/parser.rs; same marker grammar documented
// in openai/gpt-oss's apply_patch.md). Each operation's path is on its own
// header line and is always relative to the session cwd, never absolute.
const APPLY_PATCH_PATH_RE = /^\*\*\* (?:Add File|Delete File|Update File|Move to): ([^\r\n]+)\r?$/;

// Commands that read or copy a whole directory tree, with the flag (if any)
// that makes them recursive. Aimed at a folder ABOVE a protected path they
// would walk into it, so the ancestor rule in decide() denies them and points
// at `rg` (skips hidden + gitignored files) or a narrower folder instead.
// grep/rg with no path operand default to the cwd, hence `implicitCwd`.
// `kind: 'search'` commands can reasonably be replaced by `rg`; the rest
// (copy/archive/delete) cannot, so denyRecursiveReach gives them different
// advice instead of suggesting a search tool.
const RECURSIVE_READERS = [
  {
    name: 'grep -r',
    cmds: ['grep', 'egrep', 'fgrep'],
    flag: /^-[a-zA-Z]*[rR]|^--(?:recursive|dereference-recursive)$/,
    implicitCwd: true,
    kind: 'search',
  },
  {
    name: 'rg --hidden/--no-ignore',
    cmds: ['rg', 'ag'],
    flag: /^-[a-zA-Z.]*[u.]|^--(?:hidden|unrestricted|no-ignore)/,
    implicitCwd: true,
    kind: 'search',
  },
  {
    name: 'cp -r',
    cmds: ['cp'],
    flag: /^-[a-zA-Z]*[rRa]|^--(?:recursive|archive)$/,
    kind: 'archive',
  },
  {
    name: 'zip -r',
    cmds: ['zip'],
    flag: /^-[a-zA-Z]*r|^--recursive$/,
    kind: 'archive',
  },
  {
    name: 'rm -r',
    cmds: ['rm'],
    flag: /^-[a-zA-Z]*r|^--recursive$/,
    kind: 'archive',
  },
  { name: 'tar', cmds: ['tar'], flag: undefined, kind: 'archive' },
  { name: 'rsync', cmds: ['rsync'], flag: undefined, kind: 'archive' },
];

const GLOB_PATTERN = /[*?[]/;
const GLOB_EXCLUDE = new Set(['node_modules', '.git']);
const GLOB_LIMIT = 5000;
const BRACE_LIMIT = 256;
const RECURSIVE_SCAN_LIMIT = 5000;
const RECURSIVE_SCAN_MS = 1000;

function traversalTimeout() {
  const raw = process.env.PROTECT_PATHS_SCAN_MS;
  if (raw === undefined) return RECURSIVE_SCAN_MS;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > 10_000) {
    throw new Error('PROTECT_PATHS_SCAN_MS는 1~10000 밀리초 정수여야 합니다');
  }
  return value;
}

// ---------------------------------------------------------------- paths ----

const USER = (() => {
  try {
    return os.userInfo().username;
  } catch {
    return '';
  }
})();

// $HOME / ${HOME} / ${HOME:-x}, $PWD, $CLAUDE_PROJECT_DIR, other environment
// variables, ~ and ~user.
function expandVariables(p, cwd) {
  let s = p
    .replaceAll(/\$\{HOME(?::?[-=?+][^}]*)?\}|\$HOME\b/g, () => HOME)
    .replaceAll(/\$\{PWD(?::?[-=?+][^}]*)?\}|\$PWD\b/g, () => cwd)
    .replaceAll(
      /\$\{CLAUDE_PROJECT_DIR(?::?[-=?+][^}]*)?\}|\$CLAUDE_PROJECT_DIR\b/g,
      () => PROJECT_ROOT,
    );
  s = s.replaceAll(/\$\{([A-Z_]\w*)\}|\$([A-Z_]\w*)/gi, (match, braced, bare) => {
    const name = braced || bare;
    return process.env[name] === undefined ? match : process.env[name];
  });
  if (s === '~') return HOME;
  if (s.startsWith('~/')) return path.join(HOME, s.slice(2));
  const m = /^~([\w.-]+)(\/.*)?$/.exec(s);
  if (m) return path.join(m[1] === USER ? HOME : path.join(path.dirname(HOME), m[1]), m[2] || '');
  return s;
}

// Resolve the longest existing prefix so a symlinked directory is still
// followed when the candidate's final component will be created later.
// `cache` (a Map, one per decide() invocation) memoizes by input path: the
// main loop below calls this once per (candidate x base) pair, and distinct
// pairs often share the same base directory, so without memoizing this walks
// the same filesystem prefix over and over.
//
// IMPORTANT: this only gives the right answer when `p` has no `..`/`.`
// segments left in it — `fs.realpathSync()` does not reliably resolve a `..`
// that follows a symlinked directory (verified: it mis-resolves exactly that
// case), so any `..` must already be handled by the caller (see
// `realAwareResolve` below) before reaching here.
function realpathOfExistingPrefix(p, cache) {
  if (cache && cache.has(p)) return cache.get(p);
  const missing = [];
  let current = p;
  let result;
  while (true) {
    try {
      result = path.join(fs.realpathSync(current), ...missing);
      break;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        result = p;
        break;
      }
      missing.unshift(path.basename(current));
      current = parent;
    }
  }
  if (cache) cache.set(p, result);
  return result;
}

// path.resolve also normalizes `..`, `.` and repeated slashes in absolute input.
function toAbsolute(p, base) {
  return path.resolve(base, expandVariables(p, base));
}

// Join without collapsing `..`/`.` the way path.join/path.resolve do — the
// starting point for realAwareResolve, which needs the literal `..` segments
// still present so it can apply each one at the right place in the walk.
function joinRaw(base, p) {
  return path.isAbsolute(p) ? p : base.replace(/\/+$/, '') + '/' + p;
}

// Symlink-aware alternative to the lexical `..`-collapse that toAbsolute (via
// path.resolve) performs. A real shell/OS resolves a path left to right,
// following any symlink at each component BEFORE applying a later `..` —
// so `..` after a symlinked directory lands at the parent of whatever the
// symlink actually points to, not at the parent of the symlink's own name.
// `path.resolve()` only does string-level collapsing and gets this wrong;
// `fs.realpathSync()` does too when given a path that still contains `..`
// (confirmed by direct test — it does not interleave symlink resolution with
// `..` the way POSIX path resolution does). So this walks the path one
// component at a time instead: plain components are appended, `..` moves to
// the parent of the REAL path accumulated SO FAR, and a component that turns
// out to be a symlink is resolved (via realpathOfExistingPrefix, safe here
// since at this point it never contains `..`) before continuing. A component
// that does not exist yet is kept literal, matching realpathOfExistingPrefix's
// own "existing prefix only" behaviour.
function realAwareResolve(absPath, cache) {
  if (cache && cache.has(absPath)) return cache.get(absPath);
  const root = path.parse(absPath).root;
  const segments = absPath.slice(root.length).split('/').filter(Boolean);
  let real = root.replace(/\/+$/, '') || root;
  for (const seg of segments) {
    if (seg === '.') continue;
    if (seg === '..') {
      real = path.dirname(real);
      continue;
    }
    const next = real === '/' ? `/${seg}` : `${real}/${seg}`;
    let stat;
    try {
      stat = fs.lstatSync(next);
    } catch {
      real = next;
      continue;
    }
    real = stat.isSymbolicLink() ? realpathOfExistingPrefix(next, cache) : next;
  }
  if (cache) cache.set(absPath, real);
  return real;
}

// Bash-like expansion (verified on Node 22: `*` skips dotfiles, `.*` matches
// them). Runs from the filesystem root so absolute patterns work unchanged.
// Fail-closed: a hit count over GLOB_LIMIT throws instead of silently
// returning only the first GLOB_LIMIT matches, which would let a flood of
// generated names quietly push a real match out of the truncated set. A glob
// `fs.globSync` itself cannot evaluate (invalid pattern, read error while
// walking) is a real failure, not "no match", so it is left to propagate
// instead of being swallowed into an empty result.
function expandShellGlob(absPattern) {
  const root = path.parse(absPattern).root;
  const relative = path.relative(root, absPattern);
  const hits = fs.globSync(relative, {
    cwd: root,
    exclude: (p) => GLOB_EXCLUDE.has(path.basename(p)),
  });
  if (hits.length > GLOB_LIMIT) {
    throw new Error(`glob 확장이 ${GLOB_LIMIT}개를 넘음(${absPattern})`);
  }
  return hits.map((h) => path.join(root, h));
}

// Bash brace expansion, single level, bounded: config{,} -> config, a{b,c} -> ab ac.
// Fail-closed: over BRACE_LIMIT throws instead of silently stopping partway
// (the previous behaviour), which would quietly drop any alternative past the
// cutoff from the set that gets checked against protected entries.
function expandBraces(s) {
  const m = /\{([^{}]*)\}/.exec(s);
  if (!m) return [s];
  const head = s.slice(0, m.index);
  const tail = s.slice(m.index + m[0].length);
  const out = [];
  const alternatives = m[1].split(',');
  for (const alt of alternatives) {
    out.push(...expandBraces(head + alt + tail));
    if (out.length > BRACE_LIMIT) {
      throw new Error(`brace 확장이 ${BRACE_LIMIT}개를 넘음(${s})`);
    }
  }
  return out;
}

// One candidate string -> every absolute path it can denote: the literal
// resolution, its brace/glob expansions (shell channels only, and only when
// the candidate was not a single fully-quoted shell word — see `tokenize`),
// its symlink-resolved real path, and — when the form contains `..` — the
// symlink-aware resolution of the UNCOLLAPSED form too (see
// `realAwareResolve`), since the lexical and symlink-aware answers can differ
// and either one matching a protected entry is reason enough to deny.
function resolveCandidate(candidate, base, isShell, cache, skipExpand) {
  const variablesExpanded = isShell ? expandVariables(candidate, base) : candidate;
  const forms = isShell && !skipExpand ? expandBraces(variablesExpanded) : [variablesExpanded];
  const out = new Set();
  for (const form of forms) {
    const abs = toAbsolute(form, base);
    const literal =
      isShell && !skipExpand && GLOB_PATTERN.test(abs) ? [abs, ...expandShellGlob(abs)] : [abs];
    for (const p of literal) {
      out.add(p);
      const real = realpathOfExistingPrefix(p, cache);
      if (real !== p) out.add(real);
    }
    if (form.includes('..')) {
      out.add(realAwareResolve(joinRaw(base, form), cache));
    }
  }
  return [...out];
}

// ------------------------------------------------------- entry patterns ----

// Glob -> regex source. `*` and `?` never cross a slash; `**/` is zero or more
// directories; `**` elsewhere matches anything.
function globToRegexSource(glob) {
  let re = '';
  let index = 0;
  while (index < glob.length) {
    if (glob.startsWith('**/', index)) {
      re += '(?:.*/)?';
      index += 3;
      continue;
    }
    if (glob.startsWith('**', index)) {
      re += '.*';
      index += 2;
      continue;
    }
    const c = glob[index++];
    if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/, String.raw`\$&`);
  }
  return re;
}

// ~/x home, /x absolute, ./x project root (fixed — never the shell cwd),
// bare pattern = any depth. As in gitignore, a pattern matches the path it
// names AND everything below it, so `~/.ssh`, `~/.ssh/` and `~/.ssh/**` are
// equivalent — a directory entry can't be accidentally narrowed to the
// directory node alone by leaving off `/**`.
const BELOW = '(?:/.*)?';
function compileEntry(entry, index) {
  if (typeof entry.path !== 'string' || !entry.path) throw new Error(`entries[${index}].path 누락`);
  if (!Array.isArray(entry.block) || entry.block.some((b) => !CATEGORIES.has(b))) {
    throw new Error(`entries[${index}].block 은 read/write/bash 배열이어야 함`);
  }
  const expanded = expandVariables(entry.path, PROJECT_ROOT)
    .replace(/\/+$/, '')
    .replace(/\/\*\*$/, '');
  let regex;
  let isAnchored = true;
  let absPattern;
  if (path.isAbsolute(expanded)) absPattern = expanded;
  else if (expanded.startsWith('./')) absPattern = path.join(PROJECT_ROOT, expanded.slice(2));
  if (absPattern) regex = new RegExp(`^${globToRegexSource(absPattern)}${BELOW}$`, 's');
  else {
    regex = new RegExp(`^(?:.*/)?${globToRegexSource(expanded)}${BELOW}$`, 's');
    isAnchored = false;
  }
  // Literal directory prefix of an anchored pattern (up to its first wildcard),
  // used by the ancestor rule. Unanchored patterns have no fixed location.
  let prefix;
  if (absPattern) {
    const wild = absPattern.search(GLOB_PATTERN);
    prefix = wild < 0 ? absPattern : absPattern.slice(0, absPattern.lastIndexOf('/', wild));
  }
  const isRequireExistingShellPath = !isAnchored && !entry.path.includes('/');
  return {
    ...entry,
    regex,
    anchored: isAnchored,
    prefix,
    requireExistingShellPath: isRequireExistingShellPath,
  };
}

function isAncestor(directory, target) {
  return directory === '/' || target.startsWith(directory.replace(/\/+$/, '') + '/');
}

// Which tree-walking commands appear, judged on each command's own arguments
// (up to the next shell operator) and the cwd in effect at that point in the
// line. For grep/rg the first non-flag argument is the pattern; with no
// further operand they default to that cwd.
function readerAt(spec, tokens, baseAt, at) {
  if (!spec.cmds.includes(tokens[at])) return;
  const tail = tokens.slice(at + 1);
  const boundary = tail.findIndex((token) => OPERATORS.has(token));
  const arguments_ = boundary === -1 ? tail : tail.slice(0, boundary);
  if (spec.flag && arguments_.every((token) => !spec.flag.test(token))) return;
  const operands = arguments_.filter((token) => !token.startsWith('-'));
  return {
    name: spec.name,
    kind: spec.kind,
    operands,
    base: baseAt[at],
    needsCwd: Boolean(spec.implicitCwd) && operands.length <= 1,
  };
}

function recursiveReaders(tokens, baseAt) {
  const found = [];
  for (const spec of RECURSIVE_READERS) {
    for (let at = 0; at < tokens.length; at += 1) {
      const reader = readerAt(spec, tokens, baseAt, at);
      if (reader) found.push(reader);
    }
  }
  return found;
}

function loadEntries() {
  return loadPolicy(CONFIG_PATH).map((entry, index) => compileEntry(entry, index));
}

function matchEntry(abs, category, entries, isShell) {
  for (const entry of entries) {
    if (!entry.block.includes(category) || !entry.regex.test(abs)) continue;
    // Only bare filename patterns need the existence guard against symbols.
    // Explicit path patterns such as **/.secret/** must also stop creation
    // of a protected path, before either its parent or the file exists.
    if (isShell && entry.requireExistingShellPath && !fs.existsSync(abs)) continue;
    return entry;
  }
}

// ------------------------------------------------------ shell tokenizing ----

function shellCandidates(command, liveCwd) {
  return collectShellCandidates(command, liveCwd, toAbsolute);
}

// ------------------------------------------------------- classification ----

// Returns { category, candidates, bases } or undefined when the tool is not governed.
function readCandidates(toolName, toolInput, liveCwd) {
  const candidates = [toolInput.file_path, toolInput.path].filter(Boolean);
  const pattern = toolName === 'Glob' ? toolInput.pattern : toolInput.glob;
  if (pattern) candidates.push(path.resolve(liveCwd, toolInput.path || '.', pattern));
  return { category: 'read', candidates, expandGlobs: true, bases: [liveCwd] };
}
function patchCandidates(command, liveCwd) {
  const candidates = [];
  const lines = String(command || '').split('\n');
  for (const line of lines) {
    const match = APPLY_PATCH_PATH_RE.exec(line);
    if (match) candidates.push(path.resolve(liveCwd, match[1]));
  }
  return { category: 'write', candidates };
}
function serenaCandidates(toolName, toolInput, liveCwd) {
  const serena = SERENA_TOOL.exec(toolName);
  if (!serena || !serena[1].includes('serena')) return;
  const separator = serena[1].lastIndexOf('__');
  if (separator === -1) return;
  const short = serena[1].slice(separator + 2);
  if (!/^\w+$/.test(short)) return;
  let category;
  if (SERENA_READ.has(short)) category = 'read';
  if (SERENA_WRITE.has(short)) category = 'write';
  if (short === 'execute_shell_command') {
    return {
      category: 'bash',
      ...shellCandidates(String(toolInput.command || ''), liveCwd),
    };
  }
  if (!category) {
    const metadataTools = new Set([
      'activate_project',
      'get_current_config',
      'initial_instructions',
      'check_onboarding_performed',
      'onboarding',
      'list_memories',
      'read_memory',
      'write_memory',
      'edit_memory',
      'delete_memory',
      'rename_memory',
    ]);
    if (metadataTools.has(short)) return;
    deny(`[protect-paths] 미등록 Serena 도구 ${short} — 접근 분류를 등록할 때까지 차단`);
  }
  return {
    category,
    candidates: [toolInput.relative_path, toolInput.file_path, toolInput.path].filter(Boolean),
    bases: [PROJECT_ROOT],
  };
}
function classify(toolName, toolInput, liveCwd) {
  if (toolName === 'Bash') {
    return {
      category: 'bash',
      ...shellCandidates(String(toolInput.command || ''), liveCwd),
    };
  }
  if (Object.hasOwn(CODE_EXEC_TOOLS, toolName)) {
    return {
      category: 'bash',
      ...shellCandidates(String(toolInput[CODE_EXEC_TOOLS[toolName]] || ''), liveCwd),
    };
  }
  if (READ_TOOLS.has(toolName)) return readCandidates(toolName, toolInput, liveCwd);
  if (WRITE_TOOLS.has(toolName)) {
    return {
      category: 'write',
      candidates: [toolInput.file_path, toolInput.notebook_path].filter(Boolean),
      bases: [liveCwd],
    };
  }
  if (toolName === 'apply_patch') return patchCandidates(toolInput.command, liveCwd);
  return serenaCandidates(toolName, toolInput, liveCwd);
}

// ---------------------------------------------------------------- output ----

class AccessDenied extends Error {}
function deny(reason) {
  throw new AccessDenied(reason);
}

function writeDenial(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
}

function decide(raw) {
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    deny('[protect-paths] 입력 JSON 파싱 실패 — 안전을 위해 차단');
  }
  const toolName = input.tool_name || '';
  const toolInput = input.tool_input || {};
  const liveCwd = input.cwd || process.cwd();

  const cls = classify(toolName, toolInput, liveCwd);
  if (!cls || cls.candidates.length === 0) return;

  let entries;
  try {
    entries = loadEntries();
  } catch (error) {
    deny(
      `[protect-paths] 설정 파일 로드 실패(${error.message}) — 고칠 때까지 ${toolName} 차단: ${CONFIG_PATH}`,
    );
  }

  inspectCandidates(cls, entries, toolName);
}

function denyMatchedPath(abs, cls, entries, toolName, isShell) {
  const hit = matchEntry(abs, cls.category, entries, isShell);
  if (!hit) return;
  const isReadBlocked = isShell && Boolean(matchEntry(abs, 'read', entries, false));
  const hint = isShell && !isReadBlocked ? ' — 읽기만 필요하면 Read 도구를 쓰세요' : '';
  deny(
    `[protect-paths] "${hit.path}" 보호 대상(${hit.reason || '사유 미지정'}) — ${toolName} 호출 차단${hint}`,
  );
}

function inspectCandidates(cls, entries, toolName) {
  const isShell = cls.category === 'bash';
  const bases = cls.bases || [PROJECT_ROOT];
  const realpathCache = new Map();
  for (const candidate of cls.candidates) {
    const skipExpand = isShell && cls.quotedCandidates.has(candidate);
    for (const base of bases) {
      const paths = resolveCandidate(
        candidate,
        base,
        isShell || cls.expandGlobs,
        realpathCache,
        skipExpand,
      );
      for (const abs of paths) denyMatchedPath(abs, cls, entries, toolName, isShell);
    }
  }
  if (isShell) denyRecursiveReach(cls, entries, toolName, realpathCache);
}

// Ancestor rule: a tree-walking command (grep -r, tar, cp -r, ...) aimed at a
// folder above an anchored protected path would read it without ever naming
// it. Only that command's own operands count — a `cd /project` earlier in the
// same line names the project root but does not make `tar czf x.tgz dist/`
// walk it. Only anchored entries have a fixed location to compare against.
//
// Each resolved directory keeps a reference to the specific reader that
// produced it (first one wins on a collision), so the deny message below
// names the command that actually reaches the protected path and gives it
// matching advice — not just the first reader spec in RECURSIVE_READERS,
// which earlier picked `readers[0]` regardless of which reader's own operand
// resolved into the ancestor match.
function inspectDirectoryMetadata(candidate) {
  try {
    const physical = fs.realpathSync(candidate);
    return { physical, stat: fs.statSync(physical) };
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return;
    throw error;
  }
}

function checkTraversalBudget(budget, pendingCount = 0) {
  if (budget.count + pendingCount > RECURSIVE_SCAN_LIMIT || Date.now() > budget.deadline) {
    throw new Error(
      '재귀 보호 경로 검사 한도 초과 — 대상을 더 작은 폴더로 지정하세요. 느린 파일시스템은 훅 환경의 PROTECT_PATHS_SCAN_MS(최대 10000)를 조정하세요',
    );
  }
}

function enqueueChildren(candidate, physical, ancestors, pending, budget) {
  if (ancestors.has(physical)) {
    throw new Error('재귀 보호 경로 검사 중 순환 심링크 발견 — 안전을 위해 차단');
  }
  const nextAncestors = new Set(ancestors).add(physical);
  const handle = fs.opendirSync(candidate);
  try {
    let child;
    while ((child = handle.readSync())) {
      checkTraversalBudget(budget, pending.length + 1);
      pending.push({
        candidate: path.join(candidate, child.name),
        ancestors: nextAncestors,
      });
    }
  } finally {
    handle.closeSync();
  }
}

function findProtectedDescendant(directory, entries, budget) {
  const pending = [{ candidate: directory, ancestors: new Set() }];
  while (pending.length > 0) {
    const { candidate, ancestors } = pending.pop();
    budget.count++;
    checkTraversalBudget(budget);
    const namedHit = matchEntry(candidate, 'bash', entries, false);
    if (namedHit) return namedHit;
    const metadata = inspectDirectoryMetadata(candidate);
    if (!metadata) continue;
    const { physical, stat } = metadata;
    const resolvedHit = matchEntry(physical, 'bash', entries, false);
    if (resolvedHit) return resolvedHit;
    if (stat.isDirectory()) enqueueChildren(candidate, physical, ancestors, pending, budget);
  }
}

function collectDirectoryReaders(readers, cls, cache) {
  const directoryReaders = new Map();
  for (const reader of readers) {
    const directories = new Set();
    for (const operand of reader.operands) {
      const skipExpand = cls.quotedCandidates.has(operand);
      const paths = resolveCandidate(operand, reader.base, true, cache, skipExpand);
      for (const absolute of paths) directories.add(absolute);
    }
    if (reader.needsCwd) directories.add(reader.base);
    for (const directory of directories) {
      if (!directoryReaders.has(directory)) directoryReaders.set(directory, reader);
    }
  }
  return directoryReaders;
}

function denyRecursiveReach(cls, entries, toolName, cache) {
  const readers = recursiveReaders(cls.tokens, cls.baseAt);
  if (readers.length === 0) return;
  const directoryReaders = collectDirectoryReaders(readers, cls, cache);
  const bashEntries = entries.filter((entry) => entry.block.includes('bash'));
  const budget = { count: 0, deadline: Date.now() + traversalTimeout() };
  for (const [directory, reader] of directoryReaders) {
    let hit = bashEntries.find((entry) => entry.prefix && isAncestor(directory, entry.prefix));
    if (!hit && bashEntries.length > 0)
      hit = findProtectedDescendant(directory, bashEntries, budget);
    if (!hit) continue;
    const advice =
      reader.kind === 'search'
        ? 'rg(숨김·gitignore 제외) 를 쓰거나 하위 폴더를 지정하세요'
        : '보호 경로를 제외하거나 하위 폴더를 지정하세요';
    deny(
      `[protect-paths] ${reader.name} 가 "${directory}" 아래를 재귀 탐색하면 보호 경로 "${hit.path}"(${hit.reason || '사유 미지정'}) 에 닿음 — ${toolName} 호출 차단. ${advice}`,
    );
  }
}

function main() {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    raw += chunk;
  });
  process.stdin.on('end', () => {
    try {
      decide(raw);
    } catch (error) {
      writeDenial(
        error instanceof AccessDenied
          ? error.message
          : `[protect-paths] 훅 내부 오류(${error.message}) — 안전을 위해 차단`,
      );
    }
  });
}

main();
