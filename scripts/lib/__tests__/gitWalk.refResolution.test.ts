// @vitest-environment node
//
// P3 · Task 9 — `buildFeedItems` 제거로 사라지는 단위 커버리지 중 **대응물이 없던 3건**을 실 git
//   vault 로 옮긴 것. 나머지(FeedItem 7키·다중 docs·정렬·삭제 생존·off-convention 무경고)는 이미
//   GW1~GW18 · RR1~RR6 · MG1~MG3 · BE1~BE3 · PS1~PS5 · IM4 가 덮으므로 여기 다시 쓰지 않는다.
//
// 왜 이 3건인가 — 셋 다 **조용한 데이터 유실**의 자리다:
//   RX1 경로 재사용   : 경로만 보고 끊으면 **살아 있는 문서의 과거 뉴스가 통째로 사라진다**
//   RX2 disable       : 비활성은 삭제가 아니다. 끊으면 문서 화면의 히스토리가 빈다
//   RX3 unresolved    : 형태가 `{path, sha}` 에서 어긋나면 진단이 `undefined undefined` 가 되고,
//                       `.mjs` 라 타입체커가 못 잡는다. 유일한 게이트 소비자는 `checkFeedResolution` 이다
//
// 규범 A(자기참조 공허성 금지): 경로·id·사유는 전부 **리터럴**이다. 프로덕션 상수(`WIKI_PREFIX` 등)를
//   import 해 입력이나 기대값을 만들지 않는다.
import { describe, expect, it } from 'vitest'

import { makeGitRunner } from '../git.ts'
import { collectFeedItems } from '../gitWalk.ts'
import type { FeedItem } from '../payloads.ts'
import type { RunGitText } from '../git.ts'
import { walkFeeds } from '../../test-utils/walkFeeds.ts'
import { seedStrayVault } from '../../test-utils/pollutedVault.ts'
import { cleanup, commit, feedCommit, git, initVault, writeDoc } from '../../test-utils/tmpGitVault.ts' // prettier-ignore

interface BlobFixtureError extends Error {
  status?: number | undefined
  stderr?: string | undefined
}

const ID_MOVED = '0192a000-0000-7000-8000-0000000000aa'
const ID_REUSER = '0192b000-0000-7000-8000-0000000000bb'
const ID_DISABLED = '0192c000-0000-7000-8000-0000000000cc'
const ID_GONE = '0192d000-0000-7000-8000-0000000000dd'
const ID_VICTIM = '0192e000-0000-7000-8000-0000000000e1'
const ID_DELETED = '0192e000-0000-7000-8000-0000000000e2'
const T1 = '2026-03-01T00:00:00Z'
const T2 = '2026-03-02T00:00:00Z'

const docsOf = (items: readonly FeedItem[], title: string) =>
  items.find((item) => item.title === title)?.docs

/** blob 조회 오류만 주입한다. HEAD 상태·커밋·삭제 이력은 각각 별도 입력이다. */
function collectWithBlobFailure(
  filePath: string,
  failure: unknown,
  { deleted = false, stray = false } = {},
) {
  const sha = 'a'.repeat(40)
  const runGit = (args: readonly string[]) => {
    if (args[0] === 'rev-list') {
      return `${sha}\u{0}2026-03-01T00:00:00Z\u{0}feed: 참조 소식\u{0}본문.\n\nImportance: normal\u{0}\n`
    }
    if (args.includes('show') && args.includes('--name-status')) {
      return `${deleted ? 'D' : 'A'}\t${filePath}\n`
    }
    if (args.includes('show')) throw failure
    if (args.includes('log') && args.includes('--diff-filter=D')) {
      return deleted ? `D\t${filePath}\n` : ''
    }
    throw new Error(`예상하지 않은 git 조회: ${args.join(' ')}`)
  }
  return collectFeedItems('/unused', {
    env: 'dev',
    headState: {
      headDocs: [],
      invalidDocs: [],
      invalidRefs: [],
      strayDocPaths: new Set(stray ? [filePath] : []),
    },
    runGit,
  })
}

