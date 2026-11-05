import { parseVault } from '../lib/parseVault.ts'
import { buildBody, buildFeeds, buildSummary } from '../lib/payloads.ts'

import type { Env } from '../lib/cliEnv.ts'
import type { ParsedVault } from '../lib/parseVault.ts'
import type { BodyPayload, FeedsPagePayload, SummaryPayload } from '../lib/payloads.ts'

export interface VaultPayloadOptions {
  vault: string
  env?: Env | undefined
}

export interface VaultPayloads {
  body: BodyPayload
  feeds: FeedsPagePayload
  stats: ParsedVault['stats']
  summary: SummaryPayload
}

/** 공통 파싱의 결과를 공개 wire 빌더로 투영한다. 감사나 파일 쓰기는 하지 않는다. */
export function parsePayloads({ vault, env = 'prod' }: VaultPayloadOptions): VaultPayloads {
  const { stats, wire } = parseVault(vault, env)
  return {
    body: buildBody({ docs: wire.bodies, sourceCommit: wire.sourceCommit }),
    feeds: {
      ...buildFeeds({
        env,
        generatedAt: wire.generatedAt,
        items: wire.items,
        sourceCommit: wire.sourceCommit,
      }),
      nextCursor: null,
    },
    stats,
    summary: buildSummary({ ...wire, env }),
  }
}
