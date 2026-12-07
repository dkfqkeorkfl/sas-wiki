// @vitest-environment node
//
// README 의 summary·feeds 예시와 키 설명표를 스키마와 대조하고, wiki 예시를 CLI 반환 키와 대조한다.
// summary 마커는 봉투 예시와 키 설명표를, feeds 마커는 봉투·items 예시와 docs[] 표 및 산문을 감싼다.
// wiki 마커에는 마크다운 원문 필드 `md` 를 담은 CLI 응답 예시가 있어야 한다.
// 마커가 사라지면 마커 전용 테스트가 실패하고, 다른 테스트는 절 경계로 돌아가 내용 차이도 보고한다.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { parseArgsOptionKeys } from '../test-utils/sourceSyntax.ts'
import type { JsonSchema } from '../lib/schemaValidator.ts'
import { loadSchema, validateItem } from '../lib/schemaValidator.ts'
import { buildFeedsPage, buildSummary, SCHEMA_VERSION } from '../lib/payloads.ts'
import { wiki } from '../wiki.ts'
import { endpointOf, requirePublicContract } from '../test-utils/contractFile.ts'
import type { ContractOption } from '../test-utils/contractFile.ts'
import {
  DOC_A,
  GENERATED_AT,
  SOURCE_COMMIT,
  assertDocRecordsPayload,
  assertObjectRecord,
  assertSchemaObject,
  assertString,
  isErrorObject,
  parseObjectJson,
  readFirst,
  readSchemaDefinition,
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

// 수집 오류가 나면 러너 요약이 테스트 0건 통과로 오보고할 수 있다.
// 헬퍼 로드 오류를 저장하고 케이스 안에서 던진다.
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

/** 케이스에서 공용 헬퍼로 README를 처음 읽을 때 원문을 저장한다. */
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
function docScope(marker: keyof typeof SCOPE_BOUNDS, markdown = readme()) {
  const { extractMarkerBlock } = markdownHelpers()
  const lines = markdown.split('\n')
  const block = extractMarkerBlock(markdown, marker)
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
 * 나눠 돌려주면 빠진 필수 키와 스키마에 없는 키를 각각 안내할 수 있다. 문서 예시는 선택 키를 생략할 수 있다.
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

function assertDocumentedKeys(documented: readonly string[], schema: JsonSchema, label: string) {
  expect(documented.length, label).toBeGreaterThan(0)
  const diff = keyDiff(documented, schema)
  expect(diff, diffMessage(label, diff)).toEqual(NO_DIFF)
}

function assertRequiredKeys(payload: Record<string, unknown>, schema: JsonSchema) {
  expect(validateItem(payload, schema)).toEqual([])
  const entries = Object.entries(payload)
  for (const [key] of entries) {
    const incomplete = Object.fromEntries(entries.filter(([property]) => property !== key))
    expect(validateItem(incomplete, schema)).toContain(`$: 필수 필드 누락 "${key}"`)
  }
}

function assertExampleVersion(example: Record<string, unknown>, version: number) {
  expect(example.schemaVersion, '봉투 예시의 wire 계약 버전').toBe(version)
}

describe('README 봉투 예시와 키 설명표', () => {
  it.each(['summary-payload', 'feeds-payload', 'wiki-payload'] as const)(
    '%s 마커가 중복 없이 실제 JSON 예시를 감싼다',
    (marker) => {
      const scope = docScope(marker)
      expect(scope.via, `비어 있지 않은 contract:${marker} 마커 구간이 필요하다`).toBe('marker')
      const key = marker === 'wiki-payload' ? '"md"' : '"schemaVersion"'
      expect(Object.keys(exampleObject(scope, marker, key)).length).toBeGreaterThan(0)
    },
  )

  it.each(['summary', 'feeds'] as const)(
    '%s 봉투 예시의 키와 버전이 실제 출력 계약과 일치한다',
    (endpoint) => {
      const schema = readSchema(`${endpoint}.schema.json`)
      const marker = `${endpoint}-payload` as const
      const scope = docScope(marker)
      const envelope = exampleObject(scope, marker, '"schemaVersion"')
      assertDocumentedKeys(Object.keys(envelope), schema, `${endpoint} 봉투 예시(${scope.via})`)
      expect(() => {
        assertExampleVersion(envelope, SCHEMA_VERSION)
      }).not.toThrow()
    },
  )

  it('요약 봉투와 피드 페이지는 필수 키를 모두 싣고 피드 페이지는 env를 거부한다', () => {
    const summary = buildSummary({
      docs: [],
      env: 'dev',
      generatedAt: GENERATED_AT,
      sourceCommit: SOURCE_COMMIT,
      tags: {},
      tree: [],
    })
    const feeds = buildFeedsPage({ items: [], nextCursor: null, sourceCommit: SOURCE_COMMIT })
    assertRequiredKeys({ ...summary }, readSchema('summary.schema.json'))
    const feedsSchema = readSchema('feeds.schema.json')
    assertRequiredKeys({ ...feeds }, feedsSchema)
    // null은 페이지 순회의 끝을 알린다. 키가 없으면 소비자가 끝인지 알 수 없다.
    expect(validateItem({ ...feeds, nextCursor: undefined }, feedsSchema)).toContain(
      '$: 필수 필드 누락 "nextCursor"',
    )
    expect(validateItem({ ...feeds, env: summary.env }, feedsSchema)).toContain(
      '$.env: 정의되지 않은 필드 "env"',
    )
  })

  it('summary 키 설명표는 필수 키를 모두 설명하고 정의되지 않은 키를 안내하지 않는다', () => {
    const scope = docScope('summary-payload')
    expect(() => {
      assertDocumentedKeys(
        tableKeyRows(scope),
        readSchema('summary.schema.json'),
        `summary 키 설명표(${scope.via})`,
      )
    }).not.toThrow()
  })

  it('키와 버전 검사는 필수 키 누락, 없는 키 안내, 버전 불일치를 잡는다', () => {
    const schema = { properties: { title: {}, subtitle: {} }, required: ['title'] }
    assertDocumentedKeys(['title'], schema, '예시')
    assertDocumentedKeys(['title', 'subtitle'], schema, '예시')
    expect(() => {
      assertDocumentedKeys(['subtitle'], schema, '예시')
    }).toThrow(/missing.*\[title\]/)
    expect(() => {
      assertDocumentedKeys(['title', 'ghost'], schema, '예시')
    }).toThrow(/ghost.*\[ghost\]/)
    assertExampleVersion({ schemaVersion: 42 }, 42)
    expect(() => {
      assertExampleVersion({ schemaVersion: 41 }, 42)
    }).toThrow(/wire 계약 버전/)
    expect(() => {
      assertExampleVersion({}, 42)
    }).toThrow(/wire 계약 버전/)
  })
})

describe('README 피드 문서 참조', () => {
  it('items 예시의 문서 참조와 docs 설명표가 스키마의 키를 안내한다', () => {
    const docRef = readSchemaDefinition(readSchema('feeds.schema.json'), 'docRef')
    const scope = docScope('feeds-payload')
    const item = exampleObject(scope, 'feeds-payload', '"importance"')
    assertDocRecordsPayload(item)
    expect(item.docs.length, 'items 예시에 문서 참조가 있어야 한다').toBeGreaterThan(0)

    for (const doc of item.docs) {
      assertDocumentedKeys(Object.keys(doc), docRef, `feeds items 예시의 docs[](${scope.via})`)
      expect(validateItem(doc, docRef), '문서 참조 예시').toEqual([])
    }
    assertDocumentedKeys(tableKeyRows(scope), docRef, `docs[] 설명표(${scope.via})`)
  })

  it('문서 참조는 id가 있어야 하고 문서 내부 위치는 받지 않는다', () => {
    const docRef = readSchemaDefinition(readSchema('feeds.schema.json'), 'docRef')
    expect(validateItem({ id: DOC_A.id }, docRef)).toEqual([])
    expect(validateItem({}, docRef)).toContain('$: 필수 필드 누락 "id"')
    expect(validateItem({ id: DOC_A.id, anchor: 'example' }, docRef)).toContain(
      '$.anchor: 정의되지 않은 필드 "anchor"',
    )
  })
})

function hitsWithLines(markdown: string, pattern: RegExp, offset = 0) {
  return markdown
    .split('\n')
    .map((line, index) => ({ line, number: offset + index + 1 }))
    .filter(({ line }) => pattern.test(line))
    .map(({ line, number }) => `README.md:${String(number)}  ${line.trim().slice(0, 90)}`)
}

function assertNoRetiredAnchorDocumentation(markdown: string) {
  const scope = docScope('feeds-payload', markdown)
  // 봉투 예시가 구간에 있어야 폐기된 필드 검사도 적용할 수 있다.
  exampleObject(scope, 'feeds-payload', '"schemaVersion"')
  const anchorInFeeds = hitsWithLines(scopeText(scope), /\banchor(?:Text)?\b/i, scope.offset)
  expect(anchorInFeeds, lineMessage('feeds 구간의 옛 앵커 필드 설명', anchorInFeeds)).toEqual([])
  const retiredFields = hitsWithLines(markdown, /anchorText|docs\[\]\.anchor/)
  expect(retiredFields, lineMessage('README의 폐기된 문서 참조 필드 설명', retiredFields)).toEqual(
    [],
  )
}

describe('README에서 폐기된 피드 문서 앵커', () => {
  it('AN1: feeds 구간과 README에 폐기된 앵커 필드 안내가 없다', () => {
    expect(() => {
      assertNoRetiredAnchorDocumentation(readme())
    }).not.toThrow()
  })

  it('위키링크 앵커 설명은 허용하고 폐기된 피드 필드 안내는 잡는다', () => {
    const lines = [
      '<!-- contract:feeds-payload -->',
      '```json',
      '{"schemaVersion": 42}',
      '```',
      '<!-- /contract:feeds-payload -->',
      '위키링크의 anchor 설명',
    ]
    assertNoRetiredAnchorDocumentation(lines.join('\n'))
    expect(() => {
      assertNoRetiredAnchorDocumentation(lines.toSpliced(4, 0, '피드의 `anchor` 필드').join('\n'))
    }).toThrow(/옛 앵커/)
    expect(() => {
      assertNoRetiredAnchorDocumentation([...lines, '피드의 `anchorText` 필드'].join('\n'))
    }).toThrow(/폐기된 문서 참조 필드/)
    expect(() => {
      assertNoRetiredAnchorDocumentation([...lines, '피드의 `docs[].anchor` 필드'].join('\n'))
    }).toThrow(/폐기된 문서 참조 필드/)
  })
})

function assertWikiExample(
  example: Record<string, unknown>,
  emitted: readonly string[],
  schema: JsonSchema,
) {
  expect(Object.keys(example).toSorted(), 'wiki 응답 예시의 키').toEqual(emitted.toSorted())
  expect(validateItem(example, schema), 'wiki 응답 예시의 스키마 위반').toEqual([])
}

describe('README wiki 응답', () => {
  it('CLI 예시가 실제 wiki 응답의 키와 응답 스키마를 따른다', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'sas-wiki-readme-'))
    try {
      const file = path.join(directory, 'note.md')
      writeFileSync(file, '---\nstatus: active\nmeta: {}\n---\n\n# 예제 본문\n')
      const emitted = wiki(file)
      if (emitted === null) throw new Error('유효한 머리말이 있는 문서의 wiki 응답이 비었다')
      const scope = docScope('wiki-payload')
      const example = exampleObject(scope, 'wiki-payload', '"md"')
      expect(() => {
        assertWikiExample(example, Object.keys(emitted), readSchema('wiki.schema.json'))
      }).not.toThrow()
    } finally {
      rmSync(directory, { recursive: true })
    }
  })

  it('wiki 예시 검사는 본문 누락, 추가 키와 본문 자료형 오류를 잡는다', () => {
    const schema = readSchema('wiki.schema.json')
    const emitted = ['meta', 'status', 'md']
    const example = { md: '# 예제', meta: {}, status: 'active' }
    assertWikiExample(example, emitted, schema)
    expect(() => {
      assertWikiExample({ meta: {}, status: 'active' }, emitted, schema)
    }).toThrow(/응답 예시의 키/)
    expect(() => {
      assertWikiExample({ ...example, html: '<p>본문</p>' }, emitted, schema)
    }).toThrow(/응답 예시의 키/)
    expect(() => {
      assertWikiExample({ ...example, md: 42 }, emitted, schema)
    }).toThrow(/스키마 위반/)
  })
})

