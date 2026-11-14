// 파싱·생성·피드의 실제 기능 결과를 확인한다.
import { describe, expect, it } from 'vitest'

import { walkFeeds } from '../test-utils/walkFeeds.ts'

import { parsePayloads } from '../test-utils/vaultPayloads.ts'

import { cleanup, feedCommit, git, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'
import { assertActiveDoc } from '../test-utils/payloadBuilders.ts'
import type { FeedItem } from '../lib/payloads.ts'

// 유효 UUIDv7(스키마 pattern 준수) — 문서 정체성. 이관해도 바뀌지 않는다.
const ID_A = '0192a000-0000-7000-8000-0000000000aa'

const ID_B = '0192b000-0000-7000-8000-0000000000bb'

function comparePaths(a: string | undefined, b: string | undefined) {
  if (a === undefined) return b === undefined ? 0 : 1
  if (b === undefined) return -1
  return a < b ? -1 : Number(a > b)
}

const titlesOf = (items: readonly FeedItem[]) => items.map((item) => item.title)

/** feedId(=커밋 해시)를 **제외**한 비교 키 — 두 vault 는 해시가 반드시 다르다(tdd §6.4). */
const tuplesOf = (items: readonly FeedItem[]) =>
  items.map((item) => ({
    docIds: item.docs.map((doc) => doc.id).toSorted(comparePaths),
    title: item.title,
    ts: item.ts,
  }))

/** author-date 를 명시 주입하는 일반 커밋(헬퍼 `commit` 은 자동 tick 이라 날짜를 통제할 수 없다). */
function commitAt(vault: string, message: string, date: string) {
  git(vault, ['add', '-A'])
  git(vault, ['commit', '--no-gpg-sign', '-m', message], {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
  })
  return git(vault, ['rev-parse', 'HEAD'])
}

/** 문서 2건 + `feed:` 3건(소식1=삼성 · 소식2=HBM · 소식3=둘 다). `wikiRoot` 는 호출부가 **명시**한다. */
function seedFeedHistory(vault: string, wikiRoot: string) {
  writeDoc(vault, 'company/삼성', { id: ID_A, wikiRoot })
  writeDoc(vault, 'tech/HBM', { id: ID_B, wikiRoot })
  commitAt(vault, 'chore: 초기 문서 2건', '2026-01-01T00:00:00Z')

  writeDoc(vault, 'company/삼성', { body: '## 정의\n\n소식1 갱신.\n', id: ID_A, wikiRoot })
  feedCommit(vault, { date: '2026-01-02T00:00:00Z', subject: '소식1' })

  writeDoc(vault, 'tech/HBM', { body: '## 정의\n\n소식2 갱신.\n', id: ID_B, wikiRoot })
  feedCommit(vault, { date: '2026-01-03T00:00:00Z', subject: '소식2' })

  writeDoc(vault, 'company/삼성', { body: '## 정의\n\n소식3 갱신.\n', id: ID_A, wikiRoot })
  writeDoc(vault, 'tech/HBM', { body: '## 정의\n\n소식3 갱신.\n', id: ID_B, wikiRoot })
  feedCommit(vault, { date: '2026-01-04T00:00:00Z', subject: '소식3' })
}

/** MV-BASE — 옛 루트에 시딩한 뒤 **순수 `git mv` 단독 커밋**으로 이관한다(내용 0변경). */
function seedMigratedVault() {
  const vault = initVault()
  seedFeedHistory(vault, 'vault/wiki')
  git(vault, ['mv', 'vault/wiki', 'wiki'])
  const mvSha = commitAt(vault, 'chore: 문서 루트 이관', '2026-06-01T00:00:00Z')
  return { mvSha, vault }
}

/** MV5 대조군 — 같은 내용을 **처음부터 새 루트에** 시딩한다(이관 커밋 없음). */
function seedNativeVault() {
  const vault = initVault()
  seedFeedHistory(vault, 'wiki')
  return vault
}

/** DL-BASE — 문서 2건 · feed 2건 · 문서 1건 삭제 · 그 뒤 루트 이관. */
function seedDeletionVault() {
  const vault = initVault()
  writeDoc(vault, 'company/생존', { id: ID_A, wikiRoot: 'vault/wiki' })
  writeDoc(vault, 'concept/폐기예정', { id: ID_B, wikiRoot: 'vault/wiki' })
  commitAt(vault, 'chore: 초기 문서 2건', '2026-01-01T00:00:00Z')

  writeDoc(vault, 'company/생존', { body: '## 정의\n\n생존 갱신.\n', id: ID_A, wikiRoot: 'vault/wiki' }) // prettier-ignore
  feedCommit(vault, { date: '2026-01-02T00:00:00Z', subject: '생존 소식' })

  writeDoc(vault, 'concept/폐기예정', { body: '## 정의\n\n폐기 갱신.\n', id: ID_B, wikiRoot: 'vault/wiki' }) // prettier-ignore
  feedCommit(vault, { date: '2026-01-03T00:00:00Z', subject: '폐기 소식' })

  git(vault, ['rm', '-q', 'vault/wiki/concept/폐기예정.md'])
  commitAt(vault, 'chore: 폐기 메모 삭제', '2026-01-04T00:00:00Z')

  git(vault, ['mv', 'vault/wiki', 'wiki'])
  commitAt(vault, 'chore: 문서 루트 이관', '2026-06-01T00:00:00Z')
  return vault
}

describe('이관 등가 — 서빙 경로 walkFeeds (MV1)', () => {
  it('MV1: 이관 이전 `feed:` 커밋 3건이 살아 있고 문서 연결이 그대로다', () => {
    const { vault } = seedMigratedVault()
    try {
      const items = walkFeeds(vault, { count: 50, env: 'dev' })

      // 규범 B: 카운트 하한이 **먼저** — 픽스처가 비면 아래 단언들이 공허해진다.
      expect(items).toHaveLength(3)
      expect(titlesOf(items)).toEqual(['소식3', '소식2', '소식1'])
      // 제목만 살고 연결이 죽은 "반쪽 성공"을 통과시키지 않는다.
      expect(items.map((item) => item.docs.map((doc) => doc.id).toSorted(comparePaths))).toEqual([
        [ID_A, ID_B],
        [ID_B],
        [ID_A],
      ])
    } finally {
      cleanup(vault)
    }
  })
})

describe('이관 등가 — 검증 경로 parsePayloads (MV2·MV3)', () => {
  it('MV2: 같은 vault 를 검증 경로로 빌드해도 동일한 피드가 나온다(이중 빌더 격차 가드)', () => {
    const { vault } = seedMigratedVault()
    try {
      const result = parsePayloads({ env: 'dev', vault })

      expect(result.feeds.items).toHaveLength(3)
      expect(titlesOf(result.feeds.items)).toEqual(['소식3', '소식2', '소식1'])
      expect(
        result.feeds.items.map((item) => item.docs.map((doc) => doc.id).toSorted(comparePaths)),
      ).toEqual([[ID_A, ID_B], [ID_B], [ID_A]])
      // 조용히 prune 으로 삼키거나 unresolved 로 흘리는 통과를 배제한다.
      expect(result.stats.unresolvedPaths).toEqual([])
      expect(result.stats.prunedDocRefs).toBe(0)
    } finally {
      cleanup(vault)
    }
  })

  it('MV3: 이관해도 created·id·breadcrumb 는 불변이고 **updated 만 이관일로 바뀐다**', () => {
    // `updated` 변경은 **정상 동작**이다(HEAD 커밋 이력을 보고 있다는 증거). 명시적 기대값으로
    // 못박아 두지 않으면 나중에 이 정상 동작이 회귀로 오인된다(plan Task 9 의 명시 사항).
    const { vault } = seedMigratedVault()
    try {
      const result = parsePayloads({ env: 'dev', vault })
      const doc = result.summary.docs.find((entry) => entry.id === ID_A)

      expect(result.summary.docs).toHaveLength(2)
      expect(doc).toBeDefined()
      assertActiveDoc(doc)
      expect(doc.created).toBe('2026-01-01T00:00:00Z')
      expect(doc.breadcrumb).toEqual(['company', '삼성'])
      expect(doc.updated).toBe('2026-06-01T00:00:00Z')
    } finally {
      cleanup(vault)
    }
  })
})

describe('이관 등가 — rename 재탐지 · 미이관 대조군 (MV4·MV5)', () => {
  it('MV4: 이관 커밋이 전량 `R100` 으로 기록된다(D+A 면 문서 id 가 리셋된다)', () => {
    const { mvSha, vault } = seedMigratedVault()
    try {
      const lines = git(vault, ['show', '--find-renames', '--name-status', '--format=', mvSha])
        .split('\n')
        .filter(Boolean)

      // 규범 B: 줄 수 하한이 먼저 — 0줄이면 "전량 R100"이 공허하게 참이 된다.
      expect(lines).toHaveLength(2)
      expect(lines.filter((line) => line.startsWith('R100\t'))).toHaveLength(2)
      expect(lines.map((line) => line.split('\t', 2)[1]).toSorted(comparePaths)).toEqual(
        ['vault/wiki/company/삼성.md', 'vault/wiki/tech/HBM.md'].toSorted(comparePaths),
      )
      expect(lines.map((line) => line.split('\t', 3)[2]).toSorted(comparePaths)).toEqual(
        ['wiki/company/삼성.md', 'wiki/tech/HBM.md'].toSorted(comparePaths),
      )
    } finally {
      cleanup(vault)
    }
  })

  it('MV5: 이관한 vault 와 처음부터 새 루트인 vault 의 피드가 완전히 같다', () => {
    // "이관 전후 동일"의 헤르메틱 표현 — MV1 이 이관 경로에서만 우연히 맞는 것을 배제한다.
    // feedId 는 커밋 해시라 두 vault 가 반드시 다르므로 비교 키에서 제외한다(tdd §6.4).
    const { vault: migrated } = seedMigratedVault()
    const native = seedNativeVault()
    try {
      const migratedTuples = tuplesOf(walkFeeds(migrated, { count: 50, env: 'dev' }))
      const nativeTuples = tuplesOf(walkFeeds(native, { count: 50, env: 'dev' }))

      // 규범 B: 양쪽 모두 카운트 하한을 먼저 통과해야 한다 — 없으면 `[] === []` 로 공허하게 통과한다.
      expect(migratedTuples).toHaveLength(3)
      expect(nativeTuples).toHaveLength(3)
      expect(migratedTuples).toEqual(nativeTuples)
    } finally {
      cleanup(migrated, native)
    }
  })
})

describe('삭제 이력 — 이관 전 경로의 삭제를 설명한다 (DL1·DL2)', () => {
  it('DL1: 이관 전에 삭제된 문서의 피드는 unresolved 가 아니라 prune 이다', () => {
    // 삭제 수집이 현재 prefix 로 좁혀지면 이관 전 삭제 경로(`vault/wiki/concept/폐기예정.md`)를
    // 찾지 못해 그 피드가 unresolved 가 되고 **빌드가 죽는다**(fail-loud 게이트).
    const vault = seedDeletionVault()
    try {
      const result = parsePayloads({ env: 'dev', vault })

      expect(result.feeds.items).toHaveLength(2)
      expect(titlesOf(result.feeds.items)).toEqual(['폐기 소식', '생존 소식'])
      const deletedFeed = result.feeds.items.find((item) => item.title === '폐기 소식')
      if (deletedFeed === undefined) throw new Error('폐기 소식 피드가 없다')
      expect(deletedFeed.docs).toEqual([])
      expect(result.stats.unresolvedPaths).toEqual([])
      // 정확 일치(하한 아님) — "전부 prune 해서 통과"를 막는다.
      expect(result.stats.prunedDocRefs).toBe(1)
      expect(result.stats.prunedFeeds).toBe(0)
    } finally {
      cleanup(vault)
    }
  })

  it('DL2: 살아 있는 문서의 피드는 prune 되지 않는다(경로 단위 시간-무관 집합의 고전적 오류)', () => {
    // "삭제 이력이 있으면 무조건 prune" 하는 과잉 구현을 red 로 만든다(scripts/lib/feed.ts:87-99 주석 참조).
    const vault = seedDeletionVault()
    try {
      const result = parsePayloads({ env: 'dev', vault })
      const survived = result.feeds.items.find((item) => item.title === '생존 소식')

      expect(survived).toBeDefined()
      if (survived === undefined) throw new Error('생존 소식 피드가 없다')
      expect(survived.docs.map((doc) => doc.id)).toEqual([ID_A])
    } finally {
      cleanup(vault)
    }
  })
})
