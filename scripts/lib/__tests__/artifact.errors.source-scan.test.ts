// @vitest-environment node
//
// 독자 전면 불신 `readArtifact()` 계약 중 소스를 직접 읽는 트립와이어(RD11)다.
// 커밋 픽스처로 독자 함수를 실행하는 RD0~RD10 은 `artifact.errors.test.ts` 에 있다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const HERE = path.dirname(fileURLToPath(import.meta.url))

/**
 * 트립와이어(RD11) 전용 — 소스를 **읽기만** 한다.
 *
 * **승계가 아니라 대체**다. 이전 앵커는 서빙 스크립트가 `readArtifact`를 배선해 단일 독자 경로를
 * 유지하는지 지켰다. 이제 feeds와 wiki 모두 아티팩트를 읽지 않아 그 배선은 사라졌고, 새 앵커는
 * `scripts/lib/artifact.ts`가 단일 독자 함수를 계속 export하는지 지킨다. 이 양성 앵커가 있어야 아래의 생성기
 * 호출·직접 파일 읽기 부재 단언이 「관련 코드를 전부 지우면 통과」하는 공허한 가드가 되지 않는다.
 */
const ARTIFACT_SOURCE = path.resolve(HERE, '..', 'artifact.ts')
const SERVING_SOURCES = {
  'feeds.ts': path.resolve(HERE, '..', '..', 'feeds.ts'),
  'wiki.ts': path.resolve(HERE, '..', '..', 'wiki.ts'),
}

describe('독자 함수 보존과 서빙 경로 부재 트립와이어 (RD11)', () => {
  it('RD11: `readArtifact` export는 남고 feeds·wiki는 생성기나 파일 읽기를 직접 호출하지 않는다', () => {
    const artifactSource = readFileSync(ARTIFACT_SOURCE, 'utf8')
    const feedsSource = readFileSync(SERVING_SOURCES['feeds.ts'], 'utf8')
    const wikiSource = readFileSync(SERVING_SOURCES['wiki.ts'], 'utf8')

    // 양성 앵커: 독자 함수 자체를 지워 아래 부재 단언만 공허하게 통과시키는 변경을 막는다.
    expect(artifactSource).toMatch(/^export function readArtifact\(/mu)

    // 🔴 부재 ①: 조회 경로가 **생성기를 부르지 않는다**. 부르면 판정·재생성이라는 두 번째 읽기
    //   경로가 서빙 안에 되살아나고, 그것이 정확히 이 phase 가 없애는 lazy 재생성이다.
    expect(feedsSource).not.toContain('runSummaryGenerator')
    expect(wikiSource).not.toContain('runSummaryGenerator')

    // 🔴 부재 ②: 아티팩트를 **손수** 읽지 않는다(옛 `readFreshCache`·`readMatchingReport` 부재
    //   단언의 승계). 직접 파일을 열면 "실패를 stale 로 접는" 규율이 두 곳에서 각자 살게 된다.
    expect(feedsSource).not.toContain('readFileSync')
    expect(wikiSource).not.toContain('readFileSync')
  })
})
