// CLI **자식 프로세스 계측** 드라이버. **`expect` 금지**.
//
// 왜 소스가 아니라 실행을 보는가: `runSummaryGenerator` 의 재생성 분기가 `await import()` 라서
//   소스의 정적 import 만 따지면 **렌더 툴체인이 실제로 로드되는 상태**를 놓친다. 이 리포에서 "새 가드
//   자체가 공허" 는 3회 연속 결함원이었다. 그래서 "열지 않았다" 를 **실행에서** 관측한다. 정적 import
//   는 프로그램 시작 때 모두 로드되므로 이 관측이 정적 간선까지 포함하고, `import type` 은 지워져
//   세지 않는다.
//
// 계측 수단(Node v24.16.0 에서 실측):
//   · 주(主) `NODE_V8_COVERAGE=<케이스별 새 디렉토리>` → 산출 JSON 의 `result[].url` = **실행된** 스크립트
//     표준 Node 기능이라 훅 모듈이 필요 없고, "해석됐다" 보다 "실행됐다" 가 강한 주장이다.
//   · 보조 `module.register` resolve 훅(해석 지정자) — §8 측정 기록용이며 **게이트로 쓰지 않는다**.
//   · 기각 벽시계 임계값(flaky · 9p·부하 의존) · `strace`/`lsof`(컨테이너 권한·이식성).
//
// ★ 부모가 `vitest --coverage`(v8 provider)로 `NODE_V8_COVERAGE` 를 이미 갖고 있을 수 있다 → 자식 env 에
//   **명시 override** 한다. ★ 케이스마다 **새 mkdtemp** 다 — 재사용하면 앞 케이스의 url 이 섞여 TR3 이
//   조용히 공허해진다.
//
// **판정하지 않는다 — 사실만 센다.** "없다/있다" 는 전부 `scripts/__tests__/servingCostProfile.invariant.test.ts` 본문이 단언한다.
// vitest.config.ts 는 `scripts/**/*.test.ts` 를 수집하므로 test-utils 의 일반 `.ts` 는 수집하지 않는다.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { makeGitCountShim } from './gitCountShim.ts'

import type { SpawnSyncReturns } from 'node:child_process'

const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export interface CliRunOptions {
  cwd?: string | undefined
  env?: NodeJS.ProcessEnv | undefined
  timeoutMs?: number | undefined
  vault?: string | undefined
}

export interface CliObservation {
  exitCode: number | null
  gitCalls: string[][]
  loadedUrls: string[]
  stderr: string
  stdout: string
}

/**
 * 조회 CLI 가 로드해도 되는 서드파티 패키지 — 스키마 검증기(ajv)와 그 의존성 중 실제로 로드되는 것뿐이다.
 * 억제 목록 검사가 이 검증기를 쓰므로 조회 경로의 정적 import 가 끌고 온다. ajv 의 standalone 코드 생성
 * 경로에서만 쓰이는 `require-from-string` 은 로드되지 않으므로 허용하지 않는다.
 */
const SCHEMA_VALIDATOR_PACKAGES: ReadonlySet<string> = new Set([
  'ajv',
  'fast-deep-equal',
  'fast-uri',
  'json-schema-traverse',
])

const NODE_MODULES_SEGMENT = '/node_modules/'

/**
 * 로드된 모듈 url 중 **허용 목록 밖** 서드파티 패키지의 url 만 돌려준다. 빈 배열이 아니면 조회 경로가
 * 검증기 밖의 패키지를 끌어왔다는 뜻이다.
 */
export function unexpectedNodeModuleUrls(urls: readonly string[]): string[] {
  return urls.filter((url) => {
    const at = url.lastIndexOf(NODE_MODULES_SEGMENT)
    if (at === -1) return false
    const [first = '', second = ''] = url.slice(at + NODE_MODULES_SEGMENT.length).split('/', 2)
    const packageName = first.startsWith('@') ? `${first}/${second}` : first
    return !SCHEMA_VALIDATOR_PACKAGES.has(packageName)
  })
}

interface CoverageRecord {
  url?: unknown
}

