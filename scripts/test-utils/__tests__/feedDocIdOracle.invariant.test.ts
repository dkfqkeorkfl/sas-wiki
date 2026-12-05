import { appendFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, it } from 'vitest'

import { getCommitDocStatuses, makeGitRunner } from '#scripts/lib/git'
import { collectFeedItems } from '#scripts/lib/gitWalk'
import { feedDocIdOracle, oracleFeedDocPaths } from '../feedDocIdOracle.ts'
import { docIdsByFeed, feedDocIdScenarios, isolatedGitEnv } from '../feedDocIdScenarios.ts'
import { cleanup, commit, feedCommit, git, initVault, makeOut, writeDoc } from '../tmpGitVault.ts'

function collectedDocs(vault: string, env: NodeJS.ProcessEnv = isolatedGitEnv) {
  const runGit = makeGitRunner(vault, { env })
  const { items } = collectFeedItems(vault, { runGit })
  return docIdsByFeed(items)
}

it.each(Object.values(feedDocIdScenarios))('오라클 동치 · $name', (scenario) => {
  const vault = initVault()
  try {
    const seeded = scenario.seed(vault)
    const runGit = makeGitRunner(vault, { env: isolatedGitEnv })
    const expected = feedDocIdOracle(runGit)
    expect(seeded.map(({ sha }) => expected.get(sha.slice(0, 12)) ?? null)).toEqual(
      seeded.map(({ ids }) => ids),
    )
    expect([...collectedDocs(vault)]).toEqual([...expected])
  } finally {
    cleanup(vault)
  }
})

it('저장소 설정 diff.orderFile 이 경로 순서를 뒤집어도 제품과 오라클의 칩 순서가 기본 순서로 같다', () => {
  const vault = initVault()
  const orderDir = makeOut()
  try {
    const [root] = feedDocIdScenarios.personalSettings.seed(vault)
    const orderFile = path.join(orderDir, 'order.txt')
    writeFileSync(orderFile, 'wiki/concept/한 공백.md\nwiki/concept/가 공백.md\n')
    git(vault, ['config', 'diff.orderFile', orderFile])
    // 순서 파일이 실제로 순서를 뒤집는 설정인지 확인한다. 그렇지 않으면 아래 검증이 공허하다.
    expect(
      git(vault, ['show', '--name-only', '--format=', root?.sha ?? ''])
        .split('\n')
        .map((file) => path.basename(file)),
    ).toEqual(['한 공백.md', '가 공백.md'])

    const runGit = makeGitRunner(vault, { env: isolatedGitEnv })
    const key = (root?.sha ?? '').slice(0, 12)
    expect(feedDocIdOracle(runGit).get(key)).toEqual(['K2', 'K1'])
    expect(collectedDocs(vault).get(key)).toEqual(['K2', 'K1'])
  } finally {
    cleanup(vault, orderDir)
  }
})

it.each([
  feedDocIdScenarios.sideDocRemovedBySideAfterMainMove,
  feedDocIdScenarios.sideCorrectedDocBesideDirectoryOfSameName,
])(
  '저장소 설정 diff.orderFile 이 있어도 사이드 줄기 대체 조회의 id 를 제품과 오라클이 같게 읽는다 · $name',
  (scenario) => {
    const vault = initVault()
    const orderDir = makeOut()
    try {
      const seeded = scenario.seed(vault)
      const orderFile = path.join(orderDir, 'order.txt')
      writeFileSync(orderFile, 'wiki/concept/x.md/inner.md\nwiki/concept/x.md\n')
      git(vault, ['config', 'diff.orderFile', orderFile])
      const runGit = makeGitRunner(vault, { env: isolatedGitEnv })
      const oracle = feedDocIdOracle(runGit)
      const product = collectedDocs(vault)
      for (const { ids, sha } of seeded) {
        expect(oracle.get(sha.slice(0, 12))).toEqual(ids)
        expect(product.get(sha.slice(0, 12))).toEqual(ids)
      }
    } finally {
      cleanup(vault, orderDir)
    }
  },
)

it('커밋 해시와 이름이 같은 작업 트리 파일이 있어도 오라클이 모호한 인자로 멈추지 않는다', () => {
  const vault = initVault()
  try {
    const [sideFeed] = feedDocIdScenarios.sideEditsMovedDoc.seed(vault)
    // 사이드 피드가 읽는 마지막 기록은 갈라지기 전에 문서를 처음 만든 커밋이다.
    const created = git(vault, [
      'log',
      '--format=%H',
      '--diff-filter=A',
      '--',
      'wiki/concept/x.md',
    ]).split('\n')
    writeFileSync(path.join(vault, created.at(-1) ?? ''), '')
    const runGit = makeGitRunner(vault, { env: isolatedGitEnv })
    expect(feedDocIdOracle(runGit).get((sideFeed?.sha ?? '').slice(0, 12))).toEqual(['OLD'])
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
    const runGit = makeGitRunner(vault, { env: isolatedGitEnv })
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
  const vault = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
  // 전역 설정을 비우면 컨테이너와 호스트의 소유자 차이를 허용하는 `safe.directory` 도 사라진다.
  // 읽을 체크아웃 하나만 자식 프로세스 환경으로 신뢰해 소유자 검사에 걸리지 않게 한다.
  const trustedEnv = {
    ...isolatedGitEnv,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'safe.directory',
    GIT_CONFIG_VALUE_0: vault,
  }
  const runGit = makeGitRunner(vault, { env: trustedEnv })
  expect([...collectedDocs(vault, trustedEnv)]).toEqual([...feedDocIdOracle(runGit)])
}, 60_000)
