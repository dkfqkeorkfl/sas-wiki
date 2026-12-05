// @vitest-environment node
//
// 참조 해석의 **3가지 데이터 유실 경계**를 실 git
//   vault 로 옮긴 것. 나머지(FeedItem 7키·다중 docs·정렬·삭제 생존·off-convention 무경고)는 이미
//   GW1~GW18 · RR1 · RR4 · RR6 · MG1~MG3 · BE1~BE3 · PS1~PS5 · IM4 가 덮으므로 여기 다시 쓰지 않는다.
//
// 왜 이 3건인가 — 셋 다 **조용한 데이터 유실**의 자리다:
//   RX1 경로 재사용   : 경로만 보고 끊으면 **살아 있는 문서의 과거 뉴스가 통째로 사라진다**
//   RX2 disable       : 비활성은 삭제가 아니다. 끊으면 문서 화면의 히스토리가 빈다
//   RX3 unresolved    : id 를 읽을 수 없는 참조(frontmatter 가 한 번도 없던 문서 등)는 그 피드의 유일한
//                       연결이면 피드가 드랍된다. 드랍은 `dropped-feed` 보고(하네스)로 관측한다
//
// 자기참조 공허성 금지: 경로·id·사유는 전부 **리터럴**이다. 프로덕션 상수(`WIKI_PREFIX` 등)를
//   import 해 입력이나 기대값을 만들지 않는다.
import { describe, expect, it } from 'vitest'

import { BLOB_BATCH_LIMIT } from '../feedDocIds.ts'
import { defineGitRunner, makeGitRunner, memoizeGitRunner } from '../git.ts'
import { collectFeedItems } from '../gitWalk.ts'
import type { FeedItem } from '../payloads.ts'
import { walkFeeds } from '#scripts/test-utils/walkFeeds'
import { seedStrayVault } from '#scripts/test-utils/pollutedVault'
import {
  cleanup,
  commit,
  feedCommit,
  git,
  initVault,
  writeDoc,
} from '#scripts/test-utils/tmpGitVault'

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
const T3 = '2026-03-03T00:00:00Z'

const docsOf = (items: readonly FeedItem[], title: string) =>
  items.find((item) => item.title === title)?.docs

const FEED_SHA = 'a'.repeat(40)
const DELETE_SHA = 'b'.repeat(40)

/** `git log --name-status` 의 한 커밋 레코드(`%x00%H` 머리 + 상태줄). */
function logRecord(sha: string, status: 'A' | 'D', filePaths: readonly string[]) {
  const lines = filePaths.map((filePath) => status + '\t' + filePath)
  return `\u{0}${sha}\n\n${lines.join('\n')}\n`
}

/** `cat-file --batch` 에 stdin 으로 준 요청 줄(참조) 목록. */
function requestedRefs(input: string | NodeJS.ArrayBufferView | undefined) {
  const text =
    typeof input === 'string' || input === undefined
      ? (input ?? '')
      : Buffer.from(input.buffer, input.byteOffset, input.byteLength).toString('utf8')
  return text.split('\n').filter(Boolean)
}

// blob 일괄 조회(`cat-file --batch`)의 응답만 주입한다. 피드 후보·첫 부모 이력은 각각 별도 입력이다.
// `filePaths` 가 가리키는 문서는 피드 커밋에서 추가되고, `deleted` 면 이후 커밋에서 삭제된다
// (그래도 읽을 blob 은 삭제 직전 커밋의 것이다). `catFile` 이 던지면 그 실패가 그대로 전파되는지 본다.
function collectWithCatFile(
  filePaths: readonly string[],
  catFile: (refs: readonly string[]) => Buffer,
  { deleted = false, memoize = false } = {},
) {
  const query = defineGitRunner((args, options) => {
    let response: string | Buffer
    if (args[0] === 'rev-list') {
      response = `${FEED_SHA}\u{0}2026-03-01T00:00:00Z\u{0}feed: 참조 소식\u{0}본문.\n\nImportance: normal\u{0}\n`
    } else if (args.includes('log') && args.includes('--name-status')) {
      const feed = logRecord(FEED_SHA, 'A', filePaths)
      response = deleted ? logRecord(DELETE_SHA, 'D', filePaths) + feed : feed
    } else if (args.includes('--batch')) {
      response = catFile(requestedRefs(options.input))
    } else {
      throw new Error(`예상하지 않은 git 조회: ${args.join(' ')}`)
    }
    return response
  })
  const runGit = memoize ? memoizeGitRunner(query) : query
  return { ...collectFeedItems('/unused', { runGit }), runGit }
}

