// @vitest-environment node
//
// 제거한 값의 부재를 스키마·산출물·모듈·텍스트의 네 겹으로 확인한다.
//
// 스키마는 여분 키 거부를, 산출물은 정확한 키 집합을, 모듈그래프는 계산 모듈 부재를 검사한다.
// 텍스트 겹은 README 등 실행으로 관측할 수 없는 자리의 잔재를 검사한다.
// 텍스트 스캔만으로는 다른 export 이름으로 복원한 계산 모듈까지 검출할 수 없어 네 겹을 함께 둔다.
//
// 자기 파일도 스캔한다. 판정 토큰은 TOKEN_PARTS 에서 런타임에 조립해 소스의 자기 히트를 피한다.
// 면제 목록은 비어 있어야 하며 DV6 이 이를 확인한다. 주석에도 판정 토큰 리터럴을 적지 않는다.
//
// 기대 키·required·계약 버전은 프로덕션 상수를 import 하지 않고 리터럴로 둔다.
// 부재 단언에는 위험이 실제로 존재하는 대조군을 둔다. 스키마는 properties 와 required 를 함께 검사한다.
// 출력 키 개수는 관측 층과 함께 적고, 키 집합도 비교해 개수만 같은 오배선을 잡는다.
// 모듈 로드 실패는 await import 와 명시 오류로 받아 수집 오류 대신 케이스 실패로 드러낸다.
import { execFileSync, spawnSync } from 'node:child_process'
import type { SpawnSyncReturns } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { listTrackedFiles } from '@sas/eslint-plugin-common-ts/core'

import { readArtifactKeys } from '../test-utils/artifactKeys.ts'
import { cleanup } from '../test-utils/tmpGitVault.ts'
import { seedCleanVault } from '../test-utils/pollutedVault.ts'
import { listTracked, scanTracked } from '../test-utils/trackedScan.ts'
import {
  assertDocsPayload,
  assertItemsPayload,
  assertSchemaObject,
  assertString,
  isErrorObject,
  readSchemaDefinition,
  readSchemaProperties,
  readSchemaRequired,
} from '../test-utils/payloadBuilders.ts'

// 판정 토큰을 리터럴로 적으면 스캐너가 자기 자신을 검출한다. 조각을 런타임에 이어 붙여
// 자기 파일 제외 없이 검사한다. 소스의 inputs 와 Fingerprint 는 따로 있고 완성 토큰은 런타임에만 있다.
//
// 접두사 없는 맨단어는 대소문자와 무관하게 판정 토큰이 아니다. 동시성 용어까지 잡으면 오탐이다.
// 표지 상수는 접두사 계열로 이름을, 값 3종으로 값을 이미 검사하므로 맨단어 검사는 중복이며 과잉이다.

/**
 * 스펙 본문이 이름으로 꺼내 쓰는 항목의 조각들. 아래 `TOKEN_PARTS` 가 같은 배열을 참조하므로 조각을
 * 두 곳에 적지 않는다.
 *
 * 키 이름에도 판정 토큰을 적지 않는다. 조각 배열의 키까지 스캔하므로 표지 계열은 STAMP 로 부른다.
 */
const NAMED_TOKEN_PARTS = {
  CORRELATION_FIELD: ['inputs', 'Fingerprint'],
  SUMMARY_STAMP_VALUE: ['sas-wiki/', 'sum', 'mary'],
}

/** 이어 붙이기 전 조각들. **토큰 전체 목록은 이 배열뿐이다**(스펙 본문에 토큰을 다시 적지 않는다). */
const TOKEN_PARTS = [
  NAMED_TOKEN_PARTS.CORRELATION_FIELD, // 0
  ['compute', 'Inputs', 'Fingerprint'], // 1
  ['ARTIFACT_', 'PRO', 'DUCER'], //      2
  ['FEEDS_ARTIFACT_', 'PRO', 'DUCER'], // 3
  ['REPORT_', 'PRO', 'DUCER'], //        4
  ['FEEDS_', 'PRO', 'DUCER'], //         5
  NAMED_TOKEN_PARTS.SUMMARY_STAMP_VALUE, // 6
  ['sas-wiki/', 'fee', 'ds'], //         7
  ['sas-wiki/', 'rep', 'ort'], //        8
  ['pro', 'ducer-mismatch'], //          9
]

/** 판정 토큰 10종(런타임 조립). 순서는 위 배열 그대로이고, 진단 메시지에도 이 순서로 찍힌다. */
const DEAD_VALUE_TOKENS = TOKEN_PARTS.map((parts) => parts.join(''))

