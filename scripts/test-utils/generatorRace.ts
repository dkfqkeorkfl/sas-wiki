// 동시 생성기 드라이버 (R3 반례 1). **`expect` 금지**.
//
// 왜 필요한가: `plugin.ts` 은 _"같은 산출물에 쓰는 writer 가 둘 이상인 상황은 지금 성립하지
//   않는다"_ 고 **주석으로** 적었다. 산출물이 3개가 되고 `feeds`·`wiki` 도 재생성을 트리거할 수 있게
//   되면서 그 가정의 하중이 3배가 됐다 — **주석은 회귀를 못 막는다**. `scripts/test-utils/atomicStress.ts`(AT6)의
//   드라이버 형태를 계승해 자식 프로세스를 실제로 겹쳐 돌리고 **사실만** 돌려준다.
//
// 판정하지 않는다 — 하드 게이트(컨테이너 로컬 fs 는 찢어진 세트 0건)는 `scripts/__tests__/concurrentWriters.build.test.ts`
//   가 결론을 내고, 9p 결과와 대조한다.
// vitest.config.ts 는 `scripts/**/*.test.ts` 를 수집하므로 test-utils 의 일반 `.ts` 는 수집하지 않는다.
//
// 산출물 경로·버전은 **리터럴**이다. 프로덕션 상수를 import 해 기대값을 만들지 않는다
//   (읽기 자체는 프로덕션 `readArtifact` 를 쓴다 — 그것이 관측 대상 seam 이기 때문이다).
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import type { ChildProcess, SpawnSyncReturns } from 'node:child_process'

interface GeneratorChildSpec {
  args: readonly string[]
  prefixVault?: boolean | undefined
  script: string
}

export interface GeneratorRaceOptions {
  children: readonly GeneratorChildSpec[]
  consumerCloseTimeoutMs?: number | undefined
  consumerKillTimeoutMs?: number | undefined
  env: string
  onRound?: ((round: number) => void) | undefined
  rounds?: number | undefined
  timeoutMs?: number | undefined
  vault: string
  withConsumer?: boolean | undefined
}

export interface GeneratorChildObservation {
  exitCode: number | null
  stderr: string
  stdout: string
}

interface PublicationObservation {
  generatedAt: unknown
  parsed: unknown
  sourceCommit: unknown
}

interface GeneratorArtifactObservation extends PublicationObservation {
  /** 소비자가 대조하는 환경. feeds 는 환경을 모르므로 기대하지 않는다(`undefined`). */
  env: string | undefined
  file: string
  kind: string
}

export interface GeneratorRaceObservation {
  artifacts: GeneratorArtifactObservation[]
  consumer: unknown
  consumerSpawnError: Error | null
  consumerStderr: string
  producers: GeneratorChildObservation[]
}

export interface GeneratorOnceOptions {
  args?: readonly string[] | undefined
  script?: string | undefined
  vault: string
}

const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ARTIFACT_MODULE = path.join(SCRIPTS_DIR, 'lib', 'artifact.ts')

/** 생성기가 발행하는 아티팩트 2종. 리포트는 문서 집행 테스트가 쓰는 관측 로그이며 생성기 발행물이 아니다. */
const PUBLICATIONS = [
  { kind: 'summary', rel: ['cache', 'summary.<env>.json'] },
  { kind: 'feeds', rel: ['cache', 'feeds.<env>.json'] },
]

// 내부 wire 계약 번호는 1 이다. 소비자 자식 템플릿(`${SCHEMA_VERSION}`)이
//   같은 값을 쓰므로 **한 곳만 고치면 두 자리가 함께 간다**. 기대값은 독립적인 리터럴로 둔다.
const SCHEMA_VERSION = 1

// 마커를 쓴 뒤 소비자가 스스로 끝나기를 기다리는 상한. 넘기면 강제로 끊는다.
const DEFAULT_CONSUMER_CLOSE_TIMEOUT_MS = 30_000

