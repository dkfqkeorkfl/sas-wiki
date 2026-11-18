// @vitest-environment node
//
// 옛 ESM 확장자 참조 부재 가드 + 예외 양방향 (LX0~LX6)
//
// ── 이 파일이 존재하는 이유 ─────────────────────────────────────────────────────────────────
// 저장소는 TypeScript 로 전환했고, 옛 ESM 확장자 파일은 부모 저장소가 띄우는 진입점 껍데기 셋만 남았다.
// 주석·제목·픽스처 이름에도 옛 파일 이름(`helpers/…`, `feed.…`, `*.test.…`)이 남지 않아야 한다.
// 실행되지 않는 글도 검사해 다음 사람이 없는 파일을 따라가지 않게 한다.
//
// ── 판정 규칙 ───────────────────────────────────────────────────────────────────────────────
//   · 범위: 추적(과 무시되지 않은 미추적) 파일 중 `scripts/`, `harness/wiki-documents/`,
//     `harness/test-utils/`, `.github/`, `.husky/`(`.husky/_` 제외), 루트의 `README.md`·`AGENTS.md`·
//     `package.json`·`tsconfig.json`·`vitest*.config.ts`·`eslint*.config.ts`. `docs/`·`wiki/`·서브모듈·
//     `harness/common-*` 는 밖이다.
//   · 대상: 범위 안 파일의 **모든 줄**(주석 포함)과 **파일 경로 자체**에서 옛 확장자 토큰(점 + 확장자 +
//     단어 경계). 경로 매치는 줄 번호 0 으로 적는다.
//   · 목표는 「등록된 예외 밖 0건 + 예외의 양방향 강제」다(legacySweep 과 같은 구조).
//
// ── 케이스 ──────────────────────────────────────────────────────────────────────────────────
//   LX0  코퍼스 비공허 — 범위가 실제 파일을 담고, 범위 밖은 담지 않는다
//   LX1  예외 밖 0건(과다 방향) — 주석·제목·픽스처 이름까지 검사한다
//   LX2  죽은 예외(과소 방향) — 모든 예외가 실제로 줄을 면제하고 존재 이유가 관측된다
//   LX3  죽은 예외 판정의 감도 — 아무것도 면제하지 않는 엔트리를 죽은 예외로 집어낸다
//   LX4  정확 경로 — 예외 경로는 추적 목록에 실재하고 glob 을 담지 않는다
//   LX5  자기 참조 회피 — 이 파일 자신에는 토큰이 0건이다(토큰을 조각으로 잇는다)
//   LX6  스캐너 감도 — 임시 저장소의 참조 1건과 경로 1건을 잡고, 범위 밖·정상 파일은 잡지 않는다
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { cleanup, commit, initVault } from '../test-utils/tmpGitVault.ts'
import { listTracked, scanTracked } from '../test-utils/trackedScan.ts'

import type { TrackedHit } from '../test-utils/trackedScan.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..')
const SELF_PATH = path
  .relative(REPO_ROOT, fileURLToPath(import.meta.url))
  .split(path.sep)
  .join('/')

/**
 * 옛 확장자. 이 파일이 스스로 걸리지 않도록 조각을 이어 만든다(LX5 가 0건을 확인한다). 이 파일의
 * 다른 모든 곳은 이 상수에서 파생해 쓴다.
 */
const EXT = ['m', 'js'].join('')
const LEGACY_EXT_RE = new RegExp(String.raw`\.${EXT}\b`, 'u')
const withExtension = (base: string) => `${base}.${EXT}`

/** 부모 저장소가 자식 프로세스로 띄우는 진입점 껍데기 셋(`scripts/<name>.<옛 확장자>`). */
const SHELL_NAMES = ['summary', 'feeds', 'wiki'] as const
const shellPath = (name: string) => `scripts/${withExtension(name)}`
const shellsExist = () =>
  SHELL_NAMES.every((name) => existsSync(path.join(REPO_ROOT, shellPath(name))))

const ROOT_FILES = new Set(['README.md', 'AGENTS.md', 'package.json', 'tsconfig.json'])
const SCOPE_DIRS = ['scripts/', 'harness/wiki-documents/', 'harness/test-utils/', '.github/']