/** 이름으로 꺼내 쓰는 통로 — 스펙 본문이 값을 리터럴로 적지 않아도 되게 한다. */
const TOKEN = Object.fromEntries(
  Object.entries(NAMED_TOKEN_PARTS).map(([name, parts]) => [name, parts.join('')]),
)

/** 삭제되는 계산 모듈이 리포에서 유일하게 쓰던 내장 모듈 지정자(같은 이유로 조각이다). */
const CRYPTO_SPECIFIER = ['node:', 'cry', 'pto'].join('')

/** 센티넬 — **살아 있어야 하는** 토큰이다(읽기가 죽어 전부 빈 문자열인 것을 배제 · DV2). */
const SENTINEL_TOKEN = 'schemaVersion'

/** 정규식 특수문자 이스케이프(토큰에 `/`·`-` 가 있다). */
function escape(token: string) {
  return token.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 판정 토큰 전체를 한 번에 훑는 교대 패턴 — 파일 1회 통과로 끝낸다(스캔 비용). */
function deadValuePattern() {
  return new RegExp(DEAD_VALUE_TOKENS.map((token) => escape(token)).join('|'), 'u')
}

/** 히트 한 줄에 어떤 토큰들이 들어 있는지 — 진단 메시지용(판정하지 않는다). */
function tokensInLine(text: string) {
  return DEAD_VALUE_TOKENS.filter((token) => text.includes(token))
}

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SCRIPTS_DIR = path.resolve(HERE, '..')
const REPO_ROOT = path.resolve(SCRIPTS_DIR, '..')
const SCHEMA_DIR = path.join(SCRIPTS_DIR, 'schema')
const SUMMARY_CLI = path.join(SCRIPTS_DIR, 'summary.ts')
const FEEDS_CLI = path.join(SCRIPTS_DIR, 'feeds.ts')

// ── 계약 리터럴 ─────────────────────────────────────────────────────────────────────────────
/** 발행 아티팩트 봉투 — 정확히 7키를 긍정형 완전 열거로 검사한다. */
const SUMMARY_KEYS = ['docs', 'env', 'generatedAt', 'schemaVersion', 'sourceCommit', 'tags', 'tree']
/**
 * feeds 봉투 — nextCursor 를 포함한 정확히 6키다.
 * 같은 키 집합을 층 ③ 아티팩트 파일, 층 ④⑤ feeds.schema.json 의 properties/required,
 * 층 ① wire 실응답에 적용한다. buildFeeds 반환값 등 다른 층과 구별해 부른다.
 */
const FEEDS_ARTIFACT_KEYS = [
  'env',
  'generatedAt',
  'items',
  'nextCursor',
  'schemaVersion',
  'sourceCommit',
]
/** 리포트 required 는 정확히 9키다. 불필요한 필드를 다시 요구하지 않도록 완전 열거로 비교한다. */
const REPORT_REQUIRED = [
  'env',
  'excluded',
  'generatedAt',
  'invalidExcludedRefs',
  'prunedFeeds',
  'schemaVersion',
  'sourceCommit',
  'summary',
  'unresolvedPaths',
]
/** 계약 버전 — 리터럴 **1**(D29). import 로 바꾸면 구현이 어떤 값이든 통과한다. */
const SCHEMA_VERSION = 1
const SOURCE_COMMIT = '9a1b2c3d4e5f60718293a4b5c6d7e8f901234567'
const GENERATED_AT = '2026-07-27T00:00:00.000Z'

/**
 * 층 ① wire 실응답의 정상 6키 봉투다. nextCursor: null 은 히스토리 끝이다.
 * required 는 이름의 존재만 보므로 null 도 통과한다. LZ5·LZ7 의 정상 대조군이 이 값을 쓴다.
 */
const WIRE_ENVELOPE = {
  env: 'dev',
  generatedAt: GENERATED_AT,
  items: [],
  nextCursor: null,
  schemaVersion: SCHEMA_VERSION,
  sourceCommit: SOURCE_COMMIT,
}

/**
 * 면제 목록은 비어 있어야 한다. 항목이 하나라도 생기면 DV6 이 실패한다.
 */
const SCAN_EXEMPTIONS: string[] = []

async function loadValidatorModule() {
  try {
    return await import('../lib/schemaValidator.ts')
  } catch (error: unknown) {
    return { __loadError: error instanceof Error ? error.message : String(error) }
  }
}

const validatorModule = await loadValidatorModule()

/** 모듈 로드 실패를 케이스 오류로 드러내 수집 오류가 성공으로 오보고되는 것을 막는다. */
function schemaValidator() {
  if ('__loadError' in validatorModule) throw new Error(validatorModule.__loadError)
  return validatorModule
}

function expectValidatorSeam() {
  const loadError = '__loadError' in validatorModule ? validatorModule.__loadError : undefined
  expect(loadError, 'scripts/lib/schemaValidator.ts 로드').toBeUndefined()
  const validator = schemaValidator()
  expect(typeof validator.loadSchema, 'loadSchema export').toBe('function')
  expect(typeof validator.validateItem, 'validateItem export').toBe('function')
  return validator
}

function readSchema(name: string) {
  const schema = schemaValidator().loadSchema(path.join(SCHEMA_DIR, name))
  assertSchemaObject(schema)
  return schema
}

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

// ── 겹2 준비: 실 vault 를 건드리지 않고 임시 vault 에 실제 산출물을 쓴다 ─────────────────────
interface BuiltFixture {
  artifact: string
  feeds: string
  feedsRun: SpawnSyncReturns<string> | null
  run: SpawnSyncReturns<string> | null
  vault: string
}

interface OptionalCursorEnvelope extends Omit<typeof WIRE_ENVELOPE, 'nextCursor'> {
  nextCursor?: null | undefined
}

const built: BuiltFixture = { artifact: '', feeds: '', feedsRun: null, run: null, vault: '' }

beforeAll(() => {
  const seeded = seedCleanVault()
  tmps.push(seeded.vault)
  built.vault = seeded.vault
  built.artifact = path.join(seeded.vault, 'cache', 'summary.dev.json')
  built.feeds = path.join(seeded.vault, 'cache', 'feeds.dev.json')
  built.run = spawnSync(
    process.execPath,
    [SUMMARY_CLI, '--vault', seeded.vault, '--env', 'dev', '--out', built.artifact],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'safe.directory',
        // `'*'`(전 경로 허용) 대신 이 spawn 이 실제로 향하는 대상(seeded.vault)으로 좁힌다 —
        //   `scripts/test-utils/trackedScan.ts` 의 `gitEnv(root)` 와 같은 형태.
        GIT_CONFIG_VALUE_0: seeded.vault,
      },
      maxBuffer: 64 * 1024 * 1024,
      // `spawnSync` 는 동기 호출이라 vitest 의 it()-레벨 타임아웃(비동기 타이머)으로는 자식의 hang
      //   을 끊을 수 없다 — `timeout` 옵션 자체가 유일한 안전장치다. 이 beforeAll 의 케이스 상한
      //   (300_000, 아래 두 번째 인자)과 같은 값을 재사용한다.
      timeout: 300_000,
    },
  )
  // `timeout` 만 넣고 결과를 안 보면 여전히 조용하다 — 타임아웃/spawn 실패로 죽은 자식은 진단 없이
  //   그냥 `built.artifact` 부재로만 뒤에서(KY1) 에둘러 드러난다. 여기서 원인을 바로 밝힌다.
  if (built.run.error || built.run.signal) {
    throw new Error(
      `[Arrange] summary --out 서브프로세스 비정상 종료: error=${built.run.error?.message ?? 'none'} signal=${built.run.signal ?? 'none'}`,
    )
  }
  built.feedsRun = spawnSync(
    process.execPath,
    [FEEDS_CLI, '--vault', seeded.vault, '--env', 'dev', '--count=200', '--out', built.feeds],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'safe.directory',
        GIT_CONFIG_VALUE_0: seeded.vault,
      },
      maxBuffer: 64 * 1024 * 1024,
      timeout: 300_000,
    },
  )
  if (built.feedsRun.error || built.feedsRun.signal) {
    throw new Error(
      `[Arrange] feeds --out 서브프로세스 비정상 종료: error=${built.feedsRun.error?.message ?? 'none'} signal=${built.feedsRun.signal ?? 'none'}`,
    )
  }
}, 300_000)

