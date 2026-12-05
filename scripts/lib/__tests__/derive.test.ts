// @vitest-environment node
//
// `derive.ts` 의 summary 파생 · excerpt · tree · tags 계약
//
// 피해야 하는 출력 형태:
//   docs 에 `md`·`html`·`backlinks`·`links`·`footnotes`·`path` 를 싣고(신 계약은 10키),
//   disable 스텁이 `{id,path,title,status}`(신 계약은 breadcrumb), tree 는 루트 래퍼 + `name` 키,
//   tags 는 `{docs:[], feed:[]}`(신 계약은 `Record<tag, docId[]>`), `excerpt` 가 아예 없다.
//
// 계약:
//   deriveForTest(parsedDocs, runGit) → { docs, pathToDoc, resolveTargetPath, tags, tree }
//     docs   : active = 10키 / disable = **4키 스텁**(id·breadcrumb·title·status)
//     tree   : [{ path, docs: id[], children }] — **루트 래퍼 없음**(최상위가 배열)
//     tags   : Record<tag, docId[]> — active 만
//     pathToDoc: **disable 포함**(위키링크 데드링크 방지)
//   breadcrumb 은 **문서 슬러그를 포함**한다 — path = breadcrumb.join('/')
import { describe, expect, it } from 'vitest'

import { checkAnchorExists, derive } from '../derive.ts'
import { isPlainObject } from '../schemaValidator.ts'
import { assertActiveDoc } from '#scripts/test-utils/payloadBuilders'

import type { RunGitText } from '../git.ts'
import type { SummaryDoc } from '../payloads.ts'

interface GitLogOptions {
  file: string
}

const deriveForTest = (parsedDocs: Parameters<typeof derive>[0], runGit: RunGitText) =>
  derive(parsedDocs, runGit, { wikiPrefix: 'wiki/' })

// git 생성 해시 — created/updated 파생용(이제 id 출처가 아니다).
const SAMSUNG_SHA = 'aaaaaaaaaaaa000000000000000000000000aaaa'
const HBM_SHA = 'bbbbbbbbbbbb111111111111111111111111bbbb'
const SUB_SHA = 'cccccccccccc222222222222222222222222cccc'
const DIS_SHA = 'dddddddddddd333333333333333333333333dddd'

// frontmatter 에 저작된 UUIDv7 doc id — 이제 derive 가 이 값을 그대로 싣는다(git 해시 아님).
const SAMSUNG_ID = '0192a000-0000-7000-8000-0000000000aa'
const HBM_ID = '0192b000-0000-7000-8000-0000000000bb'
const SUB_ID = '0192c000-0000-7000-8000-0000000000cc'
const DIS_ID = '0192d000-0000-7000-8000-0000000000dd'
const DEFAULT_ID = '0192e000-0000-7000-8000-0000000000ee'
const TSMC_ID = '0192f000-0000-7000-8000-0000000000ff'
const SK_HYNIX_ID = '01930000-0000-7000-8000-000000000001'
const AI_FOLDER_ID = '01930000-0000-7000-8000-000000000002'
const KOREAN_FOLDER_ID = '01930000-0000-7000-8000-000000000003'
const NESTED_AI_FOLDER_ID = '01930000-0000-7000-8000-000000000004'
const NESTED_KOREAN_FOLDER_ID = '01930000-0000-7000-8000-000000000005'
const AI_TAG_ID = '01930000-0000-7000-8000-000000000006'
const KOREAN_TAG_ID = '01930000-0000-7000-8000-000000000007'

/** `git log --follow --name-status --format=%H%x09%aI` 의 실제 출력(최신순). */
function aLog(sha: string, { file }: GitLogOptions) {
  const created = '2026-01-01T00:00:00Z'
  const updated = '2026-01-09T00:00:00Z'
  return [`${sha}\t${updated}`, '', `M\t${file}`, `${sha}\t${created}`, '', `A\t${file}`].join('\n')
}

const median = (values: readonly number[]) => {
  const value = values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
  if (value === undefined) throw new Error('중앙값을 구할 값이 없습니다')
  return value
}

