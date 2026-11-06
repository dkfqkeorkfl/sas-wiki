// @vitest-environment node
//
// P4 · Task 4 — 독자 전면 불신 `readArtifact() -> Fresh | Stale` (D-E · R4) — tdd §3.4 (RD0~RD11)
//
// RED 사유(전 케이스 · **미구현**): `scripts/lib/artifact.mjs` 와 `readArtifact` export 가 **없다**.
//   지연 import + 케이스별 되던지기 + **seam 존재 선단언**(규범 C10)으로, 부재가 collection error 로
//   접혀 rtk 에 PASS 로 오보고되는 것을 막는다(tdd §7.3).
//
// ★ **이 절이 이 phase 에서 공허해지기 가장 쉽다**(tdd §2.3 규범 C). `env` 표지·
//   `schemaVersion` 검사는 **평소엔 항상 통과하는 방어층**이라, 정상 경로만 도는 테스트로는 그것이
//   구현돼 있는지조차 알 수 없다. 그래서 각 층을 **커밋된 적대적 픽스처**로 개별 발동시키고,
//   §6 CX2~CX6·CX9 가 각 층을 개별로 깨서 red 를 확인한다. **어느 층이 CX 에서 red 0 이면 그 층은 장식이다.**
//
// ★ 이 함수가 fsync 생략을 비준한다(R4). Windows/WSL 에서 libuv 의 rename 은
//   `MoveFileExW(MOVEFILE_REPLACE_EXISTING)` 단독 호출이고 MS 문서가 그 조합에 **원자성을 명시하지
//   않는다** — 즉 안전은 쓰기 측이 아니라 **읽기 측 불신**에 걸려 있다. 나중에 누가 "최적화" 라며
//   이 불신을 걷어내려 하면 이 파일이 그 방어 근거다(F-25).
//
// 규범 A: 픽스처의 `schemaVersion`·`env` 기대값은 전부 **리터럴**이다. 프로덕션
//   상수에서 유도하면 상수와 픽스처가 함께 드리프트해 완전히 공허해진다. 그 대가는 **RD10** 이 갚는다
//   (픽스처 ↔ 코드 상수 대조 — 픽스처를 장식이 아니게 만드는 유일한 고리).
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, describe, expect, it } from 'vitest'

import { buildSummary } from '../payloads.ts'
import type { ArtifactReadResult, readArtifact } from '../artifact.ts'
import { isPlainObject } from '../schemaValidator.ts'
import { cleanup } from '#scripts/test-utils/tmpGitVault'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ARTIFACT_FIXTURE_DIR = path.join(HERE, '..', '__fixtures__', 'artifact')

// 커밋된 **적대적** 아티팩트 픽스처 로더.
//
// 왜 tmp 생성이 아니라 **커밋된 파일**인가: 미래의 두 번째 언어 소비자(Rust)가 같은 바이트로
//   같은 판정을 내는지 대조할 기준이 필요하다. 런타임에 조립하면 그 기준이 사라진다.
//   JSON-Schema-Test-Suite 패턴 — 소비자가 이미 이 리포를 서브모듈로 갖고 있어 새 메커니즘이 0 이다.
//
// ★ `truncated.json` 은 **실제로 `JSON.parse` 를 깨뜨린다**(문자열 한가운데서 절단). 유효 JSON 을
//   "절단" 이라 부르면 RD2 는 장식이다. 그래서 이 로더는 **파싱하지 않는 통로**
//   (`readArtifactFixtureText`)를 반드시 함께 제공한다.

/**
 * `target` 이 `base` 안쪽(자기 자신 포함)인지 확인하고 절대경로를 돌려준다. 벗어나면 **throw** 한다.
 * 문자열 `startsWith` 만 쓰면 `<base>-evil` 같은 형제 디렉토리가 접두어로 통과한다 — 그래서 경계 뒤에
 * 구분자를 강제한다.
 */
