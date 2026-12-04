// @vitest-environment node
//
// feeds 는 실행 환경(dev·prod)을 모른다.
//
// 피드는 "어느 문서 id 에 대한 뉴스인가"만 알리고, draft 문서를 화면에서 숨기는 일은 summary(prod)와
//   대조하는 소비자가 맡는다. 그래서 feeds 의 결과는 환경에 따라 달라지지 않으며 다음을 지킨다.
//     1. CLI 는 `--env` 를 받지 않는다. 넘기면 알 수 없는 옵션으로 보고 exit 2, stdout 은 비운다.
//     2. 응답과 `--out` 아티팩트에 `env` 키가 없고 `scripts/schema/feeds.schema.json` 을 통과한다.
//        스키마는 추가 키를 거부하므로 `env` 를 실은 봉투는 거부된다.
//     3. 모듈 함수는 `feeds(vault, window)` 형태다. 빌드 체인이 환경별 경로
//        (`cache/feeds.<env>.json`)에 쓰는 두 파일의 내용은 같다.
//     4. `generatedAt` 은 응답에 실린(억제 후) 항목 `ts` 의 최댓값이고 항목이 없으면 1970-01-01 epoch
//        다. 라이브 응답과 `--out` 아티팩트가 같은 정의를 쓰며, `SOURCE_DATE_EPOCH` 나 문서 갱신 시각을
//        읽지 않는다. 억제한 피드의 `ts` 가 이 값으로 새면 억제한 사실과 그 시각이 드러나므로
//        (CWE-204, 관측 가능한 응답 차이) 응답 어디에도 남지 않아야 한다.
//     5. `readArtifact` 는 feeds 아티팩트를 환경 기대 없이 읽는다. summary 는 환경을 계속 싣고 다른
//        환경의 파일을 `env-mismatch` 로 거른다.
//     6. summary·feeds 두 산출물은 같은 커밋(`sourceCommit`)에서 나온다.
//
// 공개 계약 파일(`scripts/contract.json`)의 옵션 선언과 CLI 의 수용 여부는
//   `scripts/__tests__/publicContract.options.test.ts` 가 관계로 결속한다. 1번과 그 결속이 함께
//   feeds 의 `--env` 선언이 남지 않게 막으므로 이 파일은 계약 파일의 값을 다시 적지 않는다.
//
// 프로세스 경계(종료 코드·stdout·stderr)는 자식 프로세스로 본다. 자식에는 `SOURCE_DATE_EPOCH` 를
//   테스트가 정한 값으로만 넘긴다(주변 환경값이 결과를 흔들지 않게 한다).
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { feeds } from '../feeds.ts'
import { readArtifact } from '../lib/artifact.ts'
import { loadSchema, validateItem } from '../lib/schemaValidator.ts'
import { runPackageScript } from '../test-utils/artifactKeys.ts'
import { assertFeedIdsPayload, parseObjectJson } from '../test-utils/payloadBuilders.ts'
import { cleanup, commit, feedCommit, git, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'

import type { PackageScriptObservation } from '../test-utils/artifactKeys.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FEEDS_CLI = path.resolve(HERE, '..', 'feeds.ts')
const FEEDS_SCHEMA = path.resolve(HERE, '..', 'schema', 'feeds.schema.json')

/** 공용 계약 번호. 프로덕션 상수를 가져오지 않고 리터럴로 둔다. */
const SCHEMA_VERSION = 1
const EPOCH_ZERO = '1970-01-01T00:00:00.000Z'
/** 2023-11-14T22:13:20Z. 어떤 피드 시각과도 겹치지 않는 제3의 값이다. */
const SOURCE_DATE_EPOCH = '1700000000'
const IGNORE_FILE = 'ignore-feeds.json'
const IGNORE_WHEN = '2026-07-28T00:00:00Z'

const ID_PUBLIC = '0194a000-0000-7000-8000-0000000000a1'
const ID_OTHER = '0194a000-0000-7000-8000-0000000000b2'
const ID_DRAFT = '0194a000-0000-7000-8000-0000000000c3'

const OLDER_FEED_TS = '2026-05-01T00:00:00Z'
const NEWER_FEED_TS = '2026-06-01T00:00:00Z'

/** 자식 프로세스 상한. `spawnSync` 는 동기라 vitest 의 케이스 타임아웃으로 끊을 수 없다. */
const CLI_SPAWN_TIMEOUT_MS = 120_000
/** 빌드 체인 두 번(각각 summary·feeds 생성)을 준비 단계에서 돌린다. */
const BUILD_SETUP_TIMEOUT_MS = 600_000

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

function newVault() {
  const vault = initVault()
  tmps.push(vault)
  return vault
}

interface CliRun {
  status: number | null
  stderr: string
  stdout: string
}

/**
 * feeds CLI 를 자식 프로세스로 실행한다. `sourceDateEpoch` 를 주지 않으면 자식 환경에서
 * `SOURCE_DATE_EPOCH` 를 지운다.
 */
function runFeedsCli(
  vault: string,
  args: readonly string[],
  { sourceDateEpoch }: { sourceDateEpoch?: string | undefined } = {},
): CliRun {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'safe.directory',
    GIT_CONFIG_VALUE_0: vault,
  }
  Reflect.deleteProperty(env, 'SOURCE_DATE_EPOCH')
  if (sourceDateEpoch !== undefined) env.SOURCE_DATE_EPOCH = sourceDateEpoch
  const result = spawnSync(process.execPath, [FEEDS_CLI, '--vault', vault, ...args], {
    encoding: 'utf8',
    env,
    maxBuffer: 64 * 1024 * 1024,
    timeout: CLI_SPAWN_TIMEOUT_MS,
  })
  if (result.error || result.signal) {
    throw new Error(
      `feeds CLI 비정상 종료: error=${result.error?.message ?? 'none'} signal=${result.signal ?? 'none'}`,
    )
  }
  return { status: result.status, stderr: result.stderr, stdout: result.stdout }
}