describe('blob 부재 판정 — 명령 인자는 오류 본문이 아니다', () => {
  it.each(['does not exist in', 'exists on disk, but not in', 'invalid object name'])(
    '파일명에 %s 가 있어도 I/O 실패를 전파한다',
    (phrase) => {
      const filePath = `wiki/${phrase}.md`
      const failure: BlobFixtureError = new Error(
        `Command failed: git show ${'a'.repeat(40)}:${filePath}`,
      )
      failure.stderr = 'fatal: unable to read sha1 file: Input/output error\n'
      expect(() => collectWithBlobFailure(filePath, failure)).toThrow(/Input\/output error/u)
    },
  )

  it('stderr 없는 오류는 메시지가 부재처럼 보여도 전파한다', () => {
    const failure = new Error('Command failed: git show HEAD:wiki/does not exist in.md')
    expect(() => collectWithBlobFailure('wiki/does not exist in.md', failure)).toThrow(
      failure.message,
    )
  })

  it.each([
    "fatal: path 'wiki/gone.md' does not exist in 'HEAD'",
    "fatal: path 'wiki/gone.md' exists on disk, but not in 'HEAD'",
    "fatal: invalid object name 'HEAD^'",
  ])('실제 stderr 의 정상 부재는 null 로 해석한다: %s', (stderr) => {
    const failure: BlobFixtureError = new Error('Command failed: git show HEAD:wiki/gone.md')
    failure.stderr = stderr
    const { items, stats } = collectWithBlobFailure('wiki/gone.md', failure, { deleted: true })
    expect(items).toHaveLength(1)
    const [item] = items
    if (item === undefined) throw new Error('피드 항목이 없다')
    expect(item.docs).toEqual([])
    expect(stats.unresolvedPaths).toEqual([])
  })
})

describe('unresolved 진단 — stray 가 아닌 미해석 참조는 게이트에 기록하지 않는다', () => {
  it('프루닝은 세되 `unresolvedPaths` 는 비워 둔다(기록하면 평범한 커밋이 빌드를 죽인다)', () => {
    const filePath = 'wiki/unresolved.md'
    const failure: BlobFixtureError = new Error('Command failed: git show')
    failure.stderr = "fatal: path 'wiki/unresolved.md' does not exist in 'HEAD'"
    const { items, stats } = collectWithBlobFailure(filePath, failure, { stray: false })

    expect(items).toEqual([])
    expect(stats.prunedFeeds).toBe(1)
    expect(stats.prunedDocRefs).toBe(1)
    expect(stats.unresolvedPaths).toEqual([])
  })
})

describe('walkFeeds — 삭제된 경로와 재사용된 경로를 가른다 (RX1 · pair)', () => {
  it('RX1: 계보가 푸는 옛 경로는 살아 있는 문서로 해석하고, 계보가 없는 삭제 경로만 끊는다', () => {
    // 문서 A 가 x 에 있다가 y 로 이동한 뒤 **다른** 문서 B 가 빈 x 를 재사용했다가 삭제된다.
    //   → x 는 "한 번이라도 삭제된 경로" 집합에 들어간다. 그러나 과거 피드의 diff 가 가리키는 x 는
    //     **그 시점의 A** 이고 A 는 y 로 살아 있다.
    // 짝(C)이 앵커다: 계보 없이 삭제된 z 를 가리키는 피드는 **실제로** 끊긴다 — 이 vault 에서 prune
    //   기계가 살아 있음을 증명한다. 앵커가 없으면 "아무것도 prune 하지 않는 구현" 도 통과한다.
    const vault = initVault()
    try {
      writeDoc(vault, 'concept/x', { id: ID_MOVED, wikiRoot: 'wiki' })
      writeDoc(vault, 'concept/z', { id: ID_GONE, wikiRoot: 'wiki' })
      commit(vault, 'chore: A·C 생성')

      writeDoc(vault, 'concept/x', { body: '## 정의\n\nA 갱신.\n', id: ID_MOVED, wikiRoot: 'wiki' })
      feedCommit(vault, { date: T1, subject: 'A 과거 경로 소식' })

      writeDoc(vault, 'concept/z', { body: '## 정의\n\nC 갱신.\n', id: ID_GONE, wikiRoot: 'wiki' })
      feedCommit(vault, { date: T2, subject: 'C 소식' })

      git(vault, ['mv', 'wiki/concept/x.md', 'wiki/concept/y.md'])
      commit(vault, 'chore: A 를 y 로 이동')

      writeDoc(vault, 'concept/x', { id: ID_REUSER, wikiRoot: 'wiki' })
      commit(vault, 'chore: B 가 x 재사용')
      git(vault, ['rm', '-q', 'wiki/concept/x.md'])
      commit(vault, 'chore: B 삭제')
      git(vault, ['rm', '-q', 'wiki/concept/z.md'])
      commit(vault, 'chore: C 삭제')

      const items = walkFeeds(vault, { count: 50, env: 'dev' })

      expect(items).toHaveLength(2) // 앵커: 두 피드 다 살아 있다(사유 무관 생존)
      expect(docsOf(items, 'C 소식')).toEqual([]) // 앵커: 계보 없는 삭제는 실제로 끊긴다
      expect(docsOf(items, 'A 과거 경로 소식')).toEqual([{ id: ID_MOVED }])
      expect(items.stats.prunedDocRefs).toBe(1) // C 것 1건뿐 — A 가 새면 2가 된다
    } finally {
      cleanup(vault)
    }
  })
})

