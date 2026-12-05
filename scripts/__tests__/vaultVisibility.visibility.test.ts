// 파싱·생성·피드의 실제 기능 결과를 확인한다.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { deriveGeneratedAt } from '../lib/parseVault.ts'

import { parsePayloads } from '../test-utils/vaultPayloads.ts'

import { cleanup, commit, git, initVault } from '../test-utils/tmpGitVault.ts'
import { assertSummaryDoc } from '../test-utils/payloadBuilders.ts'
import type { VaultPayloads } from '../test-utils/vaultPayloads.ts'

interface WikiDocOptions {
  body?: string | undefined
  draft?: boolean | undefined
  id?: string | undefined
  status?: string | undefined
  title?: string | undefined
  type?: string | undefined
}

interface SeedDoc extends WikiDocOptions {
  rel: string
}

interface KeyedSeedDoc extends SeedDoc {
  key: string
}

interface ProdContext {
  prodResult: VaultPayloads
}

interface IndexedContext extends ProdContext {
  ids: Record<string, string | undefined>
}

interface DualContext extends IndexedContext {
  devResult: VaultPayloads
}

// ── 합성 시딩 원자 (helpers/tmp-git-vault.writeDoc 는 draft·비유효 id 를 못 넣으므로 로컬 확장) ──
let idSeq = 0

function nextValidId() {
  idSeq += 1
  return `0192f0d0-0000-7000-8000-${idSeq.toString(16).padStart(12, '0')}`
}

/**
 * wiki/<rel>.md 를 유효 frontmatter 로 쓴다.
 *  - draft   : 지정 시 `draft: true|false` 프론트매터 추가(parseScalar → boolean).
 *  - id      : 명시하면 그대로(비유효 id 로 스키마-위반 앵커를 만들 때 사용), 생략 시 유효 UUIDv7.
 *  - status  : 'active' | 'disable'.
 * 반환: 이 문서의 frontmatter id(문서 집합 단언에 사용).
 */
function writeWikiDoc(
  root: string,
  rel: string,
  {
    body = '## 정의\n\n본문 문단이다.\n',
    draft,
    id,
    status = 'active',
    title,
    type = 'concept',
  }: WikiDocOptions = {},
) {
  const docId = id ?? nextValidId()
  const full = path.join(root, 'wiki', `${rel}.md`)
  mkdirSync(path.dirname(full), { recursive: true })
  const fm = [
    '---',
    `id: "${docId}"`,
    `title: ${String(title ?? rel.split('/').at(-1))}`,
    `type: ${type}`,
    `status: ${status}`,
  ]
  if (draft !== undefined) fm.push(`draft: ${String(draft)}`)
  fm.push('---', '', body)
  writeFileSync(full, fm.join('\n'))
  return docId
}

/** 문서 배열을 각각 chore 커밋으로 시딩하고 vault 경로를 돌려준다. */
function seedVault(docs: readonly SeedDoc[]) {
  const vault = initVault()
  for (const doc of docs) {
    const docId = writeWikiDoc(vault, doc.rel, doc)
    doc.id = docId
    commit(vault, `chore: ${doc.rel} 생성`)
  }
  return vault
}

/** summary.docs 의 id 집합(active 10키 · disable 4키 스텁 모두 id 를 갖는다). */
function docIds(result: VaultPayloads) {
  return result.summary.docs.map((doc) => doc.id)
}

/** 문서 끝에 문단을 덧붙인다(마지막 `##` 섹션에 속하므로 feed anchor 가 산출된다). */
function appendDoc(root: string, rel: string, paragraph: string) {
  const full = path.join(root, 'wiki', `${rel}.md`)
  writeFileSync(full, `${readFileSync(full, 'utf8')}\n${paragraph}\n`)
}

/** 어떤 feed item 이 주어진 doc id 를 참조하는가. */
function feedRefsId(result: VaultPayloads, id: string | undefined) {
  return result.feeds.items.some((item) => item.docs.some((doc) => doc.id === id))
}

