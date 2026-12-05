// 피드 해석은 문서 상태를 판정하지 않는다.
//
// 피드는 "어느 문서 id 에 대한 뉴스인가"만 알려준다. 문서가 draft 인지, 삭제됐는지, 검사에서
//   제외됐는지는 summary 가 소유하고, 피드를 화면에 낼지는 소비자가 summary 와 대조해 정한다.
//   그래서 피드 해석의 규칙은 셋뿐이다.
//     1. 커밋이 건드린 경로에서 읽은 문서 id 를 그대로 싣는다(환경·문서 상태와 무관).
//     2. 같은 id 는 한 번만 싣고, id 를 읽지 못한 참조는 뺀다.
//     3. 실을 id 가 하나도 없으면 중요도와 무관하게 피드를 드랍한다. 드랍은 페이지 개수를 세기
//        전에 일어나므로 페이지는 요청한 개수까지 채워지고, 커서는 히스토리 끝에서만 null 이다.
//   억제 목록은 해석 결과와 무관하게 피드 id 로 빼며, 전량 워크·커서 조회·feeds 생성기가 같은
//   결과를 낸다.
//
// 해석기 호출에는 환경을 넘기지 않는다. 환경을 받는 공개 진입점(`feeds`)만 dev·prod 를 모두 불러
//   결과가 같음을 확인한다.
// 순서를 비교하는 픽스처는 선형 이력만 쓴다. 전량 워크와 커서 워크는 병합 이력에서 정렬 기준이
//   달라 정당하게 순서가 갈린다.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { feeds, main as feedsMain } from '../feeds.ts'
import { walkCursorPage } from '../lib/feedCursor.ts'
import { runFeedsGenerator } from '../lib/generator.ts'
import { makeGitRunner } from '../lib/git.ts'
import { collectFeedItems, makeFeedItemResolver } from '../lib/gitWalk.ts'
import { collectHeadDocuments, createHeadDocState } from '../lib/headState.ts'
import { applyIgnoreFeeds } from '../lib/ignore.ts'
import { parseVault } from '../lib/parseVault.ts'
import { isolatedGitEnv } from '../test-utils/feedDocIdScenarios.ts'
import { runCliMainInProcess } from '../test-utils/inProcessCli.ts'
import { ID_A, ID_B, ID_C, seedSurvivalVault } from '../test-utils/survivalVault.ts'
import {
  cleanup,
  commit,
  feedCommit,
  git,
  initVault,
  makeOut,
  writeDoc,
} from '../test-utils/tmpGitVault.ts'

import type { IgnoreEntry } from '../lib/ignore.ts'
import type { FeedItem } from '../lib/payloads.ts'

const ID_PUBLIC = '0193a000-0000-7000-8000-0000000000a1'
const ID_DRAFT = '0193a000-0000-7000-8000-0000000000b2'
const ID_DELETED = '0193a000-0000-7000-8000-0000000000c3'
const ID_COPIED = '0193a000-0000-7000-8000-0000000000d4'
const ID_INVALID = '0193a000-0000-7000-8000-0000000000e5'

type FeedRef = Pick<FeedItem, 'docs' | 'id'>

let vault: string
let extraDirs: string[] = []

beforeEach(() => {
  extraDirs = []
  vault = initVault()
})

afterEach(() => {
  cleanup(vault, ...extraDirs)
})

/** 픽스처 안에서 커밋 날짜를 1분씩 늘린다. 선형 이력이라 순서는 부모 관계가 정하지만 ts 도 맞춘다. */
let minute = 0
function nextFeedDate() {
  minute += 1
  return new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString().replace('.000Z', 'Z')
}

function runGitFor(dir: string) {
  return makeGitRunner(dir, { env: isolatedGitEnv })
}

function collect(dir: string) {
  return collectFeedItems(dir, { runGit: runGitFor(dir) })
}

