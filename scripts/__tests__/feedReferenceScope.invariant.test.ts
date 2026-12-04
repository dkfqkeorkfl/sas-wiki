// 파싱·생성·피드의 실제 기능 결과를 확인한다.
import { mkdirSync, writeFileSync } from 'node:fs'

import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { parsePayloads } from '../test-utils/vaultPayloads.ts'

import { cleanup, feedCommit, git, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'

const ID_A = '0192a000-0000-7000-8000-0000000000aa'

/** author-date 를 명시 주입하는 일반 커밋. */
function commitAt(vault: string, message: string, date: string) {
  git(vault, ['add', '-A'])
  git(vault, ['commit', '--no-gpg-sign', '-m', message], {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
  })
  return git(vault, ['rev-parse', 'HEAD'])
}

/** 위키 **밖** 파일 — frontmatter 가 없어 문서로 해석되지 않는다(README·docs/*). */
function writePlain(vault: string, text: string) {
  const relPath = 'docs/폐기.md'
  const full = path.join(vault, ...relPath.split('/'))
  mkdirSync(path.dirname(full), { recursive: true })
  writeFileSync(full, text, 'utf8')
}

describe('CN3 — id 없는 위키 밖 문서 참조', () => {
  it('CN3: 위키 밖에서 삭제된 .md 는 칩에서 빠지고 문서 id 가 없는 피드는 드랍된다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'company/삼성', { id: ID_A, wikiRoot: 'wiki' })
      commitAt(vault, 'chore: 삼성 생성', '2026-01-01T00:00:00Z')
      writePlain(vault, '# 폐기 예정 메모\n\n초안이다.\n')
      commitAt(vault, 'chore: 폐기 메모 초안', '2026-01-02T00:00:00Z')

      writeDoc(vault, 'company/삼성', {
        body: '## 정의\n\n정리 갱신.\n',
        id: ID_A,
        wikiRoot: 'wiki',
      })
      writePlain(vault, '# 폐기 예정 메모\n\n초안을 갱신했다.\n')
      feedCommit(vault, { date: '2026-01-03T00:00:00Z', subject: '정리 소식' })

      writePlain(vault, '# 폐기 예정 메모\n\n삭제를 준비한다.\n')
      feedCommit(vault, { date: '2026-01-04T00:00:00Z', subject: '메모 폐기 소식' })

      git(vault, ['rm', '-q', 'docs/폐기.md'])
      commitAt(vault, 'chore: 폐기 메모 제거', '2026-01-05T00:00:00Z')

      const result = parsePayloads({ env: 'dev', vault })

      expect(result.feeds.items).toHaveLength(1)
      const [item] = result.feeds.items
      if (item === undefined) throw new Error('정리 소식 피드가 없다')
      expect(item.title).toBe('정리 소식')
      expect(item.docs.map((doc) => doc.id)).toEqual([ID_A])
      expect(result.stats.unresolvedPaths).toEqual([])
      expect(result.stats.prunedDocRefs).toBe(2)
      expect(result.stats.prunedFeeds).toBe(1)
    } finally {
      cleanup(vault)
    }
  })
})
