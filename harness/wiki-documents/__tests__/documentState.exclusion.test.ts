// 문서 검사 정책의 정상·위반 회귀. 실제 wiki 대신 격리 fixture를 사용한다.

import { fileURLToPath } from 'node:url'

import { afterAll, describe, expect, it } from 'vitest'

import { parseVault } from '#scripts/lib/parseVault'
import { collectHeadDocuments } from '#scripts/lib/headState'
import { makeGitRunner, memoizeGitRunner } from '#scripts/lib/git'
import { auditHeadDocState } from '../documentState.ts'
import type { Env } from '#scripts/lib/cliEnv'
import type { ParsedVault } from '#scripts/lib/parseVault'
import type { FeedItem, SummaryDoc, SummaryTreeNode } from '#scripts/lib/payloads'

import { cleanup } from '#scripts/test-utils/tmpGitVault'
import { assertError, assertObjectRecord, readFirst } from '#scripts/test-utils/payloadBuilders'
import type { HeadDocExclusion } from '#scripts/lib/headState'

import {
  CONTROL_FEED_TITLE,
  CONTROL_TAG,
  ID_A,
  ID_DUP,
  seedCleanVault,
  seedPollutedVault,
  seedStrayVault,
  STRAY_PATH,
  TWIN_A_PATH,
  TWIN_B_PATH,
  TWIN_FEED_TITLE,
  TWIN_TAG,
} from '#scripts/test-utils/pollutedVault'

const SCHEMA_DIR = fileURLToPath(new URL('../../../scripts/schema/', import.meta.url))

const tmps: string[] = []

afterAll(() => {
  cleanup(...tmps)
})

// POLLUTED-BASE 는 이 파일의 7 케이스가 공유한다(시딩 = git 커밋 5회). env 별로 **한 번만** 파싱하고
//   결과(또는 throw)를 값으로 붙들어 케이스마다 되던진다 — 9p spawn 비용을 줄이면서 각 케이스의
//   실패 원인은 그대로 보인다.
const polluted = seedPollutedVault()

tmps.push(polluted.vault)

interface ParseOutcome {
  error?: unknown
  value?: ParsedVault | undefined
}

const parsedCache = new Map<string, ParseOutcome>()

interface ParsedWithExclusions extends ParsedVault {
  stats: ParsedVault['stats'] & { excluded: readonly HeadDocExclusion[] }
}

function assertParsedExclusions(value: ParsedVault): asserts value is ParsedWithExclusions {
  if (value.stats.excluded === undefined) throw new Error('문서 제외 검사 결과가 없다')
}

function parseOnce(vault: string, env: Env) {
  const key = `${vault}\0${env}`
  if (!parsedCache.has(key)) {
    try {
      const runGit = memoizeGitRunner(makeGitRunner(vault))
      const headState = auditHeadDocState(collectHeadDocuments(vault), env, {
        runGit,
        schemaDir: SCHEMA_DIR,
      })
      parsedCache.set(key, { value: parseVault(vault, env, { runGit, headState }) })
    } catch (error) {
      parsedCache.set(key, { error })
    }
  }
  const outcome = parsedCache.get(key)
  if (outcome === undefined) throw new Error('파싱 캐시 결과가 없다')
  return outcome
}

function mustParse(vault: string, env: Env) {
  const outcome = parseOnce(vault, env)
  if ('error' in outcome) {
    assertError(outcome.error)
    throw new Error(
      `[RED] parseVault 가 아직 throw 한다 — 판정이 doc-gate 로 옮겨지지 않았다 (P3 Task 1~3 미구현): ${outcome.error.message}`,
    )
  }
  const { value } = outcome
  if (value === undefined) throw new Error('파싱 성공 결과가 없다')
  assertParsedExclusions(value)
  return value
}

const idsOf = (docs: readonly Pick<SummaryDoc, 'id'>[]) => docs.map((doc) => doc.id)

const titlesOf = (items: readonly Pick<FeedItem, 'title'>[]) => items.map((item) => item.title)

/** tree 를 평탄화해 등장하는 모든 문서 id 를 모은다(폴더 깊이에 무관하게 "유령 노드" 를 잡는다). */
function treeIds(nodes: readonly SummaryTreeNode[]): string[] {
  const out = []
  for (const node of nodes) {
    out.push(...node.docs, ...treeIds(node.children))
  }
  return out
}

describe('제외 전파 — 파싱이 죽지 않고 사유를 값으로 낸다 )', () => {
  it('PG1: POLLUTED-BASE 파싱이 throw 하지 않고 `stats.excluded` 가 DUPLICATE_ID 2건이다', () => {
    const { stats, wire } = mustParse(polluted.vault, 'dev')

    // 앵커: 픽스처가 통째로 빈 게 아니다 — 대조군이 실제로 파싱됐다.
    expect(idsOf(wire.docs)).toContain(ID_A)

    expect(stats.excluded).toHaveLength(2)
    expect(stats.excluded.map((entry) => entry.reasonCode)).toEqual([
      'DUPLICATE_ID',
      'DUPLICATE_ID',
    ])
    expect(stats.excluded.map((entry) => entry.path).toSorted()).toEqual([TWIN_A_PATH, TWIN_B_PATH])
  })
})

