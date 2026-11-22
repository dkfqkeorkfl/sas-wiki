// @vitest-environment node
//
// 바꾸거나 없앤 이름이 다시 쓰이지 않는지 지키는 가드.
//
// ── 이 파일이 존재하는 이유 ─────────────────────────────────────────────────────────────────
// 두 스키마와 리포트 로그의 이름을 내용이 드러나게 바꿨다.
//   · 문서 맨 위 frontmatter 규칙 스키마: 옛 이름은 내용을 말하지 못했고 wiki 응답 스키마와 헷갈렸다
//     → `wiki-frontmatter.schema.json`
//   · 문서 검사 리포트 스키마: 옛 이름은 무엇의 보고인지 말하지 않았다 → `wiki-validation-report.schema.json`
//   · 리포트 로그 파일: 옛 이름에 summary 가 들어 있었지만 summary 응답과 무관하다
//     → `logs/wiki-validation-report.<env>.{json,txt}`
// 내부 HTML 본문 페이로드는 대체 없이 없앴다. wiki CLI 가 마크다운 원문을 주고 상류가 직접 렌더한다.
//   · 그 페이로드의 스키마 파일과 페이로드 파일 이름 → 삭제됨(대체 이름 없음)
// 옛 이름은 실행되지 않는 주석·문서에 남아도 어떤 테스트도 실패하지 않는다. 그러면 다음 사람이 없는
// 파일을 찾거나 옛 이름으로 새 코드를 쓴다. 그래서 코드·테스트·README·계약 파일 전체에서 옛 이름을 막는다.
//
// ── 판정 규칙 ───────────────────────────────────────────────────────────────────────────────
//   · 범위: 추적(과 무시되지 않은 미추적) 파일 중 `scripts/`, `harness/wiki-documents/`,
//     `harness/test-utils/`, `harness/enforce/`, `.github/`, `.husky/`(`.husky/_` 제외), 루트의
//     `README.md`·`AGENTS.md`·`package.json`·`tsconfig.json`·설정 파일(`*.config.ts`).
//     `docs/`(작업 문서·메모리)·`wiki/`·서브모듈·공용 하네스 설치본은 밖이다.
//   · 대상: 범위 안 파일의 모든 줄(주석 포함)과 파일 경로 자체. 경로 매치는 줄 번호 0 으로 적는다.
//   · 경계: 새 이름과 겹치는 부분 문자열은 잡지 않는다. 폴더 `wiki-documents`, 새 리포트 스키마
//     이름 안의 리포트 스키마 조각, 새 로그 이름은 위반이 아니다(감도 케이스가 확인한다).
//     없앤 본문 스키마·페이로드 파일은 정확한 파일 이름만 잡는다. 피드의 `body` 필드, 마크다운 본문,
//     `body` 가 들어간 일반 식별자는 위반이 아니다.
//   · 예외는 두지 않는다. 이 파일 자신도 옛 이름을 조각으로 이어 만들어 스스로 걸리지 않는다.
import { mkdirSync, writeFileSync } from 'node:fs'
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

/** 옛 이름 조각. 이 파일이 스스로 걸리지 않도록 이어 붙여 만든다. */
const OLD_FRONTMATTER = ['wiki', 'doc'].join('-')
const OLD_REPORT_SCHEMA = ['report', 'schema'].join('.')
const OLD_LOG = ['summary', 'report'].join('.')
const OLD_REPORT_TITLE = ['summary', 'report'].join('_')
const OLD_FRONTMATTER_IDENTIFIER = ['wiki', 'Doc', 'Schema'].join('')
const REMOVED_BODY_SCHEMA = ['body', 'schema', 'json'].join('.')
const REMOVED_BODY_FILE = [['wiki', 'body'].join('_'), 'json'].join('.')

const escape = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)

