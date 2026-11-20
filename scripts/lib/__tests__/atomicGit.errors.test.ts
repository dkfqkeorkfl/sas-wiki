// @vitest-environment node
//
// 재시도 대기와 git 실패 전파 계약 (AG1~AG4)
//
// 두 결함은 독립이지만 성질이 같다: **조용한 잘못**이다.
//   · `atomic.ts` 의 재시도 대기는 **busy-wait** 를 피해야 한다. CPU 를 태우는 것도 문제지만, 진짜
//     문제는 "의존성 0 유지" 를 이유로 그 형태가 정당화돼 왔다는 것이다. `Atomics.wait` 는 **내장**이라
//     의존성을 늘리지 않고 같은 일을 한다.
//   · `git.ts` 의 `tryGit` 이 **모든 예외를 `''` 로 흡수**하면 고장난 git 이
//     "삭제된 적 없음" 으로 둔갑하고, 피드 사유가 `deleted` → `unresolved` 로 뒤집혀 **fail-closed
//     드랍**이 된다. 산출물의 오분류는 서빙 전체에 퍼진다.
//
// 케이스별 검증 대상:
//   · AG1 — `atomic.ts` 에 `while (Date.now() < until)` 형태의 busy-wait 가 없어야 한다.
//   · AG2b — 대기는 `Atomics.wait` 로 관측한다(sleep 을 통째로
//     제거한 구현을 AG1 은 못 잡는다 — 문자열은 여전히 0회라 green 이다).
//   · AG3·AG4 — `tryGit` 이 알려진 양성 실패 외의 실패를 전파해야 한다.
//   · AG2 — **pair**(오늘도 green). 재시도 분류 자체는 이미 옳다 — 그것이 사라지지 않았음을 문다.
//
// 관측 층: 주입 seam 을 통한 거동(AG2·AG2b·AG3) · 실 git tmp vault(AG4). 소스 텍스트를 읽는 AG1 은
//   `atomicGit.errors.source-scan.test.ts` 에 있다.
// 오류 코드·git argv·기대 문자열은 **리터럴**이다. 흡수/거부 양쪽 arm 을 함께 둔다.
import fs, { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, describe, expect, it, vi } from 'vitest'

import { writeFileAtomic } from '../atomic.ts'
import {
  anyMarkdown,
  checkHistoryIntegrity,
  collectEverDeletedDocPaths,
  makeGitRunner,
} from '../git.ts'
import { cleanup, commit, git, initVault, writeDoc } from '#scripts/test-utils/tmpGitVault'

const ID_A = '0192a000-0000-7000-8000-0000000000aa'
const ID_B = '0192b000-0000-7000-8000-0000000000bb'
const REL_KEEP = 'company/유지문서'
const REL_DROP = 'company/삭제문서'
const DROP_PATH = 'wiki/company/삭제문서.md'

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

/** git 이 "값이 없다" 로 끝내는 실패(`config --get`) — exit 1 · stderr 없음. 리터럴 shape 다. */
function noValueError() {
  return Object.assign(new Error('Command failed: git config --get …'), {
    status: 1,
    stderr: '',
  })
}

/** 진짜 고장 — exit 128 + fatal stderr. 이것까지 흡수하면 조용한 오분류가 된다. */
function fatalGitError() {
  return Object.assign(new Error('Command failed: git log …'), {
    status: 128,
    stderr: 'fatal: not a git repository (or any of the parent directories): .git\n',
  })
}

const benign = (args: readonly string[]) => {
  if (args[0] === 'config') throw noValueError()
  return 'false\n'
}

const brokenConfig = (args: readonly string[]) => {
  if (args[0] === 'config') throw fatalGitError()
  return 'false\n'
}

const broken = () => {
  throw fatalGitError()
}

/** 재시도 가능 fs 오류(EPERM/EACCES/EBUSY) — `classifyFsError` 가 'retry' 로 분류하는 그 코드들이다. */
function fsError(code: string) {
  return Object.assign(new Error(`${code}: operation not permitted, rename`), { code })
}

function tmpTarget(name: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'wiki-ag-'))
  tmps.push(dir)
  return path.join(dir, name)
}

/**
 * 재시도 경로를 벽시계·실제 대기와 떼어 놓는다. 시계는 `clock.now` 를 바꿀 때만 흐르고(0 이 아닌
 * 시각에서 시작한다), `Atomics.wait` 는 기다리지 않고 받은 인자만 기록한다.
 */