function resolverFor(dir: string) {
  return makeFeedItemResolver(dir, { runGit: runGitFor(dir) })
}

function idOf(sha: string) {
  return sha.slice(0, 12)
}

function refsOf(items: readonly FeedRef[]) {
  return items.map(({ docs, id }) => ({ docs: docs.map((doc) => doc.id), id }))
}

function docsByTitle(items: readonly FeedItem[]) {
  return Object.fromEntries(items.map((item) => [item.title, item.docs.map((doc) => doc.id)]))
}

/** 아무 파일도 건드리지 않은 `feed:` 커밋. `feedCommit` 은 빈 커밋을 만들지 못한다. */
function emptyFeedCommit(dir: string, subject: string, importance = 'normal') {
  const date = nextFeedDate()
  git(
    dir,
    [
      'commit',
      '--allow-empty',
      '--no-gpg-sign',
      '-m',
      `feed: ${subject}\n\n본문 문단이다.\n\nImportance: ${importance}`,
    ],
    { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  )
  return git(dir, ['rev-parse', 'HEAD'])
}

/** 위키 밖 파일만 건드린 `feed:` 커밋(기사 전용 피드). */
function outsideFeedCommit(dir: string, subject: string, importance = 'normal') {
  const notes = path.join(dir, 'notes', `${String(minute)}.txt`)
  mkdirSync(path.dirname(notes), { recursive: true })
  writeFileSync(notes, `${subject}\n`)
  return feedCommit(dir, { date: nextFeedDate(), importance, subject })
}

/** 문서 본문을 고쳐 그 문서를 가리키는 `feed:` 커밋. */
function docFeedCommit(
  dir: string,
  subject: string,
  docs: readonly { id?: string; rel: string }[],
  importance = 'normal',
) {
  for (const { id, rel } of docs) {
    writeDoc(dir, rel, { body: `## 정의\n\n${subject} 갱신.\n`, id })
  }
  return feedCommit(dir, { date: nextFeedDate(), importance, subject })
}

/** frontmatter `draft: true` 인 `concept/초안` 문서. `writeDoc` 은 draft 필드를 쓰지 않는다. */
function writeDraftDoc(dir: string, body = '## 정의\n\n초안.\n') {
  const full = path.join(dir, 'wiki', 'concept', '초안.md')
  mkdirSync(path.dirname(full), { recursive: true })
  const front = [
    '---',
    'type: concept',
    'status: active',
    'draft: true',
    `id: "${ID_DRAFT}"`,
    '---',
  ]
  writeFileSync(full, [...front, '', body].join('\n'))
}

/**
 * 억제 목록에 문서 피드와 문서 0건 피드(빈 커밋·위키 밖 파일만 건드린 커밋)를 함께 넣는 이력.
 * 오래된 순서로 kept → 0건 → 억제 문서 → 0건 → 0건 → 억제 문서 → 0건 → newest 다.
 * 페이지 크기 1 의 둘째 페이지는 2+4 커밋을 훑는데, 그 여섯 커밋이 모두 억제 목록에 들고
 * 마지막으로 훑는 커밋이 0건 피드(`outsideOldest`)가 되도록 배치했다.
 */
function seedSuppressedZeroDocRun() {
  writeDoc(vault, 'concept/공개', { id: ID_PUBLIC })
  commit(vault, 'chore: 공개 문서 작성')
  const docFeed = (subject: string) =>
    idOf(docFeedCommit(vault, subject, [{ id: ID_PUBLIC, rel: 'concept/공개' }]))
  const kept = docFeed('억제하지 않은 소식 1')
  const outsideOldest = idOf(outsideFeedCommit(vault, '억제 목록에 든 위키 밖 소식 1'))
  const suppressedOldest = docFeed('억제한 소식 1')
  const emptyOldest = idOf(emptyFeedCommit(vault, '억제 목록에 든 빈 소식 1'))
  const outsideNewest = idOf(outsideFeedCommit(vault, '억제 목록에 든 위키 밖 소식 2', 'fix'))
  const suppressedNewest = docFeed('억제한 소식 2')
  const emptyNewest = idOf(emptyFeedCommit(vault, '억제 목록에 든 빈 소식 2', 'breaking'))
  const newest = docFeed('억제하지 않은 소식 2')
  const when = '2026-02-01T00:00:00Z'
  const docOnly: IgnoreEntry[] = [suppressedOldest, suppressedNewest].map((id) => ({ id, when }))
  const withZeroDoc: IgnoreEntry[] = [
    ...docOnly,
    ...[outsideOldest, emptyOldest, outsideNewest, emptyNewest].map((id) => ({ id, when })),
  ]
  return {
    docOnly,
    kept,
    newest,
    outsideOldest,
    suppressedNewest,
    suppressedOldest,
    withZeroDoc,
  }
}

describe('문서 상태와 무관하게 읽은 id 를 싣는다', () => {
  it.each([{ draftBy: 'folder' }, { draftBy: 'frontmatter' }])(
    'draft($draftBy)·삭제·공개 문서를 가리킨 피드가 환경과 무관하게 각자의 id 를 싣는다',
    async ({ draftBy }) => {
      const survival = seedSurvivalVault({ draftBy })
      extraDirs.push(survival)

      // feeds 는 환경을 받지 않는다 — 환경별로 달라지는 결과가 구조적으로 없다.
      const { items } = await feeds(survival)

      expect(docsByTitle(items)).toEqual({
        '공개 소식': [ID_A],
        '실험 소식': [ID_B],
        '폐기 소식': [ID_C],
      })
    },
  )

  it('draft 문서와 공개 문서를 함께 고친 피드는 두 id 를 모두 싣는다', () => {
    writeDoc(vault, 'concept/공개', { id: ID_PUBLIC })
    writeDraftDoc(vault)
    commit(vault, 'chore: 공개·초안 문서 작성')
    writeDoc(vault, 'concept/공개', { body: '## 정의\n\n동시 갱신.\n', id: ID_PUBLIC })
    writeDraftDoc(vault, '## 정의\n\n동시 갱신.\n')
    const both = feedCommit(vault, { date: nextFeedDate(), subject: '공개·초안 동시 소식' })

    const docs = collect(vault).items.find((item) => item.id === idOf(both))?.docs

    expect(docs?.map((doc) => doc.id).toSorted()).toEqual([ID_DRAFT, ID_PUBLIC].toSorted())
  })

  it('draft id 와 id 를 읽지 못하는 경로를 함께 가리킨 피드는 draft id 만 싣고 남는다', () => {
    writeDoc(vault, 'dev/실험', { id: ID_DRAFT })
    writeDoc(vault, 'concept/미등록')
    commit(vault, 'chore: 초안 문서와 id 없는 문서 작성')
    const mixed = docFeedCommit(vault, '초안·미등록 동시 소식', [
      { id: ID_DRAFT, rel: 'dev/실험' },
      { rel: 'concept/미등록' },
    ])

    expect(refsOf(collect(vault).items)).toEqual([{ docs: [ID_DRAFT], id: idOf(mixed) }])
  })

  it('id 를 읽은 참조만 싣고, 하나도 읽지 못한 피드는 드랍한다', () => {
    writeDoc(vault, 'concept/등록', { id: ID_PUBLIC })
    writeDoc(vault, 'concept/미등록')
    commit(vault, 'chore: id 유무가 다른 두 문서 작성')
    const partial = docFeedCommit(vault, '일부만 읽히는 소식', [
      { id: ID_PUBLIC, rel: 'concept/등록' },
      { rel: 'concept/미등록' },
    ])
    docFeedCommit(vault, '하나도 읽히지 않는 소식', [{ rel: 'concept/미등록' }])

    expect(refsOf(collect(vault).items)).toEqual([{ docs: [ID_PUBLIC], id: idOf(partial) }])
  })

  it('한 피드가 같은 id 의 두 경로를 건드려도 그 id 는 한 번만 싣는다', () => {
    writeDoc(vault, 'concept/원본', { id: ID_COPIED })
    writeDoc(vault, 'concept/복사본', { id: ID_COPIED })
    commit(vault, 'chore: 같은 id 를 가진 두 문서 작성')
    const copied = docFeedCommit(vault, '복사한 두 문서의 소식', [
      { id: ID_COPIED, rel: 'concept/원본' },
      { id: ID_COPIED, rel: 'concept/복사본' },
    ])

    expect(refsOf(collect(vault).items)).toEqual([{ docs: [ID_COPIED], id: idOf(copied) }])
  })

  it.each(['dev', 'prod'] as const)(
    '검사에서 제외된 문서를 가리킨 피드도 그 id 를 싣는다 (%s)',
    (env) => {
      writeDoc(vault, 'concept/정상', { id: ID_PUBLIC })
      writeDoc(vault, 'concept/제외', { id: ID_INVALID })
      commit(vault, 'chore: 정상·제외 문서 작성')
      const valid = docFeedCommit(vault, '정상 문서 소식', [{ id: ID_PUBLIC, rel: 'concept/정상' }])
      const invalid = docFeedCommit(vault, '제외 문서 소식', [
        { id: ID_INVALID, rel: 'concept/제외' },
      ])
      // 문서 검사가 낸 제외 결과를 그대로 넘긴다. 피드 해석은 이 결과를 보지 않아야 한다.
      const headState = createHeadDocState(collectHeadDocuments(vault), env, [
        {
          id: ID_INVALID,
          message: '스키마 위반',
          path: 'wiki/concept/제외.md',
          reasonCode: 'SCHEMA_VIOLATION',
        },
      ])

      const { wire } = parseVault(vault, env, { headState, runGit: runGitFor(vault) })

      expect(refsOf(wire.items)).toEqual([
        { docs: [ID_INVALID], id: idOf(invalid) },
        { docs: [ID_PUBLIC], id: idOf(valid) },
      ])
    },
  )
})

describe('실을 id 가 없는 피드는 중요도와 무관하게 드랍한다', () => {
  it('빈 커밋·위키 밖 파일만 건드린 피드는 normal·highlight·breaking·fix 모두 드랍하고, 문서를 가리킨 fix 는 남는다', () => {
    writeDoc(vault, 'concept/공개', { id: ID_PUBLIC })
    commit(vault, 'chore: 공개 문서 작성')
    const normalDoc = docFeedCommit(vault, '문서 소식', [{ id: ID_PUBLIC, rel: 'concept/공개' }])
    emptyFeedCommit(vault, '빈 normal 소식')
    emptyFeedCommit(vault, '빈 fix 소식', 'fix')
    outsideFeedCommit(vault, '위키 밖 normal 소식')
    outsideFeedCommit(vault, '위키 밖 highlight 소식', 'highlight')
    outsideFeedCommit(vault, '위키 밖 breaking 소식', 'breaking')
    outsideFeedCommit(vault, '위키 밖 fix 소식', 'fix')
    const fixDoc = docFeedCommit(
      vault,
      '문서 정정',
      [{ id: ID_PUBLIC, rel: 'concept/공개' }],
      'fix',
    )

    expect(refsOf(collect(vault).items)).toEqual([
      { docs: [ID_PUBLIC], id: idOf(fixDoc) },
      { docs: [ID_PUBLIC], id: idOf(normalDoc) },
    ])
  })

  it('첫 배치의 0건 피드가 빠지면 둘째 배치로 페이지를 채우고, 남은 항목이 있으면 커서를 잇는다', () => {
    writeDoc(vault, 'concept/공개', { id: ID_PUBLIC })
    commit(vault, 'chore: 공개 문서 작성')
    const doc = (subject: string) =>
      idOf(docFeedCommit(vault, subject, [{ id: ID_PUBLIC, rel: 'concept/공개' }]))
    const oldest = doc('세 번째 문서 소식')
    const middle = doc('두 번째 문서 소식')
    const newest = doc('첫 번째 문서 소식')
    // 페이지 크기 2 의 첫 배치(4커밋)에 0건 피드 3건과 문서 피드 1건이 들어간다.
    outsideFeedCommit(vault, '위키 밖 소식')
    emptyFeedCommit(vault, '빈 소식 1')
    emptyFeedCommit(vault, '빈 소식 2')
    const resolveItems = resolverFor(vault)

    const first = walkCursorPage(vault, { count: 2, resolveItems, runGit: runGitFor(vault) })
    const second = walkCursorPage(vault, {
      after: first.nextCursor ?? undefined,
      count: 2,
      resolveItems,
      runGit: runGitFor(vault),
    })

    expect(first.items.map((item) => item.id)).toEqual([newest, middle])
    expect(first.nextCursor).toBe(middle)
    expect(second.items.map((item) => item.id)).toEqual([oldest])
    expect(second.nextCursor).toBeNull()
  })

  it('두 배치가 모두 0건 피드여도 이력이 남아 있으면 커서가 이어지고 다음 페이지에 문서 피드가 나온다', () => {
    writeDoc(vault, 'concept/공개', { id: ID_PUBLIC })
    commit(vault, 'chore: 공개 문서 작성')
    const doc = idOf(docFeedCommit(vault, '문서 소식', [{ id: ID_PUBLIC, rel: 'concept/공개' }]))
    // 페이지 크기 1 이면 두 배치가 2+4 커밋을 훑는다. 그 여섯 커밋이 모두 0건 피드다.
    const lastWalked = idOf(emptyFeedCommit(vault, '빈 소식 1'))
    outsideFeedCommit(vault, '위키 밖 소식 1')
    emptyFeedCommit(vault, '빈 소식 2', 'fix')
    outsideFeedCommit(vault, '위키 밖 소식 2', 'breaking')
    emptyFeedCommit(vault, '빈 소식 3')
    outsideFeedCommit(vault, '위키 밖 소식 3')
    const resolveItems = resolverFor(vault)

    const first = walkCursorPage(vault, { count: 1, resolveItems, runGit: runGitFor(vault) })
    const second = walkCursorPage(vault, {
      after: first.nextCursor ?? undefined,
      count: 1,
      resolveItems,
      runGit: runGitFor(vault),
    })

    expect(first.items).toEqual([])
    expect(first.nextCursor).toBe(lastWalked)
    expect(second.items.map((item) => item.id)).toEqual([doc])
  })
})

describe('억제 목록은 해석 결과와 무관하게 피드 id 로 뺀다', () => {
  it('억제한 문서 피드와 0건 피드만 있는 구간에서도 커서가 이어지고, 억제를 풀면 그 피드가 나온다', () => {
    writeDoc(vault, 'concept/공개', { id: ID_PUBLIC })
    commit(vault, 'chore: 공개 문서 작성')
    const docFeed = (subject: string) =>
      idOf(docFeedCommit(vault, subject, [{ id: ID_PUBLIC, rel: 'concept/공개' }]))
    const kept = docFeed('억제하지 않은 소식')
    const suppressedOldest = docFeed('억제한 소식 1')
    emptyFeedCommit(vault, '빈 소식 1')
    const suppressedMiddle = docFeed('억제한 소식 2')
    outsideFeedCommit(vault, '위키 밖 소식')
    emptyFeedCommit(vault, '빈 소식 2')
    const suppressedNewest = docFeed('억제한 소식 3')
    const ignoreEntries: IgnoreEntry[] = [suppressedOldest, suppressedMiddle, suppressedNewest].map(
      (id) => ({ id, when: '2026-02-01T00:00:00Z' }),
    )
    const resolveItems = resolverFor(vault)
    const page = (after?: string, entries: readonly IgnoreEntry[] = ignoreEntries) =>
      walkCursorPage(vault, {
        after,
        count: 1,
        ignoreEntries: entries,
        resolveItems,
        runGit: runGitFor(vault),
      })

    // 대조군: 억제가 없으면 가장 최근의 억제 대상 피드가 첫 페이지에 나온다.
    expect(page(undefined, []).items.map((item) => item.id)).toEqual([suppressedNewest])

    const first = page()
    const second = page(first.nextCursor ?? undefined)

    expect(first.items).toEqual([])
    expect(first.nextCursor).toBe(suppressedOldest)
    expect(second.items.map((item) => item.id)).toEqual([kept])
  })

  it('전량 워크·커서 조회·feeds 생성기가 같은 피드와 id 를 같은 순서로 낸다', async () => {
    writeDoc(vault, 'concept/공개', { id: ID_PUBLIC })
    writeDraftDoc(vault)
    writeDoc(vault, 'concept/폐기', { id: ID_DELETED })
    commit(vault, 'chore: 공개·초안·폐기 문서 작성')
    const publicFeed = docFeedCommit(vault, '공개 소식', [{ id: ID_PUBLIC, rel: 'concept/공개' }])
    const deletedFeed = docFeedCommit(vault, '폐기 소식', [{ id: ID_DELETED, rel: 'concept/폐기' }])
    emptyFeedCommit(vault, '빈 소식')
    const suppressed = docFeedCommit(vault, '억제한 소식', [{ id: ID_PUBLIC, rel: 'concept/공개' }])
    writeDraftDoc(vault, '## 정의\n\n초안 갱신.\n')
    const draftFeed = feedCommit(vault, { date: nextFeedDate(), subject: '초안 소식' })
    outsideFeedCommit(vault, '위키 밖 소식')
    git(vault, ['rm', '-q', 'wiki/concept/폐기.md'])
    commit(vault, 'chore: 폐기 문서 삭제')
    const ignoreEntries: IgnoreEntry[] = [{ id: idOf(suppressed), when: '2026-02-01T00:00:00Z' }]
    writeFileSync(path.join(vault, 'ignore-feeds.json'), JSON.stringify(ignoreEntries))
    const expected = [
      { docs: [ID_DRAFT], id: idOf(draftFeed) },
      { docs: [ID_DELETED], id: idOf(deletedFeed) },
      { docs: [ID_PUBLIC], id: idOf(publicFeed) },
    ]

    const fullWalk = applyIgnoreFeeds(collect(vault).items, ignoreEntries)
    const resolveItems = resolverFor(vault)
    const paged: FeedRef[] = []
    let after: string | undefined
    for (let pages = 0; pages < expected.length + 2; pages += 1) {
      const page = walkCursorPage(vault, {
        after,
        count: 1,
        ignoreEntries,
        resolveItems,
        runGit: runGitFor(vault),
      })
      paged.push(...page.items)
      if (page.nextCursor === null) break
      after = page.nextCursor
    }
    const out = makeOut()
    extraDirs.push(out)
    const generated = await runFeedsGenerator({
      artifactPath: path.join(out, 'feeds.json'),
      ignore: 'ignore-feeds.json',
      runGit: runGitFor(vault),
      vault,
    })

    expect.soft(refsOf(fullWalk), '전량 워크').toEqual(expected)
    expect.soft(refsOf(paged), '커서 조회').toEqual(expected)
    expect(refsOf(generated.payload.items), 'feeds 생성기').toEqual(expected)
  })

  it('억제 목록에 든 문서 0건 피드도 빠지고, 그 구간을 지나 커서가 이어지며 남은 피드는 그대로 나온다', () => {
    const seeded = seedSuppressedZeroDocRun()
    const resolveItems = resolverFor(vault)
    const pagesWith = (entries: readonly IgnoreEntry[]) => {
      const pages: ReturnType<typeof walkCursorPage>[] = []
      let after: string | undefined
      // 이력이 커밋 9건이라 정상 실행은 이 상한에 닿지 않는다. 커서가 멈추지 않는 회귀도 유한하게 끝낸다.
      for (let index = 0; index < 8; index += 1) {
        const page = walkCursorPage(vault, {
          after,
          count: 1,
          ignoreEntries: entries,
          resolveItems,
          runGit: runGitFor(vault),
        })
        pages.push(page)
        if (page.nextCursor === null) break
        after = page.nextCursor
      }
      return pages.map((page) => ({
        ids: page.items.map((item) => item.id),
        next: page.nextCursor,
      }))
    }

    const withZeroDoc = pagesWith(seeded.withZeroDoc)

    // 대조군: 억제가 없으면 억제 대상 문서 피드가 나온다. 0건 피드는 어느 쪽에서도 나오지 않는다.
    expect(pagesWith([]).flatMap((page) => page.ids)).toEqual([
      seeded.newest,
      seeded.suppressedNewest,
      seeded.suppressedOldest,
      seeded.kept,
    ])
    // 0건 피드 id 를 더해도 문서 피드만 억제했을 때와 페이지·커서가 같다.
    expect(withZeroDoc).toEqual(pagesWith(seeded.docOnly))
    // 억제 구간만 훑은 페이지는 비어도 마지막으로 훑은 0건 피드에서 커서를 잇는다.
    expect(withZeroDoc.slice(0, 2)).toEqual([
      { ids: [seeded.newest], next: seeded.newest },
      { ids: [], next: seeded.outsideOldest },
    ])
    expect(withZeroDoc.flatMap((page) => page.ids)).toEqual([seeded.newest, seeded.kept])
    expect(withZeroDoc.at(-1)?.next).toBeNull()
  })

  it('억제 목록에 문서 0건 피드가 들어도 feeds 함수·CLI 응답·--out 아티팩트·전량 워크가 같은 피드를 낸다', async () => {
    const seeded = seedSuppressedZeroDocRun()
    writeFileSync(path.join(vault, 'ignore-feeds.json'), JSON.stringify(seeded.withZeroDoc))
    const window = ['--vault', vault, '--count', '200', '--ignore', 'ignore-feeds.json']
    const warn = vi.spyOn(console, 'warn')

    const live = await feeds(vault, { count: 200, ignore: 'ignore-feeds.json' })
    const cli = await runCliMainInProcess(feedsMain, window)
    const generated = await runCliMainInProcess(feedsMain, [...window, '--out', 'out/feeds.json'])
    const artifact: unknown = JSON.parse(
      readFileSync(path.join(vault, 'out', 'feeds.json'), 'utf8'),
    )
    const fullWalk = applyIgnoreFeeds(collect(vault).items, seeded.withZeroDoc)

    expect(refsOf(live.items)).toEqual([
      { docs: [ID_PUBLIC], id: seeded.newest },
      { docs: [ID_PUBLIC], id: seeded.kept },
    ])
    expect(live.nextCursor).toBeNull()
    expect(refsOf(fullWalk), '전량 워크').toEqual(refsOf(live.items))
    expect(cli.exitCode, cli.stderr).toBeUndefined()
    expect(cli.stderr).toBe('')
    expect(JSON.parse(cli.stdout), 'CLI 응답').toEqual(live)
    expect(generated.exitCode, generated.stderr).toBeUndefined()
    expect(generated.stdout).toBe('')
    for (const { id } of seeded.withZeroDoc) expect(generated.stderr).not.toContain(id)
    expect(artifact, '--out 아티팩트').toEqual(live)
    expect(warn).not.toHaveBeenCalled()
  })
})
