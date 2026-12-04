// 파싱·생성·피드의 실제 기능 결과를 확인한다.
import { describe, expect, it } from 'vitest'

import { parsePayloads } from '../test-utils/vaultPayloads.ts'

import { cleanup, feedCommit, git, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'
import type { FeedItem } from '../lib/payloads.ts'

const ID_A = '0192a000-0000-7000-8000-0000000000aa'
// 공개 문서
const ID_B = '0192b000-0000-7000-8000-0000000000bb'
// draft 문서(`dev/` 폴더 백스톱)

const titlesOf = (items: readonly FeedItem[]) => items.map((item) => item.title)

function commitAt(vault: string, message: string, date: string) {
  git(vault, ['add', '-A'])
  git(vault, ['commit', '--no-gpg-sign', '-m', message], {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
  })
  return git(vault, ['rev-parse', 'HEAD'])
}

/** EP-BASE — 공개 문서 1 · draft 문서 1 · 각각을 가리키는 `feed:` 1건씩. */
function seedEnvVault(wikiRoot: string) {
  const vault = initVault()
  writeDoc(vault, 'company/삼성', { id: ID_A, wikiRoot })
  commitAt(vault, 'chore: 삼성 생성', '2026-01-01T00:00:00Z')
  writeDoc(vault, 'dev/실험', { id: ID_B, wikiRoot })
  commitAt(vault, 'chore: 실험 생성', '2026-01-02T00:00:00Z')

  writeDoc(vault, 'company/삼성', { body: '## 정의\n\n공개 갱신.\n', id: ID_A, wikiRoot })
  feedCommit(vault, { date: '2026-01-03T00:00:00Z', subject: '공개 소식' })

  writeDoc(vault, 'dev/실험', { body: '## 정의\n\ndraft 갱신.\n', id: ID_B, wikiRoot })
  feedCommit(vault, { date: '2026-01-04T00:00:00Z', subject: 'draft 소식' })
  return vault
}

describe('env parity — summary 는 환경으로 갈리고 피드는 갈리지 않는다 (EP1·EP2)', () => {
  it('EP1: dev 는 draft 를 포함해 문서 2건 · 피드 2건 · warning 0', () => {
    // EP2 의 **대조군** — summary 가 env 에 따라 실제로 갈리는지를 보여 "항상 prod 처럼 숨김" 구현을 배제한다.
    const vault = seedEnvVault('wiki')
    try {
      const result = parsePayloads({ env: 'dev', vault })

      expect(result.summary.docs).toHaveLength(2)
      expect(result.feeds.items).toHaveLength(2)
      expect(titlesOf(result.feeds.items)).toEqual(['draft 소식', '공개 소식'])
      expect(result.stats.warnings).toEqual([])
    } finally {
      cleanup(vault)
    }
  })

  it('EP2: prod 의 summary 에는 draft 문서가 없고, 피드는 dev 와 같아 draft id 를 그대로 싣는다(warning 이 아니다)', () => {
    // 피드는 draft 를 걷지 않는다. 숨기는 일은 소비자가 피드의 문서 id 를 summary(prod) 와 대조해서 한다.
    //   그 대조가 성립하려면 draft id 가 피드에는 있고 summary(prod) 에는 없어야 한다.
    const vault = seedEnvVault('wiki')
    try {
      const result = parsePayloads({ env: 'prod', vault })
      const dev = parsePayloads({ env: 'dev', vault })

      expect(result.summary.docs.map((doc) => doc.id)).toEqual([ID_A])
      expect(result.feeds.items).toEqual(dev.feeds.items)
      expect(
        result.feeds.items.map(({ docs, title }) => [title, docs.map(({ id }) => id)]),
      ).toEqual([
        ['draft 소식', [ID_B]],
        ['공개 소식', [ID_A]],
      ])
      expect(result.stats.warnings).toEqual([])
    } finally {
      cleanup(vault)
    }
  })
})

describe('env parity × 루트 이관의 교차 (EP3)', () => {
  it('EP3: 이관한 vault 의 prod 결과가 미이관 vault(EP2)와 동일하다', () => {
    // 이관 전 경로의 id 를 읽지 못하면(경로의 마지막 존재 커밋에서 id 를 읽는다) **여기서만** red 다:
    // 이관 전 경로로 기록된 draft 피드가 id 를 싣지 못해 피드째 드랍된다.
    const vault = seedEnvVault('vault/wiki')
    try {
      git(vault, ['mv', 'vault/wiki', 'wiki'])
      commitAt(vault, 'chore: 문서 루트 이관', '2026-06-01T00:00:00Z')

      const result = parsePayloads({ env: 'prod', vault })

      expect(result.summary.docs.map((doc) => doc.id)).toEqual([ID_A])
      expect(
        result.feeds.items.map(({ docs, title }) => [title, docs.map(({ id }) => id)]),
      ).toEqual([
        ['draft 소식', [ID_B]],
        ['공개 소식', [ID_A]],
      ])
      expect(result.stats.warnings).toEqual([])
    } finally {
      cleanup(vault)
    }
  })
})