function readSection(markdown: string, heading: string) {
  const lines = markdown.split('\n')
  const start = lines.findIndex((line) => line.trim() === heading)
  if (start === -1) throw new Error(`README 절 제목 누락: ${heading}`)
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => /^#{1,6}\s/.test(line))
  return end === -1 ? rest : rest.slice(0, end)
}

function assertFeedMapping(markdown: string, docRef: JsonSchema) {
  const rows = readSection(markdown, '### feed 커밋 메시지 → 피드 필드')
  const documented = captures(rows.join('\n'), /^\|[^|\n]+\|\s*`docs\[\]\.([^`]+)`\s*\|/gm)
  assertDocumentedKeys(documented, docRef, '피드 매핑표의 문서 참조')
}

describe('README 피드 매핑표', () => {
  it('매핑표의 docs[] 필드는 실제 문서 참조 스키마와 일치한다', () => {
    expect(() => {
      assertFeedMapping(readme(), readSchemaDefinition(readSchema('feeds.schema.json'), 'docRef'))
    }).not.toThrow()
  })

  it('매핑표 검사는 피드에 없는 문서 참조 필드나 매핑 누락을 잡는다', () => {
    const schema = { properties: { key: {} }, required: ['key'] }
    const markdown = '### feed 커밋 메시지 → 피드 필드\n| 문서 파일 | `docs[].key` |'
    assertFeedMapping(markdown, schema)
    expect(() => {
      assertFeedMapping(markdown.replace('docs[].key', 'docs[].extra'), schema)
    }).toThrow(/ghost.*\[extra\]/)
    expect(() => {
      assertFeedMapping(markdown.replace('`docs[].key`', '—'), schema)
    }).toThrow(/피드 매핑표/)
  })
})

function assertInvariantReferences(markdown: string, retired: readonly number[]) {
  const rows = markdownHelpers().extractMarkerBlock(markdown, 'invariants')
  if (rows === null) throw new Error('contract:invariants 마커 구간이 없다')
  const activeNumbers = captures(rows.join('\n'), /^\|\s*(\d+)\s*\|/gm).map(Number)
  const active = new Set(activeNumbers)
  expect(active.size, '불변식 표가 비었다').toBeGreaterThan(0)
  expect(active.size, '불변식 번호 중복').toBe(activeNumbers.length)
  expect(
    retired.filter((number) => active.has(number)),
    '폐기된 불변식 번호 재사용',
  ).toEqual([])

  const references = markdown.split('\n').flatMap((line, index) =>
    captures(line, /\[불변식\]\(#[^)]+\)\s*(\d+)/g).map((number) => ({
      number: Number(number),
      where: `README.md:${String(index + 1)} 불변식 ${number}`,
    })),
  )
  expect(references.length, '불변식 번호 상호참조가 한 건도 없다').toBeGreaterThan(0)
  const dangling = references.filter(({ number }) => !active.has(number)).map(({ where }) => where)
  expect(dangling, lineMessage('표에 없는 불변식 번호 참조', dangling)).toEqual([])
}

describe('README 불변식 상호참조', () => {
  it('링크 뒤 번호는 표에 있어야 하고 과거 진단에 쓰인 폐기 번호는 재사용하지 않는다', () => {
    // 과거 로그에서 1은 피드 문서 id 대조, 2는 본문 맵 검사, 6은 피드 앵커 대조를 뜻한다.
    // 번호를 새 규칙에 주면 기존 진단이 다른 위반을 뜻하게 된다.
    expect(() => {
      assertInvariantReferences(readme(), [1, 2, 6])
    }).not.toThrow()
  })

  it('번호 검사는 새 번호를 허용하고 없는 번호 참조와 폐기 번호 재사용을 잡는다', () => {
    const markdown =
      '<!-- contract:invariants -->\n| 31 | 문서 검사 |\n<!-- /contract:invariants -->\n[불변식](#검사) 31'
    assertInvariantReferences(markdown, [14])
    expect(() => {
      assertInvariantReferences(markdown.replace(') 31', ') 32'), [14])
    }).toThrow(/표에 없는 불변식 번호/)
    expect(() => {
      assertInvariantReferences(markdown.replaceAll('31', '14'), [14])
    }).toThrow(/폐기된 불변식 번호 재사용/)
  })
})

function assertFeedsFlags(
  markdown: string,
  options: readonly ContractOption[],
  commonFlags: readonly string[],
) {
  const lines = readSection(markdown, '### feeds')
  const rows = Array.from(
    lines.join('\n').matchAll(/^\|\s*`(--[a-z][a-z-]*)`\s*\|([^|\n]*)\|/gm),
    ([, flag, cell]) => {
      assertString(flag)
      assertString(cell)
      return { flag, cell: cell.trim().replaceAll('**', '').replaceAll('`', '') }
    },
  )
  expect(rows.length, 'feeds 플래그표가 비었다').toBeGreaterThan(0)
  const declared = new Map(options.map((option) => [option.name, option]))
  const documented = new Set(rows.map(({ flag }) => flag))
  expect(documented.size, '플래그표에 중복 행이 있다').toBe(rows.length)
  expect(
    [...documented].filter((flag) => !declared.has(flag)),
    'CLI가 모르는 플래그',
  ).toEqual([])
  expect(
    declared
      .keys()
      .filter((flag) => !commonFlags.includes(flag) && !documented.has(flag))
      .toArray(),
    '표에 없는 CLI 플래그',
  ).toEqual([])

  for (const { flag, cell } of rows) {
    const option = declared.get(flag)
    if (option?.required) expect(cell, `${flag}에 실제 기본값이 없다`).toBe('필수')
    if (option?.default !== undefined) expect(cell, `${flag} 기본값`).toBe(option.default)
  }
}