function assertContained(base: string, target: string, label: string) {
  const resolvedBase = path.resolve(base)
  const resolvedTarget = path.resolve(target)
  const contained =
    resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + path.sep)
  if (!contained) {
    throw new Error(
      `[containment] ${label} 이 기준 디렉토리 밖을 가리킨다: ${resolvedTarget} (기준: ${resolvedBase})`,
    )
  }
  return resolvedTarget
}

/** 픽스처 절대 경로. 존재 여부는 확인하지 않는다(부재도 스펙이 관측할 사실이다). `name` 에 `..` 가
 *  섞여 `ARTIFACT_FIXTURE_DIR` 밖을 가리키면 throw(containment). */
function artifactFixturePath(name: string) {
  return assertContained(
    ARTIFACT_FIXTURE_DIR,
    path.join(ARTIFACT_FIXTURE_DIR, name),
    'artifactFixturePath(name)',
  )
}

/** 픽스처 **바이트**(utf8 텍스트). 파싱하지 않는다 — `truncated.json` 은 파싱되지 않는 것이 계약이다. */
function readArtifactFixtureText(name: string) {
  return readFileSync(artifactFixturePath(name), 'utf8')
}

/**
 * 픽스처를 **tmp 로 복사**해 경로를 돌려준다.
 *
 * 권한 변조(RD8 EACCES) 같은 파괴적 관측은 커밋된 원본에 하면 안 된다 — 워킹트리가 더러워지고
 * 다음 케이스가 그 잔재를 본다. 복사본에만 한다.
 *
 * 복사본은 `destDir` 아래 같은 `name` 으로 둔다. 원본과 목적지 경계를 따로 본다 — `../artifact/x.json`
 * 같은 이름은 원본 경계 안이어도 목적지 경계 밖으로 나간다. 어느 쪽이든 벗어나면 쓰기 전에 throw 한다.
 */
function copyArtifactFixture(name: string, destinationDir: string) {
  const source = artifactFixturePath(name)
  const destination = assertContained(
    destinationDir,
    path.join(destinationDir, name),
    'copyArtifactFixture(destDir, name)',
  )
  mkdirSync(path.dirname(destination), { recursive: true })
  copyFileSync(source, destination)
  return destination
}

async function loadArtifact() {
  try {
    return await import('../artifact.ts')
  } catch (error) {
    return { __loadError: error instanceof Error ? error.message : String(error) }
  }
}
const loaded = await loadArtifact()

/**
 * **`throw 하지 않는다` 계열 전용 seam 가드**(규범 C10).
 *
 * `read()` 자신이 미구현 시 throw 하므로, 그것을 확인하지 않고 "throw 없음" 을 단언하면 「미구현
 * sentinel throw」가 「실패 경로 throw」로 위장해 RED 가 **공허하게 green** 이 된다(P3 에서 GN8·AT5 가
 * 실제로 그렇게 통과했다).
 */
function expectSeamPresent() {
  expect(
    '__loadError' in loaded ? loaded.__loadError : undefined,
    'scripts/lib/artifact.ts 로드',
  ).toBeUndefined()
  expect(
    'readArtifact' in loaded ? typeof loaded.readArtifact : 'undefined',
    'readArtifact export',
  ).toBe('function')
}

function read(input: Parameters<typeof readArtifact>[0]) {
  if ('__loadError' in loaded) {
    throw new Error(
      `[RED] scripts/lib/artifact.ts 가 아직 없다 (P4 Task 4 미구현): ${loaded.__loadError}`,
    )
  }
  if (typeof loaded.readArtifact !== 'function') {
    throw new TypeError('[RED] artifact.ts 에 readArtifact export 가 아직 없다')
  }
  return loaded.readArtifact(input)
}

function assertFresh(
  result: ArtifactReadResult,
): asserts result is Extract<ArtifactReadResult, { fresh: true }> {
  if (!result.fresh) throw new Error('정상 아티팩트가 아니다')
}

function assertStale(
  result: ArtifactReadResult | undefined,
): asserts result is Extract<ArtifactReadResult, { fresh: false }> {
  if (result === undefined || result.fresh) throw new Error('stale 아티팩트 결과가 없다')
}

