// @vitest-environment node
//
// P5 REFACTOR — 3 엔드포인트 CLI(summary/feeds/wiki) 얇은 셸 smoke (구 wiki-serve.smoke → 3파일 분리 반영).
//
// 얇은 셸이라 로직은 endpoints 가 갖는다 — 이 smoke 는 각 CLI 의 argv 파싱·출력·에러 경로만 실 git
//   시딩으로 1회 태워 "셸이 실제로 돈다"를 고정한다(0% 커버리지 → 셸 분기 커버).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { fileURLToPath } from 'node:url'
import path from 'node:path'

import { prebuildArtifacts } from '../test-utils/prebuildArtifacts.ts'
import { cleanup, commit, feedCommit, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'
import { main as feedsMain } from '../feeds.ts'
import { main as summaryMain } from '../summary.ts'
import { main as wikiMain } from '../wiki.ts'
import {
  assertDocRecordsPayload,
  assertItemRecordsPayload,
  assertObjectRecord,
} from '../test-utils/payloadBuilders.ts'

const ID_A = '0192a000-0000-7000-8000-0000000000aa'
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
// 실제 67문서 vault 탐색은 단독 실행에서도 summary 56s·feeds 38s였다.
// 임시 vault의 기본 제한은 유지하고, 아래 두 실제 저장소 검사에만 적용한다.
const REAL_VAULT_TIMEOUT = 120_000

/** active 문서 1 + 그 문서를 가리키는 feed 1 (post-D1 — blob 에 id 존재). */
function seed() {
  const vault = initVault()
  writeDoc(vault, 'company/삼성', { id: ID_A })
  commit(vault, 'chore: 삼성 생성')
  writeDoc(vault, 'company/삼성', { body: '## 정의\n\n갱신.\n', id: ID_A })
  feedCommit(vault, { date: '2026-01-05T00:00:00Z', subject: '삼성 소식' })
  return vault
}

/** main 이 process.stdout.write 로 낸 JSON 문자열을 캡처한다. */
async function run(
  main: (argv: readonly string[]) => void | Promise<void>,
  argv: readonly string[],
) {
  const chunks: (string | Uint8Array)[] = []
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    chunks.push(chunk)
    return true
  })
  try {
    await main(argv)
  } finally {
    spy.mockRestore()
  }
  return chunks.join('')
}

// D3: --vault 누락 시 기본값 = REPO_ROOT(실 repo). vitest 의 GIT_CONFIG_GLOBAL=/dev/null 로 전역
//   safe.directory 예외가 사라져 9p/컨테이너에서 실 repo git 이 dubious-ownership 로 죽으므로 주입한다
//   (build.uuidv7-e2e 관례). tmp vault 케이스엔 무해.
const SAVED_GIT_ENV: Record<string, string | undefined> = {}
// REPO_ROOT 를 기본 vault 로 쓰는 summary·feeds arm 의 git 소유권 방어만 남긴다. wiki 는 이제
//   `--file` 로 tmp vault 문서를 직접 읽으므로 실 저장소 프리빌드 산출물을 소비하지 않는다.
beforeAll(() => {
  for (const [k, v] of [
    ['GIT_CONFIG_COUNT', '1'],
    ['GIT_CONFIG_KEY_0', 'safe.directory'],
    ['GIT_CONFIG_VALUE_0', REPO_ROOT],
  ] satisfies [string, string][]) {
    SAVED_GIT_ENV[k] = process.env[k]
    process.env[k] = v
  }
})
afterAll(() => {
  for (const [k, v] of Object.entries(SAVED_GIT_ENV)) {
    if (v === undefined) Reflect.deleteProperty(process.env, k)
    else process.env[k] = v
  }
})

let vault: string
beforeEach(async () => {
  vault = seed()
  await prebuildArtifacts(vault, 'dev')
})
afterEach(() => {
  cleanup(vault)
})

describe('summary.ts CLI smoke', () => {
  it('summary → 유효 JSON(docs 에 문서 포함)', async () => {
    const json: unknown = JSON.parse(await run(summaryMain, ['--vault', vault, '--env', 'dev']))
    assertDocRecordsPayload(json)

    expect(Array.isArray(json.docs)).toBe(true)
    expect(json.docs.some((doc) => doc.id === ID_A)).toBe(true)
  })

  it(
    '--vault 누락 → 기본값 REPO_ROOT 로 실행(throw 안 함 — D3)',
    { timeout: REAL_VAULT_TIMEOUT },
    async () => {
      const json: unknown = JSON.parse(await run(summaryMain, ['--env', 'dev']))
      assertDocRecordsPayload(json)
      expect(Array.isArray(json.docs)).toBe(true)
      expect(json.docs.length).toBeGreaterThan(0)
    },
  )
})

describe('feeds.ts CLI smoke', () => {
  it('feeds → 유효 JSON(items 에 그 피드)', async () => {
    const json: unknown = JSON.parse(
      await run(feedsMain, ['--vault', vault, '--env', 'dev', '--count', '5']),
    )
    assertItemRecordsPayload(json)

    expect(Array.isArray(json.items)).toBe(true)
    expect(json.items.map((item) => item.title)).toContain('삼성 소식')
  })

  it(
    '--vault 누락 → 기본값 REPO_ROOT 로 실행(throw 안 함 — D3)',
    { timeout: REAL_VAULT_TIMEOUT },
    async () => {
      const json: unknown = JSON.parse(await run(feedsMain, ['--env', 'dev', '--count', '5']))
      assertItemRecordsPayload(json)
      expect(Array.isArray(json.items)).toBe(true)
    },
  )
})

describe('wiki.ts CLI smoke', () => {
  // 옛 「없는 path → null」 명부 조회와 「`--vault` 누락 → 기본값」은 그 개념이 사라졌고,
  // 「`--summary` 누락 → exit 2」의 인자 오류 분담은 `wiki.file-arg.test.mjs` C-2가 이어받았다.
  it('wiki --file → 정확한 3키 JSON과 문서 본문', async () => {
    const file = path.join(vault, 'wiki', 'company', '삼성.md')
    const json: unknown = JSON.parse(await run(wikiMain, ['--file', file]))
    assertObjectRecord(json)

    expect(Object.keys(json).toSorted()).toEqual(['md', 'meta', 'status'])
    expect(json.md).toContain('갱신.')
  })
})
