import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { feedsArtifactPath, reportPath } from '../lib/artifact.ts'
import { SCHEMA_VERSION } from '../lib/payloads.ts'
import { loadSchema, validateItem } from '../lib/schemaValidator.ts'
import {
  DOC_A,
  aFeedItem,
  aFeeds,
  assertObjectRecord,
  assertSchemaObject,
  assertString,
  assertStringArray,
  readSchemaDefinition,
  readSchemaProperty,
} from '../test-utils/payloadBuilders.ts'
import {
  CONTRACT_REL_PATH,
  ENV_PLACEHOLDER,
  endpointOf,
  requirePublicContract,
} from '../test-utils/contractFile.ts'
import type { PublicContract } from '../test-utils/contractFile.ts'

/** 이 테스트가 쓰는 README 마크다운 헬퍼 표면. 헬퍼 모듈의 타입 선언이 아니라 테스트가 요구하는 계약이다. */
interface ReadmeMarkdownHelpers {
  extractMarkerBlock: (markdown: string, name: string) => string[] | null
}

const HELPER_PATH = fileURLToPath(new URL('../test-utils/readmeMarkdown.ts', import.meta.url))

function assertReadmeMarkdownHelpers(value: unknown): asserts value is ReadmeMarkdownHelpers {
  assertObjectRecord(value)
  if (typeof value.extractMarkerBlock !== 'function') {
    throw new TypeError(`${HELPER_PATH} 가 extractMarkerBlock 함수를 내보내지 않는다`)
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
const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const README = readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8')

const captures = (text: string, pattern: RegExp) =>
  Array.from(text.matchAll(pattern), ([, capture]) => {
    assertString(capture)
    return capture
  })
const readFeedsSchema = () => loadSchema(path.join(REPO_ROOT, 'scripts/schema/feeds.schema.json'))

function requireBlock(markdown: string, name: string) {
  const block = markdownHelpers().extractMarkerBlock(markdown, name)
  if (block?.some((line) => line.trim()) !== true) {
    throw new Error(`비어 있지 않은 contract:${name} 마커 구간이 하나 있어야 한다`)
  }
  return block
}

function section(markdown: string, heading: string) {
  const lines = markdown.split('\n')
  const start = lines.findIndex((line) => line.trim() === heading)
  if (start === -1) throw new Error(`README 절 제목 누락: ${heading}`)
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => /^#{1,6}\s/.test(line))
  return (end === -1 ? rest : rest.slice(0, end)).join('\n')
}

function assertSameEntries(
  documented: readonly string[],
  actual: readonly string[],
  label: string,
) {
  expect(actual.length, label).toBeGreaterThan(0)
  expect(documented.toSorted(), label).toEqual(actual.toSorted())
}

function expandBraces(token: string) {
  const match = /^(.*)\{([^{}]+)\}(.*)$/.exec(token)
  if (match === null) return [token]
  const [, head, choices, tail] = match
  assertString(choices)
  return choices.split(',').map((choice) => `${String(head)}${choice.trim()}${String(tail)}`)
}

function assertArtifactPaths(markdown: string, actual: readonly string[]) {
  const documented = captures(
    requireBlock(markdown, 'artifacts').join('\n'),
    /^\|[^|\n]+\|\s*`([\w.-]+\/[\w./<>{},*-]+)`\s*\|/gm,
  ).flatMap((token) => expandBraces(token))
  assertSameEntries([...new Set(documented)], actual, '산출물 경로')

  // 환경을 빼면 환경별 발행 파일을 찾지 못하거나 다른 환경의 파일을 읽게 된다.
  const stale = actual.map((template) => template.replace(`.${ENV_PLACEHOLDER}`, ''))
  const reported = captures(markdown, /(?:^|[\s`(])([\w.-]+\/[\w./*<>-]+)/gm)
    .map((candidate) => candidate.replace(/\.$/, ''))
    .filter((candidate) =>
      stale.some(
        (old) =>
          old === candidate || (candidate.endsWith('.*') && old.startsWith(candidate.slice(0, -1))),
      ),
    )
  expect(reported, '환경 구분이 없는 발행 경로').toEqual([])
}

describe('README 산출물 경로', () => {
  it('산출물 표는 공개 계약의 발행 경로와 리포트 경로를 모두 안내한다', () => {
    const contract = requirePublicContract()
    const reports = (['json', 'txt'] as const).map((extension) =>
      path.relative(REPO_ROOT, reportPath(REPO_ROOT, ENV_PLACEHOLDER, extension)),
    )
    const templates = [...Object.values(contract.paths.artifacts), ...reports]
    const expanded = contract.envs.values.flatMap((env) => {
      const feed = path.relative(REPO_ROOT, feedsArtifactPath(REPO_ROOT, env))
      expect(contract.paths.artifacts.feeds?.replace(ENV_PLACEHOLDER, () => env)).toBe(feed)
      return templates.map((template) => template.replace(ENV_PLACEHOLDER, () => env))
    })
    expect(new Set(expanded).size, '산출물이 서로 덮어쓰는 경로').toBe(expanded.length)
    assertArtifactPaths(README, templates)
  })

  it('산출물 경로 검사는 마커 누락, 발행 경로 불일치, 환경 없는 경로를 잡는다', () => {
    const markdown =
      '<!-- contract:artifacts -->\n| 리포트 | `logs/a.<env>.{json,txt}` |\n<!-- /contract:artifacts -->'
    const actual = ['logs/a.<env>.json', 'logs/a.<env>.txt']
    assertArtifactPaths(markdown, actual)
    expect(() => {
      assertArtifactPaths(markdown.replace('json,txt', 'json,csv'), actual)
    }).toThrow(/산출물 경로/)
    expect(() => {
      assertArtifactPaths(markdown + '\n예전 위치 `logs/a.json`', actual)
    }).toThrow(/환경 구분/)
    expect(() => {
      assertArtifactPaths(markdown.replace('<!-- contract:artifacts -->', ''), actual)
    }).toThrow(/마커/)
  })
})

function assertSchemaDocumentation(
  markdown: string,
  schemas: readonly string[],
  wikiSchema: string,
) {
  const rows = requireBlock(markdown, 'artifacts')
  const documented = captures(rows.join('\n'), /^\|\s*`([\w.-]+\.schema\.json)`\s*\|/gm)
  assertSameEntries(
    documented,
    schemas.map((schema) => path.posix.basename(schema)),
    '스키마 파일 목록',
  )

  const counts = captures(markdown, /(?:JSON Schema|스키마)\s*(\d+)종/g).map(Number)
  expect(counts.length, '스키마 개수 서술').toBeGreaterThan(0)
  for (const count of counts) expect(count, '스키마 개수').toBe(schemas.length)

  const row = rows.find((line) => line.includes(`\`${path.posix.basename(wikiSchema)}\``))
  expect(row, 'wiki 응답 스키마의 용도 설명').toMatch(/응답/u)
}

describe('README 스키마 목록', () => {
  it('스키마 표와 개수는 실제 파일과 일치하고 wiki 응답 스키마의 용도를 밝힌다', () => {
    const contract = requirePublicContract()
    const onDisk = readdirSync(path.join(REPO_ROOT, 'scripts/schema'))
      .filter((file) => file.endsWith('.json'))
      .map((file) => `scripts/schema/${file}`)
    assertSameEntries(contract.schemas, onDisk, '공개 계약과 디스크의 스키마 파일 목록')
    const { stdout } = endpointOf(contract, 'wiki')
    if (stdout === null) throw new Error('공개 계약에 wiki 응답 스키마가 없다')
    expect(() => {
      assertSchemaDocumentation(README, onDisk, stdout)
    }).not.toThrow()
  })

  it('스키마 목록 검사는 잘못된 파일명, 개수, wiki 스키마 설명을 잡는다', () => {
    const wikiSchema = 'scripts/schema/note.schema.json'
    const markdown =
      '<!-- contract:artifacts -->\n스키마 1종\n| `note.schema.json` | wiki 응답 |\n<!-- /contract:artifacts -->'
    assertSchemaDocumentation(markdown, [wikiSchema], wikiSchema)
    expect(() => {
      assertSchemaDocumentation(
        markdown.replace('note.schema', 'old.schema'),
        [wikiSchema],
        wikiSchema,
      )
    }).toThrow(/파일 목록/)
    expect(() => {
      assertSchemaDocumentation(markdown.replace('1종', '2종'), [wikiSchema], wikiSchema)
    }).toThrow(/스키마 개수/)
    expect(() => {
      assertSchemaDocumentation(
        markdown.replace('wiki 응답', '내부 설정'),
        [wikiSchema],
        wikiSchema,
      )
    }).toThrow(/용도 설명/)
  })
})

function assertVersionDocumentation(markdown: string, version: number) {
  const artifactText = requireBlock(markdown, 'artifacts').join('\n')
  const artifacts = captures(artifactText, /schemaVersion["`]?\s*[:=]\s*`?(\d+)/g)
  const notes = section(markdown, '#### 계약 버전의 의미')
  const current = captures(notes, /지금 값은 `?(\d+)`?/gu)

  expect(Number.isSafeInteger(version) && version > 0, 'wire 계약 버전은 양의 정수다').toBe(true)
  expect([...new Set(artifacts)], '산출물의 wire 계약 버전').toEqual([String(version)])
  expect([...new Set(current)], '계약 버전의 의미 절의 지금 값').toEqual([String(version)])
  // 독자는 배포 기준점 전까지 버전을 유지한다. 첫 소비자 등장을 번호 초기화 조건으로 안내하면 잘못된 버전을 배포할 수 있다.
  expect(notes, '첫 소비자 등장을 버전 초기화 조건으로 설명했다').not.toContain(
    '첫 소비자가 붙는 시점에',
  )
}

describe('README wire 계약 버전', () => {
  it('산출물과 계약 버전 설명은 payload 소스의 wire 계약 버전과 일치한다', () => {
    expect(() => {
      assertVersionDocumentation(README, SCHEMA_VERSION)
    }).not.toThrow()
  })

  it('버전 검사는 버전 불일치와 뒤집힌 초기화 조건을 잡는다', () => {
    const markdown =
      '<!-- contract:artifacts -->\n`schemaVersion: 12`\n<!-- /contract:artifacts -->\n#### 계약 버전의 의미\n지금 값은 12다.'
    assertVersionDocumentation(markdown, 12)
    expect(() => {
      assertVersionDocumentation(markdown, 13)
    }).toThrow(/산출물의 wire 계약 버전/)
    expect(() => {
      assertVersionDocumentation(markdown.replace('지금 값은 12', '지금 값은 13'), 12)
    }).toThrow(/지금 값/)
    expect(() => {
      assertVersionDocumentation(markdown + ' 첫 소비자가 붙는 시점에 초기화한다.', 12)
    }).toThrow(/초기화 조건/)
  })
})

function assertImportanceTable(markdown: string, values: readonly string[]) {
  const block = requireBlock(markdown, 'importance').join('\n')
  const documented = captures(block, /^\|\s*`([^`]+)`\s*\|/gm)
  assertSameEntries(documented, values, 'Importance 허용값')
}

function assertExitCodeTable(markdown: string, exitCodes: PublicContract['exitCodes']) {
  const block = requireBlock(markdown, 'exit-codes').join('\n')
  const documented = captures(block, /^\|\s*`exit(?: code)? (\d+)`\s*\|/gm)
  assertSameEntries(documented, Object.keys(exitCodes), '종료 코드')
}

const envelopeWithImportance = (importance: string) =>
  aFeeds().withItem(aFeedItem().with({ importance })).build()

describe('README 열거값', () => {
  it('Importance 표는 feeds 스키마의 enum을 안내하고 검증기는 허용값만 받는다', () => {
    const schema = readFeedsSchema()
    assertSchemaObject(schema)
    const values = readSchemaProperty(readSchemaDefinition(schema, 'feedItem'), 'importance').enum
    assertStringArray(values)
    assertImportanceTable(README, values)

    for (const value of values)
      expect(validateItem(envelopeWithImportance(value), schema), value).toEqual([])
    expect(validateItem(envelopeWithImportance('not-an-importance'), schema).join(' ')).toContain(
      'enum 위반',
    )
  })

  it('Importance 표 검사는 순서 변경을 허용하고 누락과 여분의 값을 잡는다', () => {
    const markdown =
      '<!-- contract:importance -->\n| `queued` | 대기 |\n| `sent` | 발송 |\n<!-- /contract:importance -->'
    assertImportanceTable(markdown, ['sent', 'queued'])
    expect(() => {
      assertImportanceTable(markdown.replace('queued', 'other'), ['sent', 'queued'])
    }).toThrow(/Importance 허용값/)
  })

  it('종료 코드 표는 공개 계약이 정한 모든 코드를 안내한다', () => {
    // publicContract 계약 테스트가 각 코드의 실제 CLI 종료 동작을 확인한다.
    expect(() => {
      assertExitCodeTable(README, requirePublicContract().exitCodes)
    }).not.toThrow()
  })

  it('종료 코드 표 검사는 여러 자리 코드도 읽고 잘못된 코드를 잡는다', () => {
    const markdown =
      '<!-- contract:exit-codes -->\n| `exit 0` | 성공 |\n| `exit 12` | 실패 |\n<!-- /contract:exit-codes -->'
    const exitCodes = { 0: 'success', 12: 'failure' } as const
    assertExitCodeTable(markdown, exitCodes)
    expect(() => {
      assertExitCodeTable(markdown.replace('exit 12', 'exit 2'), exitCodes)
    }).toThrow(/종료 코드/)
  })
})

function assertEnvironmentDocumentation(markdown: string, envs: PublicContract['envs']) {
  const scope = section(markdown, '### 공통 계약')
  const row = /^\|\s*`--env`\s*\|(.*)$/m.exec(scope)?.[1]
  if (row === undefined) throw new Error('공통 계약에 --env 표 행이 없다')
  const [values, fallback = ''] = row.split('생략하면', 2)
  assertString(values)
  assertSameEntries(captures(values, /`([^`]+)`/g), envs.values, '환경 허용값')
  expect(captures(fallback, /`([^`]+)`/g), '환경 기본값').toEqual([envs.default])

  const explanation = scope
    .split('\n')
    .find((line) => line.includes('`--env`') && line.includes('fail-closed'))
  expect(explanation, '환경 생략 시 가시성 기본값 설명').toBeDefined()
  assertString(explanation)
  const explainedFallback = /(?:미지정|생략)[^.]*?\b([a-z][\w-]*)\b/i.exec(explanation)?.[1]
  expect(explainedFallback, '환경 생략 시 가시성 기본값 설명').toBe(envs.default)
}

describe('README 환경 옵션', () => {
  it('공통 계약은 공개 계약의 환경 허용값과 fail-closed 기본값을 밝힌다', () => {
    // 공개 범위가 좁은 환경으로 떨어지는 실제 동작은 cli.options 테스트가 확인한다.
    expect(() => {
      assertEnvironmentDocumentation(README, requirePublicContract().envs)
    }).not.toThrow()
  })

  it('환경 옵션 검사는 알 수 없는 환경, 잘못된 기본값과 다른 절로 빠진 안내를 잡는다', () => {
    const markdown =
      '### 공통 계약\n| `--env` | `test` 또는 `live`. 생략하면 `live` |\n`--env` 는 fail-closed 다. 미지정이면 live.\n'
    const envs = { default: 'live', values: ['test', 'live'] }
    assertEnvironmentDocumentation(markdown, envs)
    expect(() => {
      assertEnvironmentDocumentation(markdown.replace('`test`', '`other`'), envs)
    }).toThrow(/환경 허용값/)
    expect(() => {
      assertEnvironmentDocumentation(markdown.replace('생략하면 `live`', '생략하면 `test`'), envs)
    }).toThrow(/환경 기본값/)
    expect(() => {
      assertEnvironmentDocumentation(
        markdown.replace('`--env` 는', '### 별도 절\n`--env` 는'),
        envs,
      )
    }).toThrow(/가시성 기본값/)
  })
})

const INVOCATION_STATUS_WORDS = { current: '정식', planned: '예정' } as const

function assertInvocationDocumentation(
  markdown: string,
  forms: PublicContract['invocation']['forms'],
) {
  const block = requireBlock(markdown, 'invocation')
  const contractLink = `\`${CONTRACT_REL_PATH}\``
  expect(block.join('\n'), '공개 계약 파일 경로').toContain(contractLink)

  const documented = Array.from(
    block.join('\n').matchAll(/^[-*]\s+`([^`]+)`[^\S\n]+([^\n]*)/gm),
    ([, command, explanation]) => {
      assertString(explanation)
      const status = /^[\s—:*-]*(정식|예정)/u.exec(explanation)?.[1] ?? '상태 누락'
      return `${String(command)} (${status})`
    },
  )
  const declared = forms.map(
    ({ command, status }) => `${command} (${INVOCATION_STATUS_WORDS[status]})`,
  )
  assertSameEntries(documented, declared, '호출 형태와 상태')

  const updateNote = block.find(
    (line) =>
      line.includes(contractLink) &&
      line.includes('옵션') &&
      /추가|바꾸|바뀌|변경/u.test(line) &&
      line.includes('함께'),
  )
  expect(updateNote, '옵션 변경 시 공개 계약도 함께 고친다는 안내').toBeDefined()
}

describe('README 호출 형태', () => {
  it('호출 구간은 공개 계약의 위치와 호출 형태별 상태, CLI 변경 시 갱신 방법을 안내한다', () => {
    expect(() => {
      assertInvocationDocumentation(README, requirePublicContract().invocation.forms)
    }).not.toThrow()
  })

  it('호출 구간 검사는 호출 누락, 상태 오기와 계약 갱신 안내 누락을 잡는다', () => {
    const lines = [
      '<!-- contract:invocation -->',
      `공개 계약은 \`${CONTRACT_REL_PATH}\``,
      '- `node demo.ts` — **정식**.',
      '- `tool demo` — **예정**.',
      `CLI 옵션을 추가하면 \`${CONTRACT_REL_PATH}\` 도 함께 고친다.`,
      '<!-- /contract:invocation -->',
    ]
    const forms: PublicContract['invocation']['forms'] = [
      { command: 'tool demo', status: 'planned' },
      { command: 'node demo.ts', status: 'current' },
    ]
    const markdown = lines.join('\n')
    assertInvocationDocumentation(markdown, forms)
    expect(() => {
      assertInvocationDocumentation(markdown.replace('- `tool demo`', '- `other demo`'), forms)
    }).toThrow(/호출 형태/)
    expect(() => {
      assertInvocationDocumentation(markdown.replace('**정식**', '**예정**'), forms)
    }).toThrow(/호출 형태/)
    expect(() => {
      assertInvocationDocumentation(markdown.replace('함께', '나중에'), forms)
    }).toThrow(/옵션 변경 시 공개 계약/)
  })
})

