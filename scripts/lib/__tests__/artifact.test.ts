// @vitest-environment node
//
// 발행 아티팩트 계약: 경로·버전 (AR2·AR5·AR7)
//
// ★ AR1 의 함수는 공개 표면에 없으며, 경로·버전은 아래 케이스들이 검증한다.
//
// 경로 소유권과 공용 버전을 검증한다:
//   · AR1·AR5 — 경로 헬퍼와 `SCHEMA_VERSION` 의 공개 표면을 검증한다.
//   · AR2 — 방지하는 동작: `summary.ts` 가 `path.join(vaultDir, 'cache',
//     'summary.json')` 으로 경로를 **직접 조립**한다 → 경로 리터럴의 거처가 생성기다.
//   · AR7 — **pair(지금도 green)**. 3 페이로드 공용 `SCHEMA_VERSION` 을 쪼개지 못하게 하는 못이다.
//   AR2 는 소스 텍스트를 읽으므로 `artifact.source-scan.test.ts` 에 있다.
//
// 왜 `cache/` 의 파일이 "캐시" 가 아니라 **발행 아티팩트**인가(R3): 이번 phase 가 처음으로 **CLI 를
//   우회해 파일을 직접 읽는 소비자**를 만든다. Track B 가 "캐시는 생산자 사적 자산" 을 근거로 반대했고,
//   사용자 결정(파일 그대로 서빙)을 유지하는 **대가로 계약 3요소를 값으로 치른다**:
//     (a) `schemaVersion` + 미지 버전 거동  (b) **경로는 단일 선언에서 파생**
//     (c) 독자 전면 불신(→ `scripts/lib/__tests__/artifact.errors.test.ts`)
import { describe, expect, it } from 'vitest'

import { buildBody, buildFeeds, buildSummary } from '../payloads.ts'

// 모듈 로드 실패가 파일 전체를 죽이는 collection error 가 되지 않게 지연 import 로 붙든다.
async function loadArtifact() {
  try {
    return await import('../artifact.ts')
  } catch (error) {
    return { __loadError: error instanceof Error ? error.message : String(error) }
  }
}
const loaded = await loadArtifact()

function artifact() {
  if ('__loadError' in loaded) {
    throw new Error(
      `[RED] scripts/lib/artifact.ts 가 아직 없다 (P4 Task 3 미구현): ${loaded.__loadError}`,
    )
  }
  return loaded
}

// ★ AR1 이 확인하던 summary 아티팩트 좌표는 생성 CLI가 소유한다.
//   AR1 은 `artifactPath(vaultDir, env)` 의 env 분리 성질을 물었는데, 그 함수가 사라졌다: summary
//   summary 아티팩트 좌표는 생성 CLI의 `--out`이 소유하고, wiki CLI는 파일을 직접 읽어 그 좌표를
//   알지 못한다. 케이스를 남겨 둘 대상 자체가 없으므로 약화가 아니라 소멸이다. 살아남은 두 헬퍼(`feedsArtifactPath` ·
//   `reportPath`)의 같은 성질은 **PL9**(`artifactPaths.build.test.ts`)가 정확 형태로 물고,
//   `cache/summary.<env>.json` 이라는 슬롯 형태는 PL9 의 비충돌 단언과 README `contract:artifacts`
//   표(`PT1`)가 함께 진다.

describe('artifact 모듈 표면 — 경로·버전만 남는다 (AR5 · 🟩flip)', () => {
  it('AR5: 살아남은 경로 헬퍼 2종과 `SCHEMA_VERSION` 을 내보내고 제거된 심볼은 없다', () => {
    const module = artifact()
    const removed = ['ARTIFACT_', 'PRO', 'DUCER'].join('')
    // ★ `artifactPath` 는 **표면에 없다**. 긍정형 열거를 제공되는 export 로
    //   재조준하고, 사라진 것은 아래 부재 축이 문다(둘이 함께 있어야 「전부 지워도 통과」가 막힌다).
    const gone = ['artifact', 'Path'].join('')

    expect(typeof module.feedsArtifactPath).toBe('function')
    expect(typeof module.reportPath).toBe('function')
    expect(module.SCHEMA_VERSION).toBe(1)
    expect(module).not.toHaveProperty(removed)
    expect(module).not.toHaveProperty(gone)
  })
})

describe('SCHEMA_VERSION — 3 페이로드 공용 (AR7 · 🟢pair)', () => {
  it('AR7: `buildSummary`·`buildFeeds`·`buildBody` 의 schemaVersion 이 **서로 같다**', () => {
    // ★ 페이로드별 버전 분리 금지. 쪼개면 소비자 `src/api/news.ts` 의 `sameGeneration` 이
    //   영원히 false 가 되고 `WikiDataProvider` 부팅 게이트가 통째로 막힌다 — 화면이 죽는데 테스트는
    //   전부 green 인 상태가 만들어진다. 값 자체(1→2)는 AR6 이 문다.
    const summary = buildSummary({
      docs: [],
      env: 'dev',
      generatedAt: '2026-07-27T00:00:00.000Z',
      sourceCommit: '9a1b2c3d4e5f60718293a4b5c6d7e8f901234567',
      tags: {},
      tree: [],
    })
    const feeds = buildFeeds({
      env: 'dev',
      generatedAt: '2026-07-27T00:00:00.000Z',
      items: [],
      sourceCommit: '9a1b2c3d4e5f60718293a4b5c6d7e8f901234567',
    })
    const body = buildBody({
      docs: [],
      sourceCommit: '9a1b2c3d4e5f60718293a4b5c6d7e8f901234567',
    })

    expect(
      Number.isFinite(summary.schemaVersion) &&
        Math.trunc(summary.schemaVersion) === summary.schemaVersion,
    ).toBe(true)
    expect([feeds.schemaVersion, body.schemaVersion]).toEqual([
      summary.schemaVersion,
      summary.schemaVersion,
    ])
  })
})