const measure = (input: string) => {
  const samples = Array.from({ length: 3 }, () => {
    const start = performance.now()
    excerptOf(input)
    return performance.now() - start
  })
  return median(samples)
}

function aParsedDoc(patch: Partial<Parameters<typeof derive>[0][number]>) {
  const relPath = patch.relPath ?? 'concept/x'
  return {
    body: '## 정의\n\n본문 문단.\n',
    bodyLineOffset: 6,
    breadcrumb: relPath.split('/'), // 신 계약: 문서 슬러그 포함
    filePath: `/tmp/wiki/${relPath}.md`,
    frontmatter: {
      id: DEFAULT_ID,
      status: 'active',
      tags: [],
      title: relPath.split('/').at(-1),
      type: 'concept',
    },
    relPath,
    ...patch,
  }
}

/** 파일별(마지막 arg) 로그를 돌려주는 stub 러너. 경로는 부분일치로 찾는다(vault 접두사 주입에 무관). */
function makeRunner(logByRelPath: Readonly<Record<string, string>>) {
  return (args: readonly string[]) => {
    const file = String(args.at(-1))
    for (const [rel, log] of Object.entries(logByRelPath)) {
      if (file.includes(`${rel}.md`)) return log
    }
    return ''
  }
}

const WORLD = [
  aParsedDoc({
    body: '## 개요\n\n삼성전자는 **메모리**와 [[HBM#시장 구조|고대역폭]] 반도체를 다룬다[^1].\n\n## 사업 부문\n\nDS 와 DX 로 나뉜다.\n\n[^1]: 사업보고서\n',
    frontmatter: {
      aliases: ['Samsung'],
      id: SAMSUNG_ID,
      meta: { ticker: '005930' },
      status: 'active',
      tags: ['반도체'],
      title: '삼성전자',
      type: 'company',
    },
    relPath: 'company/삼성전자',
  }),
  aParsedDoc({
    body: '## 정의\n\nHBM 은 적층 메모리다.\n',
    frontmatter: { id: HBM_ID, status: 'active', tags: ['메모리'], title: 'HBM', type: 'concept' },
    relPath: 'tech/HBM',
  }),
  aParsedDoc({
    body: '## 개요\n\n자회사 문서.\n',
    frontmatter: {
      id: SUB_ID,
      status: 'active',
      tags: ['반도체'],
      title: '세메스',
      type: 'company',
    },
    relPath: 'company/자회사/세메스',
  }),
  aParsedDoc({
    body: '## 메모\n\n폐기 예정.\n',
    frontmatter: {
      id: DIS_ID,
      status: 'disable',
      tags: ['임시'],
      title: '폐문서',
      type: 'concept',
    },
    relPath: 'legacy/폐문서',
  }),
]

const WORLD_RUNNER = makeRunner({
  'company/삼성전자': aLog(SAMSUNG_SHA, { file: 'wiki/company/삼성전자.md' }),
  'company/자회사/세메스': aLog(SUB_SHA, { file: 'wiki/company/자회사/세메스.md' }),
  'legacy/폐문서': aLog(DIS_SHA, { file: 'wiki/legacy/폐문서.md' }),
  'tech/HBM': aLog(HBM_SHA, { file: 'wiki/tech/HBM.md' }),
})

function docOf(docs: readonly SummaryDoc[], relPath: string) {
  const doc = docs.find((doc) => doc.breadcrumb.join('/') === relPath)
  if (doc === undefined) throw new Error(`문서를 찾지 못했습니다: ${relPath}`)
  return doc
}

/** 본문 하나짜리 문서를 파생해 excerpt 만 뽑는다. */
function excerptOf(body: string) {
  const { docs } = deriveForTest(
    [aParsedDoc({ body, relPath: 'tech/HBM' })],
    makeRunner({ 'tech/HBM': aLog(HBM_SHA, { file: 'wiki/tech/HBM.md' }) }),
  )
  const [doc] = docs
  assertActiveDoc(doc)
  return doc.excerpt
}

