// 파싱·생성·피드의 실제 기능 결과를 확인한다.
import { rmSync, writeFileSync } from 'node:fs'

import { tmpdir } from 'node:os'

import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { parsePayloads } from '../test-utils/vaultPayloads.ts'

import { ID_A, ID_C, T1, T2, T3, seedSurvivalVault } from '../test-utils/survivalVault.ts'

import { cleanup, commit, feedCommit, git, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'
import type { FeedItem } from '../lib/payloads.ts'

const T4 = '2026-01-04T00:00:00Z'
const ID_D = '0192d000-0000-7000-8000-0000000000dd'
// fix 피드가 가리키는 문서(삭제됨)
const ID_E = '0192e000-0000-7000-8000-0000000000ee'
// normal 피드가 가리키는 문서(삭제됨)

/**
 * U+00A0 non-breaking space — `\s` 는 이것도 먹는다(R2 가 유지하기로 한 계약).
 * 보이지 않는 바이트를 소스에 그대로 두지 않고 escape 로 못박는다 — 에디터·포매터가 일반 공백으로
 * 바꿔치면 PS3 이 조용히 공허해진다.
 */
const NBSP = '\u{A0}'

const titlesOf = (items: readonly FeedItem[]) => items.map((item) => item.title)

const docIdsOf = (items: readonly FeedItem[], title: string) =>
  items.find((item) => item.title === title)?.docs.map((doc) => doc.id)

/** 두 빌더 비교용 정규형 — `(feedId, title, docs[].id 정렬)` 튜플. 같은 vault 라 feedId 가 동일하다. */
const tuplesOf = (items: readonly FeedItem[]) =>
  items
    .map(
      (item) =>
        [
          item.id,
          item.title,
          item.docs
            .map((doc) => doc.id)
            .toSorted()
            .join(','),
        ] satisfies [string, string, string],
    )
    .toSorted((a, b) => a[0].localeCompare(b[0]))

/**
 * `-m` 이 아니라 **`-F <파일>`** 로 커밋한다 — NBSP(0xC2 0xA0) 같은 바이트가 셸 인용을 거치며
 * 보존되는지에 의존하지 않기 위해서다.
 */
function commitWithMessageFile(vault: string, message: string, date: string) {
  const messagePath = path.join(
    tmpdir(),
    `wiki-red-msg-${String(process.pid)}-${String(Date.now())}.txt`,
  )
  writeFileSync(messagePath, message, 'utf8')
  try {
    git(vault, ['add', '-A'])
    git(vault, ['commit', '--no-gpg-sign', '-F', messagePath], {
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_DATE: date,
    })
    return git(vault, ['rev-parse', 'HEAD'])
  } finally {
    rmSync(messagePath, { force: true })
  }
}

describe('parsePayloads — 검증 경로의 사유별 생존 (BE1·BE2)', () => {
  it('BE1: dev 3건 · 폐기 소식은 삭제 직전 id 유지 · 참조와 피드 걷기 0건', () => {
    const vault = seedSurvivalVault()
    try {
      const { feeds, stats } = parsePayloads({ env: 'dev', vault })

      expect(feeds.items).toHaveLength(3) // 앵커: 개수가 먼저다
      expect(titlesOf(feeds.items)).toEqual(['폐기 소식', '실험 소식', '공개 소식'])
      expect(docIdsOf(feeds.items, '폐기 소식')).toEqual([ID_C])
      expect(stats.prunedDocRefs).toBe(0)
      // 정확 일치로 확인해 prune 으로 계상하면서 통과시키는 조용한 skip 회귀를 잡는다.
      expect(stats.prunedFeeds).toBe(0)
    } finally {
      cleanup(vault)
    }
  })

  it('BE2: prod 2건이고 **서빙 빌더(walkFeeds)와 튜플 동치**다 · prunedFeeds 1(실험 소식만)', async () => {
    const { walkFeeds } = await import('../test-utils/walkFeeds.ts')
    const vault = seedSurvivalVault()
    try {
      const { feeds, stats } = parsePayloads({ env: 'prod', vault })

      expect(feeds.items).toHaveLength(2)
      expect(titlesOf(feeds.items)).toEqual(['폐기 소식', '공개 소식'])
      expect(docIdsOf(feeds.items, '폐기 소식')).toEqual([ID_C])
      expect(titlesOf(feeds.items)).not.toContain('실험 소식')
      expect(stats.prunedFeeds).toBe(1) // draft 배제로 미노출된 1건만
      // ★ 두 빌더 동치 — 같은 vault 이므로 feedId 까지 같아야 한다(D-E 가 규칙을 한 곳에 뒀다는 증거).
      expect(tuplesOf(feeds.items)).toEqual(tuplesOf(walkFeeds(vault, { count: 50, env: 'prod' })))
    } finally {
      cleanup(vault)
    }
  })

  it('BE3: dev·prod 어느 쪽에서도 unresolvedPaths 가 []다(사유를 unresolved 로 뭉개는 우회 배제 · pair)', () => {
    // 사유를 `unresolved` 로 흘리면 `checkFeedResolution` 이 throw 해야 하고, throw 를 피하려고
    //   조용히 삼키면 여기서 잡힌다 — 생존 규칙의 도피로를 막는 짝이다.
    const vault = seedSurvivalVault()
    try {
      expect(parsePayloads({ env: 'dev', vault }).stats.unresolvedPaths).toEqual([])
      expect(parsePayloads({ env: 'prod', vault }).stats.unresolvedPaths).toEqual([])
    } finally {
      cleanup(vault)
    }
  })
})

describe('parsePayloads — off-convention 경고 제거 (PS1)', () => {
  it('PS1: 비-`feed:` 위키 커밋은 정상 저작이다 — offConventionCommits 키 자체가 없고 warning 도 없다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'company/공개', { id: ID_A, wikiRoot: 'wiki' })
      commit(vault, 'chore: 문서 생성')
      writeDoc(vault, 'company/공개', {
        body: '## 정의\n\n발행 갱신.\n',
        id: ID_A,
        wikiRoot: 'wiki',
      })
      feedCommit(vault, { date: T1, subject: '발행 소식' })
      // 저작/발행 분리 워크플로 — 위키를 건드리지만 발행하지 않는 **정상** 커밋이다.
      writeDoc(vault, 'company/공개', {
        body: '## 정의\n\n조용한 손질.\n',
        id: ID_A,
        wikiRoot: 'wiki',
      })
      commit(vault, 'chore: 문서 손질')

      const { feeds, stats } = parsePayloads({ env: 'dev', vault })

      // ★ 위험 실재 앵커: 픽스처가 비어 있지 않다 — 같은 vault 의 `feed:` 커밋이 피드를 실제로 만들었다.
      expect(titlesOf(feeds.items)).toEqual(['발행 소식'])
      // 키 부재까지 본다 — 빈 배열로 남겨두면 D-D(제거)가 아니라 무력화다.
      expect(Object.hasOwn(stats, 'offConventionCommits')).toBe(false)
      expect(stats.warnings).toEqual([])
    } finally {
      cleanup(vault)
    }
  })
})

