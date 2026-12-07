// @vitest-environment node
//
// README 의 summary·feeds 예시와 키 설명표를 스키마와 대조하고, wiki 예시를 CLI 반환 키와 대조한다.
// summary 마커는 봉투 예시와 키 설명표를, feeds 마커는 봉투·items 예시와 docs[] 표 및 산문을 감싼다.
// wiki 마커에는 마크다운 원문 필드 `md` 를 담은 CLI 응답 예시가 있어야 한다.
// 마커가 사라지면 마커 전용 테스트가 실패하고, 다른 테스트는 절 경계로 돌아가 내용 차이도 보고한다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { parseArgsOptionKeys } from '../test-utils/sourceSyntax.ts'
import type { JsonSchema } from '../lib/schemaValidator.ts'
import { loadSchema } from '../lib/schemaValidator.ts'
import {
  assertDocRecordsPayload,
  assertObjectRecord,
  assertSchemaObject,
  assertString,
  isErrorObject,
  parseObjectJson,
  readFirst,
  readSchemaDefinition,
  readSchemaProperties,
  readSchemaRequired,
} from '../test-utils/payloadBuilders.ts'

/** 이 테스트가 쓰는 README 마크다운 헬퍼 표면. 헬퍼 모듈의 타입 선언이 아니라 테스트가 요구하는 계약이다. */
interface ReadmeMarkdownHelpers {
  extractMarkerBlock: (markdown: string, name: string) => string[] | null
  readMarkdown: (filePath: string) => string
}

const HELPER_PATH = fileURLToPath(new URL('../test-utils/readmeMarkdown.ts', import.meta.url))
const HELPER_NAMES = ['extractMarkerBlock', 'readMarkdown'] as const

function assertReadmeMarkdownHelpers(value: unknown): asserts value is ReadmeMarkdownHelpers {
  assertObjectRecord(value)
  const missing = HELPER_NAMES.filter((name) => typeof value[name] !== 'function')
  if (missing.length > 0) {
    throw new TypeError(`${HELPER_PATH} 가 ${missing.join(', ')} 함수를 내보내지 않는다`)
  }
}

// 규범 C10 — 헬퍼 부재가 **collection error** 가 되면 러너 요약이 "테스트 0건 = PASS" 로 오보고한다.
//   `readme.contract.source-scan.test.ts` 의 `loadMarkdownHelpers` 와 같은 지연 로드 형태를 쓴다.
async function loadMarkdownHelpers(): Promise<ReadmeMarkdownHelpers | { loadError: unknown }> {
  try {
    const loaded: unknown = await import(HELPER_PATH)
    assertReadmeMarkdownHelpers(loaded)
    return loaded
  } catch (error: unknown) {
    return { loadError: error }
  }
}

const helperModule = await loadMarkdownHelpers()

function markdownHelpers(): ReadmeMarkdownHelpers {
  if ('loadError' in helperModule) throw helperModule.loadError
  return helperModule
}

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..')
const README_PATH = path.join(REPO_ROOT, 'README.md')

/** README 원문 — 헬퍼 경유(규범: 중복 구현 금지)라 **지연**이다(위 C10 과 한 몸). */
let readmeCache: string | null = null
function readme() {
  readmeCache ??= markdownHelpers().readMarkdown(README_PATH)
  return readmeCache
}

/** 프로덕션 **소스 텍스트**를 읽는다 — 상수를 import 하지 않는다. */
const readSource = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), 'utf8')
/** 스키마는 **JSON 으로** 읽는다 — 문서에서 유도하면 자기참조가 된다. */
function readSchema(name: string) {
  const schema = loadSchema(path.join(REPO_ROOT, 'scripts/schema', name))
  assertSchemaObject(schema)
  return schema
}

const unique = <T>(values: readonly T[]) => [...new Set(values)]
const sorted = <T>(values: readonly T[]) =>
  values.toSorted((a, b) => {
    const left = String(a)
    const right = String(b)
    return left < right ? -1 : Number(left > right)
  })
const captures = (text: string, pattern: RegExp) =>
  text
    .matchAll(pattern)
    .map((match) => {
      const [, capture] = match
      assertString(capture)
      return capture
    })
    .toArray()

interface TextScope {
  lines: readonly string[]
}

interface DocScope extends TextScope {
  offset: number
  via: 'marker' | 'fallback'
}

interface KeyDifference {
  ghost: string[]
  missing: string[]
}