/** 가드 범위. 경로는 저장소 루트 기준 `/` 구분 상대 경로다. */
function inScope(rel: string) {
  if (SCOPE_DIRS.some((dir) => rel.startsWith(dir))) return true
  if (rel.startsWith('.husky/')) return !rel.startsWith('.husky/_/')
  if (ROOT_FILES.has(rel)) return true
  return /^vitest[^/]*\.config\.ts$/u.test(rel) || /^eslint[^/]*\.config\.ts$/u.test(rel)
}

interface ScanResult {
  /** 경로 매치(줄 0)와 내용 매치를 합친 것. 예외 미적용. */
  hits: TrackedHit[]
  scannedFiles: number
  scannedLines: number
  scope: string[]
}

/** `repoRoot` 의 범위 안 파일을 경로와 내용 모두 캔다. 예외는 적용하지 않는다. */
function scanLegacyExtension(repoRoot: string): ScanResult {
  const { files } = listTracked(repoRoot)
  const scope = files.filter((file) => inScope(file))
  const pathHits = scope
    .filter((rel) => LEGACY_EXT_RE.test(rel))
    .map((rel) => ({ line: 0, path: rel, text: rel }))
  const content = scanTracked({ files: scope, pattern: LEGACY_EXT_RE, repoRoot })
  return {
    hits: [...pathHits, ...content.hits],
    scannedFiles: content.scannedFiles,
    scannedLines: content.scannedLines,
    scope,
  }
}

function readLines(rel: string) {
  return readFileSync(path.join(REPO_ROOT, rel), 'utf8').split('\n')
}

/** deadValues 가드의 `it('MD2:…')` 블록 줄 범위(1-based, 양끝 포함). 못 찾으면 `null`. */
function md2BlockRange(lines: readonly string[]) {
  return blockRange(lines, "it('MD2:", (line) => line === '  })')
}

/** `startText` 를 담은 줄부터 `isEnd` 가 참인 첫 줄까지의 범위(1-based, 양끝 포함). */
function blockRange(lines: readonly string[], startText: string, isEnd: (line: string) => boolean) {
  const start = lines.findIndex((line) => line.includes(startText))
  if (start === -1) return null
  const end = lines.findIndex((line, index) => index > start && isEnd(line))
  return end === -1 ? null : { end: end + 1, start: start + 1 }
}

const within = (hit: TrackedHit, range: { end: number; start: number } | null) =>
  range !== null && hit.line >= range.start && hit.line <= range.end

// ────────────────────────────────────────────────────────────────────────────────────────────
// 예외 레지스트리 — 판정 권위는 여기 하나뿐이다. 각 엔트리는 4요소를 갖는다:
//   ① `path`     정확 경로(glob 금지, LX4)
//   ② `covers`   그 파일 안에서 면제되는 줄(파일 통째 면제 금지). 경로 매치는 줄 0 이다
//   ③ `why`      왜 이것은 정리 대상이 아닌가
//   ④ `liveness` 그 예외가 여전히 필요함을 독립적으로 관측하는 방법(죽으면 LX2 red)
// 한 경로에 엔트리가 여럿일 수 있다(README 처럼 서로 다른 이유의 줄이 한 파일에 있을 때).
// ────────────────────────────────────────────────────────────────────────────────────────────
interface ScanException {
  covers: (hit: TrackedHit, lines: readonly string[]) => boolean
  id: string
  liveness: (lines: readonly string[]) => boolean
  path: string
  why: string
}

/** 주석·빈 줄만 걷어낸 코드가 정본과 동일해야 껍데기 예외를 유지한다. */
function isThinShell(lines: readonly string[], name: string) {
  // JavaScript 의 줄 끝은 LF 만이 아니다(CR·U+2028·U+2029). 그 뒤의 실행문이 앞 줄 주석에 숨지 않게
  // 줄 끝 문자 전부로 다시 나눈 뒤 판정한다.
  const physical = lines.flatMap((line) => line.split(/\r\n|[\n\r\u{2028}\u{2029}]/u))
  const code = physical.flatMap((line) => {
    const trimmed = line.trim()
    return trimmed.length === 0 || trimmed.startsWith('//') ? [] : trimmed
  })
  // summary 는 동기 호출만 있고, 나머지는 실행기 선언과 오류 처리를 함께 둔다.
  const expected = [
    ...(name === 'summary' ? [] : ['#!/usr/bin/env node']),
    `import { main } from './${name}.ts'`,
    ...(name === 'summary'
      ? ['main()']
      : [
          'try {',
          '  await main()',
          '} catch (error) {',
          '  console.error(error instanceof Error ? error.message : String(error))',
          '  process.exit(1)',
          '}',
        ]),
  ].map((line) => line.trim())
  return code.length === expected.length && code.every((line, index) => line === expected[index])
}