describe('parsePayloads — 발행 실패의 침묵 제거 (PS2·PS3·PS4·PS5 · R2)', () => {
  it('PS2: `feed:` 인데 헤드라인이 없는 커밋은 조용히 사라지지 않고 정확히 1건 리포트된다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'company/공개', { id: ID_A, wikiRoot: 'wiki' })
      commit(vault, 'chore: 문서 생성')
      writeDoc(vault, 'company/공개', {
        body: '## 정의\n\n헤드라인 없는 갱신.\n',
        id: ID_A,
        wikiRoot: 'wiki',
      })
      const sha = commit(vault, 'feed:')

      // git 이 trailing space 를 지우므로 subject 가 정확히 feed: 로 저장됐는지 먼저 확인한다.
      expect(git(vault, ['log', '-1', '--format=%s'])).toBe('feed:')

      const { feeds, stats } = parsePayloads({ env: 'dev', vault })

      expect(stats.unpublishedFeedCommits).toHaveLength(1)
      expect(stats.unpublishedFeedCommits[0]).toEqual({ sha, subject: 'feed:' })
      expect(feeds.items).toEqual([]) // 발행되지 않는다(리포트는 되지만 피드는 아니다)
    } finally {
      cleanup(vault)
    }
  })

  it('PS3: `feed:<NBSP>제목` 은 지금도 발행된다(R2 `\\s+` 유지 pin) · 미발행 리포트 0건', () => {
    // 정규식을 `/^feed: +(.+)$/` 로 좁히면 이 커밋이 **아무 진단 없이** 미발행이 된다 — 이 리포가 가장
    //   싫어하는 실패 모드. 첫 두 단언이 그 pin 이고(CX11 이 여기서 red 를 낸다), 마지막 단언은
    //   좁히기가 침묵이 아니라 **리포트**를 낳게 하는 새 seam 이라 지금은 red 다.
    const vault = initVault()
    try {
      writeDoc(vault, 'company/공개', { id: ID_A, wikiRoot: 'wiki' })
      commit(vault, 'chore: 문서 생성')
      writeDoc(vault, 'company/공개', {
        body: '## 정의\n\nNBSP 갱신.\n',
        id: ID_A,
        wikiRoot: 'wiki',
      })
      commitWithMessageFile(vault, `feed:${NBSP}공백아닌구분자 소식\n`, '1700000060 +0000')

      // 앵커: NBSP 바이트가 커밋 subject 에 실제로 보존됐다(셸/인코딩이 삼키지 않았다).
      expect(git(vault, ['log', '-1', '--format=%s'])).toBe(`feed:${NBSP}공백아닌구분자 소식`)

      const { feeds, stats } = parsePayloads({ env: 'dev', vault })

      expect(titlesOf(feeds.items)).toEqual(['공백아닌구분자 소식'])
      expect(stats.unpublishedFeedCommits).toEqual([])
    } finally {
      cleanup(vault)
    }
  })

  it('PS5: 구분자 없는 `feed:제목붙임` 도 같은 불변식으로 잡힌다(두 번째 케이스)', () => {
    // PS2 하나면 `subject === 'feed:'` 하드코딩으로 통과한다. 이 행이 판정을 **불일치 불변식**
    //   (`startsWith('feed:')` 인데 FEED_SUBJECT_RE 실패)으로 강제한다.
    const vault = initVault()
    try {
      writeDoc(vault, 'company/공개', { id: ID_A, wikiRoot: 'wiki' })
      commit(vault, 'chore: 문서 생성')
      writeDoc(vault, 'company/공개', {
        body: '## 정의\n\n오타 갱신.\n',
        id: ID_A,
        wikiRoot: 'wiki',
      })
      const sha = commit(vault, 'feed:제목붙임')

      expect(git(vault, ['log', '-1', '--format=%s'])).toBe('feed:제목붙임') // 앵커

      const { feeds, stats } = parsePayloads({ env: 'dev', vault })

      expect(stats.unpublishedFeedCommits).toHaveLength(1)
      const [unpublished] = stats.unpublishedFeedCommits
      if (unpublished === undefined) throw new Error('미발행 피드 진단이 없다')
      expect(unpublished.sha).toBe(sha)
      expect(feeds.items).toEqual([])
    } finally {
      cleanup(vault)
    }
  })
})

