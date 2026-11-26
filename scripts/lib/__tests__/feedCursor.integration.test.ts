// @vitest-environment node

import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import { cleanup, feedCommit, git, initVault } from '#scripts/test-utils/tmpGitVault'
import { aFeedItem } from '#scripts/test-utils/payloadBuilders'
import { walkCursorPage } from '../feedCursor.ts'

const vaults: string[] = []
afterAll(() => {
  cleanup(...vaults)
})

function makeMergeVault() {
  const vault = initVault()
  vaults.push(vault)

  writeFileSync(path.join(vault, 'root.txt'), '루트\n')
  git(vault, ['add', '-A'])
  git(vault, ['commit', '--no-gpg-sign', '-m', '기준 커밋'])
  const mainBranch = git(vault, ['branch', '--show-current'])

  git(vault, ['checkout', '-b', 'other-parent'])
  writeFileSync(path.join(vault, 'other.txt'), '다른 부모 피드\n')
  const otherFeed = feedCommit(vault, { subject: '다른 부모 피드' })

  git(vault, ['checkout', mainBranch])
  writeFileSync(path.join(vault, 'main.txt'), '첫 번째 부모 피드\n')
  const mainFeed = feedCommit(vault, { subject: '첫 번째 부모 피드' })
  git(vault, ['merge', '--no-ff', '-m', '병합 커밋', 'other-parent'])

  return { feedShas: new Set([mainFeed, otherFeed]), vault }
}

function collectPages(vault: string, feedShas: ReadonlySet<string>, count: number) {
  const ids: string[] = []
  let after: string | undefined

  for (let pageNumber = 0; pageNumber < 10; pageNumber += 1) {
    const page = walkCursorPage(vault, {
      after,
      count,
      resolveItems: (shas) =>
        shas
          .filter((sha) => feedShas.has(sha))
          .map((sha) =>
            aFeedItem()
              .with({ id: sha.slice(0, 12) })
              .build(),
          ),
    })
    ids.push(...page.items.map((item) => item.id))
    if (page.nextCursor === null) return ids
    after = page.nextCursor
  }

  throw new Error('페이지 순회가 끝나지 않았다')
}

describe('walkCursorPage — 병합 이력 페이지 재개', () => {
  it.each([1, 2, 3])('count=%i 페이지의 순서와 합집합이 전체 순회와 같다', (count) => {
    const { feedShas, vault } = makeMergeVault()
    const allAtOnce = walkCursorPage(vault, {
      resolveItems: (shas) =>
        shas
          .filter((sha) => feedShas.has(sha))
          .map((sha) =>
            aFeedItem()
              .with({ id: sha.slice(0, 12) })
              .build(),
          ),
    }).items.map((item) => item.id)

    expect(allAtOnce).toHaveLength(2)
    expect(collectPages(vault, feedShas, count)).toEqual(allAtOnce)
  })
})