// ────────────────────────────────────────────────────────────────────────────
// B. parsePayloads draft 필터 — OR-결합(flag / dev/ 폴더 / both)
//    Vault A(공용): keep(공개) · secretFlag(draft:true) · devFolder(dev/, 플래그無) · both(dev/+draft)
// ────────────────────────────────────────────────────────────────────────────
describe('draft 필터 — prod 제외 / dev 포함 (OR 이중신호)', () => {
  let ctx: DualContext
  let cleanupVault = ''

  beforeAll(() => {
    const docs: KeyedSeedDoc[] = [
      { key: 'keep', rel: 'concept/keep' }, // draft 미지정 → 공개(Layer A)
      { draft: true, key: 'secretFlag', rel: 'concept/secret' }, // 플래그만
      { key: 'devFolder', rel: 'dev/hidden' }, // dev/ 폴더만(플래그 없음)
      { draft: true, key: 'both', rel: 'dev/both' }, // 플래그 + dev/ 폴더 동시
      { key: 'devPrefix', rel: 'develop/notdraft' }, // dev 접두어이나 dev/ 세그먼트 아님 → 공개
    ]
    cleanupVault = seedVault(docs)
    const ids: Record<string, string | undefined> = {}
    for (const doc of docs) ids[doc.key] = doc.id
    // 같은 5문서 입력에서 prod 는 keep·devPrefix 2문서를, dev 는 5문서 모두를 노출한다.
    const prodResult = parsePayloads({ env: 'prod', vault: cleanupVault })
    const devResult = parsePayloads({ env: 'dev', vault: cleanupVault })
    ctx = { ids, prodResult, devResult }
  })

  afterAll(() => {
    cleanup(cleanupVault)
  })

  it('prod: draft 미지정 문서(keep)는 공개다 (Layer A fail-open — 반전 금지)', () => {
    expect(docIds(ctx.prodResult)).toContain(ctx.ids.keep)
  })

  it('prod: draft:true 플래그 문서(secretFlag)는 제외된다', () => {
    expect(docIds(ctx.prodResult)).not.toContain(ctx.ids.secretFlag)
  })

  it('prod: dev/ 폴더 문서(devFolder)는 플래그 없어도 제외된다 (백스톱)', () => {
    expect(docIds(ctx.prodResult)).not.toContain(ctx.ids.devFolder)
  })

  it('prod: 플래그+dev/ 동시(both)도 제외된다 (OR 이중신호 — AND 반전 방지)', () => {
    expect(docIds(ctx.prodResult)).not.toContain(ctx.ids.both)
  })

  it('prod: `develop/` 문서(devPrefix)는 dev/ 세그먼트가 아니므로 공개다 (접두어 오탐 방지)', () => {
    expect(docIds(ctx.prodResult)).toContain(ctx.ids.devPrefix)
  })

  it('dev: draft 문서 전부 포함(keep·secretFlag·devFolder·both·devPrefix)', () => {
    const ids = docIds(ctx.devResult)
    expect(ids).toContain(ctx.ids.keep)
    expect(ids).toContain(ctx.ids.secretFlag)
    expect(ids).toContain(ctx.ids.devFolder)
    expect(ids).toContain(ctx.ids.both)
    expect(ids).toContain(ctx.ids.devPrefix)
  })
})

// ────────────────────────────────────────────────────────────────────────────
// C. 빈 prod 빌드 — 전 문서 draft → 0문서 exit 0 + 유효 빈 payload
// ────────────────────────────────────────────────────────────────────────────
describe('빈 prod 빌드 — 전 문서 draft → 0문서 우아 처리', () => {
  let ctx: ProdContext
  let cleanupVault = ''

  beforeAll(() => {
    // 유효한 draft 문서만 있는 vault 는 prod 에서 문서 0건을 낸다.
    cleanupVault = seedVault([
      { draft: true, rel: 'concept/draft-a' },
      { draft: true, rel: 'concept/draft-b' },
    ])
    ctx = { prodResult: parsePayloads({ env: 'prod', vault: cleanupVault }) }
  })

  afterAll(() => {
    cleanup(cleanupVault)
  })

  it('prod 빌드는 throw 하지 않는다 (0문서 exit 0)', () => {
    // 유효한 draft 문서를 제외하는 것은 오류가 아니므로 throw 하지 않는다.
    expect(ctx.prodResult).toBeDefined()
  })

  it('prod summary.docs 가 빈 배열이다 (전 문서 draft)', () => {
    expect(ctx.prodResult.summary.docs).toEqual([])
  })

  it('prod feeds.items 가 비어 있다', () => {
    expect(ctx.prodResult.feeds.items).toEqual([])
  })

  it('deriveGeneratedAt([]) 는 1970 epoch 다 (빈 산출물 경로 회귀 가드)', () => {
    // SOURCE_DATE_EPOCH 미설정 + 빈 산출물 → scripts/lib/parseVault.ts 의 deriveGeneratedAt 이 epoch 로 폴백한다.
    vi.stubEnv('SOURCE_DATE_EPOCH', undefined)
    expect(deriveGeneratedAt([])).toBe('1970-01-01T00:00:00.000Z')
  })
})