describe('derive — summary docs 필드 집합', () => {
  it('active doc 은 정확히 10키다(md·html·backlinks·links·footnotes·path 부재)', () => {
    const { docs } = deriveForTest(WORLD, WORLD_RUNNER)

    expect(Object.keys(docOf(docs, 'company/삼성전자')).toSorted()).toEqual([
      'aliases',
      'breadcrumb',
      'created',
      'excerpt',
      'id',
      'status',
      'tags',
      'title',
      'type',
      'updated',
    ])
  })

  it('disable 은 4키 스텁이다(path 문자열 필드 없음 — breadcrumb 만)', () => {
    const { docs } = deriveForTest(WORLD, WORLD_RUNNER)

    expect(Object.keys(docOf(docs, 'legacy/폐문서')).toSorted()).toEqual([
      'breadcrumb',
      'id',
      'status',
      'title',
    ])
  })

  it('id 는 frontmatter UUIDv7 이고 created/updated 는 git 에서 파생된다', () => {
    const { docs } = deriveForTest(WORLD, WORLD_RUNNER)
    const samsung = docOf(docs, 'company/삼성전자')
    assertActiveDoc(samsung)

    expect(samsung.id).toBe(SAMSUNG_ID)
    expect(samsung.created).toBe('2026-01-01T00:00:00Z')
    expect(samsung.updated).toBe('2026-01-09T00:00:00Z')
  })

  it('숫자 id는 문자열로 변환하지 않고 빈 id로 파생한다', () => {
    const parsed = aParsedDoc({
      frontmatter: { id: 123, status: 'active', type: 'concept' },
      relPath: 'tech/HBM',
    })

    const { docs } = deriveForTest([parsed], WORLD_RUNNER)

    expect(docOf(docs, 'tech/HBM').id).toBe('')
    expect(parsed.frontmatter.id).toBe(123)
  })
})