// ────────────────────────────────────────────────────────────────────────────
// 겹1 SC — 스키마가 제거한 키의 부활을 거부하는지 확인한다.
// ────────────────────────────────────────────────────────────────────────────

describe('겹1 스키마 — 부활 거부 (SC1~SC4)', () => {
  it('SC1: 발행 스키마 **3종**이 전부 `additionalProperties: false` 다', async () => {
    // 이 단언이 깨지면 SC2~SC4 가 통째로 약해진다 — 미선언 키가 그냥 통과한다.
    // feeds 는 feeds.schema.json 으로 단일화한다. 검사 대상 개수만 줄여서는 폐지를 증명하지
    // 못하므로 feeds-artifact.schema.json 의 부재도 함께 확인한다.
    const names = ['summary.schema.json', 'feeds.schema.json', 'report.schema.json']

    for (const name of names) {
      expect(readSchema(name).additionalProperties, name).toBe(false)
    }

    // ★ 앵커: 스키마 디렉토리가 비어 있지 않고, 3종이 **디스크에 실재한다**(부재 단언의 실재 축).
    const tracked = await listTrackedFiles({ repoRoot: REPO_ROOT })
    if (!tracked.ok) throw new Error(JSON.stringify(tracked.diagnostics))
    const onDisk = tracked.value
      .filter(
        (file) =>
          path.posix.dirname(file) === 'scripts/schema' &&
          file.endsWith('.json') &&
          existsSync(path.join(REPO_ROOT, file)),
      )
      .map((file) => path.posix.basename(file))
    expect(onDisk.length).toBeGreaterThan(names.length)
    for (const name of names) expect(onDisk, name).toContain(name)

    expect(
      onDisk,
      'feeds-artifact.schema.json 이 아직 살아 있다 (OQ-P2-5 (a) 폐지 대상)',
    ).not.toContain('feeds-artifact.schema.json')
  })

  it('SC2: 발행자 표지를 되살린 summary 페이로드가 **"정의되지 않은 필드"** 로 거부된다', () => {
    // required 에서만 지우면 여분 키가 허용될 수 있으므로 최종 스키마가 부활 입력을 거부하는지 본다.
    const validator = expectValidatorSeam()
    const schema = validator.loadSchema(path.join(SCHEMA_DIR, 'summary.schema.json'))
    const clean = {
      docs: [],
      env: 'dev',
      generatedAt: GENERATED_AT,
      schemaVersion: SCHEMA_VERSION,
      sourceCommit: SOURCE_COMMIT,
      tags: {},
      tree: [],
    }

    // ★ 앵커: **정상 페이로드는 통과한다** — "아무거나 다 거부" 하는 구현을 배제한다.
    expect(validator.validateItem(clean, schema, '$summary')).toEqual([])

    const revived = { ...clean, producer: TOKEN.SUMMARY_STAMP_VALUE }
    const errors = validator.validateItem(revived, schema, '$summary')

    expect(errors.join('\n')).toContain('정의되지 않은 필드')
  })

  it('SC3: 상관 토큰을 되살린 페이로드도 **3종 전수**에서 거부된다', () => {
    // 키를 지웠는지뿐 아니라 되살린 입력을 거부하는지도 확인한다.
    // feeds 는 단일 스키마를 쓰며 정상 봉투는 env·nextCursor 를 포함한 6키다.
    const validator = expectValidatorSeam()
    const items: unknown[] = []
    const arms = [
      {
        name: 'summary.schema.json',
        payload: {
          docs: [],
          env: 'dev',
          generatedAt: GENERATED_AT,
          schemaVersion: SCHEMA_VERSION,
          sourceCommit: SOURCE_COMMIT,
          tags: {},
          tree: [],
        },
      },
      {
        name: 'feeds.schema.json',
        payload: {
          env: 'dev',
          generatedAt: GENERATED_AT,
          items,
          nextCursor: null,
          schemaVersion: SCHEMA_VERSION,
          sourceCommit: SOURCE_COMMIT,
        },
      },
      {
        name: 'report.schema.json',
        payload: {
          env: 'dev',
          excluded: [],
          generatedAt: GENERATED_AT,
          invalidExcludedRefs: [],
          prunedFeeds: 0,
          schemaVersion: SCHEMA_VERSION,
          sourceCommit: SOURCE_COMMIT,
          summary: { excluded: 0, included: 0, total: 0 },
          unresolvedPaths: [],
        },
      },
    ]

    for (const arm of arms) {
      const schema = validator.loadSchema(path.join(SCHEMA_DIR, arm.name))
      // 앵커: 정상 페이로드는 통과한다(같은 이유 — 전부 거부하는 구현 배제).
      expect(validator.validateItem(arm.payload, schema, `$${arm.name}`), arm.name).toEqual([])

      const field = TOKEN.CORRELATION_FIELD
      assertString(field)
      const revived = { ...arm.payload, [field]: '0'.repeat(16) }
      expect(
        validator.validateItem(revived, schema, `$${arm.name}`).join('\n'),
        arm.name,
      ).toContain('정의되지 않은 필드')
    }
  })
})

