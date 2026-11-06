export const FEED_REF_REASONS = [
  'deleted',
  'draft-excluded',
  'invalid-excluded',
  'unresolved',
] as const

export type FeedRefReason = (typeof FEED_REF_REASONS)[number]

export interface FeedSurvivalRef {
  id?: string | null | undefined
  reason?: FeedRefReason | null | undefined
}

interface FeedSurvivalInput {
  importance: string
  refs?: readonly FeedSurvivalRef[] | null | undefined
}

interface FeedSurvivalCounters {
  deleted: number
  draftExcluded: number
  invalidExcluded: number
  unresolved: number
}

export interface FeedSurvivalResult {
  counters: FeedSurvivalCounters
  docs: { id: string }[]
  feedSurvives: boolean
}

export function judgeFeedSurvival({ importance, refs }: FeedSurvivalInput): FeedSurvivalResult {
  const counters = { deleted: 0, draftExcluded: 0, invalidExcluded: 0, unresolved: 0 }
  const seen = new Set<string>()
  const docs: { id: string }[] = []

  const references = refs ?? []
  for (const ref of references) {
    if (ref.id !== null && ref.id !== undefined) {
      if (!seen.has(ref.id)) {
        seen.add(ref.id)
        docs.push({ id: ref.id })
      }
      continue
    }
    countReason(counters, ref.reason)
  }

  const feedSurvives =
    docs.length > 0 ||
    !(importance === 'fix' || counters.draftExcluded > 0 || counters.unresolved > 0)

  return { counters, docs, feedSurvives }
}

function countReason(counters: FeedSurvivalCounters, reason: FeedSurvivalRef['reason']): void {
  switch (reason) {
    case 'deleted': {
      counters.deleted += 1
      break
    }
    case 'draft-excluded': {
      counters.draftExcluded += 1
      break
    }
    case 'invalid-excluded': {
      counters.invalidExcluded += 1
      break
    }
    case 'unresolved': {
      counters.unresolved += 1
      break
    }
  }
}
