// @vitest-environment node
//
// feeds 조회가 띄우는 git 프로세스의 시간 상한 계약.
//
// feeds 는 두 층에서 git 을 부른다. 커서 워크는 짧은 상한(라이브 조회 예산)을, 문서 해석 층은 정상
// 부하에는 걸리지 않을 만큼 넉넉한 백스톱 상한(`GIT_HISTORY_TIMEOUT_MS`)을 쓴다. 상한이 하나라도
// 빠지면 자격증명 프롬프트 대기·막힌 네트워크 같은 완전 hang 에서 조회가 영영 끝나지 않는다.
// 백스톱은 SIGKILL 로 끝내야 SIGTERM 을 무시하는 프로세스도 정리된다.
//
// 관측 층: `node:child_process` 의 `execFileSync` 를 원래 동작 그대로 통과시키며 git 호출의 옵션만
//   기록한다. 실제 git 이 돌고 실제 결과로 응답을 만든다.
import { execFileSync } from 'node:child_process'
import type * as ChildProcess from 'node:child_process'

import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { afterAll, describe, expect, it, vi } from 'vitest'

import { GIT_HISTORY_TIMEOUT_MS } from '../lib/git.ts'
import { cleanup, commit, feedCommit, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof ChildProcess>()
  return { ...actual, execFileSync: vi.fn(actual.execFileSync) }
})

const { feeds } = await import('../feeds.ts')

const ID_DOC = '0192f000-0000-7000-8000-0000000000f2'

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

/** 기록된 git 호출의 인자와 spawn 옵션. */
function gitSpawns() {
  return vi
    .mocked(execFileSync)
    .mock.calls.filter(([file]) => file === 'git')
    .map(([, args, options]) => ({
      args: Array.isArray(args) ? args.map(String) : [],
      options: { killSignal: options?.killSignal, timeout: options?.timeout },
    }))
}

/** 문서 1건과 그 문서를 고친 feed 커밋 1건 — 응답을 만들려면 해석 층이 문서를 찾아야 한다. */
function seedVault() {
  const vault = initVault()
  tmps.push(vault)
  writeDoc(vault, 'company/삼성', { id: ID_DOC })
  commit(vault, 'chore: 삼성 생성')
  writeDoc(vault, 'company/삼성', { body: '## 정의\n\n갱신.\n', id: ID_DOC })
  feedCommit(vault, { date: '2026-01-05T00:00:00Z', subject: '삼성 소식' })
  return vault
}

/** 피드 한 쪽을 조회하는 동안 띄운 git 프로세스. 해석 층이 문서를 찾았는지도 함께 확인한다. */
async function spawnsDuringFeedsPage() {
  const vault = seedVault()
  vi.mocked(execFileSync).mockClear()

  const page = await feeds(vault, 'dev', { count: 5 })

  // 앵커: 해석 층이 실제로 문서를 찾아 응답에 실었다(git 을 부르지 않고 통과하는 경로 배제).
  expect(page.items.map((item) => item.docs)).toEqual([[{ id: ID_DOC }]])
  const spawns = gitSpawns()
  expect(spawns.length).toBeGreaterThan(0)
  return spawns
}

describe('feeds 조회의 git 프로세스 시간 상한', () => {
  it('조회가 띄우는 모든 git 프로세스에 시간 상한이 있다', async () => {
    const spawns = await spawnsDuringFeedsPage()

    const withoutTimeout = spawns.filter(
      ({ options }) => typeof options.timeout !== 'number' || options.timeout <= 0,
    )
    expect(withoutTimeout.map(({ args }) => args.join(' '))).toEqual([])
  })

  it(
    '문서 해석 층은 백스톱 상한을 SIGKILL 로 건다',
    changeDetectorTest({
      reason:
        '파급력이 큰 값. 완전 hang 백스톱(GIT_HISTORY_TIMEOUT_MS·SIGKILL)이 빠지거나 SIGTERM 으로 바뀌면 신호를 무시하는 git 이 조회를 영영 붙잡는다. 상한이 600초라 실제 hang 을 일반 테스트 시간 안에 재현할 수 없어 전달 값을 확인한다.',
    }),
    async () => {
      const spawns = await spawnsDuringFeedsPage()

      expect(
        spawns.some(
          ({ options }) =>
            options.timeout === GIT_HISTORY_TIMEOUT_MS && options.killSignal === 'SIGKILL',
        ),
      ).toBe(true)
    },
  )
})