// ────────────────────────────────────────────────────────────────────────────────────────────
// 결속면(scope) — 마커 우선, 없으면 `###` 절 경계로 확인
// ────────────────────────────────────────────────────────────────────────────────────────────
/** 마커가 없을 때 각 반환값 절을 찾는 제목 경계. */
const SCOPE_BOUNDS = {
  'feeds-payload': { from: '### feeds 반환값', to: '### wiki 반환값' },
  'summary-payload': { from: '### summary 반환값', to: '### feeds 반환값' },
  'wiki-payload': { from: '### wiki 반환값', to: '## 문서 작성법' },
}

/**
 * `offset` 은 `lines[0]` 의 **README 0-based 줄 인덱스**다 — 실패 메시지가 구간 상대 위치가 아니라
 * `README.md:<줄>` 을 찍게 하려고 함께 돌려준다(상대 위치는 다음 사람이 세어야 한다 = 행동 불가).
 */
function docScope(marker: keyof typeof SCOPE_BOUNDS) {
  const { extractMarkerBlock } = markdownHelpers()
  const lines = readme().split('\n')
  const block: string[] | null = extractMarkerBlock(readme(), marker)
  if (block !== null) {
    const open = lines.findIndex((line) => line.includes(`<!-- contract:${marker} -->`))
    return { lines: block, offset: open + 1, via: 'marker' } satisfies DocScope
  }

  const { from, to } = SCOPE_BOUNDS[marker]
  const start = lines.findIndex((line) => line.startsWith(from))
  if (start === -1) return { lines: [], offset: 0, via: 'fallback' } satisfies DocScope
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => line.startsWith(to))
  return {
    lines: end === -1 ? rest : rest.slice(0, end),
    offset: start + 1,
    via: 'fallback',
  } satisfies DocScope
}

const scopeText = (scope: TextScope) => scope.lines.join('\n')

// ────────────────────────────────────────────────────────────────────────────────────────────
// jsonc 예시 블록 → 구조. 정규식으로 키를 훑지 않는 이유: 예시가 **여러 개**인 절에서 정규식은
//   블록 경계를 모른 채 키를 섞는다(summary 절만 예시 5개다). 구조로 읽으면 그 혼선이 원천 차단된다.
// ────────────────────────────────────────────────────────────────────────────────────────────
function jsoncStringEnd(text: string, start: number) {
  let index = start + 1
  let escaped = false
  while (index < text.length) {
    const char = text[index]
    assertString(char)
    index += 1
    if (escaped) {
      escaped = false
      continue
    }
    if (char === '\\') {
      escaped = true
      continue
    }
    if (char === '"') break
  }
  return index
}

function jsoncComment(text: string, index: number) {
  if (text[index] !== '/') return null
  if (text[index + 1] === '/') {
    const newline = text.indexOf('\n', index)
    return { nextIndex: (newline === -1 ? text.length : newline) + 1, value: '\n' }
  }
  if (text[index + 1] !== '*') return null
  const close = text.indexOf('*/', index + 2)
  if (close === -1) {
    throw new Error(
      `jsonc 예시에 미종결 블록 주석이 있다(\`/*\` 뒤에 \`*/\` 가 없다) — 문자 위치 ${String(index)}`,
    )
  }
  return { nextIndex: close + 2, value: '' }
}

function isTrailingJsoncComma(text: string, index: number) {
  let ahead = index + 1
  while (ahead < text.length && /\s/.test(text[ahead] ?? '')) ahead += 1
  return text[ahead] === '}' || text[ahead] === ']'
}

/** 주석·트레일링 콤마 제거는 **문자열 인식**으로 한다 — 순진한 치환은 `"https://…"` 를 잘라먹는다. */
function normalizeJsonc(text: string) {
  let out = ''
  let index = 0
  while (index < text.length) {
    const char = text[index]
    assertString(char)
    if (char === '"') {
      const end = jsoncStringEnd(text, index)
      out += text.slice(index, end)
      index = end
      continue
    }
    const comment = jsoncComment(text, index)
    if (comment !== null) {
      out += comment.value
      index = comment.nextIndex
      continue
    }
    if (char !== ',' || !isTrailingJsoncComma(text, index)) out += char
    index += 1
  }
  return out
}

/** 구간 안의 펜스 블록 원문들. */
function fencedBlocks(scope: TextScope) {
  const blocks = []
  let current: string[] | null = null
  for (const line of scope.lines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      if (current === null) current = []
      else {
        blocks.push(current.join('\n'))
        current = null
      }
      continue
    }
    if (current !== null) current.push(line)
  }
  return blocks
}