const refOf = (filePath: string) => `${FEED_SHA}:${filePath}`

function failWith(failure: Error): () => never {
  return () => {
    throw failure
  }
}

describe('blob 부재 판정 — 명령 인자는 오류 본문이 아니다', () => {
  it.each(['does not exist in', 'exists on disk, but not in', 'invalid object name'])(
    '파일명에 %s 가 있어도 I/O 실패를 전파한다',
    (phrase) => {
      const filePath = `wiki/${phrase}.md`
      // 실 execFileSync 오류처럼 메시지에 명령 인자(파일명)와 stderr 가 함께 실린다.
      const stderr = 'fatal: unable to read sha1 file: Input/output error\n'
      const failure: BlobFixtureError = new Error(
        `Command failed: git cat-file --batch\n${refOf(filePath)}\n${stderr}`,
      )
      failure.stderr = stderr
      expect(() => collectWithCatFile([filePath], failWith(failure))).toThrow(
        /Input\/output error/u,
      )
    },
  )

  it('stderr 없는 오류는 메시지가 부재처럼 보여도 전파한다', () => {
    const failure = new Error('Command failed: git cat-file --batch wiki/does not exist in.md')
    expect(() => collectWithCatFile(['wiki/does not exist in.md'], failWith(failure))).toThrow(
      failure.message,
    )
  })

  it.each([
    "fatal: path 'wiki/gone.md' does not exist in 'HEAD'",
    "fatal: path 'wiki/gone.md' exists on disk, but not in 'HEAD'",
  ])('단일 요청 실패의 실제 stderr 정상 부재는 id 없음으로 해석한다: %s', (stderr) => {
    const failure: BlobFixtureError = new Error('Command failed: git cat-file --batch')
    failure.stderr = stderr
    const { items } = collectWithCatFile(['wiki/gone.md'], failWith(failure), {
      deleted: true,
    })
    // id 를 읽지 못한 유일한 참조라 피드는 드랍된다. 던지지 않는다.
    expect(items).toEqual([])
  })

  it('Buffer 로 오는 stderr 의 정상 부재도 같은 부재로 해석한다(encoding null 실패 형태)', () => {
    const failure: Error & { stderr?: unknown } = new Error('Command failed')
    failure.stderr = Buffer.from("fatal: path 'wiki/gone.md' does not exist in 'HEAD'\n")
    const { items } = collectWithCatFile(['wiki/gone.md'], failWith(failure))
    expect(items).toEqual([])
  })

  it("'invalid object name' 은 정상 부재가 아니다(이미 고른 커밋이 없다는 뜻이라 전파한다)", () => {
    const failure: BlobFixtureError = new Error('Command failed: git cat-file --batch')
    failure.stderr = "fatal: invalid object name 'HEAD^'"
    expect(() => collectWithCatFile(['wiki/gone.md'], failWith(failure))).toThrow(
      'Command failed: git cat-file --batch',
    )
  })

  it('요청이 둘 이상이면 어느 참조의 부재인지 특정할 수 없어 부재 stderr 도 전파한다', () => {
    const failure: BlobFixtureError = new Error('Command failed: git cat-file --batch')
    failure.stderr = "fatal: path 'wiki/a.md' does not exist in 'HEAD'"
    expect(() => collectWithCatFile(['wiki/a.md', 'wiki/b.md'], failWith(failure))).toThrow(
      'Command failed: git cat-file --batch',
    )
  })
})

describe('unresolved 진단 — id 를 읽지 못한 참조는 빌드를 죽이지 않고 피드만 드랍한다', () => {
  it('cat-file 의 `missing` 응답은 id 없음이다: 그 참조가 유일한 연결이면 피드는 드랍된다', () => {
    const filePath = 'wiki/unresolved.md'
    const { items } = collectWithCatFile([filePath], () =>
      Buffer.from(`${refOf(filePath)} missing\n`),
    )

    expect(items).toEqual([])
  })

  it('frontmatter 에 id 가 없는 blob 도 id 없음이다(기록하면 평범한 커밋이 빌드를 죽인다)', () => {
    const filePath = 'wiki/no-id.md'
    const body = '## 본문\n'
    const { items } = collectWithCatFile([filePath], () =>
      Buffer.from(`${'1'.repeat(40)} blob ${String(Buffer.byteLength(body))}\n${body}\n`),
    )

    expect(items).toEqual([])
  })
})

