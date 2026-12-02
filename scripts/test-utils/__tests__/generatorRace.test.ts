// @vitest-environment node
//
// 동시 생성기 드라이버의 종료 대기 — 소비자·생산자가 어떤 순서로 끝나도(또는 끝나지 않아도) 유한하게
// 끝나는가.
//
// 자식 프로세스는 `node:child_process` 의 `spawn` 을 바꿔 끼운 가짜로 대신하고, 종료(close)·오류(error)
// 이벤트를 원하는 시각에 직접 낸다. 실제 `runGeneratorRace` 가 그 이벤트를 어느 시점부터 듣는지가
// 관측 대상이다.
import { ChildProcess } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import path from 'node:path'
import { PassThrough } from 'node:stream'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { runGeneratorRace } from '../generatorRace.ts'
import { makeOut } from '../tmpGitVault.ts'

import type * as childProcessModule from 'node:child_process'

import type { GeneratorRaceOptions } from '../generatorRace.ts'

const spawnMock = vi.hoisted(() => vi.fn())

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof childProcessModule>()
  return { ...actual, spawn: spawnMock }
})

/** 이 파일의 어떤 테스트도 이보다 오래 걸리면 대기가 끝나지 않는 것이다. */
const HANG_GUARD_MS = 2000
const CONSUMER_CLOSE_MS = 5
const PRODUCER_CLOSE_MS = 25
const KILL_CLOSE_DELAY_MS = 60

const ALWAYS_TRUE = () => true

// 실제 `ChildProcess` 를 그대로 쓰고 표준 출력만 메모리 스트림으로 채운다 — 이벤트는 테스트가 직접 낸다.
class FakeChild extends ChildProcess {
  override exitCode: number | null = null
  override signalCode: NodeJS.Signals | null = null
  override readonly kill = vi.fn<(signal?: NodeJS.Signals | number) => boolean>(ALWAYS_TRUE)
  override readonly stderr = new PassThrough()
  override readonly stdout = new PassThrough()

  closeAfter(delayMs: number, exitCode: number) {
    setTimeout(() => {
      this.exitCode = exitCode
      this.emit('close', exitCode)
    }, delayMs)
  }

  // kill 을 받으면 지연 뒤 신호 종료로 close 를 낸다. `onClose` 는 close 를 내기 직전에 불린다.
  closeAfterKill(delayMs: number, onClose: () => void = emitNothing) {
    this.kill.mockImplementation((signal) => {
      setTimeout(() => {
        this.signalCode = typeof signal === 'string' ? signal : 'SIGKILL'
        onClose()
        this.emit('close', null)
      }, delayMs)
      return true
    })
  }

  failAfter(delayMs: number, error: Error) {
    setTimeout(() => {
      this.emit('error', error)
    }, delayMs)
  }
}

// 종료도 오류도 내지 않는 자식 — 끝나지 않는 소비자를 흉내 낸다.
function emitNothing() {
  // 의도적으로 비어 있다.
}

interface FakeChildren {
  consumers: FakeChild[]
  producers: FakeChild[]
}

/** 소비자(`--input-type=module` 인자)와 생산자를 가려 가짜 자식을 만들고 각자의 종료 행동을 건다. */
function installFakeChildren(behave: {
  consumer: (child: FakeChild) => void
  producer: (child: FakeChild) => void
}): FakeChildren {
  const made: FakeChildren = { consumers: [], producers: [] }
  spawnMock.mockImplementation((_command: string, args: readonly string[]) => {
    const child = new FakeChild()
    const isConsumer = args.includes('--input-type=module')
    ;(isConsumer ? made.consumers : made.producers).push(child)
    ;(isConsumer ? behave.consumer : behave.producer)(child)
    return child
  })
  return made
}