// SIGKILL 을 보낸 뒤 실제 `close` 를 기다리는 상한. SIGKILL 은 무시할 수 없으므로 정상이면 곧 오고,
// 넘기면 커널·stdio 쪽 이상이라 무한정 기다리지 않고 오류로 끝낸다.
const DEFAULT_CONSUMER_KILL_TIMEOUT_MS = 5000

/**
 * 소비자 자식 — 생산자들이 갈아끼우는 동안 두 산출물을 **프로덕션 독자**로 반복해 읽는다.
 *
 * ★ MW2-b: 세대 좌표를 **`sourceCommit`** 으로 둔다. 그 값이 실제로 굴러야
 *   하므로 호출부는 라운드마다 **커밋**한다(미커밋 저장은 HEAD 를 움직이지 않는다 — 그 계약은
 *   `concurrentWriters.build.test.ts` 소유).
 */
const CONSUMER_SOURCE = `
import { readFileSync, existsSync } from 'node:fs'
const mod = await import(process.env.ARTIFACT_MODULE).catch((e) => ({ __err: String(e) }))
const files = JSON.parse(process.env.RACE_FILES)
const done = process.env.RACE_DONE
const counts = {}
const byKind = {}
const generations = new Set()
let reads = 0
let trailing = 2
for (;;) {
  const finished = existsSync(done)
  for (const entry of files) {
    reads += 1
    if (mod.__err !== undefined || typeof mod.readArtifact !== 'function') {
      counts['load-error'] = (counts['load-error'] ?? 0) + 1
      continue
    }
    const verdict = mod.readArtifact({
      expect: {
        env: entry.env,
        schemaVersion: ${String(SCHEMA_VERSION)},
      },
      path: entry.file,
    })
    const reason = verdict.fresh ? 'fresh' : verdict.reason
    counts[reason] = (counts[reason] ?? 0) + 1
    byKind[entry.kind] = byKind[entry.kind] ?? {}
    byKind[entry.kind][reason] = (byKind[entry.kind][reason] ?? 0) + 1
    if (entry.kind === 'summary') {
      try {
        const raw = JSON.parse(readFileSync(entry.file, 'utf8'))
        if (typeof raw.sourceCommit === 'string') generations.add(raw.sourceCommit)
      } catch {}
    }
  }
  if (finished) {
    trailing -= 1
    if (trailing <= 0) break
  }
}
process.stdout.write(JSON.stringify({ byKind, counts, generationsSeen: generations.size, reads }))
`

/**
 * 생성기 자식 N개를 **동시에** 띄운다(라운드마다 반복). 선택적으로 소비자 자식을 함께 돌린다.
 * 각 자식은 기본적으로 `--vault <vault>`를 앞에 받는다. `prefixVault: false`만 그 프리픽스를 끄며,
 * 옵션을 생략한 기존 호출자의 argv는 그대로 유지된다.
 *
 */
