// @vitest-environment node
//
// 부모 저장소의 개발 서버는 CLI 를 `scripts/{summary,feeds,wiki}.mjs` 경로의 자식 프로세스로 띄운다.
// 구현은 `.ts` 로 옮겨 갔으므로, 세 경로의 껍데기가 `.ts` 와 같은 프로세스 계약을 내야 그 서버가
// 깨지지 않는다. 종료 코드와 stdout·stderr 는 프로세스 밖에서만 보이므로 실제로 띄워 비교한다.
//
// `.ts` 쪽 결과는 기대값의 기준이므로 먼저 앵커로 고정한다. 두 쪽이 같은 이유로 함께 죽어도
// 「같다」가 참이 되는 공허한 통과를 막기 위해서다.
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, describe, expect, it } from 'vitest'

import { cleanup, commit, feedCommit, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'

const SUMMARY = {
  current: new URL('../summary.ts', import.meta.url),
  legacy: new URL('../summary.mjs', import.meta.url),
}
const FEEDS = {
  current: new URL('../feeds.ts', import.meta.url),
  legacy: new URL('../feeds.mjs', import.meta.url),
}
const WIKI = {
  current: new URL('../wiki.ts', import.meta.url),
  legacy: new URL('../wiki.mjs', import.meta.url),
}

// 종료 코드는 기존 CLI 계약의 리터럴이다. 호출 계약 위반은 2, 런타임 실패는 1 이다.
const EXIT_ARG_CONTRACT = 2
const EXIT_RUNTIME = 1

const ID_A = '0192a000-0000-7000-8000-0000000000aa'
const FEED_TITLE = '삼성 소식'
const DOC_BODY_MARK = '갱신.'

// `spawnSync` 는 동기라 vitest 의 케이스 타임아웃이 자식의 hang 을 끊지 못한다. 이 값이 유일한
// 안전장치이며, 이 저장소의 기존 자식 프로세스 상한과 같다.
const CLI_SPAWN_TIMEOUT_MS = 120_000

// 문서 1건과 그 문서를 가리키는 피드 1건. 세 CLI 의 stdout 이 모두 실제 내용을 담게 한다.
function seedVault() {
  const vault = initVault()
  writeDoc(vault, 'company/삼성', { id: ID_A })
  commit(vault, 'chore: 삼성 생성')
  writeDoc(vault, 'company/삼성', { body: `## 정의\n\n${DOC_BODY_MARK}\n`, id: ID_A })
  feedCommit(vault, { date: '2026-01-05T00:00:00Z', subject: FEED_TITLE })
  return vault
}

// CLI 는 이 vault 를 읽기만 하므로 케이스끼리 공유해도 서로 영향을 주지 않는다.
const VAULT = seedVault()
const DOC_FILE = path.join(VAULT, 'wiki', 'company', '삼성.md')
const ABSENT_DOC_FILE = path.join(VAULT, 'wiki', 'company', '없는문서.md')
const NOT_A_REPO = mkdtempSync(path.join(tmpdir(), 'wiki-legacy-nogit-'))

afterAll(() => {
  cleanup(VAULT, NOT_A_REPO)
})

function runCli(script: URL, args: readonly string[]) {
  const result = spawnSync(process.execPath, [fileURLToPath(script), ...args], {
    // 상대 경로 쓰기가 끼어들어도 저장소 `cache/` 가 아니라 임시 vault 에 떨어지게 한다.
    cwd: VAULT,
    encoding: 'utf8',
    env: {
      ...process.env,
      // vitest 가 전역 git 설정을 지우므로 소유자가 다른 환경에서는 자식 git 이 dubious-ownership
      // 로 죽는다. 이 테스트가 겨냥한 실패가 아니어서 임시 vault 로 범위를 좁혀 허용한다.
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'safe.directory',
      GIT_CONFIG_VALUE_0: VAULT,
      // summary 의 `generatedAt` 이 이 값을 따른다. 고정해 두면 stdout 에서 뺄 값 없이 전체를
      // 바이트 단위로 비교할 수 있다.
      SOURCE_DATE_EPOCH: '1700000000',
    },
    timeout: CLI_SPAWN_TIMEOUT_MS,
  })

  // 타임아웃이나 시그널로 죽은 자식은 `status` 가 null 이라 종료 코드 비교로는 원인이 가려진다.
  if (result.error || result.signal) {
    throw new Error(
      `자식 프로세스 비정상 종료: script=${script.href} error=${result.error?.message ?? 'none'} signal=${result.signal ?? 'none'}`,
    )
  }
  return result
}

const SUCCESS_CASES = [
  {
    args: ['--vault', VAULT, '--env', 'dev'],
    cli: SUMMARY,
    name: 'summary',
    payloadMark: ID_A,
  },
  {
    args: ['--vault', VAULT, '--env', 'dev', '--count', '5'],
    cli: FEEDS,
    name: 'feeds',
    payloadMark: FEED_TITLE,
  },
  {
    args: ['--file', DOC_FILE],
    cli: WIKI,
    name: 'wiki',
    payloadMark: DOC_BODY_MARK,
  },
]

const FAILURE_CASES = [
  {
    args: ['--vault', VAULT, '--no-such'],
    cli: SUMMARY,
    exitCode: EXIT_ARG_CONTRACT,
    name: 'summary 없는 옵션',
    reason: '--no-such',
  },
  {
    args: ['--vault', VAULT, '--env', 'staging'],
    cli: SUMMARY,
    exitCode: EXIT_ARG_CONTRACT,
    name: 'summary 잘못된 --env 값',
    reason: 'staging',
  },
  {
    args: ['--vault', NOT_A_REPO, '--env', 'dev'],
    cli: SUMMARY,
    exitCode: EXIT_RUNTIME,
    name: 'summary git 저장소가 아닌 --vault',
    reason: 'not a git repository',
  },
  {
    args: ['--vault', VAULT, '--env', 'dev', '--count', '5', '--no-such'],
    cli: FEEDS,
    exitCode: EXIT_ARG_CONTRACT,
    name: 'feeds 없는 옵션',
    reason: '--no-such',
  },
  {
    args: ['--vault', VAULT, '--env', 'dev', '--count', '0'],
    cli: FEEDS,
    exitCode: EXIT_ARG_CONTRACT,
    name: 'feeds 잘못된 --count 값',
    reason: '--count',
  },
  {
    args: ['--vault', NOT_A_REPO, '--env', 'dev', '--count', '5'],
    cli: FEEDS,
    exitCode: EXIT_RUNTIME,
    name: 'feeds git 저장소가 아닌 --vault',
    reason: 'not a git repository',
  },
  {
    args: ['--no-such'],
    cli: WIKI,
    exitCode: EXIT_ARG_CONTRACT,
    name: 'wiki 없는 옵션',
    reason: '--no-such',
  },
  {
    args: ['--file', ABSENT_DOC_FILE],
    cli: WIKI,
    exitCode: EXIT_RUNTIME,
    name: 'wiki 없는 --file 경로',
    reason: 'ENOENT',
  },
]

describe('.mjs 껍데기의 정상 경로', () => {
  it.each(SUCCESS_CASES)(
    '$name: 같은 인자에서 종료 코드와 stdout·stderr 가 .ts 와 같다',
    ({ args, cli, payloadMark }) => {
      const current = runCli(cli.current, args)
      const legacy = runCli(cli.legacy, args)

      expect(current.status, current.stderr).toBe(0)
      expect(current.stdout).toContain(payloadMark)

      expect(legacy.status, legacy.stderr).toBe(0)
      expect(legacy.stdout).toBe(current.stdout)
      expect(legacy.stderr).toBe(current.stderr)
    },
  )
})

describe('.mjs 껍데기의 오류 경로', () => {
  it.each(FAILURE_CASES)(
    '$name: 비정상 종료 코드와 stdout·stderr 가 .ts 와 같다',
    ({ args, cli, exitCode, reason }) => {
      const current = runCli(cli.current, args)
      const legacy = runCli(cli.legacy, args)

      expect(current.status, current.stderr).toBe(exitCode)
      expect(current.stderr).toContain(reason)

      // stderr 를 종료 코드보다 먼저 본다. 처리되지 않은 예외도 종료 코드 1 이라, 런타임 실패에서
      // 스택 트레이스를 흘리는 껍데기는 종료 코드만으로는 `.ts` 와 구분되지 않는다.
      expect(legacy.stderr).toBe(current.stderr)
      expect(legacy.status).toBe(current.status)
      expect(current.stdout).toBe('')
      expect(legacy.stdout).toBe(current.stdout)
    },
  )
})