describe('runGeneratorRace — 종료 대기', () => {
  let vault = ''

  beforeEach((context) => {
    vault = makeOut()
    const created = vault
    context.onTestFinished(() => {
      rmSync(created, { force: true, recursive: true })
    })
  })

  const race = (overrides: Partial<GeneratorRaceOptions> = {}) =>
    runGeneratorRace({
      children: [{ args: [], script: 'summary.ts' }],
      env: 'dev',
      timeoutMs: 60_000,
      vault,
      withConsumer: true,
      ...overrides,
    })

  it(
    '소비자가 생산자보다 먼저 종료되어도 대기가 유한하게 끝난다',
    { timeout: HANG_GUARD_MS },
    async () => {
      const made = installFakeChildren({
        consumer: (child) => {
          child.closeAfter(CONSUMER_CLOSE_MS, 1)
        },
        producer: (child) => {
          child.closeAfter(PRODUCER_CLOSE_MS, 0)
        },
      })

      const observation = await race()

      expect(observation.producers).toEqual([{ exitCode: 0, stderr: '', stdout: '' }])
      expect(observation.consumer).toBeNull()
      expect(made.consumers[0]?.kill).not.toHaveBeenCalled()
    },
  )

  it(
    '소비자가 종료하지 않으면 시간 상한 뒤 강제로 끊고 끝난다',
    { timeout: HANG_GUARD_MS },
    async () => {
      const made = installFakeChildren({
        consumer: (child) => {
          child.closeAfterKill(CONSUMER_CLOSE_MS)
        },
        producer: (child) => {
          child.closeAfter(CONSUMER_CLOSE_MS, 0)
        },
      })

      const observation = await race({ consumerCloseTimeoutMs: 20 })

      expect(observation.producers).toHaveLength(1)
      expect(made.consumers[0]?.kill).toHaveBeenCalledWith('SIGKILL')
    },
  )

  it(
    '강제 종료한 소비자의 close 를 기다린 뒤에 마커를 지우고 반환한다',
    { timeout: HANG_GUARD_MS },
    async () => {
      const marker = path.join(vault, '.race-done')
      let markerExistedAtClose: boolean | null = null
      let closed = false
      const made = installFakeChildren({
        consumer: (child) => {
          child.closeAfterKill(KILL_CLOSE_DELAY_MS, () => {
            markerExistedAtClose = existsSync(marker)
            closed = true
          })
        },
        producer: (child) => {
          child.closeAfter(CONSUMER_CLOSE_MS, 0)
        },
      })

      await race({ consumerCloseTimeoutMs: 20 })

      expect(closed).toBe(true)
      expect(markerExistedAtClose).toBe(true)
      expect(existsSync(marker)).toBe(false)
      expect(made.consumers[0]?.kill).toHaveBeenCalledTimes(1)
      expect(made.consumers[0]?.kill).toHaveBeenCalledWith('SIGKILL')
    },
  )

  it(
    'SIGKILL 뒤에도 close 가 오지 않으면 마커를 지우고 명확한 오류로 끝난다',
    { timeout: HANG_GUARD_MS },
    async () => {
      const marker = path.join(vault, '.race-done')
      const made = installFakeChildren({
        consumer: emitNothing,
        producer: (child) => {
          child.closeAfter(CONSUMER_CLOSE_MS, 0)
        },
      })

      await expect(race({ consumerCloseTimeoutMs: 20, consumerKillTimeoutMs: 20 })).rejects.toThrow(
        /SIGKILL.*close/u,
      )

      expect(existsSync(marker)).toBe(false)
      expect(made.consumers[0]?.kill).toHaveBeenCalledTimes(1)
    },
  )

  it('소비자가 spawn 오류로 끝나도 오류를 담아 끝난다', { timeout: HANG_GUARD_MS }, async () => {
    const spawnError = new Error('spawn node ENOENT')
    installFakeChildren({
      consumer: (child) => {
        child.failAfter(CONSUMER_CLOSE_MS, spawnError)
      },
      producer: (child) => {
        child.closeAfter(PRODUCER_CLOSE_MS, 0)
      },
    })

    const observation = await race()

    expect(observation.consumerSpawnError).toBe(spawnError)
  })

  it(
    '생산자의 spawn 오류는 종료 코드 없는 관측으로 남고 대기가 끝난다',
    { timeout: HANG_GUARD_MS },
    async () => {
      installFakeChildren({
        consumer: (child) => {
          child.closeAfter(CONSUMER_CLOSE_MS, 0)
        },
        producer: (child) => {
          child.failAfter(PRODUCER_CLOSE_MS, new Error('spawn node ENOENT'))
        },
      })

      const observation = await race()

      expect(observation.producers).toHaveLength(1)
      expect(observation.producers[0]?.exitCode).toBeNull()
      expect(observation.producers[0]?.stderr).toContain('spawn node ENOENT')
    },
  )
})
