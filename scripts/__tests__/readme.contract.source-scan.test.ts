import { match as assertMatch } from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { describe, expect, it } from 'vitest'
import { feedsArtifactPath, reportPath } from '../lib/artifact.ts'
import { loadSchema, validateItem } from '../lib/schemaValidator.ts'
import {
  assertSchemaObject,
  assertString,
  readSchemaDefinition,
  readSchemaProperty,
} from '../test-utils/payloadBuilders.ts'
import { CONTRACT_REL_PATH, requirePublicContract } from '../test-utils/contractFile.ts'
async function loadSlugModule() {
  try {
    return await import('../test-utils/githubSlug.ts')
  } catch (error: unknown) {
    return { loadError: error }
  }
}
const slugModule = await loadSlugModule()
function markdownHelpers() {
  if ('loadError' in slugModule) throw slugModule.loadError
  return slugModule
}
const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..')
const README = readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8')
const README_LINES = README.split('\n')
interface DocScope {
  lines: readonly string[]
}

const readSource = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), 'utf8')
const unique = <T>(values: readonly T[]) => [...new Set(values)]
const captures = (text: string, pattern: RegExp) =>
  text
    .matchAll(pattern)
    .map((entry) => {
      const [, capture] = entry
      assertString(capture)
      return capture
    })
    .toArray()
function docScope(marker: string, locators: readonly string[]) {
  const { extractMarkerBlock } = markdownHelpers()
  const block = extractMarkerBlock(README, marker)
  if (block !== null) return { lines: block, via: 'marker' }
  return {
    lines: README_LINES.filter((line) => locators.some((needle) => line.includes(needle))),
    via: 'fallback',
  }
}
const scopeText = (scope: DocScope) => scope.lines.join('\n')
const ENV_PLACEHOLDER = '<env>'
const EXPECTED_ARTIFACT_PATHS = [
  'cache/feeds.<env>.json',
  'cache/summary.<env>.json',
  'logs/wiki-validation-report.<env>.json',
  'logs/wiki-validation-report.<env>.txt',
]
// 내부 HTML 본문 페이로드는 계약에서 빠졌다. wiki CLI 가 마크다운 원문(`md`)을 주고 상류가 직접 렌더하므로
// 본문 스키마는 남기지 않는다.
const EXPECTED_SCHEMA_FILES = [
  'feeds.schema.json',
  'ignore-feeds.schema.json',
  'summary.schema.json',
  'wiki-frontmatter.schema.json',
  'wiki-validation-report.schema.json',
  'wiki.schema.json',
]
function expandBraces(token: string) {
  let closing = -1
  for (let index = token.length - 1; index >= 0; index -= 1) {
    const char = token[index]
    if (char === '}') closing = index
    if (char !== '{' || closing <= index + 1) continue
    const head = token.slice(0, index)
    const choices = token.slice(index + 1, closing)
    const tail = token.slice(closing + 1)
    return choices.split(',').map((part) => `${head}${part.trim()}${tail}`)
  }
  return [token]
}
function documentedArtifactPaths(scope: DocScope) {
  return unique(
    captures(scopeText(scope), /((?:cache|logs)\/[\w.<>{},*-]+)/g)
      .flatMap((token) => expandBraces(token))
      .map((token) => token.replace(/\.$/, '')),
  ).toSorted()
}
const EN_MARKERS = ['importance', 'exit-codes']

const envelope = (importance: string) => ({
  generatedAt: '2023-11-14T22:13:20.000Z',
  items: [
    {
      body: '',
      docs: [{ id: '01088d26-ee68-7a11-b53c-398f328d520e' }],
      id: 'abcdef012345',
      importance,
      keywords: [],
      title: 'x',
      ts: '2026-01-01T00:00:00Z',
    },
  ],
  nextCursor: null,
  schemaVersion: 1,
  sourceCommit: '9e0a3a0c8072f436503c5065ca4b4b863cd434fb',
})