// ────────────────────────────────────────────────────────────────────────────
// 겹2 KY — 산출물 키를 긍정형 완전 열거로 확인한다.
// ────────────────────────────────────────────────────────────────────────────

describe('겹2 산출물 — 키 집합 완전 열거 (KY1·KY2)', () => {
  it('KY1: `--out` 이 쓴 summary 산출물의 키가 **정확히 7키**다', () => {
    // 부정형("표지가 없다")이 아니라 **긍정형 완전 열거**다 — 빈 객체도, 다른 잔재 키도 함께 잡고,
    //   가드 소스에 금지 토큰을 적지 않아도 되므로 자기 제외 문제가 원천 소거된다.
    expect(built.run?.status, built.run?.stderr).toBe(0) // 앵커 ①: 실행이 성공했다
    expect(existsSync(built.artifact)).toBe(true) // 앵커 ②: 파일이 실재한다

    const parsed: unknown = JSON.parse(readFileSync(built.artifact, 'utf8'))
    assertDocsPayload(parsed)
    expect(parsed.docs.length, '빈 산출물로 키 집합만 맞추는 구현 배제').toBeGreaterThan(0) // 앵커 ③

    expect(readArtifactKeys(built.artifact)).toEqual(SUMMARY_KEYS)
  })

  it('KY2: 빌드가 쓴 feeds 아티팩트(층 ③)의 키가 **정확히 6키**다', () => {
    // summary 실행은 더 이상 feeds 를 함께 쓰지 않는다. 빌드처럼 feeds 생산자를 명시 호출한 결과를 본다.
    // 아티팩트와 wire 응답은 같은 nextCursor 를 싣는다. 파일 꼬리 커서가 중간 페이지에 새는지는
    // QX2 의 페이지 커서 계약이 별도로 검사한다.
    expect(built.feedsRun?.status, built.feedsRun?.stderr).toBe(0) // 앵커 ①
    expect(existsSync(built.feeds), built.feedsRun?.stderr).toBe(true) // 앵커 ②
    const parsed: unknown = JSON.parse(readFileSync(built.feeds, 'utf8'))
    assertItemsPayload(parsed)
    expect(Array.isArray(parsed.items), 'items 가 배열이다').toBe(true) // 앵커 ③

    expect(readArtifactKeys(built.feeds)).toHaveLength(FEEDS_ARTIFACT_KEYS.length) // 키 개수도 확인한다.
    expect(readArtifactKeys(built.feeds)).toEqual(FEEDS_ARTIFACT_KEYS)
  })

  it('KY6: `feeds`·`report` 스키마의 `required` 가 완전 열거와 일치한다', () => {
    // report 는 regenerated 를 required 로 요구하지 않는다. feeds 는 단일 feeds.schema.json 을 검사한다.
    // nextCursor: null 허용과 키 누락 거부는 LZ5 의 required 계약이 별도로 확인한다.
    const feeds = readSchema('feeds.schema.json')
    const report = readSchema('report.schema.json')

    expect(feeds.required).toHaveLength(FEEDS_ARTIFACT_KEYS.length)
    expect(readSchemaRequired(feeds).toSorted()).toEqual(FEEDS_ARTIFACT_KEYS)
    expect(report.required).toHaveLength(REPORT_REQUIRED.length)
    expect(readSchemaRequired(report).toSorted()).toEqual(REPORT_REQUIRED)
  })
})