/** 성공한 실행의 stdout JSON. 실패면 stderr 를 담아 던진다. */
function liveResponse(run: CliRun) {
  if (run.status !== 0) throw new Error(`feeds CLI 실패(exit ${String(run.status)}): ${run.stderr}`)
  return parseObjectJson(run.stdout)
}

/** `--out` 실행이 쓴 아티팩트의 원문. 실패면 stderr 를 담아 던진다. */
function artifactText(run: CliRun, file: string) {
  if (run.status !== 0)
    throw new Error(`feeds --out 실패(exit ${String(run.status)}): ${run.stderr}`)
  return readFileSync(file, 'utf8')
}

/** 피드 `ts`(`…00Z`)·epoch 밀리초를 `generatedAt`(`…00.000Z`)과 같은 형식으로 맞춘다. */
function iso(value: string | number) {
  return new Date(value).toISOString()
}

/** 문서 본문을 바꾸고 지정한 시각의 `feed:` 커밋을 만든다. 피드 id(12자)를 돌려준다. */
function feedTouching(
  vault: string,
  rel: string,
  id: string,
  { date, subject }: { date: string; subject: string },
) {
  writeDoc(vault, rel, { body: `## 정의\n\n${subject} 갱신.\n`, id })
  return feedCommit(vault, { date, subject }).slice(0, 12)
}

function writeIgnore(vault: string, name: string, ids: readonly string[]) {
  const file = path.join(vault, name)
  writeFileSync(file, JSON.stringify(ids.map((id) => ({ id, when: IGNORE_WHEN }))), 'utf8')
  return file
}

function schemaErrors(payload: unknown) {
  return validateItem(payload, loadSchema(FEEDS_SCHEMA), '$')
}

function withoutEnv(record: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(record).filter(([name]) => name !== 'env'))
}

// ── 공개 문서 하나와 draft 문서 하나를 각각 건드린 피드 두 건 ─────────────────────────────────────
//   draft 문서를 가리키는 피드가 있어야 환경에 따라 결과가 갈리던 조건에서 "같다"를 볼 수 있다.

interface DraftVault {
  draftFeedId: string
  head: string
  publicFeedId: string
  vault: string
}

function seedDraftVault(): DraftVault {
  const vault = newVault()
  writeDoc(vault, 'concept/공개', { id: ID_PUBLIC })
  writeDoc(vault, 'dev/초안', { id: ID_DRAFT })
  commit(vault, 'chore: 공개 문서와 draft 문서 작성')
  const publicFeedId = feedTouching(vault, 'concept/공개', ID_PUBLIC, {
    date: OLDER_FEED_TS,
    subject: '공개 문서 소식',
  })
  const draftFeedId = feedTouching(vault, 'dev/초안', ID_DRAFT, {
    date: NEWER_FEED_TS,
    subject: 'draft 문서 소식',
  })
  // 빌드 체인은 `--ignore ignore-feeds.json` 을 붙인다. 억제 없는 빈 목록을 둔다.
  writeIgnore(vault, IGNORE_FILE, [])
  return { draftFeedId, head: git(vault, ['rev-parse', 'HEAD']), publicFeedId, vault }
}

