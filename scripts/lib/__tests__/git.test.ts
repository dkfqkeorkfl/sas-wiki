// @vitest-environment node
//
// `git.ts` 의 rename 역인덱스 · 삭제 집합 · shallow 판정 계약
//
// 방지하는 실패 형태:
//   ① `getFileHistory`·`buildPathIndex`·`checkHistoryIntegrity` 미구현
//      (export 부재) → import 링크 실패(파일 전체 로드 실패).
//   ② `getFileCommitDates` 는 현행이 `%H%x09%aI` 만 뽑아 **당시 경로를 내지 않고**,
//      hash 를 "가장 오래된 커밋"으로 잡는다 → 삭제 후 재생성 문서의 **죽은 id 를 부활**시킨다.
//      신 계약은 **가장 최근 `A`(생성) 커밋**이다(README · 문서 id).
//
// DI 계약(기존 유지): 파싱 래퍼는 runGit(args)=>string 러너를 주입받는다.
//   stub 러너로 (1) 파싱 정확성 (2) 기대 args 를 고정한다.
//
// 계약:
//   getFileHistory(runGit, relFilePath)  → [{ oldPath?, pathAtCommit, sha, status, ts }] (최신순)
//   getFileCommitDates(runGit, relPath)  → { created, hash, updated }  (getFileHistory 위의 얇은 래퍼)
//   buildPathIndex(docs, runGit)         → Map<`${sha}:${당시경로}`, docId>   docs: [{ filePath, id }]
//   checkHistoryIntegrity(runGit)        → { partialFilter, shallow }
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  anyMarkdown,
  buildPathIndex,
  checkHistoryIntegrity,
  collectEverDeletedDocPaths,
  collectGitLog,
  getCommitDocStatuses,
  getFileCommitDates,
  getFileHistory,
  makeGitRunner,
  underWikiPrefix,
} from '../git.ts'

const GIT_SOURCE = new URL('../git.ts', import.meta.url)

interface StubRunnerOptions {
  filter?: string | undefined
  promisorRemote?: string | undefined
  shallow?: string | undefined
  upstreamFilter?: string | undefined
}

const rec = (h: string, d: string, s: string, b: string) => `${h}\u{0}${d}\u{0}${s}\u{0}${b}\u{0}\n`

const promisorRunGit = (args: readonly string[]) =>
  args.includes('--get-regexp') && args.includes('--type=bool')
    ? 'remote.origin.promisor false\nremote.backup.promisor true\n'
    : ''

const fullCloneRunGit = (args: readonly string[]) => {
  if (!args.includes('--get-regexp')) return ''
  return args.includes('--type=bool')
    ? 'remote.origin.promisor false\nremote.backup.promisor false\n'
    : 'remote.backup.partialclonefilter \n'
}

/**
 * `rev-parse --is-shallow-repository` · `config --get extensions.partialClone` ·
 * `config --get remote.<name>.partialclonefilter` 에 답하는 stub. `promisorRemote` 를 주면
 * `extensions.partialClone` 이 그 이름을 낸다(미지정 = 미설정 → 조회는 `origin` 아래로 간다).
 */
function stubRunner({
  filter = '',
  promisorRemote = '',
  shallow = 'false',
  upstreamFilter = '',
}: StubRunnerOptions = {}) {
  return (args: readonly string[]) => {
    if (args.includes('--is-shallow-repository')) return shallow
    if (args.includes('extensions.partialClone')) return promisorRemote
    if (args.includes('remote.origin.partialclonefilter')) return filter
    if (args.includes('remote.upstream.partialclonefilter')) return upstreamFilter
    return ''
  }
}

const HBM_NOW = 'wiki/tech/HBM.md'
const HBM_THEN = 'wiki/concept/HBM.md'
const SCRAP = 'wiki/concept/폐기예정-메모.md'

// `git log --follow --name-status --format=%H%x09%aI -- <path>` 의 **실제** 출력.
// 레코드 = 헤더줄 + 빈 줄 + 상태줄(들). rename 은 `R100\told\tnew`(탭 2개), A/M/D 는 탭 1개.
const HBM_LOG = [
  'sha12\t2026-01-12T00:00:00Z',
  '',
  `R100\t${HBM_THEN}\t${HBM_NOW}`,
  'sha11\t2026-01-11T00:00:00Z',
  '',
  `M\t${HBM_THEN}`,
  'sha04\t2026-01-04T00:00:00Z',
  '',
  `A\t${HBM_THEN}`,
].join('\n')

