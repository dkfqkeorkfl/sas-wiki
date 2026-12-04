// @vitest-environment node
//
// (전역) prod 누출 가드 (LK1·LK2)
//
// 가드를 검증하는 가드다. 다른 케이스를 전부 통과시키면서도 draft 판정 범위를 잘못 읽어 prod 에
//   draft 피드를 열어 버리는 구현을 여기서 잡는다.
//
// 왜 두 겹인가: **헤르메틱(LK1)은 *규칙*의 성질을, 실 vault(LK2)는 *예제 데이터*의 성질을 잡는다.**
//   둘 다 필요하다 — 규칙이 맞아도 예제가 새면 상용에 뉴스가 뜨고, 예제가 안 새도 규칙이 틀리면
//   미래 데이터가 샌다.
//
// 케이스별 검증 대상:
//   LK1 — 현행에서도 prod 0건이다(전량 draft → 전량 resolve 실패). **오분류하면 3건이 된다**(CX2·CX4).
//         이 케이스는 그 오분류를 검출한다.
//   LK2 — 기대 dev **4** / prod **0(신원 고정)**. id 를 읽을 수 없는 2건은 양쪽 env 에서 드랍된다.
//         오분류하면 prod 가 **4건**이 되어 예제 뉴스가 상용으로 샌다(D-A 의 최후 방어선).
//   레거시 접두사 부재는 테스트 파일 텍스트를 읽는 `legacySweep.source-scan.test.ts` 가 전역으로 지킨다.
//
// **개수만 세지 않는다**: 신원 단언이라야 "1건이긴 한데 엉뚱한 1건" 을 잡는다.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import { ID_A, ID_B, ID_C, T1, T2, T3 } from '../test-utils/survivalVault.ts'
import { cleanup, commit, feedCommit, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'
import type { FeedItem } from '../lib/payloads.ts'

const { walkFeeds } = await import('../test-utils/walkFeeds.ts')

const HERE = path.dirname(fileURLToPath(import.meta.url))
/** sas-wiki 리포 루트 — `scripts/__tests__` 의 두 단계 위. cwd 무관(import.meta.url 파생). */
const REPO_ROOT = path.resolve(HERE, '..', '..')

const titlesOf = (items: readonly FeedItem[]) => items.map((item) => item.title)

/** 실 vault 의 draft 문서를 가리키며 id 가 읽히는 `feed:` 커밋 4건 — dev 에만 있고 prod 에 **하나도** 나와선 안 된다. */
const DRAFT_BACKED_TITLES = [
  '삼성전자 거래소 정보 정정',
  '온디바이스 AI, 스마트폰 탑재 확대',
  'SK하이닉스·삼성전자, HBM 공급 계약 체결',
  '삼성전자, HBM3E 12단 양산 승인',
]

/**
 * 실 vault 에서 가리킨 경로의 id 를 읽을 수 없어 **두 env 모두에서 드랍**되는 `feed:` 커밋 2건.
 * HBM4 로드맵은 id 부여 이전에 만들어져 옮겨진 문서를, 폐기예정 메모는 id 가 한 번도 없던 삭제 문서를 가리킨다.
 * 연결이 0건이 되어 피드째 사라지므로 prod 로 나갈 수 없다(그 id 가 draft 였는지와 무관하다).
 */
const UNRESOLVED_TITLES = ['HBM4 로드맵 갱신', '폐기예정 메모 관련 소식']

describe('prod 누출 가드 — 헤르메틱 (LK1)', () => {
  it('LK1: 전량 draft vault 는 dev 에서 3건이고 prod 에서 0건이다', () => {
    // 오분류(pathIndex 를 draft 제외로 두는 회귀 = CX2, 또는 draft-excluded 분기 삭제 = CX4)면
    //   prod 가 **3건**이 된다 — D9 오독의 최소 재현이다.
    const vault = initVault()
    try {
      writeDoc(vault, 'dev/실험1', { id: ID_A, wikiRoot: 'wiki' })
      writeDoc(vault, 'dev/실험2', { id: ID_B, wikiRoot: 'wiki' })
      writeDoc(vault, 'dev/실험3', { id: ID_C, wikiRoot: 'wiki' })
      commit(vault, 'chore: 초기 draft 문서 3건')
      writeDoc(vault, 'dev/실험1', { body: '## 정의\n\n갱신1.\n', id: ID_A, wikiRoot: 'wiki' })
      feedCommit(vault, { date: T1, subject: '실험1 소식' })
      writeDoc(vault, 'dev/실험2', { body: '## 정의\n\n갱신2.\n', id: ID_B, wikiRoot: 'wiki' })
      feedCommit(vault, { date: T2, subject: '실험2 소식' })
      writeDoc(vault, 'dev/실험3', { body: '## 정의\n\n갱신3.\n', id: ID_C, wikiRoot: 'wiki' })
      feedCommit(vault, { date: T3, subject: '실험3 소식' })

      // ★ 위험 실재 앵커: dev 대조군이 **먼저**다 — 3건이 실제로 만들어졌음을 증명하지 않으면
      //   "prod 0건" 은 "픽스처가 비어 있었다" 와 구분되지 않는다(WCV4 형).
      expect(titlesOf(walkFeeds(vault, { count: 50, env: 'dev' })).toSorted()).toEqual(
        ['실험1 소식', '실험2 소식', '실험3 소식'].toSorted(),
      )

      expect(walkFeeds(vault, { count: 50, env: 'prod' })).toEqual([])
    } finally {
      cleanup(vault)
    }
  })
})

/**
 * 실 vault(= 이 리포 자신)를 읽을 때만 필요한 git 환경 보정.
 *
 * `vitest.config.ts` 가 `GIT_CONFIG_GLOBAL=/dev/null` 을 걸어 개발자 `~/.gitconfig` 누출을 막는다
 * (헤르메틱 픽스처에는 옳다). 그런데 이 리포는 컨테이너와 호스트가 소유자 uid 가 다른 공유 마운트라,
 * 전역 config 를 끊으면 `safe.directory` 예외까지 함께 사라져 `git rev-list` 가
 * *"detected dubious ownership"* 로 죽는다 — **테스트가 겨냥한 실패가 아니다.**
 * git 이 정식 지원하는 env 기반 config(`GIT_CONFIG_COUNT`/`_KEY_n`/`_VALUE_n`)로 그 한 줄만 되살린다
 * (identity 는 여전히 주입되지 않으므로 헤르메틱 규약은 깨지지 않는다).
 */
function withSafeDirectory<T>(run: () => T) {
  vi.stubEnv('GIT_CONFIG_COUNT', '1')
  vi.stubEnv('GIT_CONFIG_KEY_0', 'safe.directory')
  vi.stubEnv('GIT_CONFIG_VALUE_0', REPO_ROOT)
  return run()
}

/**
 * 실 vault 를 **전량 훑는** 케이스 전용 타임아웃 — 「케이스별 `{ timeout: N }`」.
 * 전역 상향은 금지다(모든 케이스의 hang 감지가 둔해진다) — 대상은 §8-② 실측으로 확정했다.
 *
 * ★ 원인은 `scripts/__tests__/cli.contract.test.ts` 의 전량 재계산과 **같다**: skip 블록 없이 매 실행이
 *   vault 를 전량 재계산한다. 다른 점은 층뿐이다 — 저쪽은 spawn, 이쪽은 `walkFeeds` **in-process
 *   2회**(dev·prod). 이 컨테이너(9p 마운트)의 전체 스위트 부하에서 케이스가 기본 `testTimeout: 30000`
 *   을 넘는다. 단독 실행은 훨씬 빠르므로 **문턱이 아니라 워크로드가 늘어난 것**이다.
 *
 * §8-② 실측(전체 스위트 1회): LK2 **37.9s** · FDL2 38.1s · FDL3 39.7s — 셋 다 초과.
 *   커버리지 계측을 얹은 실행에서는 같은 케이스가 `Test timed out in 30000ms` 로 명시 실패했다.
 */
// 전체 커버리지에서 LK2는 123,153ms가 걸려 기존 120초 예산을 초과했다. 이 실 vault 사례만
// 180초를 배정한다. 동기 Git 호출의 강제 중단을 보장하는 변경은 아니며 신원·누출 단언은 유지한다.
const REAL_VAULT_WALK_TIMEOUT = 180_000

/** dev 기대 건수 — **리터럴로 박지 않고 신원 목록에서 유도**한다(vault 히스토리 하드결합 금지). */
const EXPECTED_DEV_COUNT = DRAFT_BACKED_TITLES.length // draft 유래 4(id 미해석 2건은 dev 에서도 드랍)

describe('prod 누출 가드 — 실 vault 신원 고정 (LK2)', () => {
  it(
    'LK2: dev 는 draft 유래 신원 전건 · prod 는 **정확히 0건**이며 draft 유래는 전부 부재하고 id 미해석 2건은 양쪽에서 드랍된다',
    { timeout: REAL_VAULT_WALK_TIMEOUT },
    () => {
      const { dev, prod } = withSafeDirectory(() => ({
        dev: walkFeeds(REPO_ROOT, { count: 50, env: 'dev' }),
        prod: walkFeeds(REPO_ROOT, { count: 50, env: 'prod' }),
      }))

      // ★ 앵커: dev 건수가 신원 목록과 맞아야 한다(픽스처=실 vault 가 비지 않았다). 진단 메시지가
      //   "예제 vault 내용이 바뀌었다"와 "prod 로 누출됐다"를 갈라 준다 — 이 앵커가 잡는 것은 전자다.
      expect(
        dev,
        `dev 건수가 신원 목록(${String(EXPECTED_DEV_COUNT)}건)과 다르다 — 예제 vault 내용이 바뀌었을 수 있다`,
      ).toHaveLength(EXPECTED_DEV_COUNT)
      for (const title of DRAFT_BACKED_TITLES) {
        expect(
          titlesOf(dev),
          `draft 유래 신원 "${title}" 이 dev 에 없다 — 예제 vault 내용이 바뀌었을 수 있다`,
        ).toContain(title)
      }
      // id 를 읽을 수 없는 피드는 dev 에서도 연결이 0건이라 드랍된다(prod 만의 동작이 아니다).
      for (const title of UNRESOLVED_TITLES) {
        expect(titlesOf(dev), `id 미해석 신원 "${title}" 이 dev 에 남았다`).not.toContain(title)
      }

      // 개수 → **신원**으로 승격. 오분류면 prod 가 dev 와 같은 개수가 되고 예제 뉴스가 상용으로 샌다.
      expect(titlesOf(prod), 'prod 에 피드가 남았다 — prod 로 누출됐을 수 있다').toEqual([])
      for (const title of [...DRAFT_BACKED_TITLES, ...UNRESOLVED_TITLES]) {
        expect(titlesOf(prod), `draft 유래 신원 "${title}" 이 prod 로 누출됐다`).not.toContain(
          title,
        )
      }
    },
  )
})
