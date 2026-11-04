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

  for (const ref of refs ?? []) {
    if (ref.id !== null && ref.id !== undefined) {
      if (!seen.has(ref.id)) {
        seen.add(ref.id)
        docs.push({ id: ref.id })
      }
      continue
    }
    if (ref.reason === 'deleted') counters.deleted += 1
    else if (ref.reason === 'draft-excluded') counters.draftExcluded += 1
    else if (ref.reason === 'invalid-excluded') counters.invalidExcluded += 1
    else if (ref.reason === 'unresolved') counters.unresolved += 1
  }

  let feedSurvives: boolean
  if (docs.length > 0) feedSurvives = true
  else if (importance === 'fix') feedSurvives = false
  else if (counters.draftExcluded > 0) feedSurvives = false
  else if (counters.unresolved > 0) feedSurvives = false
  else feedSurvives = true

  return { counters, docs, feedSurvives }
}