/** 항목 하나가 문서 `count` 건을 가리키는 feeds 페이지. */
const feedsPageWithDocCount = (count: number) =>
  aFeeds()
    .withItem(aFeedItem().refs(Array.from({ length: count }, () => ({ id: DOC_A.id }))))
    .build()

it('README feeds 반환값 구간이 적은 docs 최소 개수 == 검증기가 받아들이는 최소 개수', () => {
  // README 의 서술(「`docs` … N개 이상」)에서 N 을 읽고, feeds 스키마 검증이 N-1 건을 minItems 로
  //   거부하고 N 건을 받아들이는지 확인한다. 문서 쪽 숫자와 검증 거동이 함께 맞아야 통과한다.
  const block = requireBlock(README, 'feeds-payload')

  const documented = [
    ...new Set(
      block
        .filter((line) => line.includes('docs'))
        .flatMap((line) => captures(line, /(\d+)\s*개\s*이상/gu)),
    ),
  ]
  expect(
    documented,
    'feeds 반환값 구간에 `docs` 의 최소 개수(「N개 이상」)를 적은 줄이 없거나 숫자가 엇갈린다',
  ).toHaveLength(1)
  const minimum = Number(documented[0])

  // 피드 카드는 문서를 1개 이상 가리킨다 — 0 을 적은 서술은 그 자체로 계약과 어긋난다.
  expect(minimum, 'feeds 의 docs 최소 개수는 1 이상이어야 한다').toBeGreaterThan(0)
  const schema = readFeedsSchema()
  expect(validateItem(feedsPageWithDocCount(minimum), schema), '문서에 적은 최소 개수').toEqual([])
  const errors = validateItem(feedsPageWithDocCount(minimum - 1), schema)
  expect(errors.join(' '), '최소 개수 미만은 minItems 로 거부해야 한다').toContain('minItems')
})