/** `cat-file --batch` 응답의 blob 머리줄(`<oid> blob <크기>`). */
const blobHeader = (size: number) => `${'2'.repeat(40)} blob ${String(size)}\n`

describe('blob 일괄 조회 응답의 틀이 어긋나면 id 를 추측하지 않고 멈춘다', () => {
  const filePath = 'wiki/framed.md'
  const docId = '0192f000-0000-7000-8000-0000000000f1'
  const blob = `---\nid: "${docId}"\n---\n\n본문.\n`

  it('머리줄의 크기만큼 읽은 본문에서 문서 id 를 싣는다(대조군)', () => {
    const { items } = collectWithCatFile([filePath], () =>
      Buffer.from(blobHeader(Buffer.byteLength(blob)) + blob + '\n'),
    )

    expect(items.map(({ docs }) => docs)).toEqual([[{ id: docId }]])
  })

  it('문서 파일이 아닌 객체(폴더)를 가리키는 참조는 그 참조만 id 없음으로 두고 다음 응답을 이어 읽는다', () => {
    const folderEntries = '100644 inner.md\0'
    const response =
      `${'3'.repeat(40)} tree ${String(Buffer.byteLength(folderEntries))}\n${folderEntries}\n` +
      blobHeader(Buffer.byteLength(blob)) +
      blob +
      '\n'
    const { items } = collectWithCatFile(['wiki/folder.md', filePath], () => Buffer.from(response))

    expect(items.map(({ docs }) => docs)).toEqual([[{ id: docId }]])
  })

  it.each([
    [
      '크기가 본문 길이와 다른 blob 이 아닌 객체 머리줄',
      `${'2'.repeat(40)} tree 10\n012345678\n`,
      /해석할 수 없습니다/u,
    ],
    [
      '머리줄 크기와 실제 본문 길이가 다른 응답',
      blobHeader(Buffer.byteLength(blob) - 3) + blob + '\n',
      /해석할 수 없습니다/u,
    ],
    [
      '요청한 참조 뒤에 남은 데이터',
      blobHeader(Buffer.byteLength(blob)) + blob + '\nextra\n',
      /추가 데이터/u,
    ],
    ['머리줄 구분자 없이 끝난 응답', `${'2'.repeat(40)} blob 10`, /잘렸습니다/u],
  ])('%s 는 오류로 멈춘다', (_case, response, message) => {
    expect(() => collectWithCatFile([filePath], () => Buffer.from(response))).toThrow(message)
  })
})

describe('walkFeeds — 삭제된 경로와 재사용된 경로를 가른다 (RX1 · pair)', () => {
  it('RX1: 재사용된 경로의 피드는 그 시점 문서의 id 를 싣고, 삭제된 문서의 피드는 삭제 직전 id 를 싣는다', () => {
    // 문서 A 가 x 에 있다가 y 로 이동한 뒤 **다른** 문서 B 가 빈 x 를 재사용했다가 삭제된다.
    //   → x 는 "한 번이라도 삭제된 경로" 집합에 들어간다. 그러나 A 의 과거 피드가 가리키는 x 는
    //     **그 시점의 A** 이므로 이동 직전 id(ID_MOVED) 를, B 가 x 를 쓰는 동안의 피드는 B 의 id
    //     (ID_REUSER) 를 싣는다. 어느 쪽도 다른 문서의 id 로 흘러가면 안 된다.
    // C 는 이동 없이 삭제된 z 의 문서다. 삭제된 문서도 끊지 않고 **삭제 직전 id** 를 싣는다. 삭제를
    //   피드는 문서 상태를 판정하지 않으므로 삭제도 걷어내는 사유가 아니다.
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
      writeDoc(vault, 'concept/x', {
        body: '## 정의\n\nB 갱신.\n',
        id: ID_REUSER,
        wikiRoot: 'wiki',
      })
      feedCommit(vault, { date: T3, subject: 'B 소식' })
      git(vault, ['rm', '-q', 'wiki/concept/x.md'])
      commit(vault, 'chore: B 삭제')
      git(vault, ['rm', '-q', 'wiki/concept/z.md'])
      commit(vault, 'chore: C 삭제')

      const items = walkFeeds(vault, { count: 50 })

      expect(items).toHaveLength(3) // 앵커: 세 피드 다 살아 있다
      expect(docsOf(items, 'C 소식')).toEqual([{ id: ID_GONE }]) // 삭제 직전 id
      expect(docsOf(items, 'A 과거 경로 소식')).toEqual([{ id: ID_MOVED }]) // B 의 id 로 새지 않는다
      expect(docsOf(items, 'B 소식')).toEqual([{ id: ID_REUSER }]) // A 의 id 로 새지 않는다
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

      const items = walkFeeds(vault, { count: 50 })

      expect(items).toHaveLength(1) // 앵커: 픽스처가 실제로 피드를 만들었다
      expect(docsOf(items, '비활성 문서 소식')).toEqual([{ id: ID_DISABLED }])
    } finally {
      cleanup(vault)
    }
  })
})