describe('제외 전파 — 유령 노드 금지', () => {
  it('PG2: 제외 문서 2건이 docs·tree·tags **세 곳 모두**에서 부재한다', () => {
    // ★ "유령 노드 금지". 세 곳을 **각각** 단언한다 — `tree` 만 빼먹는 구현이 흔하다.
    //   각 단언은 **대조군 존재/제외 부재의 쌍**이다(대칭). 앵커 없이 부재만 보면 payload 가 통째로
    //   빈 픽스처에서 공허 통과한다(WCV4 형).
    const { wire } = mustParse(polluted.vault, 'dev')

    expect(idsOf(wire.docs)).toContain(ID_A)
    expect(idsOf(wire.docs)).not.toContain(ID_DUP)

    expect(treeIds(wire.tree)).toContain(ID_A)
    expect(treeIds(wire.tree)).not.toContain(ID_DUP)

    expect(wire.tags[CONTROL_TAG]).toContain(ID_A)
    expect(wire.tags[TWIN_TAG] ?? []).not.toContain(ID_DUP)
  })
})

describe('제외 전파 — 피드는 읽은 id 를 그대로 싣는다', () => {
  it('PG3: 제외 문서를 가리킨 피드가 **생존**하고 그 `docs` 가 제외 문서의 id 를 싣는다', () => {
    const { wire } = mustParse(polluted.vault, 'dev')

    // 앵커: 부재가 아니라 **존재**를 먼저 본다 — 이 케이스의 주장은 "살아 있다" 이다.
    expect(titlesOf(wire.items)).toContain(TWIN_FEED_TITLE)
    expect(titlesOf(wire.items)).toContain(CONTROL_FEED_TITLE)

    // 피드는 문서 상태(제외)를 판정하지 않는다 — 읽은 id 를 그대로 싣고, 숨기는 일은 summary 가 맡는다.
    const twin = wire.items.find((item) => item.title === TWIN_FEED_TITLE)
    assertObjectRecord(twin)
    expect(twin.docs).toEqual([{ id: ID_DUP }])
    expect(idsOf(wire.docs)).not.toContain(ID_DUP)
  })

  it('PG4: 피드가 실은 id 가 `stats.excluded` 의 진단(경로·사유)과 id 로 이어진다', () => {
    // 피드 참조에서 제외 진단을 찾을 수 있어야 "왜 이 참조가 summary 에 없는가" 를 설명할 수 있다.
    //   이전의 `invalidExcludedRefs` 가 하던 관측을, 피드가 실은 id 와 제외 진단의 id 를 맞대는 것으로 대신한다.
    const { stats, wire } = mustParse(polluted.vault, 'dev')

    const twin = wire.items.find((item) => item.title === TWIN_FEED_TITLE)
    assertObjectRecord(twin)
    const carried = readFirst(twin.docs).id
    const diagnostics = stats.excluded.filter((entry) => entry.id === carried)

    expect(diagnostics.map((entry) => entry.path).toSorted()).toEqual([TWIN_A_PATH, TWIN_B_PATH])
    expect(diagnostics.map((entry) => entry.reasonCode)).toEqual(['DUPLICATE_ID', 'DUPLICATE_ID'])
  })

  it('PG5: `env:"prod"` 에서도 같은 피드 집합이 나온다 (피드는 env 를 타지 않는다)', () => {
    const dev = mustParse(polluted.vault, 'dev')
    const prod = mustParse(polluted.vault, 'prod')

    expect(titlesOf(dev.wire.items).toSorted()).toEqual(
      [CONTROL_FEED_TITLE, TWIN_FEED_TITLE].toSorted(),
    )
    expect(titlesOf(prod.wire.items).toSorted()).toEqual(titlesOf(dev.wire.items).toSorted())
    expect(prod.wire.items).toEqual(dev.wire.items)
  })
})

describe('제외 전파 — 진단 좌표 보존', () => {
  it('PG7: stray 문서(id 를 읽을 수 없는 문서)만 가리킨 피드는 드랍되고 제외 진단은 남는다', () => {
    // frontmatter 가 없는 문서는 마지막 존재 커밋에서도 id 를 읽을 수 없어, 문서 id 가 0건인 피드는
    //   드랍된다. 문서 쪽 진단(`excluded` 의 INVALID_FRONTMATTER 와 경로)은 그대로 남는다.
    const stray = seedStrayVault()
    tmps.push(stray.vault)

    const { stats, wire } = mustParse(stray.vault, 'dev')

    expect(wire.items).toEqual([])
    expect(stats.excluded.map((entry) => entry.reasonCode)).toEqual(['INVALID_FRONTMATTER'])
    expect(readFirst(stats.excluded).path).toBe(STRAY_PATH)
  })
})

describe('제외 전파 — 과잉 제외 가드 (PG8 · 대조군 vault)', () => {
  it('PG8: 오염 0건 vault 에서는 `stats.excluded` 가 비고 items 가 베이스라인 그대로다', () => {
    // ★ 제외 모델이 **정상 문서를 갉아먹지 않는다**. §8.1 실 vault 판정(항목 1·2)의 헤르메틱 대응물이다
    //   — 실 vault 수치가 흔들리면 "PG8 이 왜 통과했는가" 를 함께 조사하라.
    const clean = seedCleanVault()
    tmps.push(clean.vault)

    const { stats, wire } = mustParse(clean.vault, 'dev')

    expect(idsOf(wire.docs)).toContain(ID_A) // 앵커: 픽스처가 비지 않았다
    expect(wire.docs).toHaveLength(3)
    expect(titlesOf(wire.items)).toEqual([CONTROL_FEED_TITLE])
    expect(readFirst(wire.items).docs).toEqual([{ id: ID_A }])
    expect(stats.excluded).toEqual([])
  })
})