// 삭제 후 **같은 경로**에 새 문서를 만든 히스토리(최신순) — 새 문서다(README · 문서 id).
const REBORN_LOG = [
  'shaNew\t2026-03-01T00:00:00Z',
  '',
  `A\t${SCRAP}`,
  'shaDel\t2026-02-01T00:00:00Z',
  '',
  `D\t${SCRAP}`,
  'shaOld\t2026-01-01T00:00:00Z',
  '',
  `A\t${SCRAP}`,
].join('\n')

describe('makeGitRunner', () => {
  it('cwd 를 받아 호출 가능한 러너를 반환한다', () => {
    expect(typeof makeGitRunner('/tmp')).toBe('function')
  })

  it('execFileSync 를 shell 없이 호출한다(인자 배열이 셸 문자열로 합쳐지지 않는다 — 인젝션 방지)', () => {
    // `shell: true` 는 Node 문서(child_process)가 명시하는 대로 command+args 를 한 셸 문자열로
    //   합쳐 실행한다 — git 인자에 셸 메타문자가 섞이면 그 순간 명령 인젝션 표면이 열린다.
    //   `typeof === 'function'` 단언만으로는 이 회귀를 잡지 못한다(함수라는 사실은 그대로다).
    const source = readFileSync(GIT_SOURCE, 'utf8')
    const start = source.indexOf('export function makeGitRunner')
    const end = source.indexOf('\nexport function', start + 1)
    const body = source.slice(start, end === -1 ? source.length : end)

    // 앵커: 함수 본문을 실제로 찾았고 여전히 execFileSync 로 git 을 부른다(부재 단언이 공허해지지 않게).
    expect(start).toBeGreaterThan(-1)
    expect(body).toContain("execFileSync('git', args,")
    expect(body).not.toMatch(/shell\s*:\s*true/u)
  })
})

describe('collectGitLog', () => {
  it('NUL 프레임 stdout 을 hash·authorDate·subject·body 로 파싱한다', () => {
    const stdout =
      rec(
        '1111111111111111111111111111111111111111',
        '2026-01-02T00:00:00+00:00',
        'feed: a',
        'body1',
      ) +
      rec('2222222222222222222222222222222222222222', '2026-01-01T00:00:00+00:00', 'chore: b', '')

    const calls: (readonly string[])[] = []
    const log = collectGitLog((args) => {
      calls.push(args)
      return stdout
    })

    expect(log).toHaveLength(2)
    expect(log[0]).toMatchObject({
      authorDate: '2026-01-02T00:00:00Z',
      hash: '1111111111111111111111111111111111111111',
      subject: 'feed: a',
    })
    const [, second] = log
    if (second === undefined) throw new Error('두 번째 커밋 레코드가 없다')
    expect(second.subject).toBe('chore: b')
    const [argv] = calls
    if (argv === undefined) throw new Error('git 호출 인자가 없다')
    expect(argv[0]).toBe('log')
    expect(argv.some((a) => a.includes('--format'))).toBe(true)
  })

  it('빈 stdout(커밋 0건)은 빈 배열을 반환한다', () => {
    expect(collectGitLog(() => '')).toEqual([])
  })
})

describe('UTC 표기 — git 버전과 무관하게 `Z` 하나다', () => {
  // git 2.45 전에는 `%aI` 가 UTC 를 `+00:00` 으로, 그 뒤로는 `Z` 로 쓴다. 이 값은 문서 created/updated
  //   와 피드 ts 에 그대로 실리므로, 맞추지 않으면 같은 커밋이 빌드한 컴퓨터의 git 버전에 따라 다른
  //   글자가 된다. stub 은 옛 git 의 실제 출력 형태다.
  it('커밋 레코드의 `+00:00` 은 `Z` 로, 다른 오프셋은 그대로 낸다', () => {
    const stdout =
      rec('1111111111111111111111111111111111111111', '2026-01-02T00:00:00+00:00', 'a', '') +
      rec('2222222222222222222222222222222222222222', '2026-01-01T09:00:00+09:00', 'b', '') +
      rec('3333333333333333333333333333333333333333', '2025-12-31T00:00:00Z', 'c', '')

    expect(collectGitLog(() => stdout).map((record) => record.authorDate)).toEqual([
      '2026-01-02T00:00:00Z',
      '2026-01-01T09:00:00+09:00',
      '2025-12-31T00:00:00Z',
    ])
  })

  it('문서 히스토리의 `+00:00` 은 `Z` 로, 다른 오프셋은 그대로 낸다', () => {
    const log = [
      'sha02\t2026-01-02T00:00:00+00:00',
      '',
      `M\t${HBM_NOW}`,
      'sha01\t2026-01-01T09:00:00+09:00',
      '',
      `A\t${HBM_NOW}`,
    ].join('\n')

    expect(getFileHistory(() => log, HBM_NOW).map((entry) => entry.ts)).toEqual([
      '2026-01-02T00:00:00Z',
      '2026-01-01T09:00:00+09:00',
    ])
  })
})

