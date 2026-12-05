import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { DOC_ID_FIELD } from '../lib/docId.ts'
import { walkCursorPage } from '../lib/feedCursor.ts'
import { makeFeedDocIdResolver } from '../lib/feedDocIds.ts'
import { defineGitRunner, makeGitRunner } from '../lib/git.ts'
import { collectFeedItems, makeFeedItemResolver } from '../lib/gitWalk.ts'
import { extractFrontmatterField } from '../lib/parse.ts'
import {
  docIdsByFeed,
  feedDocIdScenarios,
  isolatedGitEnv,
} from '../test-utils/feedDocIdScenarios.ts'
import { makeGitCountShim } from '../test-utils/gitCountShim.ts'
import { createExampleVault } from '../test-utils/seedExampleVault.ts'
import {
  cleanup,
  commit,
  feedCommit,
  git,
  initVault,
  makeOut,
  writeDoc,
} from '../test-utils/tmpGitVault.ts'

import type { GitRunOptions, RunGit } from '../lib/git.ts'

const scenarioCases = Object.values(feedDocIdScenarios).filter(
  (scenario) => scenario !== feedDocIdScenarios.quotedPath,
)

type FeedItems = ReturnType<typeof collectFeedItems>['items']

let vault: string
let extraDirs: string[] = []

beforeEach(() => {
  extraDirs = []
  vault = initVault()
})

afterEach(() => {
  cleanup(vault, ...extraDirs)
})

// 주입한 실행기가 문자열과 Buffer 응답을 한 반환형으로 돌려주게 한다.
function asOutput(output: string | Buffer): string | Buffer {
  return output
}

// `cat-file` 에 표준 입력으로 넘긴 요청 본문.
function requestOf({ input }: GitRunOptions) {
  return typeof input === 'string' ? input : new TextDecoder().decode(input)
}

function docsFor(
  items: FeedItems,
  feeds: readonly { ids: readonly string[] | null; sha: string }[],
) {
  const actual = docIdsByFeed(items)
  return feeds.map(({ sha }) => actual.get(sha.slice(0, 12)) ?? null)
}

function withPersonalGitConfig(cwd: string, config: string): RunGit {
  const dir = makeOut()
  extraDirs.push(dir)
  const gitConfig = path.join(dir, 'gitconfig')
  writeFileSync(gitConfig, config)
  return makeGitRunner(cwd, { env: { ...isolatedGitEnv, GIT_CONFIG_GLOBAL: gitConfig } })
}

// 기존 동작 회귀로 표시한 사례도 각각의 Git 이력에서 계산한 결과를 검증한다.
it.each(scenarioCases)('$name', (scenario) => {
  const expected = scenario.seed(vault)
  const runGit = makeGitRunner(vault, { env: isolatedGitEnv })
  const { items } = collectFeedItems(vault, { runGit })
  expect(docsFor(items, expected)).toEqual(expected.map(({ ids }) => ids))
})

it.each([
  { label: '저장소 루트', subdir: '' },
  { label: '하위 폴더', subdir: 'wiki/concept' },
])('S5 개인 Git 설정 5종에서도 루트 피드의 칩을 유지한다 ($label cwd)', ({ subdir }) => {
  const expected = feedDocIdScenarios.personalSettings.seed(vault)
  const runGit = withPersonalGitConfig(
    path.join(vault, subdir),
    '[log]\nfollow = true\nshowRoot = false\n[diff]\nrelative = true\nrenames = copies\n[core]\nquotepath = true\n',
  )
  const ordinary = makeGitRunner(vault, { env: isolatedGitEnv })
  const configured = collectFeedItems(vault, { runGit }).items

  expect
    .soft(docIdsByFeed(configured))
    .toEqual(docIdsByFeed(collectFeedItems(vault, { runGit: ordinary }).items))
  expect(docsFor(configured, expected)).toEqual(expected.map(({ ids }) => ids))
})