const shellExceptions: ScanException[] = SHELL_NAMES.map((name) => ({
  covers: (hit) => hit.line === 0,
  id: `M-shell-${name}`,
  // 껍데기가 여전히 `.ts` 진입점의 main 을 부르는 얇은 파일이다.
  liveness: (lines) => isThinShell(lines, name),
  path: shellPath(name),
  why: '부모 저장소 개발 서버가 이 경로를 자식 프로세스로 띄우므로 파일 이름 자체가 계약이다.',
}))

const SHELL_MENTION_RE = new RegExp(
  String.raw`(?:${SHELL_NAMES.join('|')}|\{${SHELL_NAMES.join(',')}\})\.${EXT}\b|\.${EXT} 껍데기`,
  'u',
)

// 공용 진입 도우미 테스트가 쓰는 껍데기 이름만 면제한다: 실제 feeds 껍데기·임시 shell 픽스처·껍데기 서술.
const CLI_ENTRY_SHELL_RE = new RegExp(
  String.raw`(?:<이름>|feeds|shell)\.${EXT}\b|\.${EXT} 껍데기`,
  'u',
)

const README_SHELL_SECTION = `**부모가 쓰는 \`.${EXT}\` 진입점**`

const EXCEPTIONS: ScanException[] = [
  ...shellExceptions,
  {
    covers: (hit) => SHELL_MENTION_RE.test(hit.text),
    id: 'M-shell-contract',
    liveness: (lines) =>
      shellsExist() && lines.filter((line) => line.includes('legacy: new URL(')).length === 3,
    path: 'scripts/__tests__/cli.migration.test.ts',
    why: '껍데기 경로가 부모 계약대로 동작하는지 검사하는 테스트라 그 경로를 이름으로 부른다.',
  },
  {
    covers: (hit, lines) =>
      within(
        hit,
        blockRange(lines, README_SHELL_SECTION, (l) => l === ''),
      ),
    id: 'M-readme-shells',
    liveness: (lines) => shellsExist() && lines.some((line) => line.includes(README_SHELL_SECTION)),
    path: 'README.md',
    why: '부모가 쓰는 껍데기 진입점을 설명하는 절이다. 껍데기가 남는 동안 사실이다.',
  },
  {
    covers: (hit) => hit.text.includes('lint-staged') && hit.text.includes(`\`.${EXT}\``),
    id: 'M-readme-lint-staged',
    liveness: () => {
      // lint-staged 코드 glob 이 옛 확장자를 담는 동안(껍데기가 남는 동안) README 설명도 그대로 맞다.
      const pkg: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'))
      const config =
        typeof pkg === 'object' && pkg !== null && 'lint-staged' in pkg ? pkg['lint-staged'] : null
      const globs = typeof config === 'object' && config !== null ? Object.keys(config) : []
      return shellsExist() && globs.some((glob) => glob.includes(EXT))
    },
    path: 'README.md',
    why: '커밋 훅이 처리하는 확장자 목록을 설명한다. lint-staged glob 이 껍데기 확장자를 담는 동안 사실이다.',
  },
  {
    covers: (hit, lines) =>
      within(
        hit,
        blockRange(lines, "name: 'sas-wiki/legacy-shells'", (line) => line === '  },'),
      ),
    id: 'M-eslint-shells',
    liveness: (lines) =>
      shellsExist() && lines.some((line) => line.includes("name: 'sas-wiki/legacy-shells'")),
    path: 'eslint.config.ts',
    why: '껍데기 파일에 타입 인식 린트를 끄는 설정 블록이다. 껍데기가 남는 동안 필요하다.',
  },
  {
    covers: (hit) => CLI_ENTRY_SHELL_RE.test(hit.text),
    id: 'M-cli-entry-shell',
    liveness: (lines) => shellsExist() && lines.some((line) => line.includes(`shell.${EXT}`)),
    path: 'scripts/lib/__tests__/cliEntry.test.ts',
    why: '직접 실행 가드가 껍데기 경유 실행에서 main 을 다시 부르지 않는지 검사하므로 껍데기 파일을 이름으로 만든다.',
  },
  {
    covers: (hit, lines) => within(hit, md2BlockRange(lines)),
    id: 'M-dead-values-md2',
    liveness: (lines) => {
      const range = md2BlockRange(lines)
      const orphans = lines
        .slice(range === null ? 0 : range.start - 1, range === null ? 0 : range.end)
        .flatMap((line) => /'(scripts\/[^']+)'/u.exec(line)?.slice(1) ?? [])
        .filter((rel) => LEGACY_EXT_RE.test(rel))
      return orphans.length > 0 && orphans.every((rel) => !existsSync(path.join(REPO_ROOT, rel)))
    },
    path: 'scripts/__tests__/deadValues.guard.source-scan.test.ts',
    why: '지운 모듈의 옛 확장자 테스트 파일이 되살아나지 않았음을 단언한다. 부재 단언은 표적을 이름으로 적는다.',
  },
]