/**
 * `needle` 을 포함하는 **유일한** 예시 블록을 파싱한다.
 *
 * ★ 판정하지 않는다(헬퍼에 `expect` 없음). 대신 부재·중복·파싱 실패를 **행동 가능한
 *   메시지**로 던진다 — 케이스가 그 메시지째 red 가 된다(조용한 빈 집합 통과를 만들지 않는다).
 */
function exampleObject(scope: DocScope, marker: string, needle: string) {
  const matched = fencedBlocks(scope).filter((block) => block.includes(needle))
  if (matched.length !== 1) {
    throw new Error(
      `[${marker}] 결속면(${scope.via})에서 \`${needle}\` 를 담은 예시 블록이 ${String(matched.length)}개다(1개여야 한다). 마커가 예시 블록을 감싸는지 확인하라.`,
    )
  }
  try {
    return parseObjectJson(normalizeJsonc(readFirst(matched)))
  } catch (error) {
    const message = isErrorObject(error) ? error.message : undefined
    throw new Error(
      `[${marker}] \`${needle}\` 예시 블록이 JSON 으로 읽히지 않는다: ${String(message)}\n--- 블록 ---\n${String(matched[0])}`,
      { cause: error },
    )
  }
}

/** 표의 **키 행** — 첫 칸이 백틱 식별자인 행만. (헤더·구분선·산문 행은 구조적으로 제외된다.) */
function tableKeyRows(scope: TextScope) {
  return scope.lines
    .map((line) => /^\|\s*`([A-Z]\w*)`\s*\|/i.exec(line))
    .filter((match) => match !== null)
    .map((match) => {
      const [, key] = match
      assertString(key)
      return key
    })
}

/**
 * 문서 키 집합 ↔ 스키마의 **양방향** 차이.
 *
 * `missing`(스키마 required 인데 문서에 없음)과 `ghost`(스키마 properties 에 없는데 문서에 있음)를
 * 나눠 돌려준다 — "다르다" 가 아니라 **어느 키가 어느 방향으로 어긋났는지** 를 실패 메시지에 싣기
 * 위해서다. optional 키(properties ∖ required)를 문서가 적는 것은 정상이므로 유령이 아니다
 * (`feeds.nextCursor` 가 그 자리다 — 이 구분이 없으면 정당한 서술이 거짓양성이 된다).
 */
function keyDiff(documented: readonly string[], schemaNode: JsonSchema) {
  const required = schemaNode.required ?? []
  const allowed = Object.keys(schemaNode.properties ?? {})
  return {
    ghost: sorted(documented.filter((key) => !allowed.includes(key))),
    missing: sorted(required.filter((key) => !documented.includes(key))),
  }
}

const NO_DIFF = { ghost: [], missing: [] }

/**
 * 실패 메시지에 **어긋난 키를 직접 싣는다.**
 *
 * 비교값에만 담으면 러너가 `[ 'env', …(2) ]` 로 잘라 보여줘 다음 사람이 세 번째 키를 모른다 —
 * 이름만 red 인 단언은 수정 지시서가 아니다. 메시지 문자열은 잘리지 않으므로 여기에 싣는다.
 */
const diffMessage = (label: string, diff: KeyDifference) =>
  `${label} · missing(스키마 required 인데 문서에 없다 → 추가하라)=[${diff.missing.join(', ')}]` +
  ` · ghost(스키마에 없는데 문서가 적는다 → 삭제하라)=[${diff.ghost.join(', ')}]`

/** 줄 목록도 같은 이유로 메시지에 편다. */
const lineMessage = (label: string, hits: readonly string[]) =>
  `${label} — ${String(hits.length)}건\n${hits.join('\n')}`

/** `<파일>:<줄>  <내용>` — 실패 메시지가 그대로 수정 지시서가 되게 한다. */
function hitsWithLines(pattern: RegExp) {
  return readme()
    .split('\n')
    .map((line, index) => ({ line, number: index + 1 }))
    .filter((entry) => pattern.test(entry.line))
    .map((entry) => `README.md:${String(entry.number)}  ${entry.line.trim().slice(0, 90)}`)
}

/** `scripts/lib/payloads.ts` 소스가 말하는 계약 버전(문자열 — 소스 텍스트에서 캔 그대로). */
function schemaVersionFromSource() {
  return captures(readSource('scripts/lib/payloads.ts'), /SCHEMA_VERSION = (\d+)/g)
}

