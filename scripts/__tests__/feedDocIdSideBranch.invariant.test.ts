import { afterEach, beforeEach, expect, it } from 'vitest'

import { cleanup, commit, feedCommit, git, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'
import { makeGitRunner } from '../lib/git.ts'
import { collectFeedItems } from '../lib/gitWalk.ts'

const isolatedGitEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
}

let vault: string

beforeEach(() => {
  vault = initVault()
})

afterEach(() => {
  cleanup(vault)
})

it('사이드 브랜치의 피드가 문서를 지우고 같은 브랜치에서 같은 경로를 새 문서로 만들어도 삭제 직전 id를 싣는다', () => {
  writeDoc(vault, 'concept/x', { id: 'OLD' })
  writeDoc(vault, 'concept/other')
  commit(vault, 'chore: 기준 문서')
  const main = git(vault, ['branch', '--show-current'])
  git(vault, ['switch', '-q', '-c', 'side'])
  git(vault, ['rm', '-q', '--', 'wiki/concept/x.md'])
  const removal = feedCommit(vault, { subject: '사이드에서 x를 지우는 소식' })
  writeDoc(vault, 'concept/x', { id: 'NEW' })
  commit(vault, 'chore: 같은 경로에 새 문서 작성')
  git(vault, ['switch', '-q', main])
  writeDoc(vault, 'concept/other', { id: 'OTHER' })
  commit(vault, 'chore: 메인에서 다른 문서 갱신')
  git(vault, ['merge', '--no-ff', '--no-gpg-sign', '-m', 'chore: 사이드 병합', 'side'])

  const runGit = makeGitRunner(vault, { env: isolatedGitEnv })
  const { items } = collectFeedItems(vault, { env: 'dev', runGit })
  const item = items.find(({ id }) => id === removal.slice(0, 12))
  expect(item?.docs.map((doc) => doc.id)).toEqual(['OLD'])
})