describe('derive — tree (루트 래퍼 없음 · path 누적 경로 · 문서는 id)', () => {
  it('최상위가 배열이고 노드는 { path, docs: id[], children } 이다', () => {
    const { tree } = deriveForTest(WORLD, WORLD_RUNNER)
    const company = tree.find((node) => node.path === 'company')
    if (company === undefined) throw new Error('폴더를 찾지 못했습니다: company')

    expect(Object.keys(company).toSorted()).toEqual(['children', 'docs', 'path'])
    expect(company.docs).toEqual([SAMSUNG_ID]) // 문자열 id 배열
    const [subsidiary] = company.children
    if (subsidiary === undefined) throw new Error('자회사 폴더가 없습니다')
    expect(subsidiary.path).toBe('company/자회사') // 누적 경로
    expect(subsidiary.docs).toEqual([SUB_ID])
  })

  it('disable 만 있는 폴더는 노드 자체가 생기지 않는다', () => {
    // 2번째 케이스: disable 을 걸러내되 **빈 노드를 남기면** 사이드바에 빈 행이 생긴다.
    const { tree } = deriveForTest(WORLD, WORLD_RUNNER)

    expect(tree.map((node) => node.path).toSorted()).toEqual(['company', 'tech'])
  })

  it('같은 폴더의 문서 id 배열은 파일명에서 생성한 title 기준 ko locale 순서로 정렬된다', () => {
    const docs = [
      aParsedDoc({
        frontmatter: { id: TSMC_ID, status: 'active', tags: [], title: 'TSMC', type: 'company' },
        relPath: 'company/TSMC',
      }),
      aParsedDoc({
        frontmatter: {
          id: SAMSUNG_ID,
          status: 'active',
          tags: [],
          title: '삼성전자',
          type: 'company',
        },
        relPath: 'company/삼성전자',
      }),
      aParsedDoc({
        frontmatter: {
          id: SK_HYNIX_ID,
          status: 'active',
          tags: [],
          title: 'SK하이닉스',
          type: 'company',
        },
        relPath: 'company/SK하이닉스',
      }),
    ]
    const { tree } = deriveForTest(
      docs,
      makeRunner({
        'company/삼성전자': aLog(SAMSUNG_SHA, { file: 'wiki/company/삼성전자.md' }),
        'company/SK하이닉스': aLog(HBM_SHA, { file: 'wiki/company/SK하이닉스.md' }),
        'company/TSMC': aLog(SUB_SHA, { file: 'wiki/company/TSMC.md' }),
      }),
    )

    const company = tree.find((node) => node.path === 'company')
    if (company === undefined) throw new Error('폴더를 찾지 못했습니다: company')
    expect(company.docs).toEqual([SK_HYNIX_ID, TSMC_ID, SAMSUNG_ID])
  })

  it('최상위와 재귀 폴더는 자기 세그먼트 기준으로 영문 시작 폴더를 먼저 정렬한다', () => {
    const docs = [
      aParsedDoc({
        frontmatter: {
          id: KOREAN_FOLDER_ID,
          status: 'active',
          tags: [],
          title: '한글 폴더',
          type: 'concept',
        },
        relPath: '가나다/doc',
      }),
      aParsedDoc({
        frontmatter: {
          id: AI_FOLDER_ID,
          status: 'active',
          tags: [],
          title: 'AI 폴더',
          type: 'concept',
        },
        relPath: 'AI/doc',
      }),
      aParsedDoc({
        frontmatter: {
          id: NESTED_KOREAN_FOLDER_ID,
          status: 'active',
          tags: [],
          title: '중첩 한글 폴더',
          type: 'concept',
        },
        relPath: '분야/반도체/doc',
      }),
      aParsedDoc({
        frontmatter: {
          id: NESTED_AI_FOLDER_ID,
          status: 'active',
          tags: [],
          title: '중첩 AI 폴더',
          type: 'concept',
        },
        relPath: '분야/AI/doc',
      }),
    ]
    const { tree } = deriveForTest(
      docs,
      makeRunner({
        'AI/doc': aLog(HBM_SHA, { file: 'wiki/AI/doc.md' }),
        '가나다/doc': aLog(SAMSUNG_SHA, { file: 'wiki/가나다/doc.md' }),
        '분야/AI/doc': aLog(SUB_SHA, { file: 'wiki/분야/AI/doc.md' }),
        '분야/반도체/doc': aLog(DIS_SHA, { file: 'wiki/분야/반도체/doc.md' }),
      }),
    )

    expect(tree.map((node) => node.path)).toEqual(['AI', '가나다', '분야'])
    const field = tree.find((node) => node.path === '분야')
    if (field === undefined) throw new Error('폴더를 찾지 못했습니다: 분야')
    expect(field.children.map((node) => node.path)).toEqual(['분야/AI', '분야/반도체'])
  })

  it('폴더 없이 wiki 바로 아래 있는 문서는 경로가 빈 노드 하나에 모여 맨 앞에 온다', () => {
    const ROOT_KO_ID = '01930000-0000-7000-8000-000000000008'
    const ROOT_EN_ID = '01930000-0000-7000-8000-000000000009'
    const docs = [
      aParsedDoc({ frontmatter: { id: ROOT_KO_ID, status: 'active' }, relPath: '한글 개요' }),
      aParsedDoc({ frontmatter: { id: HBM_ID, status: 'active' }, relPath: 'tech/HBM' }),
      aParsedDoc({ frontmatter: { id: ROOT_EN_ID, status: 'active' }, relPath: 'About' }),
    ]
    const { tree } = deriveForTest(
      docs,
      makeRunner({
        About: aLog(SUB_SHA, { file: 'wiki/About.md' }),
        'tech/HBM': aLog(HBM_SHA, { file: 'wiki/tech/HBM.md' }),
        '한글 개요': aLog(SAMSUNG_SHA, { file: 'wiki/한글 개요.md' }),
      }),
    )

    // 트리 노드의 path 는 그 문서들의 `breadcrumb.slice(0, -1).join('/')` 이므로 루트 문서는 '' 다.
    expect(tree.map(({ docs: ids, path }) => ({ ids, path }))).toEqual([
      { ids: [ROOT_EN_ID, ROOT_KO_ID], path: '' },
      { ids: [HBM_ID], path: 'tech' },
    ])
  })

  it('루트 문서가 없으면 경로가 빈 노드를 만들지 않는다', () => {
    const { tree } = deriveForTest(
      [aParsedDoc({ frontmatter: { id: HBM_ID, status: 'active' }, relPath: 'tech/HBM' })],
      makeRunner({ 'tech/HBM': aLog(HBM_SHA, { file: 'wiki/tech/HBM.md' }) }),
    )

    expect(tree.map(({ path }) => path)).toEqual(['tech'])
  })
})

