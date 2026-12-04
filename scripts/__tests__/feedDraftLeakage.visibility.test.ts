// @vitest-environment node
//
// ⚠️ **이 파일은 전 스위트에서 함께 실행하는 누출 가드다.**
//
// draft 문서 누출 가드 (FDL1~FDL3)
//
// 피드는 환경을 모르고 draft 문서를 가리킨 피드도 그 문서의 id 를 그대로 싣는다. 그래서 예제(draft)
//   뉴스가 상용으로 새지 않으려면 **소비자가 피드의 문서 id 를 summary(prod) 와 대조해 숨길 수 있어야**
//   한다. 이 가드는 그 전제 — draft 문서의 id 가 summary(prod) 에는 없고 summary(dev) 에는 있다 — 를
//   지킨다. summary 가 draft 를 prod 에 내보내면 소비자가 숨길 근거가 사라진다.
//
// 왜 두 겹인가: **헤르메틱(FDL1)은 *규칙*의 성질을, 실 vault(FDL2·FDL3)는 *예제 데이터*의 성질을 잡는다.**
//   둘 다 필요하다 — 규칙이 맞아도 예제가 새면 상용에 뉴스가 뜨고, 예제가 안 새도 규칙이 틀리면
//   미래 데이터가 샌다.
//
// 케이스별 검증 대상:
//   FDL1 — 전량 draft vault 에서 스키마 위반 id 를 가진 draft 도 피드가 그 id 를 싣고, summary(prod)
//         에는 문서가 하나도 없다(전부 숨는다).
//   FDL2·FDL3 — 실 vault 의 draft 유래 피드 4건이 각자 문서 id 를 싣고, 그 id 가 summary(dev) 에는 있고
//         summary(prod) 에는 **하나도** 없다.
//
// 개수만 세지 않는다: **신원**을 본다. "1건이긴 한데 엉뚱한 1건" 을 잡으려면
//   title 을 봐야 한다.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, describe, expect, it, vi } from 'vitest'