describe('getFileHistory (신설 — 당시 경로)', () => {
  it.each([
    { name: '시각 칸 누락', header: 'sha02' },
    { name: '빈 시각 칸', header: 'sha02\t' },
    { name: '공백뿐인 시각 칸', header: 'sha02\t   ' },
  ])('$name는 명령과 경로를 담은 오류다', ({ header }) => {
    const parse = () => getFileHistory(() => `${header}\n\nM\t${HBM_NOW}\n`, HBM_NOW)
    expect(parse).toThrow('git log --follow --name-status')
    expect(parse).toThrow(HBM_NOW)
    expect(parse).toThrow(header)
  })

  it('--name-status 출력에서 상태와 **당시 경로**를 낸다(rename 은 탭 2개)', () => {
    const history = getFileHistory(() => HBM_LOG, HBM_NOW)

    expect(history).toEqual([
      {
        oldPath: HBM_THEN,
        pathAtCommit: HBM_NOW,
        sha: 'sha12',
        status: 'R',
        ts: '2026-01-12T00:00:00Z',
      },
      { pathAtCommit: HBM_THEN, sha: 'sha11', status: 'M', ts: '2026-01-11T00:00:00Z' },
      { pathAtCommit: HBM_THEN, sha: 'sha04', status: 'A', ts: '2026-01-04T00:00:00Z' },
    ])
  })

  it('--follow · --name-status · core.quotepath=false 로 호출하고 경로를 마지막에 둔다', () => {
    // quotepath 를 빼면 한글 경로가 octal escape 로 나와 **역인덱스 키가 통째로 어긋난다**.
    const calls: (readonly string[])[] = []
    getFileHistory((args) => {
      calls.push(args)
      return ''
    }, 'wiki/company/삼성전자.md')

    const [argv] = calls
    if (argv === undefined) throw new Error('git 호출 인자가 없다')
    expect(argv).toContain('--follow')
    expect(argv).toContain('--name-status')
    expect(argv.join(' ')).toContain('core.quotepath=false')
    expect(argv.at(-1)).toBe('wiki/company/삼성전자.md')
  })

  it('빈 로그는 빈 배열이다', () => {
    expect(getFileHistory(() => '', HBM_NOW)).toEqual([])
  })

  it('copy(C100)는 새 문서의 생성 커밋이다 — 원본 문서의 이전 히스토리를 물려받지 않는다(문서 정체성)', () => {
    // copy 원본은 지금도 살아 있는 **다른 문서**다(`git.ts` 의 `getFileHistory`). 원본을 자신의 과거로 이어 붙이면
    //   복사본 문서가 원본의 커밋까지 자기 히스토리로 흡수해 문서 정체성이 섞인다.
    const TEMPLATE = 'wiki/company/템플릿.md'
    const COPY_NEW = 'wiki/company/신규.md'
    const COPY_LOG = [
      'sha20\t2026-01-20T00:00:00Z',
      '',
      `C100\t${TEMPLATE}\t${COPY_NEW}`,
      'sha01\t2026-01-01T00:00:00Z',
      '',
      `A\t${TEMPLATE}`,
    ].join('\n')

    const history = getFileHistory(() => COPY_LOG, COPY_NEW)

    // copy 커밋 하나로 끊긴다 — 원본의 생성 커밋(sha01)은 이 문서의 히스토리가 아니다.
    expect(history).toEqual([
      {
        oldPath: TEMPLATE,
        pathAtCommit: COPY_NEW,
        sha: 'sha20',
        status: 'C',
        ts: '2026-01-20T00:00:00Z',
      },
    ])
  })
})