it('diff.orderFile 이 경로 순서를 뒤집어도 멀티 문서 피드의 칩 순서를 유지한다', () => {
  const expected = feedDocIdScenarios.personalSettings.seed(vault)
  const orderDir = makeOut()
  extraDirs.push(orderDir)
  const orderFile = path.join(orderDir, 'order.txt')
  writeFileSync(orderFile, 'wiki/concept/한 공백.md\nwiki/concept/가 공백.md\n')
  const runGit = withPersonalGitConfig(vault, `[diff]\norderFile = ${orderFile}\n`)

  const { items } = collectFeedItems(vault, { runGit })
  expect(docsFor(items, expected)).toEqual(expected.map(({ ids }) => ids))
  // 순서 파일이 실제로 경로 순서를 바꾸는 설정인지 확인한다. 바뀌지 않으면 위 검증이 공허하다.
  const rootCommit = expected[0]?.sha ?? ''
  const reordered = runGit([
    '-c',
    'core.quotepath=false',
    'show',
    '--name-only',
    '--format=',
    rootCommit,
  ])
    .trim()
    .split('\n')
  expect(reordered).toEqual(['wiki/concept/한 공백.md', 'wiki/concept/가 공백.md'])
})

it('core.quotepath=true여도 한글·공백·따옴표·탭 경로의 칩을 유지한다 (기존 동작 회귀)', () => {
  const expected = feedDocIdScenarios.quotedPath.seed(vault)
  const runGit = withPersonalGitConfig(vault, '[core]\nquotepath = true\n')
  const { items } = collectFeedItems(vault, { runGit })
  expect(docsFor(items, expected)).toEqual(expected.map(({ ids }) => ids))
})

const errorDoc = 'wiki/concept/error.md'

function withBlobFailure(stderr: string | null) {
  const git = makeGitRunner(vault, { env: isolatedGitEnv })
  const failure = Object.assign(new Error(stderr ?? 'path does not exist in selected commit'), {
    status: 128,
    stderr: stderr ?? "fatal: path 'wiki/concept/error.md' does not exist in the selected commit",
  })
  const reads: string[] = []
  const runGit = defineGitRunner((args, options) => {
    const ref = args.find((arg) => arg.endsWith(`:${errorDoc}`))
    if (ref && args.includes('show')) {
      reads.push(ref)
      throw failure
    }
    if (args.includes('cat-file') && args.includes('--batch')) {
      const { input } = options
      const request = Buffer.isBuffer(input) ? input.toString('utf8') : input
      if (typeof request === 'string' && request.includes(`:${errorDoc}`)) {
        reads.push(request)
        if (stderr !== null) throw failure
        const output = `${request.trimEnd()} missing\n`
        return options.encoding === 'buffer' || options.encoding === null
          ? Buffer.from(output)
          : output
      }
    }
    return git(args, options)
  })
  return { reads, runGit }
}

it('선택한 커밋에서 경로가 없다는 응답은 id 없는 참조로 처리한다', () => {
  writeDoc(vault, 'concept/error', { id: 'FAULT' })
  const sha = feedCommit(vault, { subject: '읽기 실패를 주입할 문서' })
  const { reads, runGit } = withBlobFailure(null)
  const { items } = collectFeedItems(vault, { runGit })
  expect(reads).not.toHaveLength(0)
  expect(docIdsByFeed(items).has(sha.slice(0, 12))).toBe(false)
})

it.each([
  ['잘못된 리비전 · 기존 동작 회귀', 'fatal: bad revision selected-commit'],
  ['선택한 객체가 없음', "fatal: invalid object name 'selected-commit'"],
  ['권한 오류 · 기존 동작 회귀', 'fatal: permission denied reading object'],
  ['I/O 오류 · 기존 동작 회귀', 'fatal: input/output error reading object'],
])('선택한 커밋의 blob 읽기 실패를 전파한다 (%s)', (_, stderr) => {
  writeDoc(vault, 'concept/error', { id: 'FAULT' })
  feedCommit(vault, { subject: '읽기 실패를 주입할 문서' })
  const { reads, runGit } = withBlobFailure(stderr)
  expect(() => collectFeedItems(vault, { runGit })).toThrow(new RegExp(stderr, 'u'))
  expect(reads).not.toHaveLength(0)
})