// ────────────────────────────────────────────────────────────────────────────
// D. prod 누출 0 — id 기반 구조 단언(정본) + "draft" 필드 grep(보강)
// ────────────────────────────────────────────────────────────────────────────
describe('prod summary 누출 0 — draft 문서 id 부재(정본) + draft 필드 부재(보강)', () => {
  let ctx: IndexedContext
  let cleanupVault = ''

  beforeAll(() => {
    const vault = initVault()
    const ids: Record<string, string | undefined> = {
      keep: writeWikiDoc(vault, 'concept/keep'),
    }
    commit(vault, 'chore: keep 생성')
    ids.secret = writeWikiDoc(vault, 'concept/secret', { draft: true })
    commit(vault, 'chore: secret 생성')
    // draft 문서를 가리키는 실제 `feed:` 커밋 — 피드 payload 에 draft 문서 id 가 실리는 상태를 만든다.
    appendDoc(vault, 'concept/secret', '비공개 소식이 추가됐다.')
    commit(vault, 'feed: secret 소식\n\n본문.\n\nKeywords: 소식\nImportance: normal')
    cleanupVault = vault
    ctx = { ids, prodResult: parsePayloads({ env: 'prod', vault }) }
  })

  afterAll(() => {
    cleanup(cleanupVault)
  })

  it('secret(draft) id 가 직렬화 prod summary 어디에도 없다 (정본 구조 단언 · 피드는 id 를 싣고 숨김은 summary 가 맡는다)', () => {
    const serialized = JSON.stringify({ summary: ctx.prodResult.summary })

    expect(docIds(ctx.prodResult)).not.toContain(ctx.ids.secret)
    expect(serialized).not.toContain(ctx.ids.secret)
    // 과잉검출 방지 2번째 케이스: keep 은 그대로 실린다.
    expect(serialized).toContain(ctx.ids.keep)
  })

  it('prod payload 에 "draft" 필드 토큰이 없다 (보강 grep — pick 화이트리스트라 현행도 green, 미래 회귀 방어)', () => {
    // 앵커: draft 문서를 가리키는 피드가 실제로 있고 id 를 싣는다 — 피드가 비어 있어 공허하게 통과하지 않는다.
    expect(feedRefsId(ctx.prodResult, ctx.ids.secret)).toBe(true)
    const secretItem = ctx.prodResult.feeds.items.find((item) =>
      item.docs.some((doc) => doc.id === ctx.ids.secret),
    )
    if (secretItem === undefined) throw new Error('draft 문서를 가리키는 피드 항목이 없다')
    expect(Object.hasOwn(secretItem, 'draft')).toBe(false)
    expect(secretItem.docs.every((doc) => !Object.hasOwn(doc, 'draft'))).toBe(true)

    const serialized = JSON.stringify({
      feeds: ctx.prodResult.feeds,
      summary: ctx.prodResult.summary,
    })

    expect(serialized).not.toContain('"draft"')
  })
})