const artifactFile = (vault: string, kind: 'feeds' | 'summary', env: 'dev' | 'prod') =>
  path.join(vault, 'cache', `${kind}.${env}.json`)

describe('CLI 는 --env 를 받지 않는다', () => {
  let fixture: DraftVault
  beforeAll(() => {
    fixture = seedDraftVault()
  })

  it.each([
    { envArgs: ['--env', 'prod'], form: '--env prod' },
    { envArgs: ['--env=dev'], form: '--env=dev' },
  ])('$form 를 넘기면 알 수 없는 옵션으로 exit 2 이고 stdout 이 비어 있다', ({ envArgs }) => {
    const run = runFeedsCli(fixture.vault, [...envArgs, '--count', '1'])

    expect(run.status, run.stderr).toBe(2)
    expect(run.stderr).toContain("Unknown option '--env'")
    expect(run.stdout).toBe('')
  })

  it('--env 없이 부르면 exit 0 으로 한 페이지를 낸다', () => {
    const payload = liveResponse(runFeedsCli(fixture.vault, ['--count', '1']))
    assertFeedIdsPayload(payload)

    expect(payload.items.map((item) => item.id)).toEqual([fixture.draftFeedId])
  })
})

describe('모듈 함수는 feeds(vault, window) 형태다', () => {
  let fixture: DraftVault
  beforeAll(() => {
    fixture = seedDraftVault()
  })

  it('둘째 인자를 페이지 창으로 받아 count 만큼 돌려주고 이어 읽을 수 있다', async () => {
    const first = await feeds(fixture.vault, { count: 1 })
    const both = await feeds(fixture.vault, { count: 2 })
    const next = await feeds(fixture.vault, { after: first.nextCursor ?? undefined, count: 1 })

    expect(first.items.map((item) => item.id)).toEqual([fixture.draftFeedId])
    expect(both.items.map((item) => item.id)).toEqual([fixture.draftFeedId, fixture.publicFeedId])
    expect(next.items.map((item) => item.id)).toEqual([fixture.publicFeedId])
    expect(first).not.toHaveProperty('env')
  })
})

describe('응답과 아티팩트는 env 를 싣지 않고 feeds 스키마를 통과한다', () => {
  let fixture: DraftVault
  let response: Record<string, unknown>
  let outPayload: Record<string, unknown>
  beforeAll(() => {
    fixture = seedDraftVault()
    response = liveResponse(runFeedsCli(fixture.vault, ['--count', '200']))
    const out = path.join(fixture.vault, 'cache', 'out-feeds.json')
    outPayload = parseObjectJson(
      artifactText(runFeedsCli(fixture.vault, ['--count', '200', '--out', out]), out),
    )
  }, BUILD_SETUP_TIMEOUT_MS)

  it('라이브 응답에 env 키가 없고 스키마 위반이 없다', () => {
    expect(response).not.toHaveProperty('env')
    expect(schemaErrors(response)).toEqual([])
  })

  it('--out 아티팩트에 env 키가 없고 스키마 위반이 없다', () => {
    expect(outPayload).not.toHaveProperty('env')
    expect(schemaErrors(outPayload)).toEqual([])
  })

  it('스키마는 env 를 실은 feeds 봉투를 추가 키로 거부하고 env 가 없는 봉투는 통과시킨다', () => {
    const envFree = withoutEnv(response)

    expect(schemaErrors(envFree)).toEqual([])
    expect(schemaErrors({ ...envFree, env: 'prod' })).not.toEqual([])
    expect(schemaErrors({ ...envFree, env: 'dev' })).not.toEqual([])
  })
})

