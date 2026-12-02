// @vitest-environment node
//
// 피드 워크 참조 구현(`scripts/test-utils/walkFeeds.ts` 의 `walkFeeds`)과 수집(`collectFeedItems`)
//
// 모듈 로드 실패는 아래 지연 import 와 케이스별 검사로 드러낸다.
//   정적 import 로 적으면 ESM 링크가
//   커밋 단계에서 파일을 죽이므로 해석을 런타임으로 미룬다.
//
// 계약: walkFeeds(vault, { count, env, headState, runGit }) 는 전량 수집(`collectFeedItems`) 결과에
//   ① `feed:` 커밋만 피드로 남기고, 커밋 시점 경로의 blob frontmatter UUIDv7 id 를 현재 문서 id 로 resolve
//   (rename 추적 · 삭제 문서 prune) 한 뒤 ② `applyIgnoreFeeds` 억제(SSOT **재사용**) → ③ 최신순
//   (`byRecencyThenId`) 정렬 → ④ `count` 개수 제한을 적용한다. 페이지 경계·커서는 이 함수의 몫이 아니다 —
//   프로덕션 조회의 커서 워크(`scripts/lib/feedCursor.ts`)가 맡는다.
//
// 이 파일은 수집·resolve·억제 합성(GW1·GW2·GW5~GW8)과 빈 이력·다량 시딩 경계(GW13·GW14)를 확인한다.
//   커서·count 상한 동작은 이 파일 아래 주석이 가리키는 테스트가 확인한다.
//
// 실 git 시딩(tmp-git-vault + feedCommit) — 순수 함수라 mock 대신 결정적 실 실행(순수함수 over-mock 금지).
import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  cleanup,
  commit,
  feedCommit,
  git,
  initVault,
  writeDoc,
} from '#scripts/test-utils/tmpGitVault'
import type { FeedCommitSpec } from '#scripts/test-utils/tmpGitVault'
import type { FeedItem } from '../payloads.ts'

interface SeedFeedSpec extends FeedCommitSpec {
  subject: string
}

const { walkFeeds } = await import('#scripts/test-utils/walkFeeds')

// 유효 UUIDv7(스키마 pattern 준수) — 문서 정체성.
const ID_A = '0192a000-0000-7000-8000-0000000000aa'
const ID_B = '0192b000-0000-7000-8000-0000000000bb'
const ID_C = '0192c000-0000-7000-8000-0000000000cc'

// 서로 다른 author-date(ISO UTC → %aI 는 UTC 를 `Z` 로 렌더 = 이 상수와 동일 문자열). 두 시각만 쓴다.
const T2 = '2026-01-02T00:00:00Z'
const T3 = '2026-01-03T00:00:00Z'

const titlesOf = (items: readonly FeedItem[]) => items.map((item) => item.title)
const tsOf = (items: readonly FeedItem[]) => items.map((item) => item.ts)

/** 문서 생성 커밋 — 문서 하나를 frontmatter id 와 함께 만든다. */
function seedDoc(vault: string, rel: string, id: string) {
  writeDoc(vault, rel, { id })
  commit(vault, `chore: ${rel} 생성`)
}

/**
 * `feed:` 커밋 — 문서를 (내용 변경으로) 건드려 그 문서를 가리키는 피드를 만든다.
 * 매 호출 본문에 subject 를 심어 diff 를 보장한다(같은 내용이면 빈 커밋이라 git 이 거부).
 * feedId(hash.slice(0,12)) 를 돌려준다.
 */
function seedFeed(vault: string, rel: string, id: string, { date, subject }: SeedFeedSpec) {
  writeDoc(vault, rel, { body: `## 정의\n\n${subject} 갱신.\n`, id })
  const hash = feedCommit(vault, { date, importance: undefined, keywords: undefined, subject })
  return hash.slice(0, 12)
}

/** vault 루트 ignore-feeds.json 억제 목록(작업트리 — loadIgnoreFeeds 는 fs 를 읽는다). */
function writeIgnore(vault: string, feedIds: readonly string[]) {
  const entries = feedIds.map((id) => ({ id, when: '2026-07-23T00:00:00Z' }))
  writeFileSync(path.join(vault, 'ignore-feeds.json'), JSON.stringify(entries), 'utf8')
}