interface DocPayload {
  docs: Record<string, unknown>[]
  env?: unknown
}

function assertDocPayload(value: unknown): asserts value is DocPayload {
  if (!isPlainObject(value) || !Array.isArray(value.docs) || !value.docs.every(isPlainObject)) {
    throw new Error('문서 배열이 있는 payload가 아니다')
  }
}

/**
 * 트립와이어(RD11) 전용 — 소스를 **읽기만** 한다.
 *
 * **승계가 아니라 대체**다. 이전 앵커는 서빙 스크립트가 `readArtifact`를 배선해 단일 독자 경로를
 * 유지하는지 지켰다. 이제 feeds와 wiki 모두 아티팩트를 읽지 않아 그 배선은 사라졌고, 새 앵커는
 * `lib/artifact.mjs`가 단일 독자 함수를 계속 export하는지 지킨다. 이 양성 앵커가 있어야 아래의 생성기
 * 호출·직접 파일 읽기 부재 단언이 「관련 코드를 전부 지우면 통과」하는 공허한 가드가 되지 않는다.
 */
const ARTIFACT_SOURCE = path.resolve(HERE, '..', 'artifact.ts')
const SERVING_SOURCES = {
  'feeds.ts': path.resolve(HERE, '..', '..', 'feeds.ts'),
  'wiki.ts': path.resolve(HERE, '..', '..', 'wiki.ts'),
}

// ── 커밋 픽스처가 선언한 값 — 전부 **리터럴**이다(규범 A) ──────────────────────────────────────
// v3 P1 · D29 — 내부 wire 계약 번호를 **1 로 리셋**한다(§4.3 ② · plan Task 2). 이 값은 발행물 3종 +
//   wire 3 페이로드 공용이며, 리터럴 복제는 **복제로 유지한다**(import 로 바꾸면 구현이 어떤 값이든
//   통과한다 — 규범 A). RD10 이 이 드리프트를 실제로 잡는다: 픽스처
//   (`scripts/lib/__fixtures__/artifact/*.json`)를 함께 갱신하는 것은 GREEN(C3)의 몫이고,
//   `schema-version-next.json` 은 **항상 "다음 버전"** 이어야 하므로 2로 내린다.
const SCHEMA_VERSION = 1
const ENV = 'dev'
const DOC_ID = '0192a000-0000-7000-8000-0000000000aa'

/** 정상 기대치 — 이 조합에서 `valid.json` 은 Fresh 여야 하고, 적대 픽스처는 각자 한 층씩 걸려야 한다. */
const EXPECT_DEV = {
  env: ENV,
  schemaVersion: SCHEMA_VERSION,
}

// ── stale 사유 리터럴(§3.0 seam) ────────────────────────────────────────────────────────────────
const MISSING = 'missing'
const UNREADABLE = 'unreadable'
const MALFORMED = 'malformed'
const SCHEMA_VERSION_MISMATCH = 'schema-version-mismatch'
const ENV_MISMATCH = 'env-mismatch'

const tmps: string[] = []
afterAll(() => {
  for (const dir of tmps) {
    try {
      chmodSync(dir, 0o700)
    } catch {
      // 권한 복구는 최선 노력이다 — 실패해도 정리 자체를 막지 않는다.
    }
  }
  cleanup(...tmps)
})

function makeTmp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'wiki-rd-'))
  tmps.push(dir)
  return dir
}

/** 픽스처를 읽어 stale 사유를 캔다(케이스 본문이 짧아지도록 — 단언은 각 케이스가 한다). */
function readFixture(name: string) {
  return read({ expect: EXPECT_DEV, path: artifactFixturePath(name) })
}

const IS_ROOT = typeof process.getuid === 'function' && process.getuid() === 0