describe('derive — tags (Record<tag, docId[]>)', () => {
  it('숫자 원소가 든 tags는 빈 배열로 파생하고 태그 인덱스에 넣지 않는다', () => {
    const parsed = aParsedDoc({
      frontmatter: { id: HBM_ID, status: 'active', tags: [1], type: 'concept' },
      relPath: 'tech/HBM',
    })

    const { docs, tags } = deriveForTest([parsed], WORLD_RUNNER)
    const doc = docOf(docs, 'tech/HBM')
    assertActiveDoc(doc)

    expect(doc.tags).toEqual([])
    expect(tags).toEqual({})
    expect(parsed.frontmatter.tags).toEqual([1])
  })

  it('active 문서만 역색인하고 feed 배열은 없다', () => {
    const { tags } = deriveForTest(WORLD, WORLD_RUNNER)

    const semiconductorDocs = tags['반도체']
    if (semiconductorDocs === undefined) throw new Error('태그를 찾지 못했습니다: 반도체')
    expect(semiconductorDocs.toSorted()).toEqual([SAMSUNG_ID, SUB_ID].toSorted())
    expect(tags['메모리']).toEqual([HBM_ID])
    expect('임시' in tags).toBe(false) // disable 문서의 태그는 키가 생기지 않는다
  })

  it('__proto__·constructor 태그도 실제 키로 직렬화한다(JSON payload 계약)', () => {
    const relPath = 'tech/prototype-safe'
    const { tags } = deriveForTest(
      [
        aParsedDoc({
          frontmatter: {
            id: HBM_ID,
            status: 'active',
            tags: ['__proto__', 'constructor'],
            title: '프로토타입 안전 문서',
            type: 'concept',
          },
          relPath,
        }),
      ],
      makeRunner({ [relPath]: aLog(HBM_SHA, { file: `wiki/${relPath}.md` }) }),
    )

    // eslint-disable-next-line unicorn/prefer-structured-clone -- derive-json-roundtrip-keys; JSON 직렬화 경계에서 배송되는 키를 검증한다.
    const payloadTags: unknown = JSON.parse(JSON.stringify(tags))
    if (!isPlainObject(payloadTags)) throw new Error('직렬화한 태그가 객체가 아닙니다')

    expect(payloadTags.__proto__).toEqual([HBM_ID])
    expect(payloadTags.constructor).toEqual([HBM_ID])
  })

  it('태그 키는 영문 시작 태그를 한글 시작 태그보다 먼저 정렬한다', () => {
    const docs = [
      aParsedDoc({
        frontmatter: {
          id: KOREAN_TAG_ID,
          status: 'active',
          tags: ['반도체'],
          title: '한글 태그',
          type: 'concept',
        },
        relPath: 'tag/korean',
      }),
      aParsedDoc({
        frontmatter: {
          id: AI_TAG_ID,
          status: 'active',
          tags: ['AI'],
          title: 'AI 태그',
          type: 'concept',
        },
        relPath: 'tag/ai',
      }),
    ]
    const { tags } = deriveForTest(
      docs,
      makeRunner({
        'tag/ai': aLog(HBM_SHA, { file: 'wiki/tag/ai.md' }),
        'tag/korean': aLog(SAMSUNG_SHA, { file: 'wiki/tag/korean.md' }),
      }),
    )

    expect(Object.keys(tags)).toEqual(['AI', '반도체'])
  })
})