describe('getFileCommitDates — id 는 가장 최근 A(생성) 커밋', () => {
  it('rename 을 포함한 히스토리에서 생성 커밋 hash·created·updated 를 낸다', () => {
    const dates = getFileCommitDates(() => HBM_LOG, HBM_NOW)

    // 이동해도 id 는 안 바뀐다 — 추가(A)는 커밋 4 한 번뿐이다.
    expect(dates.hash).toBe('sha04')
    expect(dates.created).toBe('2026-01-04T00:00:00Z')
    expect(dates.updated).toBe('2026-01-12T00:00:00Z')
  })

  it('삭제 후 같은 경로에 재생성된 문서는 **새 id** 를 갖는다(옛 생성 해시 부활 금지)', () => {
    // 2번째 케이스 의도: "가장 오래된 커밋" 구현(현행)이면 shaOld 를 내어 **죽은 문서의 id 가 부활**한다.
    // 그러면 과거 피드가 엉뚱한 새 문서를 가리킨다(README · 문서 id).
    const dates = getFileCommitDates(() => REBORN_LOG, SCRAP)

    expect(dates.hash).toBe('shaNew')
    expect(dates.created).toBe('2026-03-01T00:00:00Z')
  })

  it('빈 로그(미커밋)는 hash/created/updated 모두 null 이다', () => {
    expect(getFileCommitDates(() => '', 'wiki/x.md')).toEqual({
      created: null,
      hash: null,
      updated: null,
    })
  })
})

describe('buildPathIndex — (커밋, 당시경로) → 현재 문서 id', () => {
  it('이동한 문서는 **양쪽 경로** 모두 현재 id 로 해석된다', () => {
    // 이것이 없으면 이동 전 경로를 가진 과거 피드가 문서 참조 해석에서 조용히 사라진다(`feed.ts`).
    const index = buildPathIndex([{ filePath: HBM_NOW, id: 'cccccccccccc' }], () => HBM_LOG)

    expect(index.get(`sha11:${HBM_THEN}`)).toBe('cccccccccccc')
    expect(index.get(`sha12:${HBM_NOW}`)).toBe('cccccccccccc')
    expect(index.get(`sha04:${HBM_THEN}`)).toBe('cccccccccccc')
  })

  it('문서마다 자기 히스토리로 색인한다(문서가 없으면 빈 Map)', () => {
    // 2번째 케이스: 하드코딩 Map 리턴 방지.
    expect(buildPathIndex([], () => HBM_LOG).size).toBe(0)
  })
})

describe('collectEverDeletedDocPaths — HEAD 재생성 여부와 무관한 삭제 이력', () => {
  const DELETED_LOG = [`D\t${SCRAP}`, `D\twiki/tech/HBM.md`, 'D\tREADME.md'].join('\n')

  it('삭제 후 같은 경로에 재생성된 markdown 문서도 삭제 이력으로 남긴다', () => {
    const deleted = collectEverDeletedDocPaths(() => DELETED_LOG, { isDocPath: anyMarkdown })

    expect(deleted.has(SCRAP)).toBe(true)
    expect(deleted.has(HBM_NOW)).toBe(true)
    // 삭제 수집은 **히스토리 계층**이라 prefix 를 걸 수 없다. "위키 문서인가"는 이후
    // `everWikiPaths` 게이트가 판정한다.
    expect(deleted.has('README.md')).toBe(true)
  })
})