function freezeClock() {
  const clock = { now: 1_700_000_000_000 }
  vi.spyOn(Date, 'now').mockImplementation(() => clock.now)
  const waits = vi.spyOn(Atomics, 'wait').mockReturnValue('timed-out')
  return { clock, waits }
}

/** `Atomics.wait(view, index, value, ms)` 에 넘긴 대기 시간(ms) 목록. */
function waitedMs(waits: ReturnType<typeof freezeClock>['waits']) {
  return waits.mock.calls.map((call) => call[3])
}

/** 재시도 상한이 사라진 구현에서도 테스트가 끝나도록, 이 횟수를 넘으면 치명 오류로 멈춘다. */
const RUNAWAY_RENAMES = 20

/** rename 이 매번 재시도 가능 오류로 실패한다. 던진 오류를 순서대로 모은다. */
function failRenameAlways(beforeThrow?: () => void) {
  const errors: Error[] = []
  vi.spyOn(fs, 'renameSync').mockImplementation(() => {
    beforeThrow?.()
    const error = fsError(errors.length >= RUNAWAY_RENAMES ? 'ENOSPC' : 'EBUSY')
    errors.push(error)
    throw error
  })
  return errors
}

/** rename 이 `failures` 번 재시도 가능 오류로 실패한 뒤 실제로 성공한다. */
function succeedRenameAfter(failures: number, beforeThrow?: () => void) {
  const real = fs.renameSync.bind(fs)
  let calls = 0
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    calls += 1
    if (calls > failures) {
      real(from, to)
      return
    }
    beforeThrow?.()
    throw fsError('EBUSY')
  })
}

/** 던진 값을 그대로 붙잡는다 — `null`·`undefined` 처럼 Error 가 아닌 값도 구분한다. */
function catchThrown(run: () => void): { caught: unknown } | { returned: true } {
  try {
    run()
    return { returned: true }
  } catch (error) {
    return { caught: error }
  }
}