describe('jsonc 정규화 — 미종결 블록 주석 (normalizeJsonc 계약)', () => {
  it('종결된 블록 주석은 지워지고, 미종결 주석은 silently 정상 JSON 으로 정규화되지 않는다', () => {
    // 회귀 없음 확인 — 정상 종결 주석은 그대로 지워진다.
    expect(JSON.parse(normalizeJsonc('{ "a": 1 /* 종결됨 */ }'))).toEqual({ a: 1 })

    // ★ 이 단언이 없으면: `/* ...` 뒤에 닫는 `*/` 를 빠뜨려도(예시 안 어디든) EOF 까지 조용히
    //   주석 취급되어 남은 내용이 통째로 사라진 채 유효한 JSON 으로 정규화된다 — 예시가 실제로는
    //   깨졌는데 어떤 신호도 없이 통과한다.
    expect(() => normalizeJsonc('{ "a": 1 }\n/* 미종결')).toThrow(/미종결/)
  })
})

// ────────────────────────────────────────────────────────────────────────────────────────────
// SP — summary 반환값 ↔ `summary.schema.json`
// ────────────────────────────────────────────────────────────────────────────────────────────
describe('결속 — summary 반환값 (SP)', () => {
  it('SP0: README 에 `contract:summary-payload` 마커가 열림/닫힘 각 1개이고 구간이 비어 있지 않다', () => {
    const { extractMarkerBlock } = markdownHelpers()
    const block = extractMarkerBlock(readme(), 'summary-payload')

    expect(
      block,
      'README `### summary 반환값` 절을 `<!-- contract:summary-payload -->` … `<!-- /contract:summary-payload -->` 로 감싸라(봉투 예시 + 키 설명표를 둘 다 포함).',
    ).not.toBeNull()
    if (block === null) throw new Error('summary 예시 구간이 없다')
    expect(block.join('\n')).toContain('"schemaVersion"')
  })

  it('SP1: 봉투 예시의 top-level 키 == `summary.schema.json` 계약 (양방향)', () => {
    const schema = readSchema('summary.schema.json')
    expect(schema.required).toHaveLength(7)
    expect(readSchemaRequired(schema).toSorted()).toEqual([
      'docs',
      'env',
      'generatedAt',
      'schemaVersion',
      'sourceCommit',
      'tags',
      'tree',
    ])

    const scope = docScope('summary-payload')
    const documented = sorted(
      Object.keys(exampleObject(scope, 'summary-payload', '"schemaVersion"')),
    )

    expect(documented.length, `문서 결속면(${scope.via}) — 예시가 비었다`).toBeGreaterThan(0)
    const diff = keyDiff(documented, schema)
    expect(diff, diffMessage(`summary 봉투 예시(${scope.via})`, diff)).toEqual(NO_DIFF)
  })

  it('SP3: 키 설명표의 행 == `summary.schema.json` 계약 (양방향)', () => {
    const schema = readSchema('summary.schema.json')
    const scope = docScope('summary-payload')
    const documented = sorted(unique(tableKeyRows(scope)))

    expect(
      documented.length,
      `문서 결속면(${scope.via}) — 키 설명표를 찾지 못했다(마커 span 확인)`,
    ).toBeGreaterThan(0)
    const diff = keyDiff(documented, schema)
    expect(diff, diffMessage(`summary 키 설명표(${scope.via})`, diff)).toEqual(NO_DIFF)
  })
})

