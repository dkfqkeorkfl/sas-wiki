import { readFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, beforeEach, expect, it } from 'vitest'

import { readFeedPage, runFeedsCli } from '../test-utils/cursorVault.ts'
import { feedDocIdScenarios } from '../test-utils/feedDocIdScenarios.ts'
import {
  cleanup,
  commit,
  feedCommit,
  git,
  initVault,
  makeOut,
  writeDoc,
} from '../test-utils/tmpGitVault.ts'
import { parsePayloads } from '../test-utils/vaultPayloads.ts'

let vault: string

beforeEach(() => {
  vault = initVault()
})

afterEach(() => {
  cleanup(vault)
})

const MAIN_DOC_ID = '0192f0d0-0000-7000-8000-00000000000a'
const SIDE_DOC_ID = '0192f0d0-0000-7000-8000-00000000000b'

// 메인이 사이드 브랜치가 갈라진 뒤 경로를 비웠고, 그 경로에 사이드가 새 문서를 만들어 병합한다.
// 병합 결과에는 메인의 문서(옮긴 경로)와 사이드의 문서(원래 경로)가 모두 남는다.
// 사이드 피드의 id(12자)를 돌려준다.
function seedSideDocOnRemovedMainPath() {
  writeDoc(vault, 'concept/other', { id: '0192f0d0-0000-7000-8000-00000000000c' })
  commit(vault, 'chore: 병합 기준')
  const main = git(vault, ['branch', '--show-current'])
  git(vault, ['branch', 'side'])
  writeDoc(vault, 'concept/x', { id: MAIN_DOC_ID })
  commit(vault, 'chore: 메인에서 문서 작성')
  git(vault, ['mv', '--', 'wiki/concept/x.md', 'wiki/concept/moved.md'])
  commit(vault, 'chore: 메인에서 문서를 다른 경로로 이동')
  git(vault, ['switch', '-q', 'side'])
  writeDoc(vault, 'concept/x', { id: SIDE_DOC_ID })
  const sideFeed = feedCommit(vault, { subject: '사이드의 문서 소식' })
  git(vault, ['switch', '-q', main])
  git(vault, ['merge', '--no-ff', '--no-gpg-sign', '-m', 'chore: 사이드 병합', 'side'])
  return sideFeed.slice(0, 12)
}

function docsOfFeed(items: readonly { docs: readonly { id: string }[]; id: string }[], id: string) {
  return items.find((item) => item.id === id)?.docs
}

it.each(['dev', 'prod'] as const)(
  '메인이 갈라진 뒤 옮긴 경로에 사이드 브랜치가 새 문서를 만들어도 두 환경 모두 병합 결과의 사이드 문서 id를 싣는다 (%s)',
  (env) => {
    const feedId = seedSideDocOnRemovedMainPath()
    const { feeds, summary } = parsePayloads({ env, vault })
    expect(summary.docs.map((doc) => doc.id)).toEqual(
      expect.arrayContaining([MAIN_DOC_ID, SIDE_DOC_ID]),
    )
    expect(docsOfFeed(feeds.items, feedId)).toEqual([{ id: SIDE_DOC_ID }])
  },
)

it('메인이 갈라진 뒤 옮긴 경로에 사이드 브랜치가 새 문서를 만들어도 CLI 라이브 응답과 --out 산출물이 사이드 문서 id를 싣는다', () => {
  const feedId = seedSideDocOnRemovedMainPath()
  const out = makeOut()
  try {
    const live = readFeedPage(vault, { count: 10 })
    const artifactPath = path.join(out, 'feeds.json')
    expect(runFeedsCli(vault, { count: 10, out: artifactPath }).status).toBe(0)
    const artifact: unknown = JSON.parse(readFileSync(artifactPath, 'utf8'))

    expect(docsOfFeed(live.items, feedId)).toEqual([{ id: SIDE_DOC_ID }])
    expect(artifact).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({ docs: [{ id: SIDE_DOC_ID }], id: feedId }),
      ]) as unknown,
    })
  } finally {
    cleanup(out)
  }
})

it('갈라지기 전부터 있던 문서를 사이드가 갱신한 피드는 CLI 라이브 응답에서도 옮겨진 옛 문서의 id를 싣는다', () => {
  const [sideFeedId = ''] = feedDocIdScenarios.sideEditsMovedDoc
    .seed(vault)
    .map(({ sha }) => sha.slice(0, 12))

  const page = readFeedPage(vault, { count: 10 })

  expect(docsOfFeed(page.items, sideFeedId)).toEqual([{ id: 'OLD' }])
})

it('같은 이름의 폴더가 갈라지기 전 이력에 있어도 CLI 가 정상 종료하고 사이드 문서와 다른 피드의 id 를 싣는다', () => {
  const [fileFeedId = '', otherFeedId = ''] = feedDocIdScenarios.sideDirectoryName
    .seed(vault)
    .map(({ sha }) => sha.slice(0, 12))

  const page = readFeedPage(vault, { count: 10 })

  expect(docsOfFeed(page.items, otherFeedId)).toEqual([{ id: 'OTHER' }])
  expect(docsOfFeed(page.items, fileFeedId)).toEqual([{ id: 'SIDE-DOC' }])
})

it.each([
  ['sideDocGoneAfterMainMove', 'SIDE-DOC'],
  ['sideDocDroppedByMergeResult', 'SIDE-DOC'],
  ['sideDocLosesToMainDoc', 'SIDE-DOC'],
  ['sideDocRemovedByMergeOverDifferentParentDocs', 'SIDE-DOC'],
  ['sideDocAfterPathMovedBeforeFork', 'SIDE'],
  ['sideDocBesideDirectoryOfSameName', 'SIDE-DOC'],
  ['sideFollowsEarlierMergedPartReplaced', 'A-DOC'],
] as const)(
  '%s 시나리오의 사이드 피드는 CLI 라이브 응답과 --out 산출물에서 모두 %s 를 싣는다',
  (name, id) => {
    const [feedEntry] = feedDocIdScenarios[name].seed(vault)
    const feedId = (feedEntry?.sha ?? '').slice(0, 12)
    const out = makeOut()
    try {
      const live = readFeedPage(vault, { count: 10 })
      const artifactPath = path.join(out, 'feeds.json')
      expect(runFeedsCli(vault, { count: 10, out: artifactPath }).status).toBe(0)
      const artifact: unknown = JSON.parse(readFileSync(artifactPath, 'utf8'))

      expect(docsOfFeed(live.items, feedId)).toEqual([{ id }])
      expect(artifact).toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({ docs: [{ id }], id: feedId }),
        ]) as unknown,
      })
    } finally {
      cleanup(out)
    }
  },
)
