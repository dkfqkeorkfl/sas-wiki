import { appendFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, it } from 'vitest'

import { getCommitDocStatuses, makeGitRunner } from '../lib/git.ts'
import { collectFeedItems } from '../lib/gitWalk.ts'
import { feedDocIdOracle, oracleFeedDocPaths } from '../test-utils/feedDocIdOracle.ts'
import { feedDocIdScenarios } from '../test-utils/feedDocIdScenarios.ts'
import { cleanup, commit, feedCommit, git, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'

const gitEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
}

function collectedDocs(vault: string) {
  const runGit = makeGitRunner(vault, { env: gitEnv })
  const { items } = collectFeedItems(vault, { env: 'dev', runGit })
  return new Map(items.map(({ id, docs }) => [id, docs.map((doc) => doc.id)]))
}

it.each(Object.values(feedDocIdScenarios))('오라클 동치 · $name', (scenario) => {
  const vault = initVault()
  try {
    const seeded = scenario.seed(vault)
    const runGit = makeGitRunner(vault, { env: gitEnv })
    const expected = feedDocIdOracle(runGit)
    expect(seeded.map(({ sha }) => expected.get(sha.slice(0, 12)) ?? null)).toEqual(
      seeded.map(({ ids }) => ids),
    )
    expect([...collectedDocs(vault)]).toEqual([...expected])
  } finally {
    cleanup(vault)
  }
})

function docName(index: number) {
  return `concept/doc-${String(index).padStart(2, '0')}`
}

function docPath(name: string) {
  return `wiki/${name}.md`
}

function seedMixedHistory(vault: string) {
  const paths = Array.from({ length: 36 }, (_, index) => docName(index))
  for (const [index, name] of paths.entries()) writeDoc(vault, name, { id: `DOC-${String(index)}` })
  commit(vault, 'chore: 문서 36개 작성')
  const moves = []
  const roundup = path.join(vault, docPath(docName(35)))
  for (const [index, name] of paths.entries()) {
    const number = String(index)
    if (index % 6 === 0) {
      const destination = `concept/moved-${number}`
      git(vault, ['mv', '--', docPath(name), docPath(destination)])
      const sha = feedCommit(vault, { subject: `${number}번 문서 이동` })
      moves.push({ destination, name, sha })
      continue
    }

    appendFileSync(path.join(vault, docPath(name)), `\n${number}번 문서의 소식을 추가한다.\n`)
    appendFileSync(roundup, `\n${number}번 소식을 함께 기록한다.\n`)
    feedCommit(vault, { subject: `${number}번 문서 소식` })
    if (index % 6 !== 1 && index % 6 !== 2) continue

    git(vault, ['rm', '-q', '--', docPath(name)])
    commit(vault, `chore: ${number}번 문서 삭제`)
    if (index % 6 !== 2) continue

    writeDoc(vault, name, { id: `REUSED-${number}` })
    feedCommit(vault, { subject: `${number}번 경로에 새 문서 작성` })
  }
  return moves
}

it('문서 36개에 이동·삭제·재생성이 섞인 피드 이력 전체가 오라클과 일치한다', () => {
  const vault = initVault()
  try {
    const moves = seedMixedHistory(vault)
    const runGit = makeGitRunner(vault, { env: gitEnv })
    const expected = feedDocIdOracle(runGit)
    const actual = collectedDocs(vault)

    for (const { destination, name, sha } of moves) {
      const oldPath = docPath(name)
      const newPath = docPath(destination)
      expect(oracleFeedDocPaths(runGit, sha)).toEqual([oldPath, newPath])
      expect(getCommitDocStatuses(runGit, sha, (file) => file.endsWith('.md'))).toEqual([
        { oldPath, path: newPath, status: 'R' },
      ])
      expect(actual.get(sha.slice(0, 12))).toEqual(expected.get(sha.slice(0, 12)))
    }
    expect([...actual]).toEqual([...expected])
  } finally {
    cleanup(vault)
  }
})

it('현재 저장소 HEAD 이력에서 오라클과 전량 워크의 피드 및 칩 순서가 일치한다', () => {
  const vault = fileURLToPath(new URL('../../', import.meta.url))
  const runGit = makeGitRunner(vault, { env: gitEnv })
  expect([...collectedDocs(vault)]).toEqual([...feedDocIdOracle(runGit)])
}, 60_000)