describe('재시도 경로는 여전히 작동한다 (AG2 · 🟩pair)', () => {
  it('AG2: 재시도 가능 오류 뒤 성공하고, 치명 오류는 **즉시** throw 한다', () => {
    // ★ AG1 만 두면 "sleep 을 통째로 지운" 구현이 통과한다 — 이 행은 그 반대편(분류·재시도가
    //   사라지지 않았다)을 문다. 기존 `scripts/lib/__tests__/atomic.test.ts` 의 분류 케이스와 **축이 다르다**(거동 대 분류).
    const target = tmpTarget('retryable.json')
    const real = fs.renameSync.bind(fs)
    let calls = 0
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      calls += 1
      if (calls <= 2) throw fsError('EPERM')
      real(from, to)
    })

    writeFileAtomic(target, '{"ok":true}\n')

    expect(calls).toBe(3)
    expect(readFileSync(target, 'utf8')).toBe('{"ok":true}\n')

    const fatalTarget = tmpTarget('fatal.json')
    let fatalCalls = 0
    vi.spyOn(fs, 'renameSync').mockImplementation(() => {
      fatalCalls += 1
      throw fsError('ENOSPC')
    })

    expect(() => {
      writeFileAtomic(fatalTarget, 'x')
    }).toThrow()
    expect(fatalCalls).toBe(1) // 치명 오류는 재시도하지 않는다
    expect(existsSync(fatalTarget)).toBe(false)
  })

  it('AG2b: 재시도 사이에 **실제로 대기한다**(`Atomics.wait` 관측)', () => {
    // 벽시계를 재지 않는다 — **구조**를 관측한다. sleep 을 통째로 제거하면(즉시 재시도 스핀)
    //   AG1 은 여전히 green 인 채 이 케이스만 red 가 된다.
    const target = tmpTarget('waited.json')
    const real = fs.renameSync.bind(fs)
    let calls = 0
    const renameSpy = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      calls += 1
      if (calls <= 1) throw fsError('EBUSY')
      real(from, to)
    })
    const waitSpy = vi.spyOn(Atomics, 'wait')

    writeFileAtomic(target, 'y')

    // 앵커: 재시도가 실제로 일어났다(1회차 실패 · 2회차 성공).
    expect(calls).toBe(2)
    expect(waitSpy.mock.calls.length).toBeGreaterThan(0)

    // ★ 호출 여부만으로는 "항상 0ms 로 부른다"(사실상 즉시 재시도 스핀) 도 통과한다 — 값을 문다.
    //   `Atomics.wait(view, index, value, ms)` 의 4번째 인자가 실제 대기 시간(ms)이다.
    const [firstWait] = waitSpy.mock.calls
    if (firstWait === undefined) throw new Error('대기 호출이 없다')
    const waitedMs = firstWait[3]
    expect(
      waitedMs,
      `대기 ms 가 0 이하다: ${JSON.stringify(waitSpy.mock.calls[0])}`,
    ).toBeGreaterThan(0)

    // ★ 순서도 문다 — 대기가 실패한 rename 과 성공한 rename **사이**에서 일어나야 한다("재시도 사이"
    //   라는 이름의 뜻 그대로). 대기가 맨 처음이나 맨 끝에 와도(순서 무관 스텁) 위 두 단언은
    //   동일하게 통과하므로 `invocationCallOrder` 로 상대 순서를 직접 비교한다.
    const [firstRename, secondRename] = renameSpy.mock.invocationCallOrder
    if (firstRename === undefined || secondRename === undefined)
      throw new Error('rename 호출이 부족하다')
    const waitOrder = waitSpy.mock.invocationCallOrder[0]
    expect(waitOrder, 'wait 가 1차 rename 전에 불렸다').toBeGreaterThan(firstRename)
    expect(waitOrder, 'wait 가 2차 rename 후에 불렸다').toBeLessThan(secondRename)
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
  ])('rename 이 %s 를 던지면 그 값을 그대로 전달하고 재시도하지 않는다', (_label, value) => {
    const thrown: unknown = value
    let calls = 0
    vi.spyOn(fs, 'renameSync').mockImplementation(() => {
      calls += 1
      throw thrown
    })

    expect(
      catchThrown(() => {
        writeFileAtomic(tmpTarget('nullish.json'), 'x')
      }),
    ).toEqual({
      caught: value,
    })
    expect(calls).toBe(1)
  })

  it('재시도 횟수가 2 면 rename 을 세 번까지 시도하고 마지막 오류를 그대로 던진다', () => {
    const { waits } = freezeClock()
    const errors = failRenameAlways()

    const outcome = catchThrown(() => {
      writeFileAtomic(tmpTarget('retries.json'), 'x', { retries: 2, retryBudgetMs: 60_000 })
    })

    expect(errors).toHaveLength(3)
    if (!('caught' in outcome)) throw new Error('rename 의 마지막 오류를 던져야 한다')
    expect(outcome.caught).toBe(errors.at(-1))
    expect(waits).toHaveBeenCalledTimes(2)
  })

  it.each([
    [99, 2],
    [100, 1],
    [150, 1],
  ])(
    '시간 예산 100ms 에서 rename 한 번에 %sms 가 흐르면 rename 은 %s 번이다 — 예산과 같은 순간에도 멈춘다',
    (elapsedPerRename, expectedRenames) => {
      const { clock } = freezeClock()
      const errors = failRenameAlways(() => {
        clock.now += elapsedPerRename
      })

      const outcome = catchThrown(() => {
        writeFileAtomic(tmpTarget('budget.json'), 'x', { retries: 5, retryBudgetMs: 100 })
      })

      expect(errors).toHaveLength(expectedRenames)
      if (!('caught' in outcome)) throw new Error('rename 의 마지막 오류를 던져야 한다')
      expect(outcome.caught).toBe(errors.at(-1))
    },
  )

  it('충분한 예산에서 대기는 25ms 로 시작해 재시도마다 두 배가 된다', () => {
    const { waits } = freezeClock()
    succeedRenameAfter(2)

    writeFileAtomic(tmpTarget('backoff.json'), 'backoff', { retries: 5, retryBudgetMs: 10_000 })

    expect(waitedMs(waits)).toEqual([25, 50])
  })

  it('대기는 남은 시간 예산을 넘지 않는다 — 예산 500ms 중 490ms 가 흘렀으면 10ms 만 기다린다', () => {
    const { clock, waits } = freezeClock()
    succeedRenameAfter(1, () => {
      clock.now += 490
    })

    writeFileAtomic(tmpTarget('remaining.json'), 'remaining', { retries: 5, retryBudgetMs: 500 })

    expect(waitedMs(waits)).toEqual([10])
  })

  it('시간 예산이 NaN 이어도 NaN 대기(무한 대기)를 걸지 않고 재시도해 쓴다', () => {
    const { waits } = freezeClock()
    succeedRenameAfter(1)
    const target = tmpTarget('nan-budget.json')

    writeFileAtomic(target, 'nan', { retries: 5, retryBudgetMs: NaN })

    expect(readFileSync(target, 'utf8')).toBe('nan')
    expect(waitedMs(waits).filter((ms) => Number.isNaN(ms))).toEqual([])
  })
})