describe('README feeds 플래그표', () => {
  it('표는 CLI 옵션과 일치하고 필수 옵션에 기본값을 약속하지 않는다', () => {
    const contract = requirePublicContract()
    const feeds = endpointOf(contract, 'feeds')
    const sourceOptions = parseArgsOptionKeys(readSource(feeds.entry)).map((key) => `--${key}`)
    expect(feeds.options.map(({ name }) => name).toSorted(), '공개 계약과 CLI 옵션').toEqual(
      sourceOptions.toSorted(),
    )

    const common = readSection(readme(), '### 공통 계약')
    const commonFlags = captures(common.join('\n'), /^\|\s*`(--[a-z][a-z-]*)`\s*\|/gm)
    assertFeedsFlags(readme(), feeds.options, commonFlags)
  })

  it('플래그표 검사는 누락된 옵션, 폐기한 옵션, 필수 옵션의 기본값 안내를 잡는다', () => {
    const options = [
      { name: '--limit', required: true, value: 'integer' },
      { name: '--folder', required: false, value: 'path' },
    ] as const
    const commonFlags = ['--folder']
    const markdown = '### feeds\n| `--limit` | **필수** | 페이지 크기 |'
    assertFeedsFlags(markdown, options, commonFlags)
    expect(() => {
      assertFeedsFlags(markdown, options, [])
    }).toThrow(/표에 없는 CLI 플래그/)
    expect(() => {
      assertFeedsFlags(markdown + '\n| `--from` | — | 날짜 |', options, commonFlags)
    }).toThrow(/CLI가 모르는 플래그/)
    expect(() => {
      assertFeedsFlags(markdown.replace('**필수**', '`50`'), options, commonFlags)
    }).toThrow(/실제 기본값이 없다/)
  })
})
