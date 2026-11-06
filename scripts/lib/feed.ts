const FEED_SUBJECT_RE = /^feed:\s+(.+)$/

import type { GitCommitRecord } from './git.ts'

interface FeedRecencyKey {
  id: string
  ts: string
}

export interface ExtractedTrailers {
  articleBody: string
  trailers: Record<string, string | undefined>
}

export interface FeedCommitInput extends Pick<GitCommitRecord, 'authorDate' | 'hash'> {
  body?: string | null | undefined
  subject?: string | null | undefined
}

export interface UnpublishedFeedCommit {
  sha: string
  subject: string
}

export interface FeedWarning {
  reason: string
  sha: string
}

export interface FeedParseStats {
  unpublishedFeedCommits?: UnpublishedFeedCommit[] | undefined
  warnings: FeedWarning[]
}

export interface ParsedFeedCommit {
  articleBody: string
  authorDate: string
  hash: string
  headline: string
  importance: string
  keywords: string[]
}

export const IMPORTANCE = new Set(['breaking', 'fix', 'highlight', 'normal'])

/**
 * 결정성: author-date **epoch** 내림차순(최신 먼저), 동률이면 id 오름차순.
 *
 * **사전순 비교 아님** — `%aI` 는 author 의 타임존 offset 을 그대로 렌더하므로(`+09:00` 등) 문자열
 * 사전순 ≠ 시간순이다(예: `2026-01-01T09:00:00+09:00` 는 사전순으로 `2026-01-01T02:00:00Z` 보다 크지만
 * 실제로는 2시간 **과거**다). `Date.parse` 로 epoch 를 비교해 offset 을 정규화한다. 파싱 불가(NaN)면
 * 결정적 id tie-break 로 폴백한다(순서 붕괴 방지). 현 vault 는 전부 `Z` 라 기존 산출과 동치.
 */
export const byRecencyThenId = (a: FeedRecencyKey, b: FeedRecencyKey): number => {
  const diff = Date.parse(b.ts) - Date.parse(a.ts)
  return diff === 0 || Number.isNaN(diff) ? a.id.localeCompare(b.id) : diff
}

export function extractTrailers(body: string): ExtractedTrailers {
  // 종단 개행(들)을 먼저 벗긴다 — git 커밋 본문은 흔히 개행으로 끝난다(`%b` 포맷). 벗기지 않으면
  // split 의 마지막 원소가 빈 문자열이 되어 그 빈 줄이 "trailer 블록과 본문을 가르는 구분자"로
  // 잘못 인식되고, 그 뒤(=아무것도 없음)가 candidateLines 가 되어 길이 0 → trailer 블록 전체가
  // 파싱되지 않고 본문 텍스트로 조용히 뭉개진다. 개행 없는 입력과 동치로 만드는 정규화다.
  const lines = body.replace(/\s+$/, '').split(/\r?\n/)
  const trailers: ExtractedTrailers['trailers'] = {}
  let trailerStart = lines.length
  let lastBlankIdx = -1
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i] ?? ''
    if (line.trim() === '') {
      lastBlankIdx = i
      break
    }
  }
  const candidateLines = lastBlankIdx === -1 ? lines : lines.slice(lastBlankIdx + 1)
  const allTrailers =
    candidateLines.length > 0 &&
    candidateLines.every(
      (line) =>
        /^[A-Z][A-Z-]*:\s*(?:\S.*|[\t\v\f \xA0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF])$/i.test(
          line.trim(),
        ) || line.trim() === '',
    )

  if (allTrailers) {
    for (const line of candidateLines) {
      const trimmed = line.trim()
      if (trimmed === '') continue
      const idx = trimmed.indexOf(':')
      trailers[trimmed.slice(0, idx).trim().toLowerCase()] = trimmed.slice(idx + 1).trim()
    }
    trailerStart = lastBlankIdx === -1 ? 0 : lastBlankIdx
  }

  return { articleBody: lines.slice(0, trailerStart).join('\n').replace(/\s+$/, ''), trailers }
}

/**
 * `feed:` subject 만 피드를 발행한다.
 *
 * `feed:` 가 아닌 subject 는 전부 조용히 null 을 낸다. 그 외 subject 의 규약 위반 집계는 diff 를 보는 호출자가 한다
 * — vault 를 건드렸는지는 diff 를 봐야 알 수 있고, 커밋 객체엔 그 정보가 없다.
 *
 * 이름 유지: `build.entry-guard.test.mjs` 가 이 export 를 단언한다.
 */
export function parseCommitForFeed(
  commit: FeedCommitInput,
  stats?: FeedParseStats | null,
): ParsedFeedCommit | null {
  const sink = stats ?? { unpublishedFeedCommits: [], warnings: [] }
  const subject = commit.subject ?? ''
  const match = FEED_SUBJECT_RE.exec(subject)
  if (!match && subject.startsWith('feed:')) {
    sink.unpublishedFeedCommits?.push({ sha: commit.hash, subject })
  }
  if (!match) return null
  const [, capturedHeadline = ''] = match
  const headline = capturedHeadline.trim()
  if (!headline) return null

  const { articleBody, trailers } = extractTrailers(commit.body ?? '')
  const keywords = trailers.keywords
    ? trailers.keywords
        .split(',')
        .map((keyword) => keyword.trim())
        .filter(Boolean)
    : []

  let importance = 'normal'
  if (trailers.importance !== undefined) {
    const value = trailers.importance.trim().toLowerCase()
    if (IMPORTANCE.has(value)) importance = value
    else
      sink.warnings.push({
        reason: `Importance trailer enum 위반("${trailers.importance}")`,
        sha: commit.hash,
      })
  }

  return { articleBody, authorDate: commit.authorDate, hash: commit.hash, headline, importance, keywords } // prettier-ignore
}