// ────────────────────────────────────────────────────────────────────────────
// E. disable + draft 동시 — 제외 우선순위(draft > disable-stub)
// ────────────────────────────────────────────────────────────────────────────
describe('disable + draft 동시 — prod 완전 배제(제외 우선순위)', () => {
  let ctx: DualContext
  let cleanupVault = ''

  beforeAll(() => {
    const docs: KeyedSeedDoc[] = [
      { key: 'keep', rel: 'concept/keep' },
      { draft: true, key: 'disableDraft', rel: 'concept/dead', status: 'disable' },
    ]
    cleanupVault = seedVault(docs)
    const ids: Record<string, string | undefined> = {}
    for (const doc of docs) ids[doc.key] = doc.id
    const prodResult = parsePayloads({ env: 'prod', vault: cleanupVault })
    const devResult = parsePayloads({ env: 'dev', vault: cleanupVault })
    ctx = { ids, prodResult, devResult }
  })

  afterAll(() => {
    cleanup(cleanupVault)
  })

  it('prod: disable+draft 문서는 disable 스텁으로도 안 나온다 (draft 가 disable 처리보다 앞선다)', () => {
    expect(docIds(ctx.prodResult)).not.toContain(ctx.ids.disableDraft)
  })

  it('dev: 그 문서는 disable 스텁으로 나온다 (env=dev 는 포함, status=disable)', () => {
    const stub = ctx.devResult.summary.docs.find((doc) => doc.id === ctx.ids.disableDraft)
    expect(stub).toBeDefined()
    assertSummaryDoc(stub)
    expect(stub.status).toBe('disable')
  })
})

// ────────────────────────────────────────────────────────────────────────────
// F. draft 문서를 가리킨 feed: 커밋 — 피드는 환경과 무관하게 draft 문서 id 를 싣는다
//    피드는 문서 상태를 판정하지 않는다. summary(prod) 에는 draft 문서가 없으므로 소비자가 피드의
//    문서 id 를 summary 와 대조해 숨긴다.
// ────────────────────────────────────────────────────────────────────────────
describe('draft feed — 피드는 id 를 싣고 summary(prod) 는 문서를 숨긴다 (통합 feed 해석)', () => {
  let ctx: DualContext
  let cleanupVault = ''

  beforeAll(() => {
    const vault = initVault()
    const ids: Record<string, string | undefined> = {
      keep: writeWikiDoc(vault, 'concept/keep'), // 공개 앵커(prod docs 가 0 이 아니게)
    }
    commit(vault, 'chore: keep 생성')
    ids.secret = writeWikiDoc(vault, 'concept/secret', { draft: true })
    commit(vault, 'chore: secret 생성')
    // feed: 커밋이 draft(secret)를 건드린다.
    appendDoc(vault, 'concept/secret', '비공개 소식이 추가됐다.')
    commit(vault, 'feed: secret 소식\n\n본문.\n\nKeywords: 소식\nImportance: normal')
    cleanupVault = vault
    const prodResult = parsePayloads({ env: 'prod', vault })
    const devResult = parsePayloads({ env: 'dev', vault })
    ctx = { ids, prodResult, devResult }
  })

  afterAll(() => {
    cleanup(cleanupVault)
  })

  it('prod: draft(secret)를 가리킨 feed 도 secret id 를 싣고, summary(prod) 에는 secret 이 없다', () => {
    expect(feedRefsId(ctx.prodResult, ctx.ids.secret)).toBe(true)
    expect(docIds(ctx.prodResult)).not.toContain(ctx.ids.secret)
  })

  it('dev: 같은 feed 가 secret 을 정상 참조하고 summary(dev) 에도 secret 이 있다', () => {
    expect(feedRefsId(ctx.devResult, ctx.ids.secret)).toBe(true)
    expect(docIds(ctx.devResult)).toContain(ctx.ids.secret)
  })
})