import { makeGitRunner } from '../lib/git.ts'
import { parseVault } from '../lib/parseVault.ts'
import { feedDocIdMismatches, feedDocIdOracle } from '../test-utils/feedDocIdOracle.ts'
import { walkFeeds } from '../test-utils/walkFeeds.ts'
import { cleanup, commit, feedCommit, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'
import { BAD_ID, ID_A, ID_B, T1, T2, T3 } from '../test-utils/pollutedVault.ts'
import type { FeedItem } from '../lib/payloads.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
/** sas-wiki 리포 루트 — `scripts/__tests__` 의 두 단계 위. cwd 무관(import.meta.url 파생). */
const REPO_ROOT = path.resolve(HERE, '..', '..')

const titlesOf = (items: readonly FeedItem[]) => items.map((item) => item.title)
const feedDocIds = (items: readonly FeedItem[]) =>
  items.flatMap((item) => item.docs.map((doc) => doc.id))

/** 실 vault 의 draft 문서를 가리키며 id 가 읽히는 `feed:` 커밋 4건 — 그 id 는 summary(prod) 에 **하나도** 없어야 한다. */
const DRAFT_BACKED_TITLES = [
  '삼성전자 거래소 정보 정정',
  '온디바이스 AI, 스마트폰 탑재 확대',
  'SK하이닉스·삼성전자, HBM 공급 계약 체결',
  '삼성전자, HBM3E 12단 양산 승인',
]

/**
 * 실 vault 에서 가리킨 경로의 id 를 읽을 수 없어 **피드째 드랍**되는 `feed:` 커밋 2건.
 * HBM4 로드맵은 id 부여 이전에 만들어져 옮겨진 문서를, 폐기예정 메모는 id 가 한 번도 없던 삭제 문서를 가리킨다.
 * 실을 문서 id 가 0건이라 피드에 나오지 않는다.
 */
const UNRESOLVED_TITLES = ['HBM4 로드맵 갱신', '폐기예정 메모 관련 소식']

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

describe('draft 문서 누출 가드 — 헤르메틱 (FDL1)', () => {
  it('FDL1: 전량 draft vault 의 피드 3건은 id 를 싣고(스키마 위반 id 포함) summary(prod) 에는 문서가 없다', () => {
    // 세 문서가 전부 `wiki/dev/`(draft)이고 그중 하나는 id 가 UUIDv7 이 아니다. 피드는 문서 상태를
    //   판정하지 않으므로 깨진 id 도 읽은 그대로 싣는다. 숨기는 일은 summary(prod) 와의 대조가 맡는다.
    const vault = initVault()
    tmps.push(vault)

    writeDoc(vault, 'dev/실험1', { id: ID_A, wikiRoot: 'wiki' })
    writeDoc(vault, 'dev/실험2', { id: ID_B, wikiRoot: 'wiki' })
    writeDoc(vault, 'dev/실험3', { id: BAD_ID, wikiRoot: 'wiki' }) // ← 스키마 위반 draft
    commit(vault, 'chore: 초기 draft 문서 3건')

    writeDoc(vault, 'dev/실험1', { body: '## 정의\n\n갱신1.\n', id: ID_A, wikiRoot: 'wiki' })
    feedCommit(vault, { date: T1, subject: '실험1 소식' })
    writeDoc(vault, 'dev/실험2', { body: '## 정의\n\n갱신2.\n', id: ID_B, wikiRoot: 'wiki' })
    feedCommit(vault, { date: T2, subject: '실험2 소식' })
    writeDoc(vault, 'dev/실험3', { body: '## 정의\n\n갱신3.\n', id: BAD_ID, wikiRoot: 'wiki' })
    feedCommit(vault, { date: T3, subject: '실험3 소식' })

    const items = walkFeeds(vault, { count: 50 })

    // ★ 위험 실재 앵커: 피드 3건과 각자의 id 가 **먼저**다 — 픽스처가 비어 있었다면 아래 "summary(prod)
    //   에 없다" 는 공허하게 참이 된다.
    expect(Object.fromEntries(items.map((item) => [item.title, feedDocIds([item])]))).toEqual({
      '실험1 소식': [ID_A],
      '실험2 소식': [ID_B],
      '실험3 소식': [BAD_ID],
    })

    const prodDocIds = parseVault(vault, 'prod').wire.docs.map((doc) => doc.id)
    const devDocIds = parseVault(vault, 'dev').wire.docs.map((doc) => doc.id)

    expect(prodDocIds).toEqual([])
    expect(devDocIds).toEqual(expect.arrayContaining([ID_A, ID_B]))
  })
})

/**
 * 실 vault(= 이 리포 자신)를 읽을 때만 필요한 git 환경 보정.
 *
 * `vitest.config.ts` 가 `GIT_CONFIG_GLOBAL=/dev/null` 을 걸어 개발자 `~/.gitconfig` 누출을 막는다
 * (헤르메틱 픽스처에는 옳다). 그런데 이 리포는 컨테이너와 호스트가 소유자 uid 가 다른 공유 마운트라,
 * 전역 config 를 끊으면 `safe.directory` 예외까지 사라져 `git rev-list` 가 *dubious ownership* 로
 * 죽는다 — **테스트가 겨냥한 실패가 아니다**. env 기반 config 로 그 한 줄만 되살린다.
 */
function withSafeDirectory<T>(run: () => T) {
  vi.stubEnv('GIT_CONFIG_COUNT', '1')
  vi.stubEnv('GIT_CONFIG_KEY_0', 'safe.directory')
  vi.stubEnv('GIT_CONFIG_VALUE_0', REPO_ROOT)
  return run()
}

/**
 * 실 vault 를 **전량 훑는** 두 케이스만 적용한다. 67문서로 확장한 저장소에서
 * 전체 테스트를 순차 실행했을 때 FDL3가 125.2s로 기존 120s 제한을 넘었다.
 * dev·prod 탐색을 모두 수행하는 작업량을 반영하며 전역 testTimeout은 유지한다.
 */
const REAL_VAULT_WALK_TIMEOUT = 180_000

/**
 * 피드 건수 — **리터럴로 박지 않고 신원 목록에서 유도**한다(vault 히스토리 하드결합 금지).
 * `scripts/__tests__/feedVisibility.visibility.test.ts` 의 `EXPECTED_FEED_COUNT`(LK2)와 같은 처분이다 — shallow clone·
 * 기능 브랜치에서 이 실 vault 의 커밋 개수 자체가 달라져도, 신원 목록(위 상수)이 바뀌지 않는 한
 * 이 기대값은 함께 움직인다.
 */
const EXPECTED_FEED_COUNT = DRAFT_BACKED_TITLES.length // draft 유래 4(id 미해석 2건은 피드째 드랍)

describe('draft 문서 누출 가드 — 실 vault 신원 고정 (FDL2·FDL3 · pin)', () => {
  it(
    'FDL2: 피드는 draft 유래 신원 전건이고 각자 문서 id 를 싣는다. id 미해석 2건은 드랍된다',
    { timeout: REAL_VAULT_WALK_TIMEOUT },
    () => {
      const feedItems = withSafeDirectory(() => walkFeeds(REPO_ROOT, { count: 50 }))

      // ★ 앵커: 건수가 신원 목록과 맞아야 한다(실 vault 가 비지 않았다). 진단 메시지가
      //   "예제 데이터가 바뀌었다" 와 "누출됐다" 를 가른다 — 실패 원인을 좁힌다.
      expect(
        feedItems,
        `피드 건수가 신원 목록(${String(EXPECTED_FEED_COUNT)}건)과 다르다 — 예제 vault 내용이 바뀌었을 수 있다`,
      ).toHaveLength(EXPECTED_FEED_COUNT)
      expect(
        titlesOf(feedItems),
        '피드가 draft 유래 신원 목록 그대로가 아니다 — 예제 vault 내용이 바뀌었을 수 있다',
      ).toEqual(expect.arrayContaining(DRAFT_BACKED_TITLES))
      for (const item of feedItems) {
        expect(item.docs.length, `"${item.title}" 이 문서 id 를 싣지 않았다`).toBeGreaterThan(0)
      }
      // ★ 피드 id → 문서 id 대응: Git 이력에서 독립으로 다시 계산한 오라클과 피드마다 맞댄다.
      //   제목만 보면 한 피드의 참조를 다른 draft 문서 id 로 바꿔도 통과한다.
      const oracle = withSafeDirectory(() => feedDocIdOracle(makeGitRunner(REPO_ROOT)))
      expect(feedDocIdMismatches(feedItems, oracle)).toEqual([])
      expect(oracle.size, '오라클이 비어 있다').toBe(EXPECTED_FEED_COUNT)
      // id 를 읽을 수 없는 피드는 실을 문서가 0건이라 드랍된다.
      for (const title of UNRESOLVED_TITLES) {
        expect(titlesOf(feedItems), `id 미해석 신원 "${title}" 이 남았다`).not.toContain(title)
      }
    },
  )

  it(
    'FDL3: 실 vault 의 draft 유래 피드 문서 id 가 summary(dev) 에는 전부 있고 summary(prod) 에는 **하나도** 없다',
    { timeout: REAL_VAULT_WALK_TIMEOUT },
    () => {
      // ★ summary(prod) 가 draft 문서를 내보내면 소비자가 피드를 숨길 근거가 사라져 예제 뉴스 4건이
      //   상용으로 샌다. 앵커는 summary(dev) 다 — 부재 단언 앞에 그 문서들이 실재함을 먼저 세운다.
      const { dev, prod } = withSafeDirectory(() => ({
        dev: parseVault(REPO_ROOT, 'dev'),
        prod: parseVault(REPO_ROOT, 'prod'),
      }))
      const draftItems = prod.wire.items.filter((item) => DRAFT_BACKED_TITLES.includes(item.title))
      const draftIds = feedDocIds(draftItems)
      // ★ 피드 id → 문서 id 대응도 오라클과 맞댄다(어느 draft 문서를 가리키는지까지 본다).
      const oracle = withSafeDirectory(() => feedDocIdOracle(makeGitRunner(REPO_ROOT)))
      expect(feedDocIdMismatches(draftItems, oracle)).toEqual([])
      const devDocIds = new Set(dev.wire.docs.map((doc) => doc.id))
      const prodDocIds = new Set(prod.wire.docs.map((doc) => doc.id))

      expect(draftIds.length, 'draft 유래 피드가 문서 id 를 싣지 않았다').toBeGreaterThan(0)
      for (const id of draftIds) {
        expect(
          devDocIds.has(id),
          `draft 문서 ${id} 가 summary(dev) 에 없다 — 예제 vault 가 바뀌었을 수 있다`,
        ).toBe(true)
        expect(prodDocIds.has(id), `draft 문서 ${id} 가 summary(prod) 로 누출됐다`).toBe(false)
      }
    },
  )
})