// ────────────────────────────────────────────────────────────────────────────
// LZ — 관측 층별 출력 정합
//
//   ① wire 실응답(stdout)                 LZ1 — 6키
//   ② buildFeeds 반환                    KY4(payloads 테스트) — 5키
//   ③ feeds 아티팩트 파일                KY2 — 6키
//   ④ feeds.schema.json properties       LZ4 — 6종
//   ⑤ 같은 파일의 required               LZ5 — 6종
//   ⑥ 하네스의 인메모리 검사(수동 회귀)         — 6키
//   커서 정의                            LZ7
//
// properties 를 먼저 확인해 미선언 키 거부로 인한 실패와 생산자의 키 누락을 구별한다.
// ────────────────────────────────────────────────────────────────────────────

describe('출력 6층 정합 (LZ1·LZ4~LZ7)', () => {
  it('LZ1: 층 ① — `feeds.ts` stdout 의 키가 **정확히 6키**다', { timeout: 300_000 }, () => {
    // 캐시의 env 불일치를 판별할 수 있도록 wire 에도 env 를 싣는다.
    // schemaVersion 만으로는 서로 다른 env 를 구별할 수 없다.
    const result = runCli(FEEDS_CLI, ['--vault', built.vault, '--env', 'dev', '--count=5'])

    // 앵커: stdout 이 1줄 JSON 으로 파싱되고 `items` 가 배열이다.
    expect(result.status, result.stderr).toBe(0)
    const payload: unknown = JSON.parse(result.stdout)
    assertItemsPayload(payload)
    expect(Array.isArray(payload.items)).toBe(true)

    const wireKeys = Object.keys(payload).toSorted()
    expect(wireKeys).toHaveLength(FEEDS_ARTIFACT_KEYS.length) // 키 개수도 확인한다.
    expect(wireKeys).toEqual(FEEDS_ARTIFACT_KEYS)
  })

  it('LZ4: 층 ④ — `feeds.schema.json` 의 `properties` 가 **정확히 6종**이다', () => {
    // required 만 바꾸고 properties 에 선언하지 않으면 additionalProperties: false 가 정상 키도 거부한다.
    const properties = Object.keys(readSchemaProperties(readSchema('feeds.schema.json'))).toSorted()

    expect(properties).toHaveLength(FEEDS_ARTIFACT_KEYS.length) // 키 개수도 확인한다.
    expect(properties).toEqual(FEEDS_ARTIFACT_KEYS)
  })

  it('LZ5: 층 ⑤ — `required` 가 **정확히 6종**이고 `nextCursor: null` 은 통과한다', () => {
    // ★ 근거(C16 · JSON Schema 2020-12 §6.5.3 축자): `required` 는 _"every item in the array is the
    //   **name of a property** in the instance"_ — **이름의 존재만** 본다. 그래서 `{"nextCursor": null}`
    //   은 통과하고 **키 누락은 실패**한다. required 를 5로 두면 _"`nextCursor` 를 아예 안 싣는"_ 변이가
    //   스키마를 그대로 통과해 **D48 등가 불변식이 조용히 무력화**된다(M6).
    const validator = expectValidatorSeam()
    const schema = validator.loadSchema(path.join(SCHEMA_DIR, 'feeds.schema.json'))
    const required = readSchemaRequired(readSchema('feeds.schema.json')).toSorted()

    expect(required).toHaveLength(FEEDS_ARTIFACT_KEYS.length) // 키 개수도 확인한다.
    expect(required).toEqual(FEEDS_ARTIFACT_KEYS)

    // 거동 — 앵커: 정상 봉투(커서 null)는 오류 0건이다.
    expect(validator.validateItem(WIRE_ENVELOPE, schema, '$feeds')).toEqual([])

    const missingCursor: OptionalCursorEnvelope = { ...WIRE_ENVELOPE }
    delete missingCursor.nextCursor
    expect(validator.validateItem(missingCursor, schema, '$feeds').length).toBeGreaterThan(0)
  })

  it('LZ7: 커서 정의가 **12-hex 문자열**이다 — 옛 `{ts,feedId}` 객체를 거부한다', () => {
    // definitions.feedCursor 는 12-hex 문자열만 허용한다.
    // properties.nextCursor.anyOf 가 그 문자열 정의와 끝 표시 null 을 함께 허용한다.
    const validator = expectValidatorSeam()
    // 선언 축을 **먼저** 본다 — 거동 축만 두면 같은 봉투의 `env` 결손(LZ4·LZ5)이 먼저 걸려
    //   실패 메시지가 커서를 가리키지 못하므로 정의 자체를 먼저 확인한다.
    expect(readSchemaDefinition(readSchema('feeds.schema.json'), 'feedCursor').type).toBe('string')

    const schema = validator.loadSchema(path.join(SCHEMA_DIR, 'feeds.schema.json'))

    // 앵커(pair): 정상 12-hex 는 통과 · **`null` 도 통과**(끝 표시) — "전부 거부" 구현 배제.
    const withCursor = { ...WIRE_ENVELOPE, nextCursor: '65fc53636938' }
    expect(validator.validateItem(withCursor, schema, '$feeds')).toEqual([])
    expect(validator.validateItem(WIRE_ENVELOPE, schema, '$feeds')).toEqual([])

    const legacy = {
      ...WIRE_ENVELOPE,
      nextCursor: { feedId: '65fc53636938', ts: '2026-05-01T00:00:00Z' },
    }
    const notHex = { ...WIRE_ENVELOPE, nextCursor: 'main' }
    expect(
      validator.validateItem(legacy, schema, '$feeds').length,
      '옛 객체 커서가 통과했다',
    ).toBeGreaterThan(0)
    expect(
      validator.validateItem(notHex, schema, '$feeds').length,
      "'main' 이 통과했다",
    ).toBeGreaterThan(0)
  })
})