describe('derive — excerpt (본문 첫 문단 평문 160자)', () => {
  it.each([
    ['[[제목]]', '제목'],
    ['[[제목#앵커]]', '제목'],
    ['[[제목|별칭]]', '별칭'],
    ['[[제목#앵커|별칭]]', '별칭'],
    ['[[#앵커]]', '앵커'],
  ])('위키링크 %s 의 표시 텍스트를 유지한다', (input, expected) => {
    expect(excerptOf(input)).toBe(expected)
  })

  it.each(['제목', '앵커', '별칭'])(
    '위키링크 %s 절은 256자까지 해석하고 초과하면 원문을 보존한다',
    (part) => {
      const link = (length: number) => {
        const text = '가'.repeat(length)
        if (part === '제목') return `[[${text}]]`
        if (part === '앵커') return `[[제목#${text}]]`
        return `[[제목#앵커|${text}]]`
      }
      expect(excerptOf(link(256))).toBe(part === '앵커' ? '제목' : '가'.repeat(160))
      expect(excerptOf(link(257))).toBe(link(257).slice(0, 160))
    },
  )

  it('닫히지 않은 위키링크는 입력 길이에 선형으로 처리한다(12K→48K 에 시간이 약 4배)', () => {
    // 절대 시간 문턱(예: 200ms)은 느린 CI 에서 흔들린다. 파생 시간의 대부분은 마크다운 파서가 쓰므로,
    // 길이 4배에 시간이 제곱(약 16배)으로 늘지 않는지를 같은 환경의 12K 측정치에 상대 비교해 가른다.
    // 하한(MIN_BUDGET_MS)은 12K 측정치가 너무 작을 때 잡음이 비율을 흔드는 것을 막는다.
    const MIN_BUDGET_MS = 100
    const LINEAR_RATIO_LIMIT = 6
    const small = '[[a'.repeat(4000)
    const large = '[[a'.repeat(16_000)
    excerptOf(small) // 첫 호출의 모듈 초기화·JIT 비용을 측정에서 뺀다

    const smallMs = measure(small)
    const largeMs = measure(large)

    expect(excerptOf(large)).toBe(large.slice(0, 160))
    expect(largeMs).toBeLessThan(smallMs * LINEAR_RATIO_LIMIT + MIN_BUDGET_MS)
  })

  it('heading 을 건너뛰고 첫 문단을 취한다', () => {
    expect(excerptOf('## 정의\n\nHBM 은 적층 메모리다.\n\n## 로드맵\n\nHBM4 로 이어진다.\n')).toBe(
      'HBM 은 적층 메모리다.',
    )
  })

  it('마크다운 마커·위키링크·각주 마커를 스트립한다(불릿 블록)', () => {
    expect(excerptOf('## 기업\n\n- [[삼성전자]]\n- [[SK하이닉스]]\n- [[TSMC]]\n')).toBe(
      '삼성전자 SK하이닉스 TSMC',
    )
    expect(
      excerptOf('## 개요\n\n**메모리**와 [[HBM#시장 구조|고대역폭]] 반도체를 다룬다[^1].\n'),
    ).toBe('메모리와 고대역폭 반도체를 다룬다.')
  })

  it('160자를 초과하면 앞에서 160자로 자른다(말줄임표 없음)', () => {
    const excerpt = excerptOf(`## 정의\n\n${'가'.repeat(200)}\n`)

    expect(excerpt).toHaveLength(160)
    expect(excerpt).toBe('가'.repeat(160))
  })

  it('excerpt 는 `<`·`&` 를 평문 그대로 보존한다', () => {
    expect(excerptOf('## 정의\n\nA < B & C 관계다.\n')).toBe('A < B & C 관계다.')
  })
})

