import path from 'node:path'
import { existsSync } from 'node:fs'

import { feedsArtifactPath } from '../lib/artifact.ts'
import { runFeedsGenerator, runSummaryGenerator } from '../lib/generator.ts'

import type { Env } from '../lib/cliEnv.ts'
import type { FeedsGeneratorResult, SummaryGeneratorResult } from '../lib/generator.ts'

export interface PrebuildOptions extends Omit<
  Parameters<typeof runFeedsGenerator>[0],
  'artifactPath' | 'env' | 'vault'
> {
  artifactPath?: string | undefined
  feedsArtifactPath?: string | undefined
}

export interface PrebuiltArtifacts extends SummaryGeneratorResult {
  feedsArtifactPath: string
  feedsPayload: FeedsGeneratorResult['payload']
}

export function summaryArtifactPath(vault: string, env: Env = 'dev'): string {
  return path.join(vault, 'cache', `summary.${env}.json`)
}

/**
 * **tmp vault 전용이다.** 실 repo 를 `vault` 로 주면 죽는다 — 이 함수는 러너 프로세스 안에서 git 을
 * 부르는데, `vitest.config.ts` 가 `GIT_CONFIG_GLOBAL=/dev/null` 로 git 설정을 격리하므로(의도된 격리)
 * 소유자가 러너와 다른 실 repo 에서는 `safe.directory` 예외를 못 봐 dubious ownership 으로 거부된다.
 * 실 repo 산출물이 필요하면 `safe.directory=*` 를 자식 env 로 주입하는 **CLI spawn** 을 써라
 * (`scripts/__tests__/cli.contract.test.ts` 의 `runCli` 기반 프리빌드가 그 형태다). tmp vault 사용처는 무해하다.
 */
export async function prebuildArtifacts(
  vault: string,
  env: Env = 'dev',
  options: PrebuildOptions = {},
): Promise<PrebuiltArtifacts> {
  const artifactPath = options.artifactPath ?? summaryArtifactPath(vault, env)
  const summary = await runSummaryGenerator({ ...options, artifactPath, env, vault })
  const feedsPath = options.feedsArtifactPath ?? feedsArtifactPath(vault, env)
  const feeds = await runFeedsGenerator({ ...options, artifactPath: feedsPath, env, vault })
  if (!existsSync(artifactPath)) {
    throw new Error(`summary 아티팩트 생성 실패: ${artifactPath}`)
  }
  if (!existsSync(feedsPath)) {
    throw new Error(`feeds 아티팩트 생성 실패: ${feedsPath}`)
  }
  return { ...summary, feedsArtifactPath: feedsPath, feedsPayload: feeds.payload }
}