describe('빌드 체인의 환경별 feeds 파일', () => {
  let fixture: DraftVault
  let builds: Record<'build' | 'build-dev', PackageScriptObservation>
  beforeAll(() => {
    fixture = seedDraftVault()
    builds = {
      build: runPackageScript('build', { vault: fixture.vault }),
      'build-dev': runPackageScript('build-dev', { vault: fixture.vault }),
    }
  }, BUILD_SETUP_TIMEOUT_MS)

  function expectBuildsSucceeded() {
    for (const run of Object.values(builds)) {
      expect(run.exitCode, `${run.command}\n${run.stderr}`).toBe(0)
    }
  }

  it('build 와 build-dev 가 환경별 경로에 쓴 feeds 파일의 내용이 같다', () => {
    expectBuildsSucceeded()
    const prodFile = artifactFile(fixture.vault, 'feeds', 'prod')
    const devFile = artifactFile(fixture.vault, 'feeds', 'dev')
    expect(existsSync(prodFile)).toBe(true)
    expect(existsSync(devFile)).toBe(true)
    const prod = parseObjectJson(readFileSync(prodFile, 'utf8'))
    assertFeedIdsPayload(prod)
    // 앵커: draft 문서를 가리키는 피드까지 실려 있어 비교 대상이 비어 있지 않다.
    expect(prod.items.map((item) => item.id)).toEqual([fixture.draftFeedId, fixture.publicFeedId])

    expect(readFileSync(prodFile, 'utf8')).toBe(readFileSync(devFile, 'utf8'))
  })

  it('두 환경의 feeds 파일에 env 키가 없고 스키마 위반이 없다', () => {
    expectBuildsSucceeded()
    for (const env of ['prod', 'dev'] as const) {
      const payload = parseObjectJson(
        readFileSync(artifactFile(fixture.vault, 'feeds', env), 'utf8'),
      )

      expect(payload, env).not.toHaveProperty('env')
      expect(schemaErrors(payload), env).toEqual([])
    }
  })

  it('summary·feeds 두 산출물의 sourceCommit 이 같고 빌드한 HEAD 다', () => {
    expectBuildsSucceeded()
    for (const env of ['prod', 'dev'] as const) {
      const summary = parseObjectJson(
        readFileSync(artifactFile(fixture.vault, 'summary', env), 'utf8'),
      )
      const feedsArtifact = parseObjectJson(
        readFileSync(artifactFile(fixture.vault, 'feeds', env), 'utf8'),
      )

      expect(summary.sourceCommit, env).toBe(fixture.head)
      expect(feedsArtifact.sourceCommit, env).toBe(summary.sourceCommit)
    }
  })

  it('readArtifact 는 feeds 파일을 환경 기대 없이 읽어 원본 그대로 돌려준다', () => {
    expectBuildsSucceeded()
    for (const env of ['prod', 'dev'] as const) {
      const file = artifactFile(fixture.vault, 'feeds', env)

      const read = readArtifact({ expect: { schemaVersion: SCHEMA_VERSION }, path: file })

      expect(read, env).toEqual({
        fresh: true,
        payload: parseObjectJson(readFileSync(file, 'utf8')),
      })
    }
  })

  it('readArtifact 는 summary 파일의 환경을 계속 대조한다', () => {
    expectBuildsSucceeded()
    const prodFile = artifactFile(fixture.vault, 'summary', 'prod')
    const devFile = artifactFile(fixture.vault, 'summary', 'dev')
    const envlessFile = path.join(fixture.vault, 'cache', 'summary.envless.json')
    const prodPayload = parseObjectJson(readFileSync(prodFile, 'utf8'))
    writeFileSync(envlessFile, JSON.stringify(withoutEnv(prodPayload)), 'utf8')
    const expectProd = { env: 'prod', schemaVersion: SCHEMA_VERSION }

    expect(readArtifact({ expect: expectProd, path: prodFile })).toMatchObject({ fresh: true })
    expect(readArtifact({ expect: expectProd, path: devFile })).toEqual({
      fresh: false,
      reason: 'env-mismatch',
    })
    // 환경을 기대했는데 파일에 환경이 없으면 같은 환경으로 보지 않는다.
    expect(readArtifact({ expect: expectProd, path: envlessFile })).toEqual({
      fresh: false,
      reason: 'env-mismatch',
    })
  })
})

// ── generatedAt ──────────────────────────────────────────────────────────────────────────────
//   공개 문서 두 개를 각각 건드린 피드 두 건. 새 피드가 가장 최근 커밋이라 문서 갱신 시각의 최댓값도
//   새 피드 시각과 같다. 새 피드를 억제하면 응답 항목의 최댓값(옛 피드)과 문서 갱신 시각 최댓값(새
//   피드)이 갈라지고, `SOURCE_DATE_EPOCH` 는 둘 모두와 다른 제3의 값이다.