// ────────────────────────────────────────────────────────────────────────────
// G. 이동한 draft 의 **과거경로** feed — 이동 직전 커밋에서 읽은 id 를 싣는다
//    git mv 는 옛 경로의 삭제(D)와 새 경로의 추가(A)로 읽힌다. 옛 경로의 id 는 이동 직전 커밋에서
//    읽히므로 이 과거경로 feed 가 draft 문서의 id 를 싣는다. id 를 못 읽어 피드째 드랍되는 회귀를 잡는다.
// ────────────────────────────────────────────────────────────────────────────
describe('이동한 draft feed — 과거경로도 이동 직전 id 를 싣는다', () => {
  let ctx: ProdContext
  let devResult: VaultPayloads
  let movableId: string | undefined
  let cleanupVault = ''

  beforeAll(() => {
    const vault = initVault()
    writeWikiDoc(vault, 'concept/keep')
    commit(vault, 'chore: keep 생성')
    movableId = writeWikiDoc(vault, 'concept/movable', { draft: true })
    commit(vault, 'chore: movable 생성')
    appendDoc(vault, 'concept/movable', '이동 전 소식.') // feed at 과거경로 concept/movable
    commit(vault, 'feed: movable 소식\n\n본문.\n\nKeywords: 소식\nImportance: normal')
    // 순수 rename(내용 수정 없음) 단독 커밋 → git 이 R 로 감지(D 아님). 이동+재작성 혼합은
    // 커밋 컨벤션 가드가 막으므로(build 은 R 만 허용) 여기서도 pure mv 만 한다.
    mkdirSync(path.join(vault, 'wiki', 'tech'), { recursive: true })
    git(vault, ['mv', 'wiki/concept/movable.md', 'wiki/tech/movable.md'])
    commit(vault, 'chore: movable 을 tech/ 로 이동')
    cleanupVault = vault
    ctx = { prodResult: parsePayloads({ env: 'prod', vault }) }
    devResult = parsePayloads({ env: 'dev', vault })
  })

  afterAll(() => {
    cleanup(cleanupVault)
  })

  it('dev: 과거경로 feed 가 이동 직전 id 를 싣는다(해석이 깨지면 prod 수치만으로는 못 잡는다)', () => {
    expect(feedRefsId(devResult, movableId)).toBe(true)
  })

  it('prod: 과거경로(concept/movable) feed 도 같은 id 를 싣고, summary(prod) 에는 그 문서가 없다', () => {
    expect(feedRefsId(ctx.prodResult, movableId)).toBe(true)
    expect(docIds(ctx.prodResult)).not.toContain(movableId)
  })
})

// ────────────────────────────────────────────────────────────────────────────
// H. draft+public 혼합 feed — 피드는 환경과 무관하게 두 id 를 모두 싣는다
// ────────────────────────────────────────────────────────────────────────────
describe('draft+public 혼합 feed — 두 id 를 모두 싣는다', () => {
  let ctx: DualContext
  let cleanupVault = ''

  beforeAll(() => {
    const vault = initVault()
    const ids: Record<string, string | undefined> = {
      pub: writeWikiDoc(vault, 'concept/pub'),
    }
    commit(vault, 'chore: pub 생성')
    ids.secret = writeWikiDoc(vault, 'concept/secret', { draft: true })
    commit(vault, 'chore: secret 생성')
    // 한 feed 커밋이 pub·secret 둘 다 건드린다(다중 문서 피드).
    appendDoc(vault, 'concept/pub', '공개 소식.')
    appendDoc(vault, 'concept/secret', '비공개 소식.')
    commit(vault, 'feed: pub·secret 공동 소식\n\n본문.\n\nKeywords: 소식\nImportance: highlight')
    cleanupVault = vault
    const prodResult = parsePayloads({ env: 'prod', vault })
    const devResult = parsePayloads({ env: 'dev', vault })
    ctx = { ids, prodResult, devResult }
  })

  afterAll(() => {
    cleanup(cleanupVault)
  })

  function feedDocIds(result: VaultPayloads) {
    const item = result.feeds.items.find((it) => it.docs.some((doc) => doc.id === ctx.ids.pub))
    return item ? item.docs.map((doc) => doc.id) : []
  }

  it('prod: 피드는 pub·secret 둘 다 참조하고, summary(prod) 에는 pub 만 있다', () => {
    const ids = feedDocIds(ctx.prodResult)
    expect(ids).toContain(ctx.ids.pub)
    expect(ids).toContain(ctx.ids.secret)
    expect(docIds(ctx.prodResult)).toContain(ctx.ids.pub)
    expect(docIds(ctx.prodResult)).not.toContain(ctx.ids.secret)
  })

  it('dev: 같은 피드가 pub·secret 둘 다 참조한다', () => {
    const ids = feedDocIds(ctx.devResult)
    expect(ids).toContain(ctx.ids.pub)
    expect(ids).toContain(ctx.ids.secret)
  })
})