// ────────────────────────────────────────────────────────────────────────────
// 겹3 MD — 계산 모듈 부재를 확인한다.
// ────────────────────────────────────────────────────────────────────────────

describe('겹3 모듈그래프 — 계산 모듈 부재 (MD1~MD3)', () => {
  it('MD1: 지운 계산 모듈의 import 가 `ERR_MODULE_NOT_FOUND` 로 reject 된다', async () => {
    // ★ 이 겹이 파훼 ④(**다른 export 이름으로 복원**)를 잡는 유일한 자리다 — 텍스트 겹의 토큰
    //   어느 것도 그 복원을 걸지 못한다(CX8 이 그것을 증명한다).
    // 앵커: 같은 방식으로 `scripts/lib/payloads.ts` 는 **resolve 한다**(경로 오타로 통과하는 것을 배제).
    const anchor = await import('../lib/payloads.ts')
    expect(typeof anchor.buildSummary, 'payloads.ts 앵커').toBe('function')

    for (const extension of ['mjs', 'ts']) {
      interface ModuleOutcome {
        code?: unknown
        resolved: boolean
      }
      let outcome: ModuleOutcome
      try {
        await import(new URL(`../lib/fingerprint.${extension}`, import.meta.url).href)
        outcome = { resolved: true }
      } catch (error: unknown) {
        outcome = {
          code: isErrorObject(error) ? error.code : undefined,
          resolved: false,
        }
      }

      expect(outcome.resolved, `scripts/lib/fingerprint.${extension} 가 아직 살아 있다`).toBe(false)
      expect(outcome.code).toBe('ERR_MODULE_NOT_FOUND')
    }
  })

  it('MD2: 그 모듈의 전용 테스트 2파일이 추적 목록에 없다', () => {
    const { files } = listTracked(REPO_ROOT)

    // 앵커: 같은 목록에 살아남는 테스트가 **있다**(목록이 비어서 통과하는 것을 배제).
    expect(files).toContain('scripts/lib/__tests__/artifact.errors.test.ts')

    const orphans = [
      'scripts/lib/__tests__/fingerprint.test.mjs',
      'scripts/lib/__tests__/fingerprint.test.ts',
      'scripts/lib/__tests__/fingerprint.suppression-independent.test.mjs',
      'scripts/lib/__tests__/fingerprint.suppression-independent.test.ts',
    ].filter((rel) => files.includes(rel))
    expect(orphans, '삭제된 모듈의 전용 테스트가 남아 있다').toEqual([])
  })

  it('MD3: `scripts/**/*.ts` 중 그 내장 모듈을 여는 파일이 0개다', () => {
    const { files } = listTracked(REPO_ROOT)
    const tsFiles = files.filter((rel) => rel.startsWith('scripts/') && rel.endsWith('.ts'))
    expect(tsFiles.length, '스캔 대상이 비었다').toBeGreaterThan(0) // 앵커 ①

    // 앵커 ②: 같은 스캐너가 **살아 있는** 내장 모듈은 실제로 여럿 관측한다.
    const alive = scanTracked({ files: tsFiles, pattern: /node:path/u, repoRoot: REPO_ROOT })
    expect(alive.hits.length).toBeGreaterThan(1)

    const dead = scanTracked({
      files: tsFiles,
      pattern: new RegExp(CRYPTO_SPECIFIER, 'u'),
      repoRoot: REPO_ROOT,
    })
    expect(dead.hits.map((hit) => `${hit.path}:${String(hit.line)}`)).toEqual([])
  })
})