describe('generatedAt 은 응답에 실린 항목 ts 의 최댓값이다', () => {
  let vault: string
  let newerFeedId: string
  let olderFeedId: string
  let runs: Record<
    'all' | 'allLive' | 'epochLive' | 'epochOut' | 'newestLive' | 'newestOut' | 'plainLive',
    CliRun
  >
  const outFile = (name: string) => path.join(vault, 'cache', `${name}.json`)

  beforeAll(() => {
    vault = newVault()
    writeDoc(vault, 'concept/첫째', { id: ID_PUBLIC })
    writeDoc(vault, 'concept/둘째', { id: ID_OTHER })
    commit(vault, 'chore: 공개 문서 두 개 작성')
    olderFeedId = feedTouching(vault, 'concept/첫째', ID_PUBLIC, {
      date: OLDER_FEED_TS,
      subject: '먼저 나온 소식',
    })
    newerFeedId = feedTouching(vault, 'concept/둘째', ID_OTHER, {
      date: NEWER_FEED_TS,
      subject: '나중에 나온 소식',
    })
    writeIgnore(vault, 'suppress-newest.json', [newerFeedId])
    writeIgnore(vault, 'suppress-all.json', [newerFeedId, olderFeedId])

    const page = ['--count', '200']
    const newest = [...page, '--ignore', 'suppress-newest.json']
    const all = [...page, '--ignore', 'suppress-all.json']
    const epoch = { sourceDateEpoch: SOURCE_DATE_EPOCH }
    runs = {
      all: runFeedsCli(vault, [...all, '--out', outFile('all')]),
      allLive: runFeedsCli(vault, all),
      epochLive: runFeedsCli(vault, page, epoch),
      epochOut: runFeedsCli(vault, [...page, '--out', outFile('epoch')], epoch),
      newestLive: runFeedsCli(vault, newest),
      newestOut: runFeedsCli(vault, [...newest, '--out', outFile('newest')]),
      plainLive: runFeedsCli(vault, page),
    }
  }, BUILD_SETUP_TIMEOUT_MS)

  it('라이브 응답은 억제 후 남은 항목의 최댓값을 싣는다', () => {
    const plain = liveResponse(runs.plainLive)
    const suppressed = liveResponse(runs.newestLive)
    assertFeedIdsPayload(suppressed)

    // 앵커: 억제하지 않으면 새 피드 시각이 값이다.
    expect(plain.generatedAt).toBe(iso(NEWER_FEED_TS))
    expect(suppressed.items.map((item) => item.id)).toEqual([olderFeedId])
    expect(suppressed.generatedAt).toBe(iso(OLDER_FEED_TS))
  })

  it('억제로 최신 피드가 빠지면 --out 아티팩트도 남은 항목의 최댓값으로 내려간다', () => {
    const artifact = parseObjectJson(artifactText(runs.newestOut, outFile('newest')))
    assertFeedIdsPayload(artifact)

    expect(artifact.items.map((item) => item.id)).toEqual([olderFeedId])
    expect(artifact.generatedAt).toBe(iso(OLDER_FEED_TS))
    expect(artifact.generatedAt).toBe(liveResponse(runs.newestLive).generatedAt)
  })

  it('억제한 피드의 ts 는 라이브 응답과 --out 아티팩트 어디에도 남지 않는다', () => {
    const suppressedSecond = NEWER_FEED_TS.slice(0, 19)
    // 앵커: 억제하지 않은 응답에는 그 시각이 있다.
    expect(runs.plainLive.stdout).toContain(suppressedSecond)

    expect(runs.newestLive.stdout).not.toContain(suppressedSecond)
    expect(artifactText(runs.newestOut, outFile('newest'))).not.toContain(suppressedSecond)
  })

  it('SOURCE_DATE_EPOCH 가 있어도 라이브 응답과 --out 아티팩트는 항목 ts 최댓값을 싣는다', () => {
    const live = liveResponse(runs.epochLive)
    const artifact = parseObjectJson(artifactText(runs.epochOut, outFile('epoch')))

    expect(live.generatedAt).toBe(iso(NEWER_FEED_TS))
    expect(artifact.generatedAt).toBe(iso(NEWER_FEED_TS))
    expect(artifact.generatedAt).not.toBe(iso(Number(SOURCE_DATE_EPOCH) * 1000))
  })

  it('모든 항목을 억제해 0건이면 --out 아티팩트의 generatedAt 은 1970 epoch 다', () => {
    const artifact = parseObjectJson(artifactText(runs.all, outFile('all')))
    assertFeedIdsPayload(artifact)

    // 앵커: 라이브 응답도 0건이고 epoch 를 싣는다.
    const live = liveResponse(runs.allLive)
    assertFeedIdsPayload(live)
    expect(live.items).toEqual([])
    expect(live.generatedAt).toBe(EPOCH_ZERO)

    expect(artifact.items).toEqual([])
    expect(artifact.generatedAt).toBe(EPOCH_ZERO)
  })
})
