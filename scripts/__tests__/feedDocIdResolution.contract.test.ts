import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, beforeEach, expect, it } from 'vitest'

import { DOC_ID_FIELD } from '../lib/docId.ts'
import { walkCursorPage } from '../lib/feedCursor.ts'
import { defineGitRunner, makeGitRunner } from '../lib/git.ts'
import { collectFeedItems, makeFeedItemResolver } from '../lib/gitWalk.ts'
import { extractFrontmatterField } from '../lib/parse.ts'
import { feedDocIdScenarios } from '../test-utils/feedDocIdScenarios.ts'
import { makeGitCountShim } from '../test-utils/gitCountShim.ts'
import { createExampleVault } from '../test-utils/seedExampleVault.ts'
import {
  cleanup,
  commit,
  feedCommit,
  initVault,
  makeOut,
  writeDoc,
} from '../test-utils/tmpGitVault.ts'

import type { RunGit } from '../lib/git.ts'

const dev = { env: 'dev' }
const isolatedGitEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
}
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

function docsByFeed(items: FeedItems): Map<string, string[]> {
  return new Map(items.map(({ id, docs }) => [id, docs.map((doc) => doc.id)]))
}

function docsFor(
  items: FeedItems,
  feeds: readonly { ids: readonly string[] | null; sha: string }[],
) {
  const actual = docsByFeed(items)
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
  const { items } = collectFeedItems(vault, { ...dev, runGit })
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
  const configured = collectFeedItems(vault, { ...dev, runGit }).items

  expect
    .soft(docsByFeed(configured))
    .toEqual(docsByFeed(collectFeedItems(vault, { ...dev, runGit: ordinary }).items))
  expect(docsFor(configured, expected)).toEqual(expected.map(({ ids }) => ids))
})

it('core.quotepath=true여도 한글·공백·따옴표·탭 경로의 칩을 유지한다 (기존 동작 회귀)', () => {
  const expected = feedDocIdScenarios.quotedPath.seed(vault)
  const runGit = withPersonalGitConfig(vault, '[core]\nquotepath = true\n')
  const { items } = collectFeedItems(vault, { ...dev, runGit })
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
  const { items } = collectFeedItems(vault, { ...dev, runGit })
  expect(reads).not.toHaveLength(0)
  expect(docsByFeed(items).has(sha.slice(0, 12))).toBe(false)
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
  expect(() => collectFeedItems(vault, { ...dev, runGit })).toThrow(new RegExp(stderr, 'u'))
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
  const { items } = collectFeedItems(vault, { ...dev, runGit })
  expect(docsByFeed(items).get(sha.slice(0, 12))).toEqual(['LEGACY'])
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
  const { items } = collectFeedItems(vault, { ...dev, runGit })
  expect(items.map((item) => item.title)).toContain('사이드 브랜치의 s')
  // 첫 부모 줄 밖의 피드 한 건에 필요한 경로 및 존재 이력 조회를 포함한 상한이다.
  expect(shim.read().length).toBeLessThanOrEqual(8)
})

it('경로 재사용 이력에서 커서 페이지 전체와 전량 워크의 피드별 칩이 같다 (기존 동작 회귀)', () => {
  const feeds = feedDocIdScenarios.reuse.seed(vault)
  const runGit = makeGitRunner(vault, { env: isolatedGitEnv })
  const resolveItems = makeFeedItemResolver(vault, { ...dev, runGit })
  const paged = []
  let after: string | undefined
  for (let pages = 0; pages < feeds.length && (pages === 0 || after !== undefined); pages += 1) {
    const page = walkCursorPage(vault, { after, count: 2, resolveItems, runGit })
    paged.push(...page.items)
    after = page.nextCursor ?? undefined
  }
  expect(after).toBeUndefined()
  expect([...docsByFeed(paged)]).toEqual([
    ...docsByFeed(collectFeedItems(vault, { ...dev, runGit }).items),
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
  const { items } = collectFeedItems(example, { ...dev, runGit })
  expect(items).toHaveLength(6)
  expect(items.find((item) => item.title === '폐기예정 메모 관련 소식')?.docs).toEqual([
    { id: deletedId },
  ])
})
