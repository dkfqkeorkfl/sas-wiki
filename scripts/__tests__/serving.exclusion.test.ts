import { describe, expect, it } from 'vitest'
import { feeds } from '../feeds.ts'
import { summary } from '../lib/summaryEndpoint.ts'
import { assertSummaryDoc } from '../test-utils/payloadBuilders.ts'
import { cleanup } from '../test-utils/tmpGitVault.ts'
import {
  CONTROL_FEED_TITLE,
  CONTROL_REL,
  ID_A,
  seedCleanVault,
} from '../test-utils/pollutedVault.ts'

describe('검증된 정상 입력의 조회', () => {
  it.each(['dev', 'prod'] as const)('%s의 문서 경로와 실제 피드 참조를 유지한다', async (env) => {
    const { vault } = seedCleanVault()
    try {
      const payload = summary(vault, env)
      expect(payload.docs.map((doc) => doc.id)).toContain(ID_A)
      expect(
        payload.docs.map((doc) => {
          assertSummaryDoc(doc)
          return doc.breadcrumb.join('/')
        }),
      ).toContain(CONTROL_REL)
      expect(payload.docs).toHaveLength(3)
      const page = await feeds(vault, env, { count: 10 })
      expect(page.items.map((item) => item.title)).toEqual([CONTROL_FEED_TITLE])
      const [item] = page.items
      if (item === undefined) throw new Error('피드 항목이 필요하다')
      expect(item.docs).toEqual([{ id: ID_A }])
    } finally {
      cleanup(vault)
    }
  })
})