/** 예외를 적용해 남은 위반과 엔트리별 면제 건수를 돌려준다. */
function applyExceptions(
  hits: readonly TrackedHit[],
  registry: readonly ScanException[] = EXCEPTIONS,
) {
  const removedById = new Map(registry.map((entry) => [entry.id, 0]))
  const remaining: TrackedHit[] = []
  const linesCache = new Map<string, string[]>()
  const linesOf = (rel: string) => {
    const cached = linesCache.get(rel)
    if (cached !== undefined) return cached
    const lines = readLines(rel)
    linesCache.set(rel, lines)
    return lines
  }
  for (const hit of hits) {
    const entry = registry.find(
      (candidate) => candidate.path === hit.path && candidate.covers(hit, linesOf(hit.path)),
    )
    if (entry === undefined) {
      remaining.push(hit)
      continue
    }
    removedById.set(entry.id, (removedById.get(entry.id) ?? 0) + 1)
  }
  return { remaining, removedById }
}

/** 면제 0건이거나 존재 이유가 관측되지 않는 엔트리. */
function deadExceptions(hits: readonly TrackedHit[], registry: readonly ScanException[]) {
  const { removedById } = applyExceptions(hits, registry)
  return registry
    .filter((entry) => removedById.get(entry.id) === 0 || !entry.liveness(readLines(entry.path)))
    .map((entry) => entry.id)
}

/** 위반 요약용 폴더 이름. `scripts/`·`harness/` 는 두 단계까지, 그 밖은 첫 단계, 루트 파일은 그 이름. */
function folderOf(rel: string) {
  const parts = rel.split('/')
  if (parts.length > 2 && (parts[0] === 'scripts' || parts[0] === 'harness')) {
    return `${parts.slice(0, 2).join('/')}/`
  }
  return parts.length > 1 ? `${String(parts[0])}/` : rel
}

/** 위반을 폴더별 건수와 `경로:줄` 목록으로 적고 고치는 법을 지목한다. */
function formatViolations(hits: readonly TrackedHit[]) {
  const byFolder = new Map<string, number>()
  for (const hit of hits) {
    const folder = folderOf(hit.path)
    byFolder.set(folder, (byFolder.get(folder) ?? 0) + 1)
  }
  return [
    `옛 확장자 참조 ${String(hits.length)}건 — 등록된 예외 밖이다.`,
    '폴더별:',
    ...[...byFolder]
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([folder, count]) => `  ${folder} ${String(count)}`),
    '목록:',
    ...hits.map((hit) => `  - ${hit.path}:${String(hit.line)}  ${hit.text.slice(0, 160)}`),
    '  → 두 갈래 중 하나를 고른다:',
    '     (a) 옛 파일 이름이면 현재 경로(.ts 등)로 바꾸거나, 이름이 필요 없는 문장이면 이름을 뺀다.',
    '     (b) 옛 확장자를 이름으로 부를 수밖에 없는 자리면 예외 레지스트리에 4요소를 채워 등재한다.',
  ].join('\n')
}