/** 대소문자를 가리지 않는 글자 묶음. 정규식 전체 플래그 없이 한 규칙만 대소문자를 무시한다. */
const caseless = (text: string) =>
  Array.from({ length: text.length }, (_, index) => text.charAt(index))
    .map((char) =>
      /[a-z]/iu.test(char) ? `[${char.toLowerCase()}${char.toUpperCase()}]` : escape(char),
    )
    .join('')

/** 옛 이름마다 찾는 규칙과 바꿀 이름. 경계는 새 이름과 겹치지 않게 잡는다. */
const RETIRED_NAMES = [
  {
    // 앞뒤가 이름 문자(영숫자·밑줄·하이픈)가 아니어야 한다 — 폴더 `wiki-documents` 를 잡지 않는다.
    pattern: String.raw`(?<![\w-])${escape(OLD_FRONTMATTER)}(?![\w-])`,
    replacement: 'wiki-frontmatter',
  },
  {
    // 앞이 이름 문자가 아니어야 한다 — 새 이름 `wiki-validation-report.schema.json` 의 조각을 잡지 않는다.
    pattern: String.raw`(?<![\w-])${escape(OLD_REPORT_SCHEMA)}\b`,
    replacement: 'wiki-validation-report.schema',
  },
  {
    // 옛 로그 이름(점)·옛 title(밑줄)·사람용 보고서 제목(공백)·하이픈 표기를 대소문자 없이 모두 막는다.
    pattern: String.raw`\b${caseless('summary')}[ ._-]${caseless('report')}\b`,
    replacement: 'wiki-validation-report · wiki_validation_report · wiki validation report',
  },
  {
    // camelCase 식별자는 앞뒤에 다른 낱말이 붙어도 막는다(예: 읽기 함수·경로 상수). 뒤에 `Schema` 가
    // 붙어야 하므로 일반 문서를 뜻하는 식별자(`wikiDoc`·`WikiDocOptions`·`writeWikiDoc`)는 막지 않는다.
    pattern: `[wW]${escape(OLD_FRONTMATTER_IDENTIFIER.slice(1))}`,
    replacement: 'wikiFrontmatterSchema',
  },
  {
    // snake_case·UPPER_SNAKE·kebab 식별자. 앞뒤에 다른 낱말이 붙어도 막는다.
    pattern: [caseless('wiki'), caseless('doc'), caseless('schema')].join('[_-]'),
    replacement: 'wiki_frontmatter_schema',
  },
  {
    // 없앤 본문 스키마 파일. 앞이 이름 문자가 아니어야 한다 — 다른 스키마 이름의 꼬리를 잡지 않는다.
    pattern: String.raw`(?<![\w-])${escape(REMOVED_BODY_SCHEMA)}\b`,
    replacement: '삭제됨 — 대체 없음(본문은 wiki CLI 의 md 원문)',
  },
  {
    // 없앤 본문 페이로드 파일 이름. 검사 진단·주석에 남아도 막는다.
    pattern: String.raw`(?<![\w-])${escape(REMOVED_BODY_FILE)}\b`,
    replacement: '삭제됨 — 대체 없음(본문은 wiki CLI 의 md 원문)',
  },
]

const RETIRED_RE = new RegExp(RETIRED_NAMES.map((entry) => entry.pattern).join('|'), 'u')

const ROOT_FILES = new Set(['README.md', 'AGENTS.md', 'package.json', 'tsconfig.json'])
const SCOPE_DIRS = [
  'scripts/',
  'harness/wiki-documents/',
  'harness/test-utils/',
  'harness/enforce/',
  '.github/',
]

/** 가드 범위. 경로는 저장소 루트 기준 `/` 구분 상대 경로다. */
function inScope(rel: string) {
  if (SCOPE_DIRS.some((dir) => rel.startsWith(dir))) return true
  if (rel.startsWith('.husky/')) return !rel.startsWith('.husky/_/')
  if (ROOT_FILES.has(rel)) return true
  // `vitest.config.strict.ts`·`stryker.config.harness.ts` 같은 변형 설정 파일도 범위다.
  return /^[^/]+\.config(?:\.[^/]+)?\.ts$/u.test(rel)
}

