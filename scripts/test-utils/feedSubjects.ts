// 커밋 subject 접두사 무관성 입력 — 접두사 무관성 테스트 공용. **`expect` 금지**.
//
// 소스의 접두사 심사 지점을 세는 FS1(`feed.commits.source-scan.test.ts`), 실제 파싱 결과를 보는
// FS2(`feed.commits.test.ts`), 커밋 컨벤션 판정을 보는 FS4
// (`harness/wiki-documents/__tests__/documentInvariantsPrefix.commits.test.ts`)가 같은 입력을 쓴다.
import type { FeedParseStats } from '../lib/feed.ts'

/**
 * ★★ **이 파일에서 원시 레거시 토큰을 담는 유일한 줄이 바로 아래다** — 예외 E8 의 표적
 * (`scripts/__tests__/legacySweep.source-scan.test.ts` 의 레지스트리).
 *
 * 접두사 **무관성**을 증명하려면 옛 접두사를 **입력으로** 쓸 수밖에 없다 — 그것이 FS1·FS2·FS4 의 주제다.
 * E1 과 같은 형태로 한 줄에 가두고 나머지는 전부 여기서 파생시킨다.
 */
export const SUBJECTS = { chore: 'chore: 제목', feed: 'feed: 제목', legacy: 'cwiki: 제목' }

/** 부작용 관측용 sink — `parseCommitForFeed` 가 건드리는 두 배열만 담는다. */
export const statsSink: () => FeedParseStats = () => ({ unpublishedFeedCommits: [], warnings: [] })

/** 주어진 subject 하나만 다른 `parseCommitForFeed` 입력 커밋. */
export const subjectCommit = (subject: string) => ({
  authorDate: '2026-01-01T00:00:00Z',
  body: '',
  hash: 'c0ffee00fs02',
  subject,
})
