// @vitest-environment node
//
// 피드 해석은 문서 상태를 판정하지 않고 읽은 id 를 싣는다 (`scripts/lib/gitWalk.ts` 의 `walkFeeds`) (RR1~RR4·RR6)
//
// 방지하는 동작: 삭제된 문서·draft 문서를 가리킨 참조를 피드 해석이 상태로 판정해 걷어내는 것.
//   예전에는 참조 소실 **사유**(삭제·draft 배제)를 값으로 만들어 생존을 가르고, env 가 prod 면 draft 를
//   걷었다. 지금은 문서 상태의 소유자가 summary 한 곳이므로 피드는 커밋이 건드린 경로에서 읽은 id 를
//   그대로 싣는다. 숨기는 일은 소비자가 summary 와 대조해서 한다.
//
// 케이스별 검증 대상:
//   RR1      — 삭제·draft·공개 문서의 피드가 모두 각자의 id 를 싣고 남는다.
//   RR2      — draft 문서의 피드가 draft 문서의 id 를 싣는다(환경 입력이 없다).
//   RR3 pair — 삭제·draft·공개가 서로 다른 id 로 흘러가지 않는다. 한쪽을 걷거나 뭉개면 red.
//   RR4      — 한 피드가 공개+draft 문서를 함께 고치면 두 id 를 모두 싣는다.
//   RR6 pair — `draft: true` 플래그와 `dev/` 폴더는 같은 결과다(둘 다 피드에는 영향이 없다).
// RR5(env 가 dev 가 아니면 draft 를 숨긴다는 fail-closed 극성)는 피드에 환경이 없어져 소멸했다. 같은 보호는
//   summary 쪽에서 `vaultEnvParity` 가 지킨다.
//
// 자기참조 공허성 방지: 경로·prefix·사유는 전부 **리터럴**이다(`WIKI_PREFIX` import 금지).
//   `writeDoc(..., { wikiRoot: 'wiki' })` 를 항상 명시한다.
import { describe, expect, it } from 'vitest'

import { ID_A, ID_B, ID_C, T2, seedSurvivalVault } from '#scripts/test-utils/survivalVault'
import { cleanup, commit, feedCommit, initVault, writeDoc } from '#scripts/test-utils/tmpGitVault'
import { walkFeeds } from '#scripts/test-utils/walkFeeds'
import type { FeedItem } from '../payloads.ts'

const titlesOf = (items: readonly FeedItem[]) => items.map((item) => item.title)
const docIdsOf = (items: readonly FeedItem[], title: string) =>
  items.find((item) => item.title === title)?.docs.map((doc) => doc.id)

describe('walkFeeds — 삭제된 문서의 피드는 삭제 직전 id 를 싣고 남는다 (RR1)', () => {
  it('RR1: 3건이고 폐기 소식의 docs 는 삭제 직전 id(ID_C) 다(연결이 끊기지도, 피드가 드랍되지도 않는다)', () => {
    const vault = seedSurvivalVault()
    try {
      const items = walkFeeds(vault, { count: 50 })

      // 앵커: 개수가 먼저다. 3건이 아니면 아래 항목별 단언이 무엇을 보고 있는지 알 수 없다.
      expect(items).toHaveLength(3)
      expect(titlesOf(items)).toEqual(['폐기 소식', '실험 소식', '공개 소식'])
      expect(docIdsOf(items, '폐기 소식')).toEqual([ID_C]) // 삭제된 문서도 삭제 직전 id 로 연결한다
      expect(docIdsOf(items, '실험 소식')).toEqual([ID_B])
      expect(docIdsOf(items, '공개 소식')).toEqual([ID_A])
    } finally {
      cleanup(vault)
    }
  })
})

describe('walkFeeds — draft 문서의 피드도 id 를 싣는다 (RR2·RR3)', () => {
  it('RR2: draft 문서의 피드는 걷히지 않고 draft 문서의 id 를 싣는다', () => {
    const vault = seedSurvivalVault()
    try {
      const items = walkFeeds(vault, { count: 50 })

      expect(titlesOf(items)).toContain('실험 소식') // 예전 prod 는 여기서 걷어냈다
      expect(docIdsOf(items, '실험 소식')).toEqual([ID_B])
    } finally {
      cleanup(vault)
    }
  })

  it('RR3: 삭제·draft·공개 문서의 피드가 각자의 id 만 싣는다(서로의 id 로 새지 않는다 · pair)', () => {
    // 사유를 다시 판정해 한쪽을 걷거나, 상태를 뭉개 다른 문서의 id 를 싣는 구현을 함께 배제한다.
    const vault = seedSurvivalVault()
    try {
      const items = walkFeeds(vault, { count: 50 })

      expect(docIdsOf(items, '폐기 소식')).toEqual([ID_C]) // 삭제 → 삭제 직전 id
      expect(docIdsOf(items, '실험 소식')).toEqual([ID_B]) // draft → draft 문서의 id
      expect(docIdsOf(items, '공개 소식')).toEqual([ID_A]) // 공개 → 공개 문서의 id
    } finally {
      cleanup(vault)
    }
  })
})

describe('walkFeeds — 공개와 draft 를 함께 고친 피드는 두 id 를 모두 싣는다 (RR4)', () => {
  it('RR4: 한 feed 커밋이 공개+실험을 함께 고치면 docs 는 두 id 다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'company/공개', { id: ID_A, wikiRoot: 'wiki' })
      writeDoc(vault, 'dev/실험', { id: ID_B, wikiRoot: 'wiki' })
      commit(vault, 'chore: 초기 문서 2건')
      writeDoc(vault, 'company/공개', {
        body: '## 정의\n\n동시 갱신.\n',
        id: ID_A,
        wikiRoot: 'wiki',
      })
      writeDoc(vault, 'dev/실험', { body: '## 정의\n\n동시 갱신.\n', id: ID_B, wikiRoot: 'wiki' })
      feedCommit(vault, { date: T2, subject: '동시 소식' })

      const items = walkFeeds(vault, { count: 50 })

      expect(docIdsOf(items, '동시 소식')?.toSorted()).toEqual([ID_A, ID_B].toSorted())
    } finally {
      cleanup(vault)
    }
  })
})

describe('walkFeeds — draft 신호와 무관하다 (RR6 · pair)', () => {
  it('RR6: frontmatter `draft: true` 문서와 `dev/` 폴더 문서의 피드는 같은 제목·같은 id 를 낸다', () => {
    const folderVault = seedSurvivalVault({ draftBy: 'folder' })
    const flagVault = seedSurvivalVault({ draftBy: 'frontmatter' })
    try {
      const flag = walkFeeds(flagVault, { count: 50 })
      const folder = walkFeeds(folderVault, { count: 50 })

      // 앵커: 두 vault 모두 실험 소식이 실제로 있다(픽스처가 그 피드를 만들었다).
      expect(titlesOf(flag)).toContain('실험 소식')
      expect(docIdsOf(flag, '실험 소식')).toEqual([ID_B])
      expect(titlesOf(folder)).toEqual(titlesOf(flag))
      expect(folder.map((item) => item.docs)).toEqual(flag.map((item) => item.docs))
    } finally {
      cleanup(folderVault, flagVault)
    }
  })
})