/** `repoRoot` 의 범위 안 파일에서 경로와 내용의 옛 이름을 모두 찾는다. */
function scanRetiredNames(repoRoot: string) {
  const { files } = listTracked(repoRoot)
  const scope = files.filter((file) => inScope(file))
  const pathHits: TrackedHit[] = scope
    .filter((rel) => RETIRED_RE.test(rel))
    .map((rel) => ({ line: 0, path: rel, text: rel }))
  const content = scanTracked({ files: scope, pattern: RETIRED_RE, repoRoot })
  return { hits: [...pathHits, ...content.hits], scannedLines: content.scannedLines, scope }
}

/** 위반을 `경로:줄  내용` 으로 적고 바꿀 이름을 함께 알린다. */
function formatViolations(hits: readonly TrackedHit[]) {
  return [
    `바꾼 옛 이름 ${String(hits.length)}건이 남아 있다.`,
    ...hits.map((hit) => `  - ${hit.path}:${String(hit.line)}  ${hit.text.slice(0, 160)}`),
    '  → 바꿀 이름:',
    ...RETIRED_NAMES.map((entry) => `     /${entry.pattern}/ → ${entry.replacement}`),
  ].join('\n')
}

describe('바꾼 옛 이름 가드 — 코퍼스', () => {
  it('범위가 실제 파일을 담고, 작업 문서·서브모듈·공용 하네스 설치본은 담지 않는다', () => {
    const scan = scanRetiredNames(REPO_ROOT)

    expect(scan.scope.length).toBeGreaterThanOrEqual(200)
    expect(scan.scannedLines).toBeGreaterThan(10_000)
    for (const known of [
      'README.md',
      'package.json',
      'scripts/contract.json',
      'scripts/lib/artifact.ts',
      'harness/wiki-documents/documentReport.ts',
      'harness/wiki-documents/documentState.ts',
      'vitest.config.ts',
      'vitest.config.strict.ts',
      'stryker.config.harness.ts',
      SELF_PATH,
    ]) {
      expect(scan.scope, `${known} 가 범위에 없다`).toContain(known)
    }
    const outside = scan.scope.filter(
      (rel) =>
        rel.startsWith('docs/') ||
        rel.startsWith('wiki/') ||
        rel.startsWith('harness/common-') ||
        rel.startsWith('sas-devc/') ||
        rel.startsWith('.husky/_/'),
    )
    expect(outside).toEqual([])
  })
})

describe('바꾼 옛 이름 가드 — 범위 안 0건', () => {
  it('코드·테스트·README·계약 파일·스키마 파일 이름에 바꾼 옛 이름이 없다', () => {
    const { hits } = scanRetiredNames(REPO_ROOT)

    expect(
      hits.map((hit) => `${hit.path}:${String(hit.line)}`),
      formatViolations(hits),
    ).toEqual([])
  })
})