describe('tryGit 은 알려진 양성 실패만 흡수한다 (AG3)', () => {
  it('AG3: `config --get` 값 없음은 `""` · 임의 실패는 **rethrow**', () => {
    // MIRROR: `revListFeedCandidates` 가 이미 쓰는 "특정 메시지만 흡수" 패턴이다.
    // 앵커: 흡수 arm 이 **실제로 `''` 를 낸다**(전부 던지는 구현 배제).
    expect(checkHistoryIntegrity(benign)).toEqual({ partialFilter: '', shallow: false })

    expect(() => checkHistoryIntegrity(brokenConfig)).toThrow(/fatal/u)
  })
})

describe('git 실패의 서빙 귀결 (AG4)', () => {
  it('AG4: 고장난 러너에서 `collectEverDeletedDocPaths` 가 **에러**를 낸다(빈 Set 아님)', () => {
    // 흡수된 실패가 "삭제된 적 없음" 으로 둔갑해 피드 사유가 `deleted` →
    //   `unresolved` 로 뒤집히고 **fail-closed 드랍**이 된다. 조용한 빈 결과가 서빙을 바꾼다.
    const vault = initVault()
    tmps.push(vault)
    writeDoc(vault, REL_KEEP, { body: '## 정의\n\n유지되는 문서다.\n', id: ID_A })
    writeDoc(vault, REL_DROP, {
      body: '## 정의\n\n환율 헤지 비율과 결제 통화별 만기 구조를 표로 남긴다.\n',
      id: ID_B,
    })
    commit(vault, 'chore: 문서 2건 생성')
    git(vault, ['rm', '-q', DROP_PATH])
    commit(vault, 'chore: 문서 1건 삭제')

    // 앵커: 정상 러너는 **실제 삭제 경로**를 담는다(항상 비어서 통과하는 것을 배제).
    const healthy = collectEverDeletedDocPaths(makeGitRunner(vault), { isDocPath: anyMarkdown })
    expect([...healthy]).toContain(DROP_PATH)

    expect(() => collectEverDeletedDocPaths(broken, { isDocPath: anyMarkdown })).toThrow(/fatal/u)
  })
})

describe('AG5 — 커밋 0건 vault 는 **고장이 아니다** (F-20 좁힘의 과잉 교정 가드)', () => {
  // ★ 이 케이스가 왜 뒤늦게 생겼나: F-20 이 `tryGit` 의 흡수 범위를 `config --get` 하나로 좁혔는데,
  //   **같은 phase 가 얕은 티어를 없애면서**(D-I) `collectDeletedDocEvents`·`collectEverDeletedDocPaths`
  //   가 서빙 경로에서도 항상 돌게 됐다. 예전엔 그 블록이 스킵돼 드러나지 않았고, catch-all 이 이
  //   케이스를 우연히 덮고 있었다. 둘이 겹치자 **커밋 0건 vault 에서 `parseVault` 전체가 죽었다**
  //   (리뷰 실측 → 메인 재현). 766개 테스트 중 아무것도 이 조합을 밟지 않았다.
  //
  //   "삭제 이력이 없다" 는 **참인 상태**이지 고장이 아니다. 좁히기 자체는 옳았고 경계가 한 칸
  //   틀렸을 뿐이라, 넓히는 방향은 이 한 가지 조건에서 멈춘다 — 짝 단언(AG3·AG4)이 임의 실패는
  //   여전히 rethrow 임을 계속 문다.
  it('AG5: 커밋 0건 vault 에서 삭제 이력 조회가 빈 결과다 (임의 실패는 여전히 throw)', () => {
    const vault = initVault() // `git init` 만 — 커밋 0건
    tmps.push(vault)

    // 앵커: 이 vault 는 실제로 git 리포이고 **커밋이 0건**이다(엉뚱한 디렉토리로 통과 배제).
    expect(existsSync(path.join(vault, '.git'))).toBe(true)
    expect(() => git(vault, ['rev-parse', 'HEAD'])).toThrow()

    expect([
      ...collectEverDeletedDocPaths(makeGitRunner(vault), { isDocPath: anyMarkdown }),
    ]).toEqual([])

    // 짝: 넓힌 것은 "커밋 없음" 하나뿐이다 — 진짜 고장은 그대로 던진다.
    expect(() => collectEverDeletedDocPaths(broken, { isDocPath: anyMarkdown })).toThrow(/fatal/u)
  })
})