describe('walkFeeds — disable 문서 참조 유지 (RX2)', () => {
  it('RX2: `status: disable` 문서를 가리키는 피드는 연결을 유지한다(비활성 ≠ 삭제)', () => {
    // summary 가 disable 문서를 **스텁 4키**로 계속 서빙하는 이유가 이것이다 — 링크가 살아 있어야
    //   "지금은 비활성" 화면으로 갈 수 있다. 여기서 끊으면 문서 화면의 히스토리가 조용히 빈다.
    const vault = initVault()
    try {
      writeDoc(vault, 'concept/비활성', { id: ID_DISABLED, status: 'disable', wikiRoot: 'wiki' })
      commit(vault, 'chore: 비활성 문서 생성')

      writeDoc(vault, 'concept/비활성', {
        body: '## 정의\n\n비활성 문서 갱신.\n',
        id: ID_DISABLED,
        status: 'disable',
        wikiRoot: 'wiki',
      })
      feedCommit(vault, { date: T2, subject: '비활성 문서 소식' })

      const items = walkFeeds(vault, { count: 50, env: 'dev' })

      expect(items).toHaveLength(1) // 앵커: 픽스처가 실제로 피드를 만들었다
      expect(docsOf(items, '비활성 문서 소식')).toEqual([{ id: ID_DISABLED }])
      expect(items.stats.prunedDocRefs).toBe(0)
    } finally {
      cleanup(vault)
    }
  })
})

describe('walkFeeds — unresolved 진단의 형태와 게이트 (RX3)', () => {
  it('RX3: stray 문서 참조는 `{ path, sha }` 로 집계되고 `checkFeedResolution` 이 그것으로 throw 한다', () => {
    // ★ `unresolvedPaths` 는 유일한 게이트 소비자(`invariants.mjs`)를 갖는다. 형태가 바뀌면 진단
    //   메시지가 `undefined undefined` 로 깨지고, 그 깨짐은 스키마도 타입체커도 못 잡는다(.mjs).
    const { strayFeedSha, vault } = seedStrayVault()
    try {
      const items = walkFeeds(vault, { count: 50, env: 'dev' })

      expect(items.stats.unresolvedPaths).toEqual([
        { path: 'wiki/concept/메모장.md', sha: strayFeedSha },
      ])
      const [unresolved] = items.stats.unresolvedPaths
      if (unresolved === undefined) throw new Error('미해석 참조가 없다')
      expect(unresolved.sha).toMatch(/^[0-9a-f]{40}$/)
    } finally {
      cleanup(vault)
    }
  })
})