describe('옛 확장자 가드 — 코퍼스 비공허 (LX0)', () => {
  it('LX0: 범위가 실제 파일을 담고, 범위 밖 경로는 담지 않는다', () => {
    const scan = scanLegacyExtension(REPO_ROOT)

    // 하한은 리터럴이다(실측 231 파일). 범위를 유도값으로 적으면 범위가 비어도 함께 0 이 된다.
    expect(scan.scope.length).toBeGreaterThanOrEqual(200)
    expect(scan.scannedLines).toBeGreaterThan(10_000)
    for (const known of [
      'README.md',
      'AGENTS.md',
      'package.json',
      'tsconfig.json',
      'vitest.config.ts',
      'eslint.config.ts',
      '.husky/pre-push',
      '.github/workflows/ci.yml',
      'scripts/lib/feed.ts',
      'harness/test-utils/vitestProbe.ts',
      'harness/wiki-documents/documentRules.ts',
      shellPath('summary'),
    ]) {
      expect(scan.scope, `${known} 가 범위에 없다`).toContain(known)
    }
    const outside = scan.scope.filter(
      (rel) =>
        rel.startsWith('docs/') ||
        rel.startsWith('wiki/') ||
        rel.startsWith('harness/common-') ||
        rel.startsWith('.husky/_/') ||
        rel.startsWith('sas-devc/'),
    )
    expect(outside).toEqual([])
  })
})

describe('옛 확장자 가드 — 예외 밖 0건 (LX1)', () => {
  it('LX1: 등록된 예외 밖에 옛 확장자 참조가 0건이다', () => {
    const scan = scanLegacyExtension(REPO_ROOT)
    expect(scan.hits.length).toBeGreaterThan(0)

    const { remaining } = applyExceptions(scan.hits)

    expect(
      remaining.map((hit) => `${hit.path}:${String(hit.line)}`),
      formatViolations(remaining),
    ).toEqual([])
  })
})

describe('옛 확장자 가드 — 예외 양방향 (LX2·LX3·LX4)', () => {
  it('LX2: 모든 예외가 실제로 줄을 면제하고 존재 이유가 관측된다', () => {
    const scan = scanLegacyExtension(REPO_ROOT)
    const { removedById } = applyExceptions(scan.hits)
    // 블록 범위 파싱이 조용히 무너지면 면제 0건으로만 드러나므로, 알려진 마커를 직접 확인한다.
    expect(
      md2BlockRange(readLines('scripts/__tests__/deadValues.guard.source-scan.test.ts')),
    ).not.toBeNull()
    expect(
      blockRange(readLines('README.md'), README_SHELL_SECTION, (line) => line === ''),
    ).not.toBeNull()
    expect(
      blockRange(
        readLines('eslint.config.ts'),
        "name: 'sas-wiki/legacy-shells'",
        (line) => line === '  },',
      ),
    ).not.toBeNull()
    expect(removedById.values().reduce((sum, count) => sum + count, 0)).toBeGreaterThan(0)

    const dead = deadExceptions(scan.hits, EXCEPTIONS)

    expect(
      dead,
      `죽은 예외 ${dead.join(', ')} — 면제하는 줄이 없거나 존재 이유가 사라졌다. 예외 목록에서 지워라.`,
    ).toEqual([])
  })

  it('LX3: 아무 줄도 면제하지 않거나 존재 이유가 없는 엔트리를 죽은 예외로 집어낸다', () => {
    const scan = scanLegacyExtension(REPO_ROOT)
    const unused: ScanException = {
      covers: () => true,
      id: 'probe-unused',
      liveness: () => true,
      path: 'AGENTS.md',
      why: 'AGENTS.md 에는 옛 확장자 참조가 없으므로 이 엔트리는 아무것도 면제하지 않는다.',
    }
    const groundless: ScanException = {
      covers: (hit) => hit.path === 'eslint.config.ts',
      id: 'probe-groundless',
      liveness: () => false,
      path: 'eslint.config.ts',
      why: '줄은 면제하지만 존재 이유가 관측되지 않는 엔트리다.',
    }

    expect(deadExceptions(scan.hits, [unused, groundless])).toEqual([
      'probe-unused',
      'probe-groundless',
    ])
  })

  it('LX3: 껍데기가 정본 밖의 코드를 가지면 예외가 죽는다', () => {
    const entry = shellExceptions.find((candidate) => candidate.id === 'M-shell-summary')
    if (entry === undefined) throw new Error('summary 껍데기 예외가 없다')
    const hit = { line: 0, path: entry.path, text: entry.path }
    const deadFor = (lines: readonly string[]) =>
      deadExceptions([hit], [{ ...entry, liveness: () => entry.liveness(lines) }])
    const clean = ["import { main } from './summary.ts'", 'main()']
    expect(deadFor(clean)).toEqual([])

    for (const lines of [
      [...clean, "import './other.ts'"],
      [...clean, "require('./other.ts')"],
      [...clean, "void import('./other.ts')"],
      ["import { main } from './feeds.ts'", 'main()'],
      ["import main from './summary.ts'", 'main()'],
      ["import { main, extra } from './summary.ts'", 'main()'],
      // 내장 모듈 이름은 조각으로 잇는다. scripts 소스에 그 지정자가 나오면 deadValues MD3 가 잡는다.
      [...clean, `process.getBuiltinModule('${['node', 'crypto'].join(':')}')`],
      [...clean, "console.log('추가 코드')"],
      // 주석 뒤 LF 가 아닌 줄 끝 문자로 이어 붙인 실행문도 코드로 본다.
      ...['\r', '\u{2028}', '\u{2029}'].map((terminator) => [
        ...clean,
        `// 안내${terminator}console.log('숨긴 코드')`,
      ]),
    ]) {
      expect(deadFor(lines), lines.join('\n')).toEqual([entry.id])
    }
  })

  it('LX4: 모든 예외 경로가 추적 목록에 실재하는 정확 경로이고 사유·liveness 를 갖는다', () => {
    const tracked = new Set(listTracked(REPO_ROOT).files)

    expect(EXCEPTIONS.length).toBeGreaterThanOrEqual(6)
    expect(new Set(EXCEPTIONS.map((entry) => entry.id)).size).toBe(EXCEPTIONS.length)
    for (const entry of EXCEPTIONS) {
      expect(tracked.has(entry.path), `${entry.id}: 경로가 추적 목록에 없다`).toBe(true)
      expect(entry.path, `${entry.id}: glob 메타문자 금지`).not.toMatch(/[*?[\]{}]/u)
      expect(inScope(entry.path), `${entry.id}: 범위 밖 경로를 면제할 이유가 없다`).toBe(true)
      expect(entry.why.length, `${entry.id}: 사유가 비어 있다`).toBeGreaterThan(10)
    }
  })
})