// ────────────────────────────────────────────────────────────────────────────────────────────
// FP — feeds 반환값 ↔ `feeds.schema.json`
// ────────────────────────────────────────────────────────────────────────────────────────────
describe('결속 — feeds 반환값 (FP)', () => {
  it('FP0: README 에 `contract:feeds-payload` 마커가 열림/닫힘 각 1개이고 구간이 비어 있지 않다', () => {
    const { extractMarkerBlock } = markdownHelpers()
    const block = extractMarkerBlock(readme(), 'feeds-payload')

    expect(
      block,
      'README `### feeds 반환값` 절을 `<!-- contract:feeds-payload -->` … `<!-- /contract:feeds-payload -->` 로 감싸라(봉투 예시 + items 예시 + docs[] 표 + 그 아래 산문까지).',
    ).not.toBeNull()
    if (block === null) throw new Error('feeds 예시 구간이 없다')
    expect(block.join('\n')).toContain('"importance"')
  })

  it('FP1: 봉투 예시의 top-level 키 == `feeds.schema.json` 계약 (양방향)', () => {
    const schema = readSchema('feeds.schema.json')
    expect(readSchemaRequired(schema).toSorted()).toEqual([
      'generatedAt',
      'items',
      'nextCursor',
      'schemaVersion',
      'sourceCommit',
    ])
    // feeds 는 환경을 모른다 — 스키마에 `env` 가 선언돼 있지 않다.
    expect(Object.keys(readSchemaProperties(schema))).not.toContain('env')
    expect(Object.keys(readSchemaProperties(schema))).toContain('nextCursor')

    const scope = docScope('feeds-payload')
    const documented = sorted(Object.keys(exampleObject(scope, 'feeds-payload', '"schemaVersion"')))

    expect(documented, '봉투 예시가 `nextCursor` 를 보여줘야 한다(required 5종)').toContain(
      'nextCursor',
    )
    const diff = keyDiff(documented, schema)
    expect(diff, diffMessage(`feeds 봉투 예시(${scope.via})`, diff)).toEqual(NO_DIFF)
  })

  it('FP3: `items[]` 예시의 `docs[0]` 키 == `definitions.docRef` (양방향)', () => {
    const schema = readSchema('feeds.schema.json')
    const docRef = readSchemaDefinition(schema, 'docRef')
    expect(docRef.required).toEqual(['id'])

    const scope = docScope('feeds-payload')
    const item = exampleObject(scope, 'feeds-payload', '"importance"')
    assertDocRecordsPayload(item)
    expect(Array.isArray(item.docs), 'items 예시에 `docs` 배열이 없다').toBe(true)
    expect(
      item.docs.length,
      'items 예시의 `docs` 가 비어 있어 키를 대조할 수 없다',
    ).toBeGreaterThan(0)

    const firstDocKeys = Object.keys(readFirst(item.docs))
    const diff = keyDiff(sorted(firstDocKeys), docRef)
    expect(diff, diffMessage(`feeds items 예시의 docs[0](${scope.via})`, diff)).toEqual(NO_DIFF)
  })

  it('FP4: `docs[]` 설명표의 키 행 == `definitions.docRef` (양방향)', () => {
    const docRef = readSchemaDefinition(readSchema('feeds.schema.json'), 'docRef')
    const scope = docScope('feeds-payload')
    const documented = sorted(unique(tableKeyRows(scope)))

    expect(documented, 'docs[] 표에서 `id` 행을 찾지 못했다(마커 span 확인)').toContain('id')
    const diff = keyDiff(documented, docRef)
    expect(diff, diffMessage(`docs[] 설명표(${scope.via})`, diff)).toEqual(NO_DIFF)
  })
})

// ────────────────────────────────────────────────────────────────────────────────────────────
// 봉투 예시가 소스와 같은 계약 버전을 명시하는지 확인한다.
it.each([
  ['SP2', 'summary'],
  ['FP2', 'feeds'],
] as const)(
  '%s(=CV2): %s 봉투 예시의 schemaVersion 은 소스의 계약 버전 1과 같다',
  (_caseId, endpoint) => {
    const fromSource = schemaVersionFromSource()
    expect(fromSource).toHaveLength(1)
    expect(fromSource).toEqual(['1'])

    const marker = `${endpoint}-payload` as const
    const scope = docScope(marker)
    const envelope = exampleObject(scope, marker, '"schemaVersion"')

    expect(
      envelope.schemaVersion,
      `${endpoint} 봉투 예시(${scope.via})의 schemaVersion 을 ${String(fromSource[0])} 로 고쳐라`,
    ).toBe(Number(fromSource[0]))
  },
)

