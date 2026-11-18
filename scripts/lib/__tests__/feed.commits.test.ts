// 파싱·생성·피드의 실제 기능 결과를 확인한다.
// 프로덕션 소스에서 접두사 심사 지점을 세는 FS1 은 `feed.commits.source-scan.test.ts` 에 있다.
import { describe, expect, it } from 'vitest'

import { parseCommitForFeed } from '../feed.ts'
import { SUBJECTS, statsSink, subjectCommit } from '#scripts/test-utils/feedSubjects'

describe('행동 무해성 — 옛 접두사와 임의 접두사가 구분되지 않는다 (FS2 pin · CX-6D)', () => {
  it('FS2: `parseCommitForFeed` 의 반환과 부작용이 두 접두사에서 동일하다', () => {
    // ★ 치환의 안전성을 **단위층에서** 증명한다 — A/B 골든마스터보다 강하고 싸다.
    //   (강하다: 마스킹 없이 전량 비교한다 · 싸다: 산출물을 만들지 않는다.)
    const legacyStats = statsSink()
    const choreStats = statsSink()

    const legacyResult = parseCommitForFeed(subjectCommit(SUBJECTS.legacy), legacyStats)
    const choreResult = parseCommitForFeed(subjectCommit(SUBJECTS.chore), choreStats)

    // 앵커 먼저: `feed:` 는 **non-null** 을 낸다 — 함수가 늘 null 을 내는 것을 배제한다.
    expect(parseCommitForFeed(subjectCommit(SUBJECTS.feed), statsSink())).not.toBeNull()

    expect(legacyResult).toBeNull()
    expect(choreResult).toBeNull()
    expect(legacyStats).toEqual(choreStats)
    expect(legacyStats).toEqual({ unpublishedFeedCommits: [], warnings: [] })
  })
})