describe('parsePayloads — importance: fix 의 문서 0건 예외 (IM4)', () => {
  it('IM4: 삭제된 문서를 가리킨 fix 는 삭제 직전 id 로 살고, 문서가 0건인 fix 만 드랍된다(normal 은 생존)', () => {
    // SV6·SV7 의 실 git 통합 대응. **짝 비교**라 "fix 는 항상 드랍"·"항상 생존" 둘 다 배제된다.
    // 삭제된 문서도 삭제 직전 id 를 실으므로, 삭제만으로는 fix 의 연결이 0건이 되지 않는다. 연결이 0건이
    //   되는 경우는 vault 문서를 하나도 건드리지 않은 피드(markdown 이 아닌 파일만 바꾼 커밋)다.
    const vault = initVault()
    try {
      writeDoc(vault, 'company/공개', { id: ID_A, wikiRoot: 'wiki' })
      writeDoc(vault, 'concept/정정대상', { id: ID_D, wikiRoot: 'wiki' })
      writeDoc(vault, 'concept/일반대상', { id: ID_E, wikiRoot: 'wiki' })
      commit(vault, 'chore: 초기 문서 3건')

      writeDoc(vault, 'concept/정정대상', {
        body: '## 정의\n\n정정 갱신.\n',
        id: ID_D,
        wikiRoot: 'wiki',
      })
      feedCommit(vault, { date: T1, importance: 'fix', subject: '정정 알림' })
      writeDoc(vault, 'concept/일반대상', {
        body: '## 정의\n\n일반 갱신.\n',
        id: ID_E,
        wikiRoot: 'wiki',
      })
      feedCommit(vault, { date: T2, importance: 'normal', subject: '일반 소식' })

      git(vault, ['rm', '-q', 'wiki/concept/정정대상.md', 'wiki/concept/일반대상.md'])
      commit(vault, 'chore: 대상 문서 2건 삭제')

      // 문서를 건드리지 않는 피드 한 쌍(짝) — 연결이 0건이다.
      writeFileSync(path.join(vault, 'notes.txt'), '문서가 아닌 파일.\n')
      const noDocFix = feedCommit(vault, { date: T3, importance: 'fix', subject: '문서 없는 정정' })
      writeFileSync(path.join(vault, 'notes.txt'), '문서가 아닌 파일, 갱신.\n')
      feedCommit(vault, { date: T4, importance: 'normal', subject: '문서 없는 소식' })

      // ★ 위험 실재 앵커: 그 커밋이 정말 `Importance: fix` 트레일러를 달고 만들어졌다.
      const noDocFixMessage = git(vault, ['show', '-s', '--format=%s%n%b', noDocFix])
      expect(noDocFixMessage).toContain('문서 없는 정정')
      expect(noDocFixMessage).toContain('Importance: fix')

      const { feeds } = parsePayloads({ env: 'dev', vault })

      // 삭제된 문서를 가리킨 피드는 fix·normal 모두 삭제 직전 id 와 함께 산다.
      expect(docIdsOf(feeds.items, '정정 알림')).toEqual([ID_D])
      expect(docIdsOf(feeds.items, '일반 소식')).toEqual([ID_E])
      // 문서 0건: normal 은 생존, fix 는 드랍(D9 예외).
      expect(docIdsOf(feeds.items, '문서 없는 소식')).toEqual([])
      expect(titlesOf(feeds.items)).not.toContain('문서 없는 정정')
    } finally {
      cleanup(vault)
    }
  })
})