// RX4·RX5 — `git-walk.mjs` `readBlobId`(`resolveDocRef` 의 blob 조회 계층)가 "이 참조는 정말로
//   없다"(benign)와 "조회 자체가 실패했다"(권한·I/O·타임아웃 등)를 가르는지 겨냥한 적대적 프로브다.
//   개선 전에는 `git show` 의 **어떤** 실패든 조용히 "id 없음"으로 삼켜 그 status 가 이유 없이
//   `unresolved`/`deleted` 로 접혔다 — vault 가 실제로 신뢰할 수 없는 상태(권한 상실 등)여도 관측되지
//   않았다. RX4 는 그 결함을 겨냥하고(실 커밋 존재 참조에 실패를 주입), RX5 는 **정말로** 존재하지
//   않는 참조(삭제된 문서)가 여전히 조용히 넘어가는지 확인한다(과잉 rethrow 로 정상 흐름을 깨지 않았는가).
describe('walkFeeds — blob 조회 실패는 "id 없음"으로 삼켜지지 않는다 (RX4)', () => {
  it('RX4: 실제로 존재하는 참조에서 git show 가 비-benign 실패를 내면 조용히 넘어가지 않고 throw 한다', () => {
    const vault = initVault()
    try {
      // 생성 커밋과 feed 커밋을 **분리**한다 — 같은 sha 로 합치면 id 변경 판별(head-state 구성)의
      //   조회와 실패 주입 대상이 겹쳐 어느 쪽이 죽였는지 구분되지 않는다.
      writeDoc(vault, 'concept/피해자', { id: ID_VICTIM, wikiRoot: 'wiki' })
      commit(vault, 'chore: 피해자 생성')
      writeDoc(vault, 'concept/피해자', { body: '## 정의\n\n갱신 본문.\n', id: ID_VICTIM, wikiRoot: 'wiki' }) // prettier-ignore
      const feedSha = feedCommit(vault, { date: T1, subject: '피해자 소식' })
      const failingRef = `${feedSha}:wiki/concept/피해자.md`
      const failingArgs = ['-c', 'core.quotepath=false', 'show', failingRef].join(',')

      const real = makeGitRunner(vault)
      const hostileRunGit: RunGitText = (args, options) => {
        if (args.join(',') === failingArgs) {
          const error: BlobFixtureError = new Error(`Command failed: git show ${failingRef}`)
          // 실 git 이 정상 부재에 쓰는 어휘(`does not exist in`·`invalid object name` 등)를 **일부러
          //   피한다** — 이 실패가 "정말로 없다"가 아니라 "조회할 수 없었다"임을 못박는다.
          error.stderr = 'fatal: unable to read sha1 file(권한/I·O 실패 시뮬레이션)\n'
          error.status = 128
          throw error
        }
        return real(args, options)
      }

      expect(
        () => walkFeeds(vault, { count: 50, env: 'dev', runGit: hostileRunGit }),
        '실제로 존재하는 blob 의 조회 실패는 "id 없음"으로 삼켜지지 않고 전파돼야 한다',
      ).toThrow(/피해자|시뮬레이션/u)
    } finally {
      cleanup(vault)
    }
  })
})

describe('walkFeeds — 정말로 존재하지 않는 참조는 계속 조용히 넘어간다 (RX5 · 회귀 방지)', () => {
  it('RX5: 삭제된 문서를 가리키는 feed 는 throw 없이 계속 해석된다(delete 는 benign 부재다)', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'concept/사라짐', { id: ID_DELETED, wikiRoot: 'wiki' })
      commit(vault, 'chore: 사라짐 생성')
      git(vault, ['rm', '-q', 'wiki/concept/사라짐.md'])
      feedCommit(vault, { date: T1, subject: '삭제 소식' })

      // 앵커: 이 vault 가 실제로 feed 를 만들었다(픽스처가 비어서 무조건 통과하는 것을 배제).
      const items = walkFeeds(vault, { count: 50, env: 'dev' })
      expect(items.map((item) => item.title)).toContain('삭제 소식')
    } finally {
      cleanup(vault)
    }
  })
})