describe('바꾼 옛 이름 가드 — 자기 참조와 감도', () => {
  it('이 가드 파일 자신에는 옛 이름이 없다', () => {
    const { hits } = scanTracked({ files: [SELF_PATH], pattern: RETIRED_RE, repoRoot: REPO_ROOT })

    expect(inScope(SELF_PATH)).toBe(true)
    expect(hits).toEqual([])
  })

  it('옛 이름은 경로·내용에서 모두 잡고, 새 이름과 겹치는 이름·범위 밖 파일은 잡지 않는다', () => {
    // 감도 증명은 임시 저장소에서만 한다. 실제 저장소는 읽기만 한다.
    const vault = initVault()
    try {
      const write = (rel: string, text: string) => {
        mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true })
        writeFileSync(path.join(vault, rel), text)
      }
      write(`scripts/schema/${OLD_FRONTMATTER}.schema.json`, '{}\n')
      write('scripts/oldFrontmatter.ts', `// 규칙은 ${OLD_FRONTMATTER}.schema.json 에 있다\n`)
      write('scripts/oldReport.ts', `load('${OLD_REPORT_SCHEMA}.json')\n`)
      write('scripts/oldLog.ts', `const file = \`logs/${OLD_LOG}.\${env}.json\`\n`)
      write('scripts/oldTitle.json', `{ "title": "${OLD_REPORT_TITLE}" }\n`)
      write('scripts/oldIdentifier.ts', `const ${OLD_FRONTMATTER_IDENTIFIER} = 1\n`)
      write(`scripts/schema/${REMOVED_BODY_SCHEMA}`, '{}\n')
      write('scripts/removedBodySchema.ts', `load('scripts/schema/${REMOVED_BODY_SCHEMA}')\n`)
      write('scripts/removedBodyFile.ts', `const files = { body: '${REMOVED_BODY_FILE}' }\n`)
      const [wiki, doc, schema] = ['wiki', 'doc', 'schema']
      const variants = {
        camelPrefixed: `load${OLD_FRONTMATTER_IDENTIFIER.replace('w', 'W')}()`,
        camelSuffixed: `${OLD_FRONTMATTER_IDENTIFIER}Path`,
        kebab: [wiki, doc, schema].join('-'),
        snake: [wiki, doc, schema].join('_'),
        spacedTitle: `${['summary', 'report'].join(' ')} 2026-01-01T00:00:00Z`,
        upperSnake: [wiki, doc, schema].join('_').toUpperCase(),
      }
      for (const [name, text] of Object.entries(variants)) {
        write(`scripts/variant-${name}.ts`, `${text}\n`)
      }
      write(
        'scripts/current.ts',
        [
          "load('wiki-frontmatter.schema.json')",
          "load('wiki-validation-report.schema.json')",
          'const file = `logs/wiki-validation-report.${env}.json`',
          "import './harness/wiki-documents/documentReport.ts'",
          'const wikiFrontmatterSchema = { title: "wiki_validation_report" }',
          "load('wiki.schema.json')",
          'const wikiDoc = writeWikiDoc(options as WikiDocOptions)',
          'const wiki_documents = loadWikiDocuments()',
          'const title = "wiki validation report"',
          'const body = feed.body ?? parsed.body',
          "const bodySchema = load('feeds.schema.json')",
          "load('wiki.schema.json').properties.md",
        ].join('\n'),
      )
      write('docs/out-of-scope.md', `${OLD_FRONTMATTER}.schema.json 은 범위 밖이다\n`)
      commit(vault, 'chore: 감도 픽스처')

      const scan = scanRetiredNames(vault)

      expect(scan.hits.map((hit) => `${hit.path}:${String(hit.line)}`).toSorted()).toEqual([
        'scripts/oldFrontmatter.ts:1',
        'scripts/oldIdentifier.ts:1',
        'scripts/oldLog.ts:1',
        'scripts/oldReport.ts:1',
        'scripts/oldTitle.json:1',
        'scripts/removedBodyFile.ts:1',
        'scripts/removedBodySchema.ts:1',
        `scripts/schema/${REMOVED_BODY_SCHEMA}:0`,
        `scripts/schema/${OLD_FRONTMATTER}.schema.json:0`,
        'scripts/variant-camelPrefixed.ts:1',
        'scripts/variant-camelSuffixed.ts:1',
        'scripts/variant-kebab.ts:1',
        'scripts/variant-snake.ts:1',
        'scripts/variant-spacedTitle.ts:1',
        'scripts/variant-upperSnake.ts:1',
      ])
      expect(formatViolations(scan.hits)).toContain('wiki-frontmatter')
      expect(formatViolations(scan.hits)).toContain('삭제됨')
    } finally {
      cleanup(vault)
    }
  })
})