describe('옛 확장자 가드 — 자기 참조 회피와 스캐너 감도 (LX5·LX6)', () => {
  it('LX5: 이 가드 파일 자신에는 옛 확장자 토큰이 없다', () => {
    const { hits } = scanTracked({
      files: [SELF_PATH],
      pattern: LEGACY_EXT_RE,
      repoRoot: REPO_ROOT,
    })

    expect(SELF_PATH).toBe('scripts/__tests__/legacyExtension.guard.source-scan.test.ts')
    expect(inScope(SELF_PATH)).toBe(true)
    expect(hits).toEqual([])
  })

  it('LX6: 범위 안의 참조 1건과 옛 확장자 파일 1개를 잡고, 정상 파일·범위 밖은 잡지 않는다', () => {
    // 감도 증명은 임시 저장소에서만 한다. 실제 저장소는 읽기만 한다.
    const vault = initVault()
    try {
      const write = (rel: string, text: string) => {
        mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true })
        writeFileSync(path.join(vault, rel), text)
      }
      write('scripts/clean.ts', "export const clean = 'ok'\n")
      write('scripts/offender.ts', `// 옛 도우미는 ${withExtension('helpers/old')} 에 있었다\n`)
      write(withExtension('scripts/legacy'), 'export {}\n')
      write('docs/out-of-scope.md', `${withExtension('scripts/old')} 는 범위 밖이다\n`)
      write('harness/common-ts/out.ts', `// ${withExtension('out')}\n`)
      commit(vault, 'chore: 감도 픽스처')

      const scan = scanLegacyExtension(vault)

      expect(scan.hits.map((hit) => `${hit.path}:${String(hit.line)}`)).toEqual([
        `${withExtension('scripts/legacy')}:0`,
        'scripts/offender.ts:1',
      ])
      const message = formatViolations(scan.hits)
      expect(message).toContain('scripts/offender.ts:1')
      expect(message).toContain('scripts/ 2')
      expect(message).toContain('예외 레지스트리')
    } finally {
      cleanup(vault)
    }
  })
})