describe('readArtifact — 대조군 (RD0 · 🔴RED 미구현)', () => {
  it('RD0: 유효 아티팩트 + 맞는 기대치 → `fresh: true` 이고 **원본 payload** 를 그대로 준다', () => {
    // ★ 이 대조군이 없으면 **"무조건 stale"** 인 구현이 RD1~RD8 을 전부 통과한다 — 그리고 dev 는
    //   매 요청 18초 재생성을 돌면서도 테스트는 전부 green 인 상태가 된다.
    expectSeamPresent()

    const result = readFixture('valid.json')

    expect(result.fresh).toBe(true)
    assertFresh(result)
    assertDocPayload(result.payload)
    expect(result.payload.docs.map((doc) => doc.id)).toEqual([DOC_ID])
    // 봉투는 **검증자이지 필터가 아니다** — 읽은 것을 깎지 않는다.
    expect(result.payload.env).toBe(ENV)
  })
})

describe('readArtifact — 부재·읽기 실패 (RD1·RD8·RD8b · 🔴RED 미구현)', () => {
  it('RD1: 존재하지 않는 경로 → stale(`missing`) · **throw 없음**', () => {
    expectSeamPresent() // 규범 C10 — 미구현 throw 가 "실패 경로 throw" 로 위장하는 것을 막는다
    const absent = path.join(makeTmp(), 'no-such-artifact.json')

    let result: ArtifactReadResult | undefined
    expect(() => {
      result = read({ expect: EXPECT_DEV, path: absent })
    }, 'readArtifact 는 모든 실패를 stale 로 접는다 — throw 하지 않는다').not.toThrow()

    assertStale(result)
    expect(result.fresh).toBe(false)
    expect(result.reason).toBe(MISSING)
    expect('payload' in result ? result.payload : undefined).toBeUndefined() // stale 은 본문을 흘리지 않는다
  })

  it('RD8b: 경로가 **디렉토리**다(EISDIR) → stale(`unreadable`) · **throw 없음**', () => {
    // ★ `unreadable` 층의 **항상 실행되는** 케이스다. RD8(EACCES)은 root 에서 skip 되는데, 그러면
    //   CI 가 root 로 돌 때 이 사유의 커버리지가 **0 인 채 green** 으로 보인다 — 이 리포가 반복해 온
    //   공허 가드 형태다. `readFileSync(<디렉토리>)` 는 uid 와 무관하게 EISDIR 이라 root 도 뚫지 못한다.
    //   실제로도 도달 가능한 상태다: `cache/summary.dev.json` 자리에 디렉토리가 만들어지면(도구 오조작·
    //   부분 복원) 독자는 그것을 stale 로 접고 재생성해야지 dev 를 죽이면 안 된다.
    //   ☞ **짝은 아래 RD8(EACCES)** 이고 그쪽은 root 에서 skip 되는 **Deprioritize** 다(§10.3-4 ③).
    //     이 케이스를 지우면 root CI 에서 `unreadable` 커버리지가 0 이 된다 — 함께 읽을 것.
    expectSeamPresent()
    const asDirectory = makeTmp() // 파일이 아니라 디렉토리 자체를 준다

    let result: ArtifactReadResult | undefined
    expect(() => {
      result = read({ expect: EXPECT_DEV, path: asDirectory })
    }, 'readArtifact 는 모든 읽기 실패를 stale 로 접는다 — throw 하지 않는다').not.toThrow()

    assertStale(result)
    expect(result.fresh).toBe(false)
    expect(result.reason).toBe(UNREADABLE)
  })

  it.skipIf(IS_ROOT)('RD8: 권한 없는 파일(EACCES) → stale(`unreadable`) · **throw 없음**', () => {
    // RD8b 의 **보너스**다(EACCES 특화). root 는 `chmod 000` 을 우회하므로 그 환경에서만 skip 되고,
    //   사유는 §8-11 에 기록한다(조용한 skip 금지). 층 자체의 커버리지는 RD8b 가 항상 보장한다.
    //
    // ★ REFACTOR 분류(tdd §10.3-4 ③) = **Deprioritize**. Delete 가 아닌 이유: EACCES 는 EISDIR 과
    //   **다른 errno 경로**이고(권한 대 파일종류), 실제로 더 흔한 형태다 — 지우면 그 축이 사라진다.
    //   Archive 도 아니다(기능이 없어진 게 아니라 **환경에 따라 실행 여부가 갈릴 뿐**이다). 그래서
    //   비-root 에서는 항상 돌고, root CI 에서만 빠지며 그 사실이 §8-11 에 수치로 남는다.
    //   ☞ **짝은 위의 RD8b(EISDIR)** 다 — uid 와 무관하므로 root 에서도 반드시 실행된다.
    //     즉 이 케이스가 skip 돼도 `unreadable` 사유의 커버리지는 0 이 되지 않는다.
    expectSeamPresent()
    const dir = makeTmp()
    const copied = copyArtifactFixture('valid.json', dir)
    chmodSync(copied, 0o000)

    let result: ArtifactReadResult | undefined
    expect(() => {
      result = read({ expect: EXPECT_DEV, path: copied })
    }).not.toThrow()

    assertStale(result)
    expect(result.fresh).toBe(false)
    expect(result.reason).toBe(UNREADABLE)
  })
})