// ────────────────────────────────────────────────────────────────────────────
// 겹4 DV — 텍스트 스캔. 스캐너 생존 앵커를 먼저 확인한다.
// ────────────────────────────────────────────────────────────────────────────

describe('겹4 텍스트 — 판정 토큰 0 (DV0~DV6)', () => {
  it('DV0: 스캔 목록이 비어 있지 않다 (pair)', () => {
    // ★ 파훼 ②(`0 === 0` 통과) 방어. gitleaks #1450 _"scanning zero files, which succeeds trivially"_.
    const { files } = listTracked(REPO_ROOT)

    expect(files.length).toBeGreaterThan(0)
  })

  it('DV1: 목록에 결속 대상 3파일이 전부 들어 있다 (pair)', () => {
    // 파훼 ② 의 pathspec 오타 판(版) — 목록이 비지 않았더라도 **엉뚱한 것만** 담을 수 있다.
    const { files } = listTracked(REPO_ROOT)

    for (const rel of ['scripts/lib/payloads.ts', 'scripts/lib/artifact.ts', 'README.md']) {
      expect(files, rel).toContain(rel)
    }
  })

  it('DV2: 센티넬 토큰 히트가 1건 이상이다 (pair)', () => {
    // 읽기가 죽어 전부 빈 문자열인 상태를 배제한다 — 살아 있어야 하는 토큰으로 관측기를 증명한다.
    const { files } = listTracked(REPO_ROOT)
    const scan = scanTracked({
      files,
      pattern: new RegExp(SENTINEL_TOKEN, 'u'),
      repoRoot: REPO_ROOT,
    })

    expect(scan.scannedFiles).toBeGreaterThan(0)
    expect(scan.scannedLines).toBeGreaterThan(0)
    expect(scan.hits.length).toBeGreaterThanOrEqual(1)
  })

  it('DV3: 판정 토큰 10종의 히트가 **0** 이다', () => {
    // ☞ DV0~DV2 가 선행 앵커다. 토큰 리터럴은 이 소스에 없다(위 TOKEN_PARTS 가 런타임에 조립한다) —
    //   그래서 **자기 히트가 구조적으로 불가능**하고 면제가 필요 없다(DV6).
    //
    // 맨단어는 동시성 용어도 검출하므로 제외한다. 표지 상수는 접두사와 값으로 검사한다.
    // 기대 토큰 집합을 리터럴로 적으면 스캐너가 자기 자신을 검출하므로 여기서는 집합을 재기입하지 않는다.
    // DV2 는 독립적인 schemaVersion 센티넬로 스캐너가 파일 텍스트를 실제로 읽는지 확인한다.
    expect(DEAD_VALUE_TOKENS).toHaveLength(10) // 판정 토큰 배열의 길이를 확인한다.
    const { files } = listTracked(REPO_ROOT)

    const scan = scanTracked({ files, pattern: deadValuePattern(), repoRoot: REPO_ROOT })
    const offenders = scan.hits.map(
      (hit) => `${hit.path}:${String(hit.line)} [${tokensInLine(hit.text).join(',')}]`,
    )

    expect(offenders.slice(0, 40), `판정 토큰 잔재 ${String(offenders.length)}건`).toEqual([])
  })

  it('DV5: 스캐너가 **미추적 파일까지** 훑는다 (pair)', () => {
    // ★ 파훼 ③(`git add` 전 파일에 토큰 부활) 방어. `.gitignore` 를 존중하므로 `cache/`·`logs/` 는
    //   자동 제외된다 — **별도 경로 제외를 쓰지 않는다**(그 자체가 면제의 다른 이름이다).
    //
    // ★ 소스 문자열만 보지 않는다 — `'--others'`·`'--exclude-standard'` 가 주석으로만 남아도(실제
    //   git 호출에서는 빠져도) 문자열 검사는 통과한다. 실제 tmp git 저장소로 동작을 태운다.
    const repo = mkdtempSync(path.join(tmpdir(), 'wiki-dv5-untracked-'))
    tmps.push(repo)
    const identity = {
      GIT_AUTHOR_EMAIL: 'bot@sas.wiki',
      GIT_AUTHOR_NAME: 'SAS Wiki Bot',
      GIT_COMMITTER_EMAIL: 'bot@sas.wiki',
      GIT_COMMITTER_NAME: 'SAS Wiki Bot',
    }
    const run = (args: readonly string[]) =>
      execFileSync('git', ['-C', repo, ...args], {
        encoding: 'utf8',
        env: { ...process.env, ...identity },
      })

    run(['init', '-q', '-b', 'main'])
    writeFileSync(path.join(repo, 'tracked.txt'), 'tracked\n', 'utf8')
    run(['add', 'tracked.txt'])
    run(['commit', '-q', '--no-gpg-sign', '-m', 'init'])
    // .gitignore 는 커밋되지 않아도(워킹트리에만 있어도) git 이 존중한다.
    writeFileSync(path.join(repo, '.gitignore'), 'ignored.txt\n', 'utf8')
    writeFileSync(path.join(repo, 'untracked.txt'), 'untracked\n', 'utf8') // git add 하지 않는다
    writeFileSync(path.join(repo, 'ignored.txt'), 'ignored\n', 'utf8')

    const { files } = listTracked(repo)

    expect(files, '--others 가 실제로 미추적 파일을 담는다').toContain('untracked.txt')
    expect(files, '--exclude-standard 가 .gitignore 를 존중한다').not.toContain('ignored.txt')
  })

  it('DV6: 면제 목록의 길이가 **0** 이다 (pair)', () => {
    // 예외는 목록이 아니라 계약이다 — 1 이 되는 순간 red 가 되고, 그 red 는 컨펌 경로로 가라는 신호다.
    expect(SCAN_EXEMPTIONS).toEqual([])
  })
})

// ── 로컬 프리미티브(판정하지 않는다) ─────────────────────────────────────────────────────────

function runCli(script: string, args: readonly string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'safe.directory',
      GIT_CONFIG_VALUE_0: '*',
      SOURCE_DATE_EPOCH: '1700000000',
    },
    maxBuffer: 64 * 1024 * 1024,
  })
}