describe('walkFeeds — id 를 읽지 못한 참조의 처리 (RX3)', () => {
  it('RX3: id 를 읽을 수 없는 stray 문서 참조가 유일한 연결이면 그 피드는 드랍된다', () => {
    // stray 문서(frontmatter 없는 .md)는 어느 커밋에서도 id 를 읽을 수 없다. 유일한 연결이므로 피드는
    //   드랍되고, 던지지 않는다(드랍한 피드는 하네스가 `dropped-feed` 로 보고한다).
    const { vault } = seedStrayVault()
    try {
      const items = walkFeeds(vault, { count: 50 })

      expect(items.map((item) => item.title)).not.toContain('메모장 소식')
      expect(items).toHaveLength(0)
    } finally {
      cleanup(vault)
    }
  })
})

// RX4·RX5 — `scripts/lib/feedDocIds.ts` 의 blob 조회 계층(`cat-file --batch`)이 "이 참조는 정말로
//   없다"(benign)와 "조회 자체가 실패했다"(권한·I/O·타임아웃 등)를 가르는지 겨냥한 적대적 프로브다.
//   조회 실패를 조용히 "id 없음"으로 삼키면 그 참조가 이유 없이 `unresolved` 로 접혔다 — vault 가 실제로 신뢰할 수 없는 상태(권한 상실 등)여도 관측되지
//   않았다. RX4 는 그 결함을 겨냥하고(실 커밋 존재 참조에 실패를 주입), RX5 는 **정말로** 존재하지
//   않는 참조(삭제된 문서)가 여전히 조용히 넘어가는지 확인한다(과잉 rethrow 로 정상 흐름을 깨지 않았는가).
describe('walkFeeds — blob 조회 실패는 "id 없음"으로 삼켜지지 않는다 (RX4)', () => {
  it('RX4: 실제로 존재하는 참조의 일괄 blob 조회가 비-benign 실패를 내면 조용히 넘어가지 않고 throw 한다', () => {
    const vault = initVault()
    try {
      // 생성 커밋과 feed 커밋을 **분리**한다 — 같은 sha 로 합치면 id 변경 판별(head-state 구성)의
      //   조회와 실패 주입 대상이 겹쳐 어느 쪽이 죽였는지 구분되지 않는다.
      writeDoc(vault, 'concept/피해자', { id: ID_VICTIM, wikiRoot: 'wiki' })
      commit(vault, 'chore: 피해자 생성')
      writeDoc(vault, 'concept/피해자', {
        body: '## 정의\n\n갱신 본문.\n',
        id: ID_VICTIM,
        wikiRoot: 'wiki',
      })
      const feedSha = feedCommit(vault, { date: T1, subject: '피해자 소식' })
      const failingRef = `${feedSha}:wiki/concept/피해자.md`

      const real = makeGitRunner(vault)
      // 이 참조를 요청하는 일괄 조회(`cat-file --batch`)만 실패시킨다. 다른 조회(HEAD 상태 구성 등)는 실 git 이다.
      const hostileRunGit = defineGitRunner((args, options) => {
        if (args.includes('--batch') && requestedRefs(options.input).includes(failingRef)) {
          const error: BlobFixtureError = new Error(
            `Command failed: git cat-file --batch ${failingRef}`,
          )
          // 실 git 이 정상 부재에 쓰는 어휘(`does not exist in`·`invalid object name` 등)를 **일부러
          //   피한다** — 이 실패가 "정말로 없다"가 아니라 "조회할 수 없었다"임을 못박는다.
          error.stderr = 'fatal: unable to read sha1 file(권한/I·O 실패 시뮬레이션)\n'
          error.status = 128
          throw error
        }
        return real(args, options)
      })

      expect(
        () => walkFeeds(vault, { count: 50, runGit: hostileRunGit }),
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
      const items = walkFeeds(vault, { count: 50 })
      expect(items.map((item) => item.title)).toContain('삭제 소식')
      // 피드 커밋이 문서를 삭제해도 삭제 직전(생성 커밋)의 id 를 싣는다.
      expect(docsOf(items, '삭제 소식')).toEqual([{ id: ID_DELETED }])
    } finally {
      cleanup(vault)
    }
  })
})

const pathAt = (index: number) => `wiki/bulk/문서-${String(index)}.md`
const idAt = (index: number) => `0192f000-0000-7000-8000-${String(index).padStart(12, '0')}`

/** 요청한 참조마다 그 경로의 번호로 만든 id 를 가진 blob 을 돌려주고 호출 크기를 기록한다. */
function answeringCatFile(requestSizes: number[]) {
  return (refs: readonly string[]) => {
    requestSizes.push(refs.length)
    return Buffer.concat(
      refs.map((ref) => {
        const index = Number(/문서-(\d+)\.md$/u.exec(ref)?.[1])
        const body = `---\nid: "${idAt(index)}"\n---\n`
        return Buffer.from(`${'1'.repeat(40)} blob ${String(Buffer.byteLength(body))}\n${body}\n`)
      }),
    )
  }
}

describe('blob 일괄 조회는 상한 단위로 나눠 호출한다', () => {
  it('요청 수가 상한을 넘으면 상한 크기로 나눠 부르고 결과는 한 번에 부른 것과 같다', () => {
    const count = BLOB_BATCH_LIMIT * 2 + 1
    const filePaths = Array.from({ length: count }, (_, index) => pathAt(index))
    const requestSizes: number[] = []
    const requestedPaths: string[] = []
    const answer = answeringCatFile(requestSizes)

    const { items } = collectWithCatFile(filePaths, (refs) => {
      requestedPaths.push(...refs)
      return answer(refs)
    })

    // 모든 요청이 상한 안이고, 모든 참조가 누락·중복 없이 한 번씩 처리됐다.
    expect(Math.max(...requestSizes)).toBeLessThanOrEqual(BLOB_BATCH_LIMIT)
    expect(requestSizes.reduce((sum, size) => sum + size, 0)).toBe(count)
    expect(requestedPaths).toHaveLength(count)
    expect(new Set(requestedPaths).size).toBe(count)
    expect(items).toHaveLength(1)
    expect(items[0]?.docs).toEqual(
      Array.from({ length: count }, (_, index) => ({ id: idAt(index) })),
    )
  })

  it('요청 수가 상한 이하면 한 번에 부른다', () => {
    const filePaths = Array.from({ length: BLOB_BATCH_LIMIT }, (_, index) => pathAt(index))
    const requestSizes: number[] = []

    collectWithCatFile(filePaths, answeringCatFile(requestSizes))

    expect(requestSizes).toEqual([BLOB_BATCH_LIMIT])
  })

  it('나뉜 요청의 마지막이 참조 하나여도 정상 부재로 삼키지 않고 실패를 전파한다', () => {
    const filePaths = Array.from({ length: BLOB_BATCH_LIMIT + 1 }, (_, index) => pathAt(index))
    const answer = answeringCatFile([])
    const failure: BlobFixtureError = new Error('Command failed: git cat-file --batch')
    failure.stderr = "fatal: path 'wiki/bulk/x.md' does not exist in 'HEAD'"

    expect(() =>
      collectWithCatFile(filePaths, (refs) => {
        if (refs.length === 1) throw failure
        return answer(refs)
      }),
    ).toThrow('Command failed: git cat-file --batch')
  })
})

/** 실 execFileSync 의 버퍼 초과 실패와 같은 코드를 가진 오류. */
function maxBufferFailure(): BlobFixtureError & { code: string } {
  const failure: BlobFixtureError & { code: string } = Object.assign(
    new Error('spawnSync git ENOBUFS'),
    { code: 'ENOBUFS' },
  )
  return failure
}

describe('blob 일괄 조회 — 응답이 버퍼 상한을 넘으면 반으로 나눠 다시 부른다', () => {
  it('첫 호출이 버퍼 초과로 실패해도 반분 재시도 뒤 결과가 한 번에 받은 것과 같다', () => {
    const filePaths = Array.from({ length: 8 }, (_, index) => pathAt(index))
    const requestSizes: number[] = []
    const answer = answeringCatFile(requestSizes)
    // 한 요청이 4건을 넘으면 응답이 상한을 넘는 것으로 본다.
    const limit = 4

    const { items } = collectWithCatFile(filePaths, (refs) => {
      if (refs.length > limit) {
        requestSizes.push(refs.length)
        throw maxBufferFailure()
      }
      return answer(refs)
    })

    // 앵커: 실제로 초과 실패가 일어났고 분할 호출이 뒤따랐다.
    expect(requestSizes[0]).toBe(8)
    expect(requestSizes.slice(1)).toEqual([4, 4])
    expect(items[0]?.docs).toEqual(Array.from({ length: 8 }, (_, index) => ({ id: idAt(index) })))
  })

  it('반으로 나눠도 초과하면 더 나눠 모든 참조를 누락·중복 없이 처리한다', () => {
    const count = 7
    const filePaths = Array.from({ length: count }, (_, index) => pathAt(index))
    const answered: string[] = []
    const answer = answeringCatFile([])

    const { items } = collectWithCatFile(filePaths, (refs) => {
      if (refs.length > 1) throw maxBufferFailure()
      answered.push(...refs)
      return answer(refs)
    })

    expect(answered).toHaveLength(count)
    expect(new Set(answered).size).toBe(count)
    expect(items[0]?.docs).toEqual(
      Array.from({ length: count }, (_, index) => ({ id: idAt(index) })),
    )
  })

  it('참조 하나가 혼자서 상한을 넘으면 그 오류를 그대로 전파한다', () => {
    const filePaths = [pathAt(0), pathAt(1)]

    expect(() =>
      collectWithCatFile(filePaths, () => {
        throw maxBufferFailure()
      }),
    ).toThrow('spawnSync git ENOBUFS')
  })

  it('버퍼 초과가 아닌 Git 실패는 나눠 재시도하지 않고 바로 전파한다', () => {
    const filePaths = [pathAt(0), pathAt(1), pathAt(2), pathAt(3)]
    let calls = 0
    const failure: BlobFixtureError = new Error('Command failed: git cat-file --batch')
    failure.stderr = 'fatal: unable to read sha1 file: Input/output error\n'
    failure.status = 128

    expect(() =>
      collectWithCatFile(filePaths, () => {
        calls += 1
        throw failure
      }),
    ).toThrow('Command failed: git cat-file --batch')
    expect(calls).toBe(1)
  })
})

describe('blob 본문 응답은 메모이즈 러너에 쌓이지 않는다', () => {
  it('해석 뒤 같은 일괄 조회를 다시 부르면 캐시에서 나오지 않고 Git 이 다시 응답한다', () => {
    const filePaths = [pathAt(0)]
    const requestSizes: number[] = []

    const { items, runGit } = collectWithCatFile(filePaths, answeringCatFile(requestSizes), {
      memoize: true,
    })
    // 앵커: 해석이 일괄 조회를 한 번 했고 id 를 읽었다.
    expect(requestSizes).toEqual([1])
    expect(items[0]?.docs).toEqual([{ id: idAt(0) }])

    runGit(['cat-file', '--batch'], { encoding: null, input: refOf(pathAt(0)) + '\n' })

    expect(requestSizes).toEqual([1, 1])
  })

  it('uncached 질의는 같은 인자를 다시 불러도 매번 실행하고 일반 질의는 한 번만 실행한다', () => {
    let calls = 0
    const runGit = memoizeGitRunner(
      defineGitRunner(() => {
        calls += 1
        return Buffer.from('응답')
      }),
    )
    const args = ['cat-file', '--batch']

    runGit(args, { encoding: null, input: 'x\n', uncached: true })
    runGit(args, { encoding: null, input: 'x\n', uncached: true })
    expect(calls).toBe(2)

    runGit(args, { encoding: null, input: 'y\n' })
    runGit(args, { encoding: null, input: 'y\n' })
    expect(calls).toBe(3)
  })
})