const EN_ENUM_CONTRACTS = [
  {
    documented: (scope: DocScope) =>
      unique(captures(scopeText(scope), /`(normal|highlight|breaking|fix)`/g)),
    expected: ['normal', 'highlight', 'breaking', 'fix'],
    fromCode: () => {
      const schema = loadSchema(path.join(REPO_ROOT, 'scripts/schema/feeds.schema.json'))
      assertSchemaObject(schema)
      const fromSchema = readSchemaProperty(
        readSchemaDefinition(schema, 'feedItem'),
        'importance',
      ).enum
      // ★ 앵커는 **선언이 아니라 거동**이다: 검증기가 `fix` 봉투를 통과시키고 `bogus` 를 거부한다.
      expect(validateItem(envelope('fix'), schema, '$feeds')).toEqual([])
      expect(validateItem(envelope('bogus'), schema, '$feeds').length).toBeGreaterThan(0)
      return fromSchema
    },
    id: 'EN5',
    locators: ['Importance'],
    marker: 'importance',
    title: 'README `Importance` 허용값 == `feeds.schema.json` enum 4종 순서',
  },
  {
    documented: (scope: DocScope) =>
      unique(captures(scopeText(scope), /exit(?:\s+code)?\s+([1-9])/g)).toSorted(),
    expected: ['1', '2'],
    fromCode: () => {
      // 진입 실패(1)와 인자 해석 오류(2)는 공용 도우미 `lib/cliEntry.ts` 가 세운다.
      const fromSource = unique(
        ['scripts/feeds.ts', 'scripts/summary.ts', 'scripts/wiki.ts', 'scripts/lib/cliEntry.ts']
          .map((rel) => readSource(rel))
          .flatMap((source) => captures(source, /process\.exit(?:Code)?(?:\(|\s*=\s*)(\d)/g)),
      ).toSorted()
      // 앵커: **세 엔드포인트 전부**가 인자 해석을 exit 2 경로에 태운다(한 파일만 보고 통과하는 것 배제).
      for (const rel of ['scripts/feeds.ts', 'scripts/summary.ts', 'scripts/wiki.ts']) {
        assertMatch(readSource(rel), /parseCliInvocation\(/, rel)
      }
      assertMatch(
        readSource('scripts/lib/cliEntry.ts'),
        /process\.exitCode = 2/,
        'scripts/lib/cliEntry.ts',
      )
      return fromSource
    },
    id: 'EN6',
    locators: ['exit '],
    marker: 'exit-codes',
    title: 'README 종료 코드 == 프로덕션 소스의 종료 코드 집합 {1,2}',
  },
]
describe('결속 — 산출물 경로·봉투 (PT · D-D 유형 1)', () => {
  it('PT0: README 에 `contract:artifacts` 마커가 열림/닫힘 각 1개이고 구간이 비어 있지 않다', () => {
    // 🔴 마커가 없으면 구간을 추출할 수 없다. 이 케이스가 없으면 이하 결속이
    //   전부 "빈 구간 vs 빈 집합" 으로 **조용히 통과**한다 — 마커의 존재와 비공허성을 먼저 검사한다.
    const { extractMarkerBlock } = markdownHelpers()
    const block = extractMarkerBlock(README, 'artifacts')

    expect(
      block,
      'README 에 `<!-- contract:artifacts -->` … `<!-- /contract:artifacts -->` 를 넣어라',
    ).not.toBeNull()
    if (block === null) throw new Error('산출물 구간이 없다')
    expect(documentedArtifactPaths({ lines: block })).toHaveLength(4)
  })

  it('PT1: 문서화된 산출물 경로 == 경로 헬퍼 3종 + summary 리터럴 == 리터럴 (양방향)', () => {
    // README 산출물 구간의 경로가 코드가 만드는 산출물 경로 4종과 정확히 같은지 대조한다:
    //   `cache/summary.<env>.json` · `cache/feeds.<env>.json` · `logs/wiki-validation-report.<env>.{json,txt}`.
    //   한쪽에만 있는 경로가 있으면 실패한다.
    //
    // ★ summary 원소는 `scripts/lib/artifact.ts` 의 `artifactPath()` 에서
    //   왔었으나 그 함수가 **사라졌다**(경로를 파생하던 유일한 프로덕션 호출자 `scripts/wiki.ts` 가
    //   `--summary` 명시 인자로 바뀌었다). 「코드가 그 경로를 소유한다」는 축은 여기서 사라지고
    //   **리터럴 조립**으로 대체된다 — 그 자리는 **실행 층**(`PL10` · `scripts/__tests__/summaryArtifact.build.test.ts`)
    //   이 진다. ★ README 표(`:62-70`)는 **무변경**이다: 그 경로는 여전히 발행되며
    //   `package.json` 의 `build`·`build-dev` 가 `--out` 으로 넘긴다.
    const fromCode = [
      path.join('/v', 'cache', `summary.${ENV_PLACEHOLDER}.json`),
      feedsArtifactPath('/v', ENV_PLACEHOLDER),
      reportPath('/v', ENV_PLACEHOLDER, 'json'),
      reportPath('/v', ENV_PLACEHOLDER, 'txt'),
    ]
      .map((full) => path.relative('/v', full))
      .toSorted()

    // 앵커: 4개가 **서로 다르다**(한 함수가 같은 값을 4번 내는 것을 배제).
    expect(unique(fromCode)).toHaveLength(4)
    expect(fromCode).toEqual(EXPECTED_ARTIFACT_PATHS)

    const scope = docScope('artifacts', ['cache/', 'logs/wiki-validation-report'])
    expect(documentedArtifactPaths(scope), `문서 결속면(${scope.via})`).toEqual(
      EXPECTED_ARTIFACT_PATHS,
    )
  })

  it('PT2: 문서화된 스키마 파일 목록 == `scripts/schema/*.json` **6종** (양방향)', () => {
    // 🔴 `feeds-artifact.schema.json` 이 디스크에 남아 있으면 불필요한 중복 스키마를 유지하게 된다.
    //   그 파일은 `feeds.schema.json` 과 동형이 되는 순간 「합치지 않은 이유」를 설명할 수 없어 폐지된다.
    const onDisk = readdirSync(path.join(REPO_ROOT, 'scripts/schema'))
      .filter((name) => name.endsWith('.json'))
      .toSorted()

    // 앵커: 디스크 목록이 비어 있지 않고, 살아남는 2종이 **둘 다** 있다(리터럴 대조).
    expect(onDisk).toHaveLength(EXPECTED_SCHEMA_FILES.length) // 개수와 정확한 목록을 함께 검사한다
    expect(onDisk).toEqual(EXPECTED_SCHEMA_FILES)
    expect(onDisk).toContain('feeds.schema.json')
    expect(onDisk).toContain('wiki-validation-report.schema.json')
    expect(onDisk, 'feeds-artifact.schema.json 이 아직 살아 있다').not.toContain(
      'feeds-artifact.schema.json',
    )

    const scope = docScope('artifacts', ['.schema.json'])
    const documented = unique(
      captures(scopeText(scope), /([a-z][a-z-]*\.schema\.json)/g),
    ).toSorted()
    expect(documented, `문서 결속면(${scope.via}) — 스키마 파일 목록을 마커 구간에 적어라`).toEqual(
      EXPECTED_SCHEMA_FILES,
    )
  })

  it('PT4(=CV1·CV2): 문서화된 `schemaVersion` == 소스 == 리터럴 1 (3중 대조)', () => {
    // 🔴 소스와 README 가 서로 같은 값이어도 **리터럴 1** 과 다르면 실패한다. 예를 들어 소스가
    //   아직 3이고 README 서술도 3이다 — 둘이 **함께** 내려와야 이 케이스가 green 이 된다.
    // ★ 리터럴 축이 없으면 "문서와 소스가 **함께 틀린**" 상태를 통과시킨다.
    const fromSource = captures(readSource('scripts/lib/payloads.ts'), /SCHEMA_VERSION = (\d+)/g)
    // 앵커: 추출 결과가 **정확히 1건**이다(정규식이 죽어 빈 배열이 된 채 통과하는 것을 배제).
    expect(fromSource).toHaveLength(1)
    expect(fromSource).toEqual(['1'])

    const scope = docScope('artifacts', ['schemaVersion'])
    const documented = unique(captures(scopeText(scope), /schemaVersion["`]?\s*[:=]\s*`?(\d+)/g))
    expect(documented, `문서 결속면(${scope.via})`).toEqual(['1'])
  })

  it('CV3: README 「계약 버전의 의미」 절에 **뒤집힌 발동 조건 문장이 없다**', () => {
    // 🔴 왜 지금 red 인가: README 가 _"첫 소비자가 붙는 시점에"_ 리셋한다고 적는다 — **D29 는 그
    //   전에, 지금** 리셋한다. 발동 조건이 정반대라 그대로 두면 문서가 결정을 거스른다(D42 대상).
    // ★ 산문은 결속하지 않는다. 여기서 무는 것은 **이 한 토큰**뿐이고, 절의 나머지 서술은
    //   §4 원장과 리뷰가 진다.
    const start = README_LINES.findIndex((line) => /^#+\s*계약 버전의 의미/.test(line))
    const rest = README_LINES.slice(start + 1)
    const end = rest.findIndex((line) => /^#{1,4}\s/.test(line))
    const section = rest.slice(0, end === -1 ? rest.length : end).join('\n')

    // 앵커: 그 절이 **실제로 파싱됐다**(못 찾아서 빈 문자열로 통과하는 것을 배제).
    expect(start, 'README 「계약 버전의 의미」 절 제목을 찾지 못했다').toBeGreaterThan(-1)
    expect(section.trim().length, '절 본문이 비었다').toBeGreaterThan(0)

    expect(section, '뒤집힌 발동 조건 서술이 남아 있다').not.toContain('첫 소비자가 붙는 시점에')
  })

  it('PT5: README 전문에 env 분리 **이전** 경로가 0회다 (팬텀 방향)', () => {
    // env 로 구분되지 않은 산출물 경로(`cache/summary.json`, env 없는 리포트 경로)는 존재하지 않는 파일을
    //   가리킨다. README 어디에든 남아 있으면 실패한다.
    // ★ 앵커가 먼저다: 새 형이 **실재해야** 한다 — 문서에서 경로 서술을 통째로 지워 통과하는 길을 막는다.
    const newForm = README.match(/cache\/summary\.(?:<env>|dev|prod)\.json/g) ?? []
    expect(
      newForm.length,
      'env 분리 이후 경로가 README 에 한 번도 안 나온다',
    ).toBeGreaterThanOrEqual(1)

    const stale: string[] = []
    for (const [index, line] of README_LINES.entries()) {
      if (line.includes('cache/summary.json'))
        stale.push(`README.md:${String(index + 1)} cache/summary.json`)
      if (/logs\/wiki-validation-report\.(?:json|txt|\*)/.test(line))
        stale.push(`README.md:${String(index + 1)} logs/wiki-validation-report.*`)
    }
    expect(stale, 'env 없는 옛 경로 서술 — 복붙하면 없는 파일을 가리킨다').toEqual([])
  })
})
describe('결속 — 열거형 (EN · D-D 유형 2 · 양방향 + 순서)', () => {
  it('EN0: 열거 마커 2종이 전부 실재하고 각 구간이 비어 있지 않다', () => {
    // importance·exit-codes 두 구간을 모두 확인한다. 하나만 보면 나머지 하나의
    // 누락이 빈 집합으로 통과한다(PT0 과 동형).
    const { extractMarkerBlock } = markdownHelpers()
    const missing = EN_MARKERS.filter((name) => extractMarkerBlock(README, name) === null)
    expect(missing, 'README 에 있어야 할 결속 마커').toEqual([])

    for (const name of EN_MARKERS) {
      const block: readonly string[] | null = extractMarkerBlock(README, name)
      if (block === null) throw new Error('열거 구간이 없다')
      expect(block.filter((line) => line.trim().length > 0).length, name).toBeGreaterThanOrEqual(1)
    }
  })

  it.each(EN_ENUM_CONTRACTS)(
    '$id: $title',
    ({ documented, expected, fromCode, locators, marker }) => {
      const fromCodeValues = fromCode()
      expect(fromCodeValues).toEqual(expected)

      const scope = docScope(marker, locators)
      expect(documented(scope), `문서 결속면(${scope.via})`).toEqual(expected)
    },
  )

  it('EN7: README `--env` 허용값이 dev·prod 2종이고 fail-closed 를 서술한다 (pin)', () => {
    // ✅ 오늘도 green(README:141·149). 누출 방어선의 **문서면**이다 — 거동은 `scripts/__tests__/cli.options.test.ts`
    //   가 이미 문다(여기서 거동을 재검증하지 않는다 — 층을 섞지 않는다, §7.5).
    const envRow = README_LINES.find((line) => line.includes('`--env`') && line.includes('|'))
    expect(envRow, 'README 공통 계약 표에 `--env` 행이 있다').toBeDefined()
    assertString(envRow)
    expect(unique(captures(envRow, /`(dev|prod)`/g)).toSorted()).toEqual(['dev', 'prod'])

    // ★ `--env` 가 fail-closed 라는 서술은 **`### 공통 계약` 절 안**에서 찾는다 — README 전문
    //   검색은 무관한 절의 우연한 재사용(예: `draft-excluded` 사유표의 "fail-closed 가 우선")만으로도
    //   채워져, `--env` 자신의 설명이 지워져도 조용히 통과한다.
    const start = README_LINES.findIndex((line) => line.trim() === '### 공통 계약')
    expect(start, 'README `### 공통 계약` 절 제목을 찾지 못했다').toBeGreaterThanOrEqual(0)
    const rest = README_LINES.slice(start + 1)
    const end = rest.findIndex((line) => /^#{1,6}\s/.test(line))
    const scope = (end === -1 ? rest : rest.slice(0, end)).join('\n')
    expect(scope.trim().length, '`### 공통 계약` 절 본문이 비었다').toBeGreaterThan(0)

    expect(scope).toMatch(/fail-closed/)
    expect(scope).toMatch(/생략하면 `prod`|미지정 시 prod|미지정.*prod/)
  })
})

// 호출 형태는 공개 계약 파일이 정본이다. README 호출 구간은 계약 파일의 위치와 계약의 호출 형태를
// 모두 적고, 형태마다 지금 정본인지 예정인지를 같은 줄에 밝힌다.
const INVOCATION_STATUS_WORDS = { current: '정식', planned: '예정' } as const

describe('결속 — 호출 형태와 공개 계약 파일', () => {
  it('README 에 `contract:invocation` 구간이 하나 있고 공개 계약 파일의 위치를 적는다', () => {
    const { extractMarkerBlock } = markdownHelpers()
    const block = extractMarkerBlock(README, 'invocation')

    expect(
      block,
      'README 에 `<!-- contract:invocation -->` … `<!-- /contract:invocation -->` 를 넣어라',
    ).not.toBeNull()
    if (block === null) throw new Error('호출 구간이 없다')
    expect(block.join('\n')).toContain(`\`${CONTRACT_REL_PATH}\``)
  })

  it('README 호출 구간은 계약의 호출 형태를 모두 적고 같은 줄에 정식·예정을 밝힌다', () => {
    const { extractMarkerBlock } = markdownHelpers()
    const block = extractMarkerBlock(README, 'invocation') ?? []
    const { forms } = requirePublicContract().invocation

    expect(forms.length).toBeGreaterThan(0)
    for (const form of forms) {
      const line = block.find((candidate) => candidate.includes(`\`${form.command}\``))
      expect(line, `호출 형태 \`${form.command}\` 를 적은 줄이 없다`).toBeDefined()
      expect(line).toContain(INVOCATION_STATUS_WORDS[form.status])
    }
  })
})

describe('결속 — 스키마 개수와 wiki 응답 스키마', () => {
  it('README 가 적은 스키마 개수는 모두 scripts/schema 의 실제 JSON 파일 개수와 같다', () => {
    const onDisk = readdirSync(path.join(REPO_ROOT, 'scripts/schema')).filter((name) =>
      name.endsWith('.json'),
    )
    const counts = README_LINES.flatMap((line) =>
      captures(line, /(?:JSON Schema|스키마)\s*(\d+)종/g).map(Number),
    )

    // 앵커: 개수를 적은 서술이 실제로 있다(서술을 지워 통과하는 길을 막는다).
    expect(counts.length).toBeGreaterThanOrEqual(2)
    expect(unique(counts)).toEqual([onDisk.length])
  })

  it('README 산출물 구간의 스키마 표에 wiki 응답 스키마 행이 있다', () => {
    const scope = docScope('artifacts', ['wiki.schema.json'])
    const row = scope.lines.find((line) => line.includes('`wiki.schema.json`'))

    expect(row, '스키마 표에 `wiki.schema.json` 행이 없다').toBeDefined()
    expect(row).toContain('응답')
  })
})

describe('결속 — 옵션을 바꿀 때 공개 계약 파일도 함께 고친다', () => {
  it('README 호출 구간에 CLI 옵션을 추가·변경하면 공개 계약 파일도 함께 고친다는 줄이 있다', () => {
    const { extractMarkerBlock } = markdownHelpers()
    const block = extractMarkerBlock(README, 'invocation') ?? []

    // 문서 표현 규칙이라 문장 전체가 아니라 한 줄에 계약 파일·옵션·변경·「함께」가 같이 나오는지만 본다.
    const line = block.find(
      (candidate) =>
        candidate.includes(`\`${CONTRACT_REL_PATH}\``) &&
        candidate.includes('옵션') &&
        /추가|바꾸|바뀌|변경/u.test(candidate) &&
        candidate.includes('함께'),
    )

    expect(line, '옵션을 바꿀 때 계약 파일도 함께 고친다는 줄이 호출 구간에 없다').toBeDefined()
  })
})

const FEEDS_SAMPLE_DOC_ID = '01088d26-ee68-7a11-b53c-398f328d520e'
const MAX_PROBED_DOC_COUNT = 3

const readFeedsSchema = () => loadSchema(path.join(REPO_ROOT, 'scripts/schema/feeds.schema.json'))

/** 첫 항목의 `docs` 를 문서 `count` 건으로 바꾼 feeds 페이지. */
function feedsPageWithDocCount(count: number) {
  const page = envelope('normal')
  const docs = Array.from({ length: count }, () => ({ id: FEEDS_SAMPLE_DOC_ID }))
  return { ...page, items: page.items.map((item) => ({ ...item, docs })) }
}

/** 검증기가 feeds 항목에 받아들이는 가장 적은 문서 수(0 부터 차례로 시험한다). */
function smallestAcceptedDocCount() {
  const schema = readFeedsSchema()
  for (let count = 0; count <= MAX_PROBED_DOC_COUNT; count += 1) {
    if (validateItem(feedsPageWithDocCount(count), schema).length === 0) return count
  }
  return null
}

/** 「계약 버전의 의미」 제목 다음 줄부터 다음 제목 전까지. */
function contractVersionSection() {
  const start = README_LINES.findIndex((line) => /^#+\s*계약 버전의 의미/u.test(line))
  expect(start, 'README 「계약 버전의 의미」 절 제목을 찾지 못했다').toBeGreaterThan(-1)
  const rest = README_LINES.slice(start + 1)
  const end = rest.findIndex((line) => /^#{1,4}\s/u.test(line))
  return end === -1 ? rest : rest.slice(0, end)
}

describe('결속 — feeds 문서 참조 개수와 계약 버전 서술', () => {
  it('README feeds 반환값 구간이 적은 docs 최소 개수 == 검증기가 받아들이는 최소 개수', () => {
    // README 의 서술(「`docs` … N개 이상」)에서 N 을 읽고, feeds 스키마 검증이 N-1 건을 minItems 로
    //   거부하고 N 건을 받아들이는지 확인한다. 문서 쪽 숫자와 검증 거동이 함께 맞아야 통과한다.
    const { extractMarkerBlock } = markdownHelpers()
    const block = extractMarkerBlock(README, 'feeds-payload')
    expect(block, 'README 에 `contract:feeds-payload` 구간이 없다').not.toBeNull()
    if (block === null) throw new Error('feeds 반환값 구간이 없다')

    const documented = unique(
      block
        .filter((line) => line.includes('docs'))
        .flatMap((line) => captures(line, /(\d+)\s*개\s*이상/gu)),
    )
    expect(
      documented,
      'feeds 반환값 구간에 `docs` 의 최소 개수(「N개 이상」)를 적은 줄이 없거나 숫자가 엇갈린다',
    ).toHaveLength(1)
    const minimum = Number(documented[0])

    // 피드 카드는 문서를 1개 이상 가리킨다 — 0 을 적은 서술은 그 자체로 계약과 어긋난다.
    expect(minimum, 'feeds 의 docs 최소 개수는 1 이상이어야 한다').toBeGreaterThan(0)
    expect(smallestAcceptedDocCount(), 'feeds 스키마 검증이 받아들이는 최소 문서 수').toBe(minimum)
    const errors = validateItem(feedsPageWithDocCount(minimum - 1), readFeedsSchema())
    expect(errors.join(' '), '최소 개수 미만은 minItems 로 거부해야 한다').toContain('minItems')
  })

  it('README 「계약 버전의 의미」 의 지금 값 == 소스의 계약 번호', () => {
    const fromSource = captures(readSource('scripts/lib/payloads.ts'), /SCHEMA_VERSION = (\d+)/gu)
    expect(fromSource).toHaveLength(1)

    const documented = unique(
      contractVersionSection().flatMap((line) => captures(line, /지금 값은 `?(\d+)`?/gu)),
    )
    expect(documented, '「계약 버전의 의미」 에 「지금 값은 N」 서술이 없다').toEqual(fromSource)
  })

  // temporary(task): 이번 README 서술 추가에서 「첫 태그 전에는 번호를 올리지 않는다」 상시 규칙이 들어가는지 확인한다. README 에 그 줄이 들어가 리뷰를 거친 뒤 정리한다.
  it(
    'README 「계약 버전의 의미」 가 첫 태그 전에는 번호를 올리지 않는다는 상시 규칙을 적는다',
    changeDetectorTest({
      reason:
        '임시 고정. 상시 규칙은 배포 이력(태그)에 대한 운영 규칙이라 코드에 대응하는 값이 없어 문구를 본다. 같은 줄에 「첫 태그」와 「올리지 않」이 함께 나오는지만 확인하고 문장 전체는 고정하지 않는다.',
    }),
    () => {
      const ruleLines = contractVersionSection().filter(
        (line) => line.includes('첫 태그') && line.includes('올리지 않'),
      )

      expect(ruleLines, '「계약 버전의 의미」 에 첫 태그 전 상시 규칙 줄이 없다').not.toEqual([])
    },
  )
})