export async function runGeneratorRace({
  children,
  consumerCloseTimeoutMs = DEFAULT_CONSUMER_CLOSE_TIMEOUT_MS,
  consumerKillTimeoutMs = DEFAULT_CONSUMER_KILL_TIMEOUT_MS,
  env,
  onRound,
  rounds = 1,
  timeoutMs = 240_000,
  vault,
  withConsumer = false,
}: GeneratorRaceOptions): Promise<GeneratorRaceObservation> {
  const donePath = path.join(vault, '.race-done')
  rmSync(donePath, { force: true })

  const files = PUBLICATIONS.map((publication) => ({
    env: publication.kind === 'summary' ? env : undefined,
    file: path.join(vault, ...publication.rel.map((part) => part.replace('<env>', () => env))),
    kind: publication.kind,
  }))

  const consumer = withConsumer
    ? spawn(process.execPath, ['--input-type=module', '-e', CONSUMER_SOURCE], {
        env: {
          ...process.env,
          ARTIFACT_MODULE: pathToUrl(ARTIFACT_MODULE),
          RACE_DONE: donePath,
          RACE_FILES: JSON.stringify(files),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    : null
  let consumerOut = ''
  let consumerStderr = ''
  let consumerSpawnError: Error | null = null
  consumer?.stdout.on('data', (chunk: Buffer) => {
    consumerOut += String(chunk)
  })
  // stderr 를 배수하지 않으면 파이프 버퍼가 차는 순간 자식이 그 지점에서 멈춘다(관측되지 않는
  // 행 — write() 가 블록되는 Node 스트림 backpressure). 수집한 내용은 반환값에 실어 진단 가능하게 한다.
  consumer?.stderr.on('data', (chunk: Buffer) => {
    consumerStderr += String(chunk)
  })
  // `error` 핸들러가 없으면 spawn 실패(예: 실행 파일 경로 오류)가 unhandled 'error' 이벤트로
  // 프로세스를 죽인다(Node `child_process` 문서: listener 없는 'error' 는 예외를 던진다).
  consumer?.on('error', (error) => {
    consumerSpawnError = error
  })
  // 종료 대기는 **자식을 만든 직후** 등록한다. 생산자들이 끝나기를 기다린 뒤에 등록하면 그 사이에
  // 소비자가 먼저 끝나 이미 발생한 `close` 를 놓치고 대기가 끝나지 않는다.
  const consumerClosed = consumer === null ? null : waitForClose(consumer)

  const producers: GeneratorChildObservation[] = []
  let consumerForceKilled = false
  try {
    try {
      for (let round = 0; round < rounds; round += 1) {
        onRound?.(round)
        const started = children.map((child) =>
          runChild(
            path.join(SCRIPTS_DIR, child.script),
            child.prefixVault === false ? [...child.args] : ['--vault', vault, ...child.args],
            timeoutMs,
          ),
        )
        producers.push(...(await Promise.all(started)))
      }
    } finally {
      writeFileSync(donePath, 'ok')
    }
    if (consumer !== null && consumerClosed !== null) {
      const closed = await settlesWithin(consumerClosed, consumerCloseTimeoutMs)
      if (!closed) {
        // 강제 종료한 뒤에도 실제 `close` 를 기다린다 — 기다리지 않으면 호출자 정리와 자식·stdio 종료가
        // 경합한다. 상한을 넘기면 마커 정리(아래 finally)는 하되 오류로 알린다.
        consumerForceKilled = true
        consumer.kill('SIGKILL')
        if (!(await settlesWithin(consumerClosed, consumerKillTimeoutMs))) {
          throw new Error(
            `소비자 자식에 SIGKILL 을 보냈지만 ${String(consumerKillTimeoutMs)}ms 안에 close 가 오지 않았다`,
          )
        }
      }
    }
  } finally {
    // done-marker 기록 뒤(생산 루프·소비자 대기 어느 쪽에서든) 예외가 나도 이 정리는 반드시 돈다 —
    // 바깥 `finally` 라서 안쪽에서 무엇이 던져지든 건너뛰지 않는다(잔재 파일이 다음 실행을 오염시키는 것을 막는다).
    //
    // ★ 순서가 계약이다: **소비자를 먼저 끊고** 마커를 지운다. 소비자 루프의 종료 조건은 이 마커의
    //   존재뿐인데(데드라인이 없다), 예외 경로에서는 마커 기록과 삭제 사이에 `await` 가 없어 마커가
    //   1ms 도 못 살 수 있다. 그 사이 소비자가 한 바퀴를 돌고 있으면 마커를 **영영 못 보고** 무한히
    //   돈다 — 잔재 파일을 없애려던 정리가 고아 프로세스를 만드는 형태다. 정상 경로에서는 위에서
    //   이미 close 를 기다렸으므로 `exitCode` 가 채워져 있어 아무 일도 하지 않는다.
    if (
      consumer !== null &&
      !consumerForceKilled &&
      consumer.exitCode === null &&
      consumer.signalCode === null
    ) {
      consumer.kill()
    }
    rmSync(donePath, { force: true })
  }

  return {
    artifacts: files.map((entry) => ({ ...entry, ...readPublication(entry.file) })),
    consumer: parseJsonOrNull(consumerOut),
    consumerSpawnError,
    consumerStderr,
    producers,
  }
}

// 자식이 끝나거나(`close`) 시작하지 못하면(`error`) 풀리는 약속. 자식을 만든 직후 불러 이벤트를 놓치지 않는다.
function waitForClose(child: ChildProcess) {
  return new Promise<true>((resolve) => {
    child.once('close', () => {
      resolve(true)
    })
    child.once('error', () => {
      resolve(true)
    })
  })
}

// `promise` 가 `timeoutMs` 안에 풀리면 true, 넘기면 false. 타이머는 항상 정리한다.
async function settlesWithin(promise: Promise<true>, timeoutMs: number) {
  let timer: NodeJS.Timeout | undefined
  const expired = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      resolve(false)
    }, timeoutMs)
  })
  try {
    return await Promise.race([promise, expired])
  } finally {
    clearTimeout(timer)
  }
}