describe('walkFeeds — 모듈·subject 필터 (GW1·GW2)', () => {
  it('GW1: walkFeeds export 가 존재한다', () => {
    expect(typeof walkFeeds).toBe('function')
  })

  it('GW2: `feed:` 커밋만 피드가 된다 (feed: 아닌 subject 는 제외)', () => {
    const vault = initVault()
    try {
      seedDoc(vault, 'company/삼성', ID_A)
      // 비-feed 커밋들 — vault 를 건드려도 피드가 아니다.
      writeDoc(vault, 'company/삼성', { body: '## 정의\n\n일반 갱신.\n', id: ID_A })
      commit(vault, 'chore: 삼성 본문 보강')
      // wiki 밖 파일만 바꾸는 관리용 커밋 — 실제 변경이 있어야 git 이 커밋을 만든다(빈 커밋 거부
      // 회피). wiki 는 그대로라 "feed: 만 피드가 된다" 단언 의미는 불변이다.
      writeFileSync(path.join(vault, 'notes.txt'), '잡무 메모\n', 'utf8')
      commit(vault, 'chore: 잡무') // wiki 무변경 커밋
      seedFeed(vault, 'company/삼성', ID_A, { date: T3, subject: '진짜 소식' })

      const items = walkFeeds(vault, { count: 10 })

      expect(titlesOf(items)).toEqual(['진짜 소식'])
    } finally {
      cleanup(vault)
    }
  })
})

// 재정렬 순서와 동률 해소(`byRecencyThenId`)는 `scripts/lib/__tests__/feed.test.ts` 의 F2 가 직접 확인한다.
//   프로덕션 조회 경로(`scripts/lib/feedCursor.ts` 의 `walkCursorPage`)는 git 기본 rev-list 워크 순서를
//   정렬 기준으로 쓰므로, 이 파일은 정렬 결과가 아니라 수집·resolve 결과를 확인한다.

describe('walkFeeds — blob-id resolve · prune · dedupe (GW5·GW6·GW8)', () => {
  it('GW5: 이동한 문서의 과거 피드가 현재 id 로 resolve 된다(rename 내성 · 소실 0)', () => {
    const vault = initVault()
    try {
      seedDoc(vault, 'company/옛경로', ID_A)
      seedFeed(vault, 'company/옛경로', ID_A, { date: T2, subject: '과거 소식' }) // 당시경로 company/옛경로
      // 문서를 새 경로로 이동(rename) — HEAD 는 company/새경로.
      git(vault, ['mv', 'wiki/company/옛경로.md', 'wiki/company/새경로.md'])
      commit(vault, 'chore: 문서 이동 옛경로→새경로')

      const items = walkFeeds(vault, { count: 10 })
      const past = items.find((item) => item.title === '과거 소식')

      expect(past).toBeDefined()
      if (past === undefined) throw new Error('과거 소식 피드가 없다')
      expect(past.docs.map((doc) => doc.id)).toContain(ID_A) // 당시경로가 현재 id 로 해석됨
    } finally {
      cleanup(vault)
    }
  })

  // 삭제된 문서를 참조해도 피드는 남기고 연결만 끊는다(RR1·RR3).
  // **왜 바뀌었나(D9)**: 뉴스는 문서의 부속물이 아니라 그 자체로 기록이다. 문서가 지워지면 **그 연결만**
  //   끊고 피드는 남긴다. 사유가 `deleted` 인 참조는 **env 와 무관하게** 이 판정을 받는다(D-A 표 2행).
  //   `draft-excluded`(prod 미노출)와 헷갈리면 안 된다 — 그쪽은 D2 fail-closed 로 계속 막는다.
  it('GW6: 참조 문서가 HEAD 에서 삭제돼도 피드는 살고 연결만 끊긴다(docs: []) · 에러 없음', () => {
    const vault = initVault()
    try {
      seedDoc(vault, 'company/생존', ID_A)
      seedFeed(vault, 'company/생존', ID_A, { date: T3, subject: '생존 소식' })
      seedDoc(vault, 'company/삭제될', ID_B)
      seedFeed(vault, 'company/삭제될', ID_B, { date: T2, subject: '삭제될 소식' })
      git(vault, ['rm', 'wiki/company/삭제될.md'])
      commit(vault, 'chore: 삭제될 문서 제거')

      const items = walkFeeds(vault, { count: 10 })
      const orphan = items.find((item) => item.title === '삭제될 소식')

      expect(titlesOf(items)).toContain('생존 소식')
      expect(orphan).toBeDefined() // 피드 생존 — 카드가 통째로 사라지지 않는다
      if (orphan === undefined) throw new Error('삭제될 소식 피드가 없다')
      expect(orphan.docs).toEqual([]) // 연결만 끊긴다("살아 있는 연결" 이 남으면 죽은 링크가 된다)
      const survivor = items.find((item) => item.title === '생존 소식')
      if (survivor === undefined) throw new Error('생존 소식 피드가 없다')
      expect(survivor.docs.map((doc) => doc.id)).toEqual([ID_A])
    } finally {
      cleanup(vault)
    }
  })

  it('GW8: 동일 커밋에서 rename 된 문서는 docs[] 에 그 id 1건(중복 0)', () => {
    const vault = initVault()
    try {
      seedDoc(vault, 'company/before', ID_C)
      // 한 feed: 커밋이 문서를 개명(old→new)하며 내용도 바꾼다 — old·new 경로가 같은 id 로 해석돼도 1건.
      git(vault, ['mv', 'wiki/company/before.md', 'wiki/company/after.md'])
      writeDoc(vault, 'company/after', { body: '## 정의\n\n개명하며 갱신.\n', id: ID_C })
      feedCommit(vault, { date: T2, subject: '개명+소식' })

      const items = walkFeeds(vault, { count: 10 })
      const feed = items.find((item) => item.title === '개명+소식')

      expect(feed).toBeDefined()
      if (feed === undefined) throw new Error('개명 소식 피드가 없다')
      expect(feed.docs.filter((doc) => doc.id === ID_C)).toHaveLength(1) // dedupe
    } finally {
      cleanup(vault)
    }
  })
})