describe('derive — 무결성 가드', () => {
  it('disable 문서도 pathToDoc 에는 남는다(위키링크 데드링크 방지)', () => {
    const { pathToDoc } = deriveForTest(WORLD, WORLD_RUNNER)

    expect(pathToDoc.has('legacy/폐문서')).toBe(true)
  })

  it('중복 id 판정은 doc-gate 로 이동했고 derive 는 throw 하지 않는다', () => {
    const twins = [
      aParsedDoc({ relPath: 'concept/쌍둥이-A' }),
      aParsedDoc({ relPath: 'concept/쌍둥이-B' }),
    ]
    const sameSha = makeRunner({
      'concept/쌍둥이-A': aLog(SAMSUNG_SHA, { file: 'wiki/concept/쌍둥이-A.md' }),
      'concept/쌍둥이-B': aLog(SAMSUNG_SHA, { file: 'wiki/concept/쌍둥이-B.md' }),
    })

    expect(() => deriveForTest(twins, sameSha)).not.toThrow()
  })

  it('미커밋 문서(빈 로그)는 명시적으로 실패한다', () => {
    expect(() => deriveForTest([aParsedDoc({ relPath: 'concept/new' })], () => '')).toThrow()
  })
})

// 위키링크의 대상은 전체 경로 또는 유일한 문서 파일명이고, 앵커는 대상 문서의 heading 슬러그나
//   `^블록id` 다. 문서 집행 테스트가 이 두 판정으로 데드링크·동명 문서 충돌을 가른다.
describe('위키링크 대상·앵커 해석', () => {
  const LINKED = [
    aParsedDoc({
      body: '## 메모리 로드맵\n\nHBM 일정이다. ^roadmap-1\n\n## 사업 부문\n\n본문.\n',
      frontmatter: { aliases: ['Samsung'], id: SAMSUNG_ID, status: 'active', type: 'concept' },
      relPath: 'company/삼성전자',
    }),
    aParsedDoc({ frontmatter: { id: HBM_ID, status: 'active' }, relPath: 'tech/HBM' }),
    aParsedDoc({ frontmatter: { id: SUB_ID, status: 'active' }, relPath: 'kr/공통' }),
    aParsedDoc({ frontmatter: { id: DIS_ID, status: 'active' }, relPath: 'us/공통' }),
  ]
  const LINKED_RUNNER = makeRunner(
    Object.fromEntries(
      LINKED.map(({ relPath }) => [relPath, aLog(SAMSUNG_SHA, { file: `wiki/${relPath}.md` })]),
    ),
  )
  const { pathToDoc, resolveTargetPath } = deriveForTest(LINKED, LINKED_RUNNER)

  it.each([
    ['전체 경로', 'company/삼성전자', 'company/삼성전자'],
    ['유일한 파일명', 'HBM', 'tech/HBM'],
  ])('%s 로 적은 대상은 그 문서 경로로 풀린다', (_case, target, expected) => {
    expect(resolveTargetPath(target)).toEqual({ ambiguous: false, path: expected })
  })

  it('두 문서가 같은 파일명이면 어느 쪽도 고르지 않고 후보를 모두 알린다', () => {
    const resolved = resolveTargetPath('공통')

    expect(resolved).toMatchObject({ ambiguous: true, path: null })
    expect(resolved.candidates?.toSorted()).toEqual(['kr/공통', 'us/공통'])
  })

  it.each([
    ['없는 문서', '없는문서'],
    ['검색용 별칭', 'Samsung'],
  ])('%s 는 대상이 아니다', (_case, target) => {
    expect(resolveTargetPath(target)).toEqual({ ambiguous: false, path: null })
  })

  it.each([
    ['heading 슬러그', '메모리-로드맵', true],
    ['슬러그로 바뀌는 heading 원문', '사업 부문', true],
    ['블록 id', '^roadmap-1', true],
    ['없는 heading', '재무', false],
    ['없는 블록 id', '^roadmap-2', false],
  ])('앵커가 %s 이면 존재 판정은 %s 다', (_case, anchor, exists) => {
    expect(checkAnchorExists(pathToDoc, 'company/삼성전자', anchor)).toBe(exists)
  })

  it('없는 문서의 앵커는 없는 앵커다', () => {
    expect(checkAnchorExists(pathToDoc, 'company/없는문서', '개요')).toBe(false)
  })

  it('앵커를 적지 않은 링크는 앵커 판정에서 걸리지 않는다', () => {
    expect(checkAnchorExists(pathToDoc, 'company/없는문서', undefined)).toBe(true)
  })
})