it.each([8, 32])('피드와 무관한 HEAD 문서 %i개에서도 Git 호출 상한을 지킨다', (unrelated) => {
  for (let index = 0; index < unrelated; index += 1) {
    writeDoc(vault, `concept/unrelated-${String(index)}`, { id: `UNRELATED-${String(index)}` })
  }
  commit(vault, 'chore: 피드와 무관한 문서 작성')
  writeDoc(vault, 'concept/legacy')
  const sha = feedCommit(vault, { subject: 'id 부여 전 문서의 소식' })
  writeDoc(vault, 'concept/legacy', { id: 'LEGACY' })
  commit(vault, 'chore: 과거 문서에 id 부여')

  const shim = makeGitCountShim()
  extraDirs.push(shim.root)
  const runGit = makeGitRunner(vault, { env: shim.env(isolatedGitEnv) })
  const { items } = collectFeedItems(vault, { runGit })
  expect(docIdsByFeed(items).get(sha.slice(0, 12))).toEqual(['LEGACY'])
  const calls = shim.read()
  expect
    .soft(calls.filter((args) => args.includes('log') && args.includes('--follow')))
    .toHaveLength(0)
  // 전량 워크, 첫 부모 이력, blob 일괄 읽기와 보조 조회 두 번이 상한이다.
  expect(calls.length).toBeLessThanOrEqual(5)
})

it('사이드 브랜치 피드 한 건이 섞인 병합에서도 Git 호출 상한을 지킨다', () => {
  feedDocIdScenarios.merge.seed(vault)
  const shim = makeGitCountShim()
  extraDirs.push(shim.root)
  const runGit = makeGitRunner(vault, { env: shim.env(isolatedGitEnv) })
  const { items } = collectFeedItems(vault, { runGit })
  expect(items.map((item) => item.title)).toContain('사이드 브랜치의 s')
  // 첫 부모 줄 밖의 피드 한 건에 필요한 경로 및 존재 이력 조회를 포함한 상한이다.
  expect(shim.read().length).toBeLessThanOrEqual(8)
})

it.each([
  ['갈라진 뒤 첫 부모 줄 삭제를 세는 사이드 피드', feedDocIdScenarios.sideEditsMovedDoc, 'OLD'],
  [
    '사이드 줄기의 기록으로 대신하는 사이드 피드',
    feedDocIdScenarios.sideDocGoneAfterMainMove,
    'SIDE-DOC',
  ],
])(
  '리비전 범위와 이름이 같은 작업 트리 파일이 있어도 %s 의 id 해석이 실패하지 않는다',
  (_, scenario, id) => {
    const [feedEntry] = scenario.seed(vault)
    const head = git(vault, ['rev-parse', 'HEAD'])
    const sha = feedEntry?.sha ?? ''
    // `<피드>..HEAD`·`<피드>..<병합 커밋>` 이 파일 이름과 겹치면 Git 은 `--` 없이는 리비전인지 경로인지 가르지 못한다.
    writeFileSync(path.join(vault, `${sha}..HEAD`), '')
    writeFileSync(path.join(vault, `${sha}..${head}`), '')
    const runGit = makeGitRunner(vault, { env: isolatedGitEnv })
    const { items } = collectFeedItems(vault, { runGit })
    expect(docIdsByFeed(items).get(sha.slice(0, 12))).toEqual([id])
  },
)

it('공통 조상의 경로 존재 확인 응답이 요청과 맞지 않으면 틀린 id 를 내지 않고 오류로 중단한다', () => {
  feedDocIdScenarios.sideEditsMovedDoc.seed(vault)
  const git = makeGitRunner(vault, { env: isolatedGitEnv })
  const runGit = defineGitRunner((args, options) =>
    args.includes('--batch-check') ? '' : git(args, options),
  )

  expect(() => collectFeedItems(vault, { runGit })).toThrow(/batch-check/u)
})

it.each([
  ['줄 구분', feedDocIdScenarios.sideEditsMovedDoc, '\n'],
  ['NUL 구분', feedDocIdScenarios.sideNewlinePathMovedByMain, '\0'],
])(
  '공통 조상의 경로 존재 확인이 요청과 개수가 같아도 해석할 수 없는 응답(%s)이면 없는 문서로 읽지 않고 오류로 중단한다',
  (_, scenario, delimiter) => {
    scenario.seed(vault)
    const git = makeGitRunner(vault, { env: isolatedGitEnv })
    const runGit = defineGitRunner((args, options) => {
      if (!args.includes('--batch-check')) return git(args, options)
      const refs = requestOf(options)
        .split(delimiter)
        .filter((ref) => ref !== '')
      return asOutput(refs.map((ref) => `${ref} invalid${delimiter}`).join(''))
    })

    expect(() => collectFeedItems(vault, { runGit })).toThrow(
      /batch-check 응답을 해석할 수 없습니다/u,
    )
  },
)