describe('walkFeeds — 억제 직교(SSOT 재사용) (GW7)', () => {
  it('GW7: 억제 tombstone 을 가진 feedId 는 결과 부재(applyIgnoreFeeds 경유 · 재구현 금지)', () => {
    const vault = initVault()
    try {
      seedDoc(vault, 'company/삼성', ID_A)
      seedFeed(vault, 'company/삼성', ID_A, { date: T3, subject: '남을 소식' })
      const suppressed = seedFeed(vault, 'company/삼성', ID_A, { date: T2, subject: '억제될 소식' })
      writeIgnore(vault, [suppressed])

      const items = walkFeeds(vault, { count: 10 })

      expect(titlesOf(items)).toContain('남을 소식')
      expect(titlesOf(items)).not.toContain('억제될 소식') // 억제(Complete Mediation)
    } finally {
      cleanup(vault)
    }
  })
})

// 페이지 경계·커서 연속·count 상한은 `walkFeeds` 가 아니라 프로덕션 조회 경로가 맡으므로, 다음 테스트가 확인한다.
//   · count 상한·1↔2페이지 연속(누락·중복 0)·명시 억제 — `scripts/__tests__/feeds.test.ts` (E-F1·E-F2·E-F3)
//   · 커서 검증·배치 argv·spawn 타임아웃 — `scripts/lib/__tests__/feedCursor.test.ts`
//     (CR1~CR6·WA1~WA3·WA9·WA11)

