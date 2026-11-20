// @vitest-environment node
//
// 3 엔드포인트 CLI(summary/feeds/wiki)의 얇은 셸 smoke.
//
// 로직은 endpoints 가 갖는다. 이 smoke 는 실 git 시딩으로 CLI 의 argv 파싱·출력 경로를 확인한다.
//
// 인자 계약(성공 stdout 한 줄·`--out` 이면 stdout 침묵·호출 오류 exit 2·실행 실패 exit 1)은 자식
// 프로세스 테스트가 실제 프로세스 경계에서 보고, 여기서는 같은 계약을 `main(argv)` 를 같은 프로세스에서
// 불러 다시 본다. 뮤테이션 도구는 자식 프로세스 안의 실행을 관측하지 못하기 때문이다. 직접 실행할 때와
// 같은 종료 코드가 나오도록 `runCliEntry` 로 감싸 부르고, `main` 의 기본 인자는 테스트 러너의
// `process.argv` 이므로 인자를 항상 넘긴다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

import { runCliEntry } from '../lib/cliEntry.ts'
import { runCliInProcess } from '../test-utils/inProcessCli.ts'
import { prebuildArtifacts } from '../test-utils/prebuildArtifacts.ts'
import { cleanup, commit, feedCommit, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'
import { main as feedsMain } from '../feeds.ts'
import { main as summaryMain } from '../summary.ts'
import { main as wikiMain } from '../wiki.ts'
import {
  assertDocRecordsPayload,
  assertItemRecordsPayload,
  assertObjectRecord,
} from '../test-utils/payloadBuilders.ts'

const ID_A = '0192a000-0000-7000-8000-0000000000aa'
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
// 실제 67문서 vault 탐색은 단독 실행에서도 summary 56s·feeds 38s였다.
// 임시 vault의 기본 제한은 유지하고, 아래 두 실제 저장소 검사에만 적용한다.
const REAL_VAULT_TIMEOUT = 120_000

/** active 문서 1 + 그 문서를 가리키는 feed 1 — 커밋 blob 에 id 가 존재한다. */
function seed() {
  const vault = initVault()
  writeDoc(vault, 'company/삼성', { id: ID_A })
  commit(vault, 'chore: 삼성 생성')
  writeDoc(vault, 'company/삼성', { body: '## 정의\n\n갱신.\n', id: ID_A })
  feedCommit(vault, { date: '2026-01-05T00:00:00Z', subject: '삼성 소식' })
  return vault
}

/** 직접 실행과 같은 진입부(`runCliEntry`)로 main 을 불러 stdout·stderr·종료 코드를 모은다. */
function runEntry(main: (argv: readonly string[]) => Promise<void>, argv: readonly string[]) {
  return runCliInProcess(() => runCliEntry(() => main(argv)))
}

/** 성공 출력은 JSON 한 줄과 개행 하나뿐이다. 그 한 줄을 해석해 돌려준다. */
function parseSingleJsonLine(stdout: string): unknown {
  const [line = '', ...rest] = stdout.split('\n')
  expect(rest, stdout).toEqual([''])
  return JSON.parse(line)
}

/** main 이 process.stdout.write 로 낸 JSON 문자열을 캡처한다. */
async function run(
  main: (argv: readonly string[]) => void | Promise<void>,
  argv: readonly string[],
) {
  const chunks: (string | Uint8Array)[] = []
  const spy = vi.spyOn(process.stdout, 'write')
  try {
    await spy.withImplementation(
      (chunk) => {
        chunks.push(chunk)
        return true
      },
      async () => {
        await main(argv)
      },
    )
  } finally {
    spy.mockReset()
  }
  return chunks.join('')
}

// D3: --vault 누락 시 기본값 = REPO_ROOT(실 repo). vitest 의 GIT_CONFIG_GLOBAL=/dev/null 로 전역
//   safe.directory 예외가 사라져 9p/컨테이너에서 실 repo git 이 dubious-ownership 로 죽으므로 주입한다
//   (`exampleVault.identity.test.ts` 와 같은 방식). tmp vault 케이스엔 무해.
// REPO_ROOT 를 기본 vault 로 쓰는 summary·feeds arm 의 git 소유권 방어만 남긴다. wiki 는 이제
//   `--file` 로 tmp vault 문서를 직접 읽으므로 실 저장소 프리빌드 산출물을 소비하지 않는다.
beforeEach(() => {
  for (const [k, v] of [
    ['GIT_CONFIG_COUNT', '1'],
    ['GIT_CONFIG_KEY_0', 'safe.directory'],
    ['GIT_CONFIG_VALUE_0', REPO_ROOT],
  ] satisfies [string, string][]) {
    vi.stubEnv(k, v)
  }
})

let vault: string
beforeEach(async () => {
  vault = seed()
  await prebuildArtifacts(vault, 'dev')
})
afterEach(() => {
  cleanup(vault)
})

describe('summary.ts CLI smoke', () => {
  it('summary → 유효 JSON(docs 에 문서 포함)', async () => {
    const json: unknown = JSON.parse(await run(summaryMain, ['--vault', vault, '--env', 'dev']))
    assertDocRecordsPayload(json)

    expect(Array.isArray(json.docs)).toBe(true)
    expect(json.docs.some((doc) => doc.id === ID_A)).toBe(true)
  })

  it(
    '--vault 누락 → 기본값 REPO_ROOT 로 실행(throw 안 함 — D3)',
    { timeout: REAL_VAULT_TIMEOUT },
    async () => {
      const json: unknown = JSON.parse(await run(summaryMain, ['--env', 'dev']))
      assertDocRecordsPayload(json)
      expect(Array.isArray(json.docs)).toBe(true)
      expect(json.docs.length).toBeGreaterThan(0)
    },
  )

  it('--env 를 생략하면 prod 로 계산해 stdout 에 JSON 한 줄만 내고 종료 코드를 세우지 않는다', async () => {
    const result = await runEntry(summaryMain, ['--vault', vault])

    const json = parseSingleJsonLine(result.stdout)
    assertDocRecordsPayload(json)
    expect(json.env).toBe('prod')
    expect(json.docs.map((doc) => doc.id)).toEqual([ID_A])
    expect(result.exitCode).toBeUndefined()
  })

  it.each([
    ['--out <경로>', ['--out', 'out/summary.json']],
    ['--out=<경로>', ['--out=out/summary.json']],
  ])(
    '%s 이면 stdout 을 비우고 vault 기준 경로에 summary 아티팩트를 쓴다',
    async (_label, outArgs) => {
      const result = await runEntry(summaryMain, ['--vault', vault, '--env', 'dev', ...outArgs])

      const artifact = path.join(vault, 'out', 'summary.json')
      expect(result.stdout).toBe('')
      expect(result.exitCode).toBeUndefined()
      expect(existsSync(artifact)).toBe(true)
      const json: unknown = JSON.parse(readFileSync(artifact, 'utf8'))
      assertDocRecordsPayload(json)
      expect(json.env).toBe('dev')
      expect(json.docs.map((doc) => doc.id)).toEqual([ID_A])
    },
  )

  it.each([
    ['알 수 없는 옵션', ['--bogus'], '--bogus'],
    ['위치 인자', ['extra'], 'extra'],
    ['열거 밖 --env', ['--env', 'Dev'], 'Dev'],
    ['마지막 인자 --out 의 값 누락', ['--env', 'dev', '--out'], '--out'],
  ])('호출 오류(%s)는 stdout 을 비우고 종료 코드 2 로 끝낸다', async (_label, args, culprit) => {
    const result = await runEntry(summaryMain, ['--vault', vault, ...args])

    expect(result.exitCode).toBe(2)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain(culprit)
  })

  it('마지막 인자 --vault 의 값이 없으면 기본 vault 로 계산하지 않고 종료 코드 2 로 끝낸다', async () => {
    const result = await runEntry(summaryMain, ['--env', 'dev', '--vault'])

    expect(result.exitCode).toBe(2)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('--vault')
  })
})

describe('feeds.ts CLI smoke', () => {
  it('feeds → 유효 JSON(items 에 그 피드)', async () => {
    const json: unknown = JSON.parse(
      await run(feedsMain, ['--vault', vault, '--env', 'dev', '--count', '5']),
    )
    assertItemRecordsPayload(json)

    expect(Array.isArray(json.items)).toBe(true)
    expect(json.items.map((item) => item.title)).toContain('삼성 소식')
  })

  it(
    '--vault 누락 → 기본값 REPO_ROOT 로 실행(throw 안 함 — D3)',
    { timeout: REAL_VAULT_TIMEOUT },
    async () => {
      const json: unknown = JSON.parse(await run(feedsMain, ['--env', 'dev', '--count', '5']))
      assertItemRecordsPayload(json)
      expect(Array.isArray(json.items)).toBe(true)
    },
  )

  it('--env 를 생략하면 prod 로 계산해 stdout 에 JSON 한 줄만 내고 종료 코드를 세우지 않는다', async () => {
    const result = await runEntry(feedsMain, ['--vault', vault, '--count', '5'])

    const json = parseSingleJsonLine(result.stdout)
    assertItemRecordsPayload(json)
    expect(json.env).toBe('prod')
    expect(json.items.map((item) => item.title)).toEqual(['삼성 소식'])
    expect(result.exitCode).toBeUndefined()
  })

  it.each([
    ['하한', '1'],
    ['상한', '10000'],
  ])('--count 의 %s 경계값 %s 는 받아들여 JSON 한 줄을 낸다', async (_label, count) => {
    const result = await runEntry(feedsMain, ['--vault', vault, '--env', 'dev', '--count', count])

    assertItemRecordsPayload(parseSingleJsonLine(result.stdout))
    expect(result.exitCode).toBeUndefined()
  })

  it('--out 이면 stdout 을 비우고 vault 기준 경로에 feeds 아티팩트를 쓴다', async () => {
    const result = await runEntry(feedsMain, [
      '--vault',
      vault,
      '--env',
      'dev',
      '--count',
      '5',
      '--out',
      'out/feeds.json',
    ])

    const artifact = path.join(vault, 'out', 'feeds.json')
    expect(result.stdout).toBe('')
    expect(result.exitCode).toBeUndefined()
    expect(existsSync(artifact)).toBe(true)
    const json: unknown = JSON.parse(readFileSync(artifact, 'utf8'))
    assertItemRecordsPayload(json)
    expect(json.items.map((item) => item.title)).toEqual(['삼성 소식'])
  })

  it.each([
    ['알 수 없는 옵션', ['--count', '5', '--bogus'], '--bogus'],
    ['위치 인자', ['--count', '5', 'unexpected'], 'unexpected'],
    ['열거 밖 --env', ['--env', 'Dev', '--count', '5'], 'Dev'],
    ['--count 누락', [], '--count'],
    ['--count 0', ['--count', '0'], '"0"'],
    ['--count 선행 0', ['--count=01'], '"01"'],
    ['--count 소수', ['--count', '1.9'], '"1.9"'],
    ['--count 상한 초과', ['--count', '10001'], '"10001"'],
    ['--after 커서 형식 아님', ['--count', '5', '--after=main'], '"main"'],
    ['마지막 인자 --after 의 값 누락', ['--count', '5', '--after'], '--after'],
  ])('호출 오류(%s)는 stdout 을 비우고 종료 코드 2 로 끝낸다', async (_label, args, culprit) => {
    const result = await runEntry(feedsMain, ['--vault', vault, ...args])

    expect(result.exitCode).toBe(2)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain(culprit)
  })
})

describe('wiki.ts CLI smoke', () => {
  // 옛 「없는 path → null」 명부 조회와 「`--vault` 누락 → 기본값」은 그 개념이 사라졌고,
  // 「`--summary` 누락 → exit 2」의 인자 오류 분담은 `scripts/__tests__/wiki.options.test.ts` C-2가 이어받았다.
  it('wiki --file → 정확한 3키 JSON과 문서 본문', async () => {
    const file = path.join(vault, 'wiki', 'company', '삼성.md')
    const json: unknown = JSON.parse(await run(wikiMain, ['--file', file]))
    assertObjectRecord(json)

    expect(Object.keys(json).toSorted()).toEqual(['md', 'meta', 'status'])
    expect(json.md).toContain('갱신.')
  })

  it('머리말이 없는 파일은 stdout 에 null 한 줄을 내고 종료 코드를 세우지 않는다', async () => {
    const file = path.join(vault, 'memo.md')
    writeFileSync(file, '# 메모\n')

    const result = await runEntry(wikiMain, ['--file', file])

    expect(result.stdout).toBe('null\n')
    expect(result.exitCode).toBeUndefined()
  })

  it('없는 파일은 stdout 을 비우고 실행 실패(종료 코드 1)로 끝낸다', async () => {
    const result = await runEntry(wikiMain, ['--file', path.join(vault, '없는문서.md')])

    expect(result.exitCode).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('없는문서.md')
  })

  it('--file 이 없으면 stdout 을 비우고 종료 코드 2 로 끝낸다', async () => {
    const result = await runEntry(wikiMain, [])

    expect(result.exitCode).toBe(2)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('--file')
  })

  it.each([
    ['없어진 옵션 --vault', ['--vault', '.'], '--vault'],
    ['위치 인자', ['extra'], 'extra'],
  ])('호출 오류(%s)는 stdout 을 비우고 종료 코드 2 로 끝낸다', async (_label, args, culprit) => {
    const file = path.join(vault, 'wiki', 'company', '삼성.md')

    const result = await runEntry(wikiMain, ['--file', file, ...args])

    expect(result.exitCode).toBe(2)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain(culprit)
  })
})
