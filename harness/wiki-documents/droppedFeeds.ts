// 산출물에서 빠진 피드를 보고용으로 센다. 피드 해석기가 읽은 문서 id 가 하나도 없는 피드는 발행되지 않는다
// (피드 자체는 문서의 draft·삭제 여부를 판정하지 않는다). 이 모듈은 발행 후보(`feed:` 커밋)와 실제
// 산출 항목의 id 를 대조해 빠진 후보를 알릴 뿐 누락 원인은 판정하지 않는다.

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