describe('walkFeeds — 경계·스케일 (GW13·GW14)', () => {
  it('GW13: `feed:` 0 → [] · throw 없음 (🟢GFS)', () => {
    const vault = initVault()
    try {
      seedDoc(vault, 'company/삼성', ID_A) // 문서 생성만
      expect(walkFeeds(vault, { count: 10 })).toEqual([])
    } finally {
      cleanup(vault)
    }
  })

  it('GW14: 다수 피드 커밋을 결정적으로 전부 resolve 한다(blob-id resolve 정확성 경계)', () => {
    // ★ 이름 정정: resolve 는 cat-file **배치**(N+1 회피)가 아니다 — 확인(pathIndex 캐시 hit)이면
    //   git 호출 0회, 미스면 후보 ref 마다 `git show <sha>:<path>` 를 **개별 호출**한다(오히려 N+1
    //   그 자체). 여기서 관측하는 것은 그 순차 개별-resolve 가 대량 시딩에서도 누락·중복 없이
    //   결정적인가다(스파이 아님) — 배치가 누락·중복을 내면 length·정렬에서 드러난다.
    const vault = initVault()
    try {
      seedDoc(vault, 'company/삼성', ID_A)
      const dates = Array.from(
        { length: 12 },
        (_, i) => `2026-02-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
      )
      for (const [i, date] of dates.entries())
        seedFeed(vault, 'company/삼성', ID_A, { date, subject: `b${String(i)}` })

      const items = walkFeeds(vault, { count: 50 })
      const ts = tsOf(items)

      expect(items).toHaveLength(12) // 누락·중복 0
      expect(ts).toEqual(ts.toSorted().toReversed()) // ts 내림차순
    } finally {
      cleanup(vault)
    }
  })
})

describe('walkFeeds — id 부여 전 blob(id 부재) 폴백 resolve (GW15)', () => {
  it('GW15: id 부여 이전에 만들어진 피드도 buildPathIndex 폴백으로 현재 id 로 resolve 된다(소실 0)', () => {
    // feed 커밋들이 **문서 id 부여보다 먼저** 만들어져 그 시점
    //   blob frontmatter 에 id 가 없다(pre-D1). readBlobId(고속경로)는 그 blob 에서 null →
    //   buildPathIndex(경로→현재 id · rename 추적) 폴백이 없으면 이 피드가 통째로 prune 돼 실 vault 에서
    //   feeds 가 빈다(빌드 경로는 buildPathIndex 로 resolve 해 5건이 나오는데 walkFeeds 만 0건이던 결함).
    //   폴백이 빌드 경로와 동치로 살려야 한다.
    const vault = initVault()
    try {
      // id 없이 생성(pre-id 생성 blob) — tmp-git-vault writeDoc 은 id 생략 시 pre-id 문서를 만든다.
      writeDoc(vault, 'company/삼성', {})
      commit(vault, 'chore: 삼성 생성 (D1 이전)')
      // 여전히 id 없는 채로 피드 — 그 시점 blob frontmatter 에 id 부재.
      writeDoc(vault, 'company/삼성', { body: '## 정의\n\npre-D1 소식 본문.\n' })
      const feedHash = feedCommit(vault, { date: T3, subject: 'pre-D1 소식' })
      // 나중에 id 부여(D1 마이그레이션) — HEAD 에만 id 가 생긴다.
      writeDoc(vault, 'company/삼성', { body: '## 정의\n\npre-D1 소식 본문.\n', id: ID_A })
      commit(vault, 'chore: 삼성 id 부여 (D1 마이그레이션)')

      const items = walkFeeds(vault, { count: 10 })
      const feed = items.find((item) => item.title === 'pre-D1 소식')

      expect(feed).toBeDefined() // 폴백으로 살아남는다(prune 되지 않는다)
      if (feed === undefined) throw new Error('아이디 부여 전 소식 피드가 없다')
      expect(feed.id).toBe(feedHash.slice(0, 12))
      expect(feed.docs.map((doc) => doc.id)).toEqual([ID_A]) // 당시 blob 엔 id 없었지만 현재 id 로 resolve
    } finally {
      cleanup(vault)
    }
  })
})

describe('walkFeeds — prod draft 참조 피드 제외 (GW17 · F4)', () => {
  it('GW17: draft(dev/) 문서만 가리키는 피드는 dev 만 포함하고 prod·미지정은 제외한다', () => {
    const vault = initVault()
    try {
      seedDoc(vault, 'company/삼성', ID_A) // 공개 문서
      seedFeed(vault, 'company/삼성', ID_A, { date: T2, subject: '공개 소식' })
      seedDoc(vault, 'dev/실험문서', ID_B) // draft — dev/ 폴더(isDraft)
      seedFeed(vault, 'dev/실험문서', ID_B, { date: T3, subject: 'draft 소식' })

      // dev: 전량(draft 포함)
      expect(titlesOf(walkFeeds(vault, { count: 10, env: 'dev' }))).toEqual([
        'draft 소식',
        '공개 소식',
      ])
      // prod: draft 문서만 가리키는 피드 제외 → 공개 소식만(summary/wiki 와 같은 은닉 방향)
      expect(titlesOf(walkFeeds(vault, { count: 10, env: 'prod' }))).toEqual(['공개 소식'])
      // env 미지정: **숨김**(fail-closed). 과거엔 "전량 — 기존 호출 계약 보존"으로 단언했으나 그것은
      //   "미지정·오류 = prod = dev 숨김" 계약과 어긋난다. summary/wiki(parse-vault 는
      //   `env === 'dev'` 기준)와 같은 극성으로 feeds 의 draft 노출도 막아야 한다.
      //   비-dev 값 전반의 회귀 가드는 scripts/lib/__tests__/failClosed.test.ts(H3) 가 담당한다.
      expect(titlesOf(walkFeeds(vault, { count: 10 }))).toEqual(['공개 소식'])
    } finally {
      cleanup(vault)
    }
  })
})