describe('readArtifact — 쓰레기·절단 (RD2 · 🔴RED 미구현)', () => {
  it('RD2: `JSON.parse` 가 깨지는 파일 → stale(`malformed`)', () => {
    // ★ 앵커(비공허성): 그 픽스처가 **실제로** 파싱을 깨뜨린다. 유효 JSON 을 "절단" 이라 부르면
    //   이 케이스는 장식이다(plan Task 4 GOTCHA). rename 원자성이 문서 보장되지 않는 환경(R4)에서
    //   반쪽 파일은 **가정이 아니라 실제 조건**이다.
    expectSeamPresent()
    expect(() => {
      JSON.parse(readArtifactFixtureText('truncated.json'))
    }).toThrow()

    const result = readFixture('truncated.json')

    assertStale(result)
    expect(result.fresh).toBe(false)
    expect(result.reason).toBe(MALFORMED)
  })
})

describe('readArtifact — 버전·env (RD5·RD7)', () => {
  it('RD5: 미지 `schemaVersion` → stale(`schema-version-mismatch`) · **hard-fail 아님**', () => {
    // ★ 「호환 분기 금지」의 물질화(지배 원칙 3): 옛/새 계약을 동시에 지원하지 않고, 미지 버전은
    //   **stale → 재생성**으로 접는다(TypeScript `buildInfo.version !== version` 선례).
    //   throw 하면 미지 버전 파일 하나가 dev 를 통째로 죽인다.
    expectSeamPresent()

    let result: ArtifactReadResult | undefined
    expect(() => {
      result = readFixture('schema-version-next.json')
    }, '미지 버전은 hard-fail 이 아니라 stale 이다').not.toThrow()

    assertStale(result)
    expect(result.fresh).toBe(false)
    expect(result.reason).toBe(SCHEMA_VERSION_MISMATCH)
  })

  it('RD7: 파일 안 `env` 가 기대와 다르다 → stale(`env-mismatch`)', () => {
    // 이 파일은 schemaVersion 이 맞고 **env 만** 다르다(층 분리).
    expectSeamPresent()

    const result = readFixture('env-mismatch.json')

    assertStale(result)
    expect(result.fresh).toBe(false)
    expect(result.reason).toBe(ENV_MISMATCH)
  })
})