interface CoverageDocument {
  result?: readonly CoverageRecord[] | null | undefined
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

function assertCoverageDocument(value: unknown): asserts value is CoverageDocument {
  if (
    !isObjectRecord(value) ||
    !(
      value.result === undefined ||
      value.result === null ||
      (Array.isArray(value.result) &&
        value.result.every((record: unknown) => isObjectRecord(record)))
    )
  ) {
    throw new TypeError('V8 커버리지 보고 형식이 잘못됐다')
  }
}

/**
 * sas-wiki CLI 를 자식으로 띄우면서 **git argv** 와 **실행된 모듈 url** 을 동시에 수집한다.
 *
 * @param scriptName `scripts/` 아래 CLI 파일명(예: `'feeds.ts'`)
 * @param args CLI 인자(`--vault` 는 `vault` 옵션이 붙인다)
 * @returns `gitCalls` = 자식이 낸 git 호출의 argv 배열들 · `loadedUrls` = 실행된 모듈 url(중복 제거·정렬)
 */
// 이 헬퍼가 항상 강제하는 환경변수 — 호출부가 `env` 옵션으로 덮어쓰면 계측(NODE_V8_COVERAGE)이나
// 9p safe.directory 방어가 조용히 무효화된다. 공유 헬퍼라 "조용한 무시"가 다음 호출부를 속인다 —
// 충돌은 무시하지 않고 즉시 던진다(스프레드 순서만으로는 "덮어썼는데 왜 안 먹히지" 를 남긴다).
const FORCED_ENV_KEYS = [
  'GIT_CONFIG_COUNT',
  'GIT_CONFIG_KEY_0',
  'GIT_CONFIG_VALUE_0',
  'NODE_V8_COVERAGE',
]

export function runCliWithLoadLog(
  scriptName: string,
  args: readonly string[] = [],
  options: CliRunOptions = {},
): CliObservation {
  const { cwd, env: extraEnv = {}, timeoutMs = 120_000, vault } = options
  const collidingKeys = FORCED_ENV_KEYS.filter((key) => Reflect.has(extraEnv, key))
  if (collidingKeys.length > 0) {
    throw new Error(
      `runCliWithLoadLog: extraEnv 가 강제 변수를 덮으려 한다(${collidingKeys.join(', ')}) — ` +
        '이 헬퍼는 계측·safe.directory 방어를 항상 강제한다. 호출부에서 이 키들을 넘기지 마라.',
    )
  }
  const shim = makeGitCountShim()
  const coverageDir = mkdtempSync(path.join(tmpdir(), 'wiki-v8cov-'))
  const scriptPath = path.join(SCRIPTS_DIR, scriptName)
  const argv = vault === undefined ? [...args] : ['--vault', vault, ...args]

  try {
    const child: SpawnSyncReturns<string | null> = spawnSync(
      process.execPath,
      [scriptPath, ...argv],
      {
        cwd: cwd ?? vault ?? SCRIPTS_DIR,
        encoding: 'utf8',
        env: {
          ...shim.env(process.env),
          // ★ 강제 변수는 항상 `extraEnv` **뒤**(=이긴다)에 둔다. 위 사전 검사가 이미 충돌을 막지만,
          //   스프레드 순서 자체도 방어선으로 유지한다(이중 방어 — 검사 로직만 믿지 않는다).
          ...extraEnv,
          // 9p 소유자 불일치 방어 — 실 리포를 spawn 할 때 safe.directory 를 명시한다.
          GIT_CONFIG_COUNT: '1',
          GIT_CONFIG_KEY_0: 'safe.directory',
          GIT_CONFIG_VALUE_0: '*',
          // ★ 부모 값을 그대로 물려받으면 앞 실행의 url 이 섞인다 — 반드시 덮어쓴다.
          NODE_V8_COVERAGE: coverageDir,
        },
        maxBuffer: 64 * 1024 * 1024,
        timeout: timeoutMs,
      },
    )

    return {
      exitCode: child.status,
      gitCalls: shim.read(),
      loadedUrls: readCoverageUrls(coverageDir),
      stderr: child.stderr ?? '',
      stdout: child.stdout ?? '',
    }
  } finally {
    rmSync(coverageDir, { force: true, recursive: true })
    rmSync(shim.root, { force: true, recursive: true })
  }
}

/** V8 커버리지 산출물에서 **실행된** 스크립트 url 집합을 캔다. 읽기 실패는 빈 목록이다(사실 보고). */
function readCoverageUrls(coverageDir: string) {
  const urls = new Set<string>()
  let entries
  try {
    entries = readdirSync(coverageDir)
  } catch {
    return []
  }
  for (const name of entries) {
    if (!name.endsWith('.json')) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(path.join(coverageDir, name), 'utf8'))
    } catch {
      continue
    }
    assertCoverageDocument(parsed)
    const records = parsed.result ?? []
    for (const record of records) {
      if (typeof record.url === 'string') urls.add(record.url)
    }
  }
  return [...urls].toSorted()
}