describe('getCommitDocStatuses — 커밋별 문서 상태', () => {
  const stdout = [
    `A\twiki/company/a.md`,
    `M\twiki/company/b.md`,
    `D\twiki/company/c.md`,
    `R100\twiki/company/old.md\twiki/tech/new.md`,
    `A\tREADME.md`,
  ].join('\n')

  it('계약 계층 술어는 현재 wiki prefix 의 md 경로만 골라 파싱한다', () => {
    const calls: (readonly string[])[] = []

    const statuses = getCommitDocStatuses(
      (args) => {
        calls.push(args)
        return stdout
      },
      'abc123',
      underWikiPrefix('wiki/'),
    )

    expect(statuses).toEqual([
      { path: 'wiki/company/a.md', status: 'A' },
      { path: 'wiki/company/b.md', status: 'M' },
      { path: 'wiki/company/c.md', status: 'D' },
      { oldPath: 'wiki/company/old.md', path: 'wiki/tech/new.md', status: 'R' },
    ])
    const [argv] = calls
    if (argv === undefined) throw new Error('git 호출 인자가 없다')
    expect(argv).toContain('--name-status')
    expect(argv).toContain('--find-renames')
    expect(argv.at(-1)).toBe('abc123')
  })

  it('히스토리 계층 술어는 prefix 없이 모든 markdown 상태를 파싱한다', () => {
    const calls: (readonly string[])[] = []

    const statuses = getCommitDocStatuses(
      (args) => {
        calls.push(args)
        return stdout
      },
      'abc123',
      anyMarkdown,
    )

    expect(statuses).toEqual([
      { path: 'wiki/company/a.md', status: 'A' },
      { path: 'wiki/company/b.md', status: 'M' },
      { path: 'wiki/company/c.md', status: 'D' },
      { oldPath: 'wiki/company/old.md', path: 'wiki/tech/new.md', status: 'R' },
      { path: 'README.md', status: 'A' },
    ])
    const [argv] = calls
    if (argv === undefined) throw new Error('git 호출 인자가 없다')
    expect(argv).toContain('--name-status')
    expect(argv).toContain('--find-renames')
    expect(argv.at(-1)).toBe('abc123')
  })
})

describe('checkHistoryIntegrity — shallow · partial clone 판정', () => {
  it.each([
    ['다른 remote 의 필터', 'remote.backup.partialclonefilter blob:none\n', '', 'blob:none'],
    ['다른 remote 의 promisor', '', 'remote.backup.promisor true\n', 'remote.backup.promisor=true'],
    [
      '빈 필터와 다른 remote 의 promisor',
      'remote.origin.partialclonefilter \n',
      'remote.backup.promisor true\n',
      'remote.backup.promisor=true',
    ],
  ])('%s 만 설정돼도 부분 클론을 검출한다', (_label, filters, promisors, expected) => {
    const runGit = (args: readonly string[]) => {
      if (args.includes('--is-shallow-repository')) return 'false'
      if (args.includes('--get-regexp')) {
        return args.includes('--type=bool') ? promisors : filters
      }
      return ''
    }
    expect(checkHistoryIntegrity(runGit)).toEqual({ partialFilter: expected, shallow: false })
  })

  it('false 인 remote 를 건너뛰고 뒤의 promisor 를 검출한다', () => {
    expect(checkHistoryIntegrity(promisorRunGit)).toEqual({
      partialFilter: 'remote.backup.promisor=true',
      shallow: false,
    })
  })

  it('모든 remote 의 promisor 가 false 이고 필터가 비면 full clone 이다', () => {
    expect(checkHistoryIntegrity(fullCloneRunGit)).toEqual({ partialFilter: '', shallow: false })
  })

  it('shallow 리포를 shallow 로 판정한다', () => {
    // 얕은 히스토리는 생성 커밋을 잘라 **문서 id 를 조용히 틀리게** 만든다.
    expect(checkHistoryIntegrity(stubRunner({ shallow: 'true' }))).toEqual({
      partialFilter: '',
      shallow: true,
    })
  })

  it('partial clone(origin 의 blob 필터)을 검출한다', () => {
    expect(checkHistoryIntegrity(stubRunner({ filter: 'blob:none' }))).toEqual({
      partialFilter: 'blob:none',
      shallow: false,
    })
  })

  // `remote.origin.partialclonefilter` 는 필터를 **origin 이름 아래**에서만 찾는다. origin 이 아닌
  // 이름의 remote 를 promisor 로 쓰면(예: `upstream`) 필터는 `remote.upstream.partialclonefilter`
  // 에 있고, `extensions.partialClone` 이 그 remote 이름을 가리킨다 — 이 케이스가 그 사각을 겨냥한다.
  it('origin 이 아닌 remote 를 promisor 로 쓰는 partial clone 도 검출한다', () => {
    expect(
      checkHistoryIntegrity(stubRunner({ promisorRemote: 'upstream', upstreamFilter: 'tree:0' })),
    ).toEqual({ partialFilter: 'tree:0', shallow: false })
  })

  it('정상 full clone 은 둘 다 아니다', () => {
    // 2번째 케이스: 하드코딩 true 리턴 방지(정상 리포가 빌드를 죽이면 안 된다).
    expect(checkHistoryIntegrity(stubRunner({}))).toEqual({ partialFilter: '', shallow: false })
  })
})