describe('readArtifact — 진단 채널 (RD9 · 🔴RED(flip) 7 → 5)', () => {
  it('RD9: 서로 다른 실패 모드 **5종**이 서로 다른 `reason` 을 낸다 (전부 `stale` 로 뭉개지 않는다)', () => {
    // ★ 사유를 뭉개면 "왜 재생성됐는지" 를 영원히 모른다 — P3 F5(제외 사유의 관측 채널)와 같은 축이고,
    //   REFACTOR 때 `readArtifact` 를 평평한 early-return 사슬로 두라는 이유이기도 하다(§10.3-3).
    //
    // `unreadable` 은 **EISDIR**(RD8b)로 관측한다 — root 에서도 실행돼야 개수가 항상 같다.
    //
    // 🔴 v3 P1(§4.3 ① · plan Task 4): 판별층 두 개가 사라지면서 실패 모드가 **7 → 5** 로 줄고,
    //   입력도 함께 바뀐다 — 삭제되는 3픽스처 중 2개를 여기서 쓰고 있었다. 파일만 지우면
    //   `missing` 3중복으로 집합 크기가 어긋난다. **개수만 내리지 않고 집합을 함께 못박는다**(규범 N).
    expectSeamPresent()
    const dir = makeTmp()

    const results = [
      read({ expect: EXPECT_DEV, path: path.join(dir, 'no-such.json') }),
      read({ expect: EXPECT_DEV, path: dir }),
      readFixture('truncated.json'),
      readFixture('schema-version-next.json'),
      readFixture('env-mismatch.json'),
    ]
    const reasons = results.map((result) => {
      assertStale(result)
      return result.reason
    })

    expect(reasons).not.toContain(undefined)
    expect(reasons).toHaveLength(5) // 실패 모드 5종이 환경과 무관하게 항상 관측된다
    expect(new Set(reasons).size).toBe(reasons.length)
    // 규범 N — *어느* 5종인지까지 못박는다. 개수만 두면 엉뚱한 사유가 하나 들어오고 하나 빠져도 통과한다.
    expect(reasons.toSorted()).toEqual([
      ENV_MISMATCH,
      MALFORMED,
      MISSING,
      SCHEMA_VERSION_MISMATCH,
      UNREADABLE,
    ])
  })
})

// ────────────────────────────────────────────────────────────────────────────
// NB — 비객체 JSON 승계 (v3 P1 Task 3 · tdd §3.3 · **CX3 의 선행 조건**)
// ────────────────────────────────────────────────────────────────────────────

describe('readArtifact — 비객체 JSON (NB1~NB4 · 🔴RED 픽스처·승계 미구현)', () => {
  // 🔴 왜 지금 red 인가: 현행 첫 검사가 발행자 표지 층이라 세 픽스처가 **그 사유**로 걸린다. 두 층이
  //   사라지면 `payload?.schemaVersion !== expected.schemaVersion` 이 **첫 검사**가 되고, `[]`·
  //   `"nope"`·`null` 이 전부 거기서 `undefined !== 1` 로 걸려야 한다.
  // ★ 이 세 케이스가 없으면 `artifact.mjs` 의 `?.` 승계를 빠뜨려도 아무도 모른다 — 현행 픽스처 7종이
  //   **전부 객체 JSON** 이라 `?.` 를 지워도 red 가 되지 않는다(다이제스트 §2-E 실측). 승계를 빠뜨리면
  //   `null.schemaVersion` 이 **throw** 하는데, 그 함수의 계약은 _"throw 하지 않는다"_(`artifact.mjs:61`)다.
  // ☞ webfront 쪽은 조치 불요다 — `plugin.ts:432-435` 가 payload 를 `{}` 폴백으로 캐스팅한다.
  //   **두 리포의 방어 형태가 다르다**는 사실 자체를 여기 남긴다.
  it.each([
    ['NB1', 'non-object-array.json', '[]'],
    ['NB2', 'non-object-string.json', '"nope"'],
    ['NB3', 'non-object-null.json', 'null'],
  ])('%s: `%s`(%s) → throw 없이 stale(`schema-version-mismatch`)', (_id, fixture, literal) => {
    expectSeamPresent()
    // 앵커: 그 픽스처가 **실제로 그 리터럴**이다(엉뚱한 파일을 읽고 통과하는 것을 배제).
    expect(readArtifactFixtureText(fixture).trim()).toBe(literal)

    let result: ArtifactReadResult | undefined
    expect(() => {
      result = readFixture(fixture)
    }, 'readArtifact 는 모든 실패를 stale 로 접는다 — throw 하지 않는다').not.toThrow()

    assertStale(result)
    expect(result.fresh).toBe(false)
    expect(result.reason).toBe(SCHEMA_VERSION_MISMATCH)
  })

  it('NB4: 같은 독자가 **정상 입력에서는 fresh** 를 낸다 (전부 stale 로 접는 구현 배제)', () => {
    // ★ 짝 가드다. NB1~NB3 만 두면 "무조건 stale" 인 구현이 셋을 전부 통과한다.
    // ☞ 이 케이스는 C2(RED 커밋) 시점에 **red** 다 — 같은 파일의 계약 버전 리터럴이 1 로 flip 됐고
    //   커밋 픽스처는 아직 옛 값을 담고 있기 때문이다(픽스처 갱신은 C3 · §4.3 ②). C3 이후 green 이
    //   되고, 그때부터는 회귀 못으로 산다.
    expectSeamPresent()

    const result = readFixture('valid.json')

    expect(result.fresh).toBe(true)
    assertFresh(result)
    assertDocPayload(result.payload)
    expect(result.payload.docs.map((doc) => doc.id)).toEqual([DOC_ID])
  })
})