/** 자식 하나를 **비동기로** 띄운다 — `spawnSync` 로는 부모가 블록돼 겹쳐 돌릴 수 없다(AT6 선례). */
function runChild(scriptPath: string, args: readonly string[], timeoutMs: number) {
  return new Promise<GeneratorChildObservation>((resolve) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      env: {
        ...process.env,
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'safe.directory',
        GIT_CONFIG_VALUE_0: '*',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += String(chunk)
    })
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs)
    child.on('close', (exitCode) => {
      clearTimeout(timer)
      resolve({ exitCode, stderr, stdout })
    })
    // spawn 자체가 실패하면(실행 파일 오류 등) `close` 가 오지 않을 수 있다 — 종료 코드 없는 관측으로
    // 남기고 오류 내용을 stderr 에 싣는다(listener 없는 'error' 는 프로세스를 죽인다).
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ exitCode: null, stderr: `${stderr}${error.message}`, stdout })
    })
  })
}

/**
 * 발행물 1건의 **세대 좌표**를 캔다(판정하지 않는다).
 *
 * ★ 값이 없는 상관 토큰 축을 쓰면 `new Set(...).size === 1` 이 값 전부
 *   `null` 로 **공허 통과**한다(`Set{null}.size === 1`). 그래서 이 하네스가 **`sourceCommit`·
 *   `generatedAt` 두 축을 함께** 실어 보낸다.
 *   두 축은 "판정" 이 아니라 **관측**이다 — `readArtifact` 의 판정 경로(신선도 판정)에 넣지 않으므로
 *   "아티팩트 신선도 판정은 없다" 는 계약과 충돌하지 않는다.
 */
function readPublication(file: string) {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return {
      generatedAt: isObjectRecord(parsed) ? (parsed.generatedAt ?? null) : null,
      parsed,
      sourceCommit: isObjectRecord(parsed) ? (parsed.sourceCommit ?? null) : null,
    }
  } catch {
    return { generatedAt: null, parsed: null, sourceCommit: null }
  }
}

function parseJsonOrNull(raw: string) {
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed
  } catch {
    return null
  }
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

// 수동 `'file://' + absolute` 조립은 공백·`#`·`?` 등에서 파손되고 플랫폼(드라이브 문자 등)에 따라
// 비이식적이다 — 표준 API 가 경로 인코딩을 책임지게 한다(Node `node:url` 문서: `pathToFileURL`).
function pathToUrl(absolute: string) {
  return pathToFileURL(absolute).href
}

/** 자식 하나를 동기로 돌리는 편의(워밍업 등) — 경합이 아닌 준비 단계 전용이다. */
export function runGeneratorOnce({
  args = [],
  script = 'summary.ts',
  vault,
}: GeneratorOnceOptions): GeneratorChildObservation {
  const child: SpawnSyncReturns<string | null> = spawnSync(
    process.execPath,
    [path.join(SCRIPTS_DIR, script), '--vault', vault, ...args],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'safe.directory',
        GIT_CONFIG_VALUE_0: '*',
      },
      maxBuffer: 64 * 1024 * 1024,
    },
  )
  return { exitCode: child.status, stderr: child.stderr ?? '', stdout: child.stdout ?? '' }
}