// ────────────────────────────────────────────────────────────────────────────────────────────
// AN — 피드에서 폐기한 앵커 필드
// ────────────────────────────────────────────────────────────────────────────────────────────
describe('피드에서 폐기한 앵커 필드 (AN)', () => {
  it('AN1: feeds 구간에 `anchor` 가 0건이고, README 전문에 `anchorText` 가 0건이다', () => {
    // `anchor` 는 위키링크를 설명할 때도 쓰이므로 feeds 절에서만 검사한다.
    const scope = docScope('feeds-payload')
    // 앵커 ①: 구간이 실재한다 — 절을 통째로 지워 통과하는 길을 막는다.
    expect(scopeText(scope), `feeds 결속면(${scope.via})이 비었거나 봉투 예시가 없다`).toContain(
      '"schemaVersion"',
    )

    const anchorInFeeds = scope.lines
      .map((line, index) => ({ index, line }))
      .filter((entry) => /\banchor(?:Text)?\b/i.test(entry.line))
      .map(
        (entry) =>
          `README.md:${String(scope.offset + entry.index + 1)}  ${entry.line.trim().slice(0, 90)}`,
      )

    expect(
      anchorInFeeds,
      lineMessage('feeds 예시·표·산문에서 `docs[]` 의 옛 앵커 필드 설명을 지워라', anchorInFeeds),
    ).toEqual([])

    const anchorTextHits = hitsWithLines(/anchorText/)
    expect(
      anchorTextHits,
      lineMessage('README 에서 폐기된 `anchorText` 필드 설명을 지워라', anchorTextHits),
    ).toEqual([])
  })
})

/**
 * `return { ... }` 블록의 최상위 키를 읽는다. `key: value` 와 축약 표기를 모두 지원한다.
 * spread(`...x`)를 만나면 최상위 키를 정적으로 알 수 없으므로 실패한다.
 */
function topLevelReturnKeys(returnBlock: string) {
  if (/^ {4}\.\.\./m.test(returnBlock)) {
    throw new Error(
      'return 블록에 spread(`...`)가 있다 — 정적 텍스트 스캔으로는 키를 셀 수 없다. WP1 파서를 갱신하라.',
    )
  }
  const colonForm = captures(returnBlock, /^ {4}([A-Z]\w*):/gim)
  const shorthandForm = captures(returnBlock, /^ {4}([A-Z]\w*)(?:\s*,|[^\S\n]*\n\s*\})/gim)
  return sorted(unique([...colonForm, ...shorthandForm]))
}

// ────────────────────────────────────────────────────────────────────────────────────────────
// WP — wiki CLI 반환값 ↔ `scripts/wiki.ts` (양방향)
// ────────────────────────────────────────────────────────────────────────────────────────────
describe('결속 — wiki 반환값 (WP · pin)', () => {
  it('WP0′: README 에 `contract:wiki-payload` 마커가 열림/닫힘 각 1개이고 구간이 비어 있지 않다', () => {
    const { extractMarkerBlock } = markdownHelpers()
    const block = extractMarkerBlock(readme(), 'wiki-payload')

    expect(
      block,
      'README `### wiki 반환값` 절을 `<!-- contract:wiki-payload -->` … `<!-- /contract:wiki-payload -->` 로 감싸라(active 문서 예시 포함).',
    ).not.toBeNull()
    if (block === null) throw new Error('wiki 예시 구간이 없다')
    expect(block.join('\n'), 'wiki 응답 예시가 본문 원문 키(`"md"`)를 보여줘야 한다').toContain(
      '"md"',
    )
  })

  // 소비자 서버는 CLI 응답에 `feed`·`path` 를 추가한다.
  it('WP1″: CLI 예시의 키 == 코드 반환 **3키**(양방향)', () => {
    // ⓐ 코드 축 — `scripts/wiki.ts` 의 **마지막** return 블록(정적 텍스트 스캔).
    const source = readSource('scripts/wiki.ts')
    const returnStart = source.lastIndexOf('  return {')
    const returnEnd = source.indexOf('\n  }\n}', returnStart)
    const returnBlock = source.slice(returnStart, returnEnd + '\n  }'.length)
    const projection = topLevelReturnKeys(returnBlock)

    // 리터럴 축 + 앵커 겸용: 파서가 죽어 빈 배열을 냈다면 이 정확 일치가 즉시 red 다.
    expect(projection, 'wiki CLI 응답 계약은 정확히 3키다').toEqual(['md', 'meta', 'status'])

    // ⓑ 문서 축 — README 예시와 **양방향** 정확 일치.
    const scope = docScope('wiki-payload')
    const documented = sorted(Object.keys(exampleObject(scope, 'wiki-payload', '"md"')))

    expect(documented, `wiki CLI 예시(${scope.via}) — 실제 응답 3키와 대조`).toEqual(projection)
  })
})