describe('픽스처 ↔ 코드 상수 대조 (RD10 · 🔴RED 미구현)', () => {
  it('RD10: 커밋 픽스처의 `schemaVersion` 이 **코드가 발행하는 값**과 같다', () => {
    // ★ plan CX 9 를 케이스로 승격한 자리 — **픽스처를 장식이 아니게 만드는 유일한 고리**다.
    //   규범 A 때문에 픽스처는 리터럴인데, 그러면 상수만 올리고 픽스처를 안 고쳐도 아무도 모른다.
    //   여기가 그때 red 가 되어 "리터럴 픽스처를 함께 갱신하라" 고 말한다(PR5 트립와이어와 동형).
    expectSeamPresent()

    const published = buildSummary({
      docs: [],
      env: 'dev',
      generatedAt: '2026-07-27T00:00:00.000Z',
      sourceCommit: '9a1b2c3d4e5f60718293a4b5c6d7e8f901234567',
      tags: {},
      tree: [],
    })
    const fixture: unknown = JSON.parse(readArtifactFixtureText('valid.json'))
    if (!isPlainObject(fixture)) throw new Error('픽스처가 객체가 아니다')

    expect(fixture.schemaVersion).toBe(published.schemaVersion)
    // 앵커: 대조가 **리터럴 기대치와도** 맞는다(양쪽이 함께 드리프트해 서로만 맞는 것을 배제).
    expect(fixture.schemaVersion).toBe(SCHEMA_VERSION)
  })
})

describe('독자 함수 보존과 서빙 경로 부재 트립와이어 (RD11)', () => {
  it('RD11: `readArtifact` export는 남고 feeds·wiki는 생성기나 파일 읽기를 직접 호출하지 않는다', () => {
    const artifactSource = readFileSync(ARTIFACT_SOURCE, 'utf8')
    const feedsSource = readFileSync(SERVING_SOURCES['feeds.ts'], 'utf8')
    const wikiSource = readFileSync(SERVING_SOURCES['wiki.ts'], 'utf8')

    // 양성 앵커: 독자 함수 자체를 지워 아래 부재 단언만 공허하게 통과시키는 변경을 막는다.
    expect(artifactSource).toMatch(/^export function readArtifact\(/mu)

    // 🔴 부재 ①: 조회 경로가 **생성기를 부르지 않는다**. 부르면 판정·재생성이라는 두 번째 읽기
    //   경로가 서빙 안에 되살아나고, 그것이 정확히 이 phase 가 없애는 lazy 재생성이다.
    expect(feedsSource).not.toContain('runSummaryGenerator')
    expect(wikiSource).not.toContain('runSummaryGenerator')

    // 🔴 부재 ②: 아티팩트를 **손수** 읽지 않는다(옛 `readFreshCache`·`readMatchingReport` 부재
    //   단언의 승계). 직접 파일을 열면 "실패를 stale 로 접는" 규율이 두 곳에서 각자 살게 된다.
    expect(feedsSource).not.toContain('readFileSync')
    expect(wikiSource).not.toContain('readFileSync')
  })
})