it('HEAD 에서 도달할 수 없는 사이드 피드는 메인이 같은 경로에 쓴 문서가 아니라 피드 자신의 문서 id를 싣는다', () => {
  writeDoc(vault, 'concept/other')
  commit(vault, 'chore: 병합 기준')
  const main = git(vault, ['branch', '--show-current'])
  git(vault, ['branch', 'side'])
  writeDoc(vault, 'concept/x', { id: 'MAIN-DOC' })
  commit(vault, 'chore: 메인에서 문서 작성')
  git(vault, ['switch', '-q', 'side'])
  writeDoc(vault, 'concept/x', { id: 'SIDE-DOC' })
  const sha = feedCommit(vault, { subject: '병합하지 않은 사이드의 소식' })
  git(vault, ['switch', '-q', main])

  const resolve = makeFeedDocIdResolver(makeGitRunner(vault, { env: isolatedGitEnv }))
  expect(resolve([sha]).get(sha)).toEqual([{ id: 'SIDE-DOC' }])
})

// 첫 부모 줄 피드는 그 뒤의 삭제 위치를 모두 복사하지 않고 첫 삭제 하나만 읽는다.
it('첫 부모 줄 피드의 id 해석은 뒤따르는 삭제가 많아도 삭제 목록을 복사하지 않는다', () => {
  const doc = 'wiki/concept/x.md'
  const cycles = 200
  const commits = Array.from({ length: cycles * 2 }, (_, index) =>
    index.toString(16).padStart(40, '0'),
  )
  // 최신 커밋부터 나열한다. 짝수 번째는 문서 작성, 홀수 번째는 삭제다.
  const log = commits
    .map((sha, index) => `\0${sha}\n\n${index % 2 === 0 ? 'A' : 'D'}\t${doc}\n`)
    .toReversed()
    .join('')
  const [feedSha = ''] = commits
  const runGit = defineGitRunner((args, options) => {
    if (!args.includes('cat-file')) return asOutput(log)
    const refs = requestOf(options).split('\n').filter(Boolean)
    const body = "---\nid: 'DOC'\n---\n"
    return asOutput(
      Buffer.from(
        refs.map(() => `${'a'.repeat(40)} blob ${String(body.length)}\n${body}\n`).join(''),
      ),
    )
  })

  // 스파이는 테스트가 끝나면 자동으로 복원된다.
  const slice = vi.spyOn(Array.prototype, 'slice')
  const resolved = makeFeedDocIdResolver(runGit)([feedSha])
  const copied = slice.mock.results.map(({ value }: { value: unknown }) =>
    Array.isArray(value) ? value.length : 0,
  )
  expect(resolved.get(feedSha)).toEqual([{ id: 'DOC' }])
  expect(Math.max(0, ...copied)).toBeLessThan(cycles / 4)
})

it('경로 재사용 이력에서 커서 페이지 전체와 전량 워크의 피드별 칩이 같다 (기존 동작 회귀)', () => {
  const feeds = feedDocIdScenarios.reuse.seed(vault)
  const runGit = makeGitRunner(vault, { env: isolatedGitEnv })
  const resolveItems = makeFeedItemResolver(vault, { runGit })
  const paged = []
  let after: string | undefined
  for (let pages = 0; pages < feeds.length && (pages === 0 || after !== undefined); pages += 1) {
    const page = walkCursorPage(vault, { after, count: 2, resolveItems, runGit })
    paged.push(...page.items)
    after = page.nextCursor ?? undefined
  }
  expect(after).toBeUndefined()
  expect([...docIdsByFeed(paged)]).toEqual([
    ...docIdsByFeed(collectFeedItems(vault, { runGit }).items),
  ])
})

it('시드 예제의 피드 6건을 유지하고 삭제된 문서는 삭제 직전 id를 싣는다', () => {
  const example = createExampleVault()
  extraDirs.push(example)
  const runGit = makeGitRunner(example, { env: isolatedGitEnv })
  const file = 'wiki/concept/폐기예정-메모.md'
  const deletion = runGit([
    'log',
    '-1',
    '--diff-filter=D',
    '--format=%H',
    'HEAD',
    '--',
    file,
  ]).trim()
  const deletedId = extractFrontmatterField(runGit(['show', `${deletion}^:${file}`]), DOC_ID_FIELD)
  const { items } = collectFeedItems(example, { runGit })
  expect(items).toHaveLength(6)
  expect(items.find((item) => item.title === '폐기예정 메모 관련 소식')?.docs).toEqual([
    { id: deletedId },
  ])
})
