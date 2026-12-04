// 산출물에서 빠진 피드를 보고용으로 센다. 판정은 하지 않는다(D02·D21) — 피드가 왜 빠졌는지(문서
// 0건·draft 로 걸러짐 등)는 구분하지 않고, 피드 커밋이 산출 목록에 없다는 사실만 낸다.

import type { GitCommitRecord } from '#scripts/lib/git'

export interface DroppedFeed {
  sha: string
  subject: string
}

/**
 * `feedCommits` 중 12자리 id 가 `emittedIds` 에 없는 커밋을 입력 순서대로 낸다.
 * 같은 12자리 id 를 가진 커밋도 한 건씩 따로 센다.
 *
 * 한계: 피드 id 는 계약상 해시 앞 12자리이므로 서로 다른 커밋이 같은 id 를 가지면 산출 목록의
 * id 집합으로는 둘을 구분하지 못한다. 그런 충돌은 산출물 자체의 id 중복이라 이 보고의 몫이 아니다.
 */
export function findDroppedFeeds(
  feedCommits: readonly Pick<GitCommitRecord, 'hash' | 'subject'>[],
  emittedIds: ReadonlySet<string>,
): DroppedFeed[] {
  return feedCommits
    .map((commit) => ({ sha: commit.hash.slice(0, 12), subject: commit.subject }))
    .filter((feed) => !emittedIds.has(feed.sha))
}