// ────────────────────────────────────────────────────────────────────────────────────────────
// MP — 커밋 ↔ 피드 매핑표. 반환값 마커 밖의 표를 찾기 위해 README 전문을 읽는다.
// ────────────────────────────────────────────────────────────────────────────────────────────
describe('커밋↔피드 매핑표 (MP)', () => {
  it('MP1: 매핑표가 `docs[].id` 를 산출로 적고, 없는 필드 `docs[].anchor` 는 적지 않는다', () => {
    // `docs[].id` 행도 확인해 매핑표 자체가 사라진 경우를 잡는다.
    expect(
      hitsWithLines(/`docs\[\]\.id`/),
      '매핑표에서 `docs[].id` 행이 사라졌다(표를 지워 통과시키지 마라)',
    ).not.toEqual([])

    const phantom = hitsWithLines(/docs\[\]\.anchor/)
    expect(
      phantom,
      lineMessage('없는 필드를 산출물로 약속하는 행이다 — 삭제하라', phantom),
    ).toEqual([])
  })
})

// ────────────────────────────────────────────────────────────────────────────────────────────
// IV — 불변식 번호 상호참조
// ────────────────────────────────────────────────────────────────────────────────────────────
describe('불변식 번호 상호참조 (IV)', () => {
  it('IV1: `[불변식](#…) N` 의 N 이 전부 불변식 표에 실재하는 번호다', () => {
    // 이 테스트는 링크 뒤 번호를 표와 대조한다. 링크 목적지는 readme.invariant 테스트가 확인한다.
    const { extractMarkerBlock } = markdownHelpers()
    const table: string[] | null = extractMarkerBlock(readme(), 'invariants')
    expect(
      table,
      '`contract:invariants` 마커가 사라졌다 — 번호 집합을 유도할 곳이 없다',
    ).not.toBeNull()
    if (table === null) throw new Error('불변식 표가 없다')

    const numbers = table
      .map((line) => /^\|\s*(\d+)\s*\|/.exec(line))
      .filter((match) => match !== null)
      .map((match) => Number(match[1]))
    // 앵커: 표가 5행이고 **1번·2번·6번 구멍이 실재한다**(리터럴 축 — 이 가드의 감도를 못박는다).
    //   1번(피드 문서 id 대조)은 draft·삭제 판정이 summary 로 옮겨가며, 2번(본문 맵 키 정합)은 내부 HTML
    //   본문 페이로드와 함께 폐기했다. 번호는 재사용하지 않는다.
    expect(numbers).toEqual([3, 4, 5, 7, 8])

    const references = readme()
      .split('\n')
      .flatMap((line, index) =>
        line
          .matchAll(/\[불변식\]\(#[^)]+\)\s*(\d+)/g)
          .map((match) => ({
            number: Number(match[1]),
            where: `README.md:${String(index + 1)}  …불변식 ${String(match[1])}`,
          }))
          .toArray(),
      )
    // 앵커: 참조가 실재한다 — 참조를 다 지워 통과하는 길을 막는다.
    expect(references.length, '불변식 번호 상호참조가 한 건도 없다').toBeGreaterThan(0)

    const dangling = references
      .filter((reference) => !numbers.includes(reference.number))
      .map((reference) => reference.where)
    expect(
      dangling,
      lineMessage(`표에 없는 불변식 번호를 가리킨다(실재 번호: ${numbers.join('·')})`, dangling),
    ).toEqual([])
  })
})

// ────────────────────────────────────────────────────────────────────────────────────────────
// LZ8 — 텍스트 결속: README `### feeds` **플래그표** ↔ CLI 옵션 계약 (양방향)
//
// **표 행만 결속하고 산문은 리뷰로 확인한다.** 그래서 이 케이스는 플래그표의 *행*과
//   `scripts/feeds.ts` `parseArgs` 옵션 *키*만 대조하고, 설명 문장은 한 글자도 정규식으로 박제하지 않는다.
//
// 🔴 왜 지금 red 인가 (README:219-225 실측):
//   ① `--count` 행의 기본값 칸이 `` `50` `` 이다 — D15 로 **필수 인자**가 되므로 기본값이 없다.
//   ② `--from`·`--to` 행이 살아 있다 — D6 이 그 인자를 없앤다.
//   ③ `--ignore` 행이 없다 — D20 이 그 인자를 신설한다.
// ✅ 지금도 green 인 축(앵커): 표가 파싱되고 · `--after`·`--out` 행이 실재하며 · **양방향 대조가
//   성립한다**(표 ⊆ 옵션 · 창(window) 옵션 ⊆ 표). 이 축이 있어야 "표를 통째로 지워 통과" 가 막힌다.
// ────────────────────────────────────────────────────────────────────────────────────────────

/** 사용법 코드블록이 소유하는 공통 플래그 — 플래그표의 결속 대상이 아니다(리터럴). */
const COMMON_FLAGS = new Set(['env', 'vault'])

/** `### feeds` CLI 절(=`### wiki` 직전까지). `### feeds 반환값` 과 **정확 일치로** 가른다. */
function feedsCliScope() {
  const lines = readme().split('\n')
  const start = lines.findIndex((line) => line.trim() === '### feeds')
  if (start === -1) return { lines: [], offset: 0 }
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => line.trim() === '### wiki')
  return { lines: end === -1 ? rest : rest.slice(0, end), offset: start + 1 }
}

/** 플래그표 행 → `{ flag, cells }`. `` | `--count` | `50` | … | `` 형태만 잡는다. */
function flagRow(line: string) {
  const match = /^\|\s*`--([^`]*)`\s*\|(.*)$/.exec(line)
  if (match === null) return null
  const [, field, cells] = match
  assertString(field)
  assertString(cells)
  const flag = /^[a-z][a-z-]*/.exec(field)?.[0]
  return flag === undefined ? null : { cells: cells.split('|').map((cell) => cell.trim()), flag }
}

function flagRows(scope: TextScope) {
  return scope.lines.map((line) => flagRow(line)).filter((row) => row !== null)
}

/** `feeds.ts` **소스**의 `parseArgs` 호출 인자에서 읽은 옵션 키. 상수를 import 하지 않는다. */
function feedsCliOptions() {
  return sorted(parseArgsOptionKeys(readSource('scripts/feeds.ts')))
}

describe('결속 — feeds 플래그표 ↔ CLI 옵션 (LZ8)', () => {
  it('LZ8: `--count` 에 기본값이 없고 `--from`/`--to` 가 없고 `--ignore` 가 있다 (양방향)', () => {
    const scope = feedsCliScope()
    const rows = flagRows(scope)

    // ── 앵커 ①: 표가 실제로 파싱됐다(행 수 > 0). 표를 지워 부재 단언을 자동 참으로 만드는 길을 막는다.
    expect(rows.length, 'README `### feeds` 절에서 플래그표를 찾지 못했다').toBeGreaterThan(0)
    // ── 앵커 ②: 살아남는 행이 **실재한다**.
    const documented = sorted(unique(rows.map((row) => row.flag)))
    expect(documented, '`--after` 행이 없다').toContain('after')
    expect(documented, '`--out` 행이 없다').toContain('out')

    // ── 앵커 ③(양방향 결속): 표의 모든 행이 실제 옵션이고, 창 옵션은 전부 표에 있다 ──────────
    const options = feedsCliOptions()
    expect(options.length, '`feeds.ts` 의 parseArgs options 를 읽지 못했다').toBeGreaterThan(2)
    const ghost = documented.filter((flag) => !options.includes(flag))
    expect(ghost, `표에 있는데 CLI 가 모르는 플래그: ${ghost.join('·')}`).toEqual([])
    const undocumented = options.filter(
      (flag) => !COMMON_FLAGS.has(flag) && !documented.includes(flag),
    )
    expect(undocumented, `CLI 가 받는데 표에 없는 플래그: ${undocumented.join('·')}`).toEqual([])

    // ── 본 축 ─────────────────────────────────────────────────────────────────────────────
    // D15 — `--count` 는 필수다. 기본값 칸에 값이 남아 있으면 독자는 "생략 가능" 으로 읽는다.
    const count = rows.find((row) => row.flag === 'count')
    expect(count, '`--count` 행이 사라졌다 — 필수 인자는 표에 남아야 한다').toBeDefined()
    if (count === undefined) throw new Error('count 행이 없다')
    // ★ "숫자가 없다" 만으로는 부족하다 — `많음`·`Infinity`·공백 같은 비숫자 값도 통과해 버린다.
    //   이 칸이 실제로 "필수(기본값 없음)" 를 말하는지 **직접** 문다.
    expect(count.cells[0], `기본값 칸: ${String(count.cells[0])}`).toMatch(/필수/)

    // D6 — 날짜 구간 소멸.
    expect(documented, '`--from` 행이 남아 있다').not.toContain('from')
    expect(documented, '`--to` 행이 남아 있다').not.toContain('to')

    // D20 — 억제 인자 신설.
    expect(documented, '`--ignore` 행이 없다').toContain('ignore')
  })
})
