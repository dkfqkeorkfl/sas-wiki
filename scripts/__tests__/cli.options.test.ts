// @vitest-environment node
//
// `--env` 열거 검증은 summary CLI 가 맡고, feeds CLI 는 `--env` 를 받지 않는다 (EV1·EV3·EV6·EV7).
//
// 열거 오타는 exit 2 로 거부하고 유효값을 제시한다. 정상값과 미지정 기본값(prod)은 허용한다.
// 이 파일은 실제 프로세스 경계의 exit code·stdout·stderr 를 관측한다.
// feeds 의 `--env` 거부는 정상 count 를 실어 실패 사유가 알 수 없는 옵션뿐임을 구별한다.
import { spawnSync } from 'node:child_process'
import type { SpawnSyncReturns } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, describe, expect, it } from 'vitest'

import { cleanup, commit, feedCommit, initVault, writeDoc } from '../test-utils/tmpGitVault.ts'
import { parseDocRecordsJson, parseItemRecordsJson } from '../test-utils/payloadBuilders.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SCRIPT_DIR = path.resolve(HERE, '..')

const SUMMARY = path.join(SCRIPT_DIR, 'summary.ts')
const FEEDS = path.join(SCRIPT_DIR, 'feeds.ts')

const ID_A = '0192a000-0000-7000-8000-0000000000aa' // active — dev·prod 양쪽에서 보인다
const ID_DRAFT = '0192b000-0000-7000-8000-0000000000bb' // `dev/` 폴더 = draft — prod 에서 사라진다
const ACTIVE_REF = 'company/삼성전자'

/** 열거 오타 — 대소문자만 다르다. 사람이 실제로 치는 형태다. */
const TYPO_ENV = 'Dev'
/** 종료코드 — `argparse`/`clap` 관례(사용법 오류 = 2). 리터럴이다. */
const EXIT_ENUM_ERROR = 2

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

/**
 * 절대 스크립트 경로로 실행한다(cwd 무관 재현).
 *
 * `GIT_CONFIG_*` 주입은 cli.contract 의 runCli 와 같다. vitest 가 `GIT_CONFIG_GLOBAL=/dev/null`
 * 로 전역 safe.directory 예외를 지우므로, 9p/컨테이너에서 소유자가 다르면 자식 git 이
 * dubious-ownership 로 죽는다. `SOURCE_DATE_EPOCH` 는 결정성 관례(기존 CLI 테스트 동일).
 *
 * 모든 호출은 이 파일 하나뿐인 tmp vault(`VAULT`)를 겨냥한다. `safe.directory`도 그 경로로
 * 좁힌다 — git 은 값을 실재 경로로 정규화하므로 존재하지 않는 경로는 신뢰하지 않는다(git-config(1)).
 */
function runCli(script: string, args: readonly string[]) {
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'safe.directory',
      GIT_CONFIG_VALUE_0: VAULT,
      SOURCE_DATE_EPOCH: '1700000000',
    },
    // 이 파일의 여러 케이스가 같은 CLI 를 여러 번 돌린다(EV6). `spawnSync` 는 동기 호출이라
    //   vitest 의 it()-레벨 타임아웃(비동기 타이머)으로는 자식의 hang 을 끊을 수 없다 — `timeout`
    //   옵션 자체가 유일한 안전장치다. EV6 의 케이스 상한(120초)과 같은 값을 재사용한다.
    timeout: 120_000,
  })

  // 옵션만 넣고 결과를 안 보면 여전히 조용하다 — 타임아웃/spawn 실패로 죽은 자식은 `error`·`signal`
  //   이 채워진다(정상적인 비0 종료와 뚜렷이 구별된다). 여기서 즉시 크게 실패시킨다.
  if (result.error || result.signal) {
    throw new Error(
      `runCli 자식 프로세스 비정상 종료: script=${script} error=${result.error?.message ?? 'none'} signal=${result.signal ?? 'none'}`,
    )
  }
  return result
}

const idsOf = (result: SpawnSyncReturns<string>) =>
  parseDocRecordsJson(result.stdout)
    .docs.map((doc) => doc.id)
    .toSorted((a, b) => {
      const left = String(a)
      const right = String(b)
      return left < right ? -1 : Number(left > right)
    })

/** active 1 + draft 1 + 각각을 가리키는 `feed:` 1건 — **dev 와 prod 의 산출이 실제로 다르다**. */
function makeVault() {
  const vault = initVault()
  tmps.push(vault)
  writeDoc(vault, ACTIVE_REF, { id: ID_A, title: '삼성전자', type: 'company' })
  writeDoc(vault, 'dev/실험문서', { id: ID_DRAFT, title: '실험 문서' })
  commit(vault, 'chore: 초기 문서 2건')

  writeDoc(vault, 'dev/실험문서', {
    body: '## 정의\n\n실험 갱신.\n',
    id: ID_DRAFT,
    title: '실험 문서',
  })
  feedCommit(vault, { subject: '실험 소식' })

  writeDoc(vault, ACTIVE_REF, {
    body: '## 정의\n\n삼성 갱신.\n',
    id: ID_A,
    title: '삼성전자',
    type: 'company',
  })
  feedCommit(vault, { subject: '삼성 소식' })
  return vault
}

const VAULT = makeVault()

describe('열거 오타는 즉시 비정상 종료한다 (EV1·EV7)', () => {
  // EV2의 wiki arm은 wiki CLI가 `--env` 개념을 잃어 대상 자체가 사라졌다. 새 wiki 계약에서 정상
  // `--file`과 소멸한 `--env`의 거부는 `scripts/__tests__/wiki.options.test.ts` C-1·C-4가 이어받는다.
  // feeds 도 환경을 모르므로 `--env` 는 값과 무관하게 알 수 없는 옵션이다.
  it('EV1: `summary.ts --env Dev` → exit 2 · stderr 가 **유효값을 제시**한다', () => {
    const result = runCli(SUMMARY, ['--vault', VAULT, '--env', TYPO_ENV])

    expect(result.status).toBe(EXIT_ENUM_ERROR)
    // 문구를 리터럴로 박지 않고 **유효값 제시**라는 성질만 문다(clap `[possible values: …]` 형태).
    expect(result.stderr).toContain('dev')
    expect(result.stderr).toContain('prod')
  })

  it('EV7: `summary.ts --env ""`(빈 문자열) → exit 2 (경계값)', () => {
    // `if (!value)` 류가 빈 값을 "미지정" 으로 흡수하면 `--env=` 오타가 조용히 prod 가 된다 —
    //   EV6(진짜 미지정)과 **다른 입력**임을 못박는다.
    const result = runCli(SUMMARY, ['--vault', VAULT, '--env', ''])

    expect(result.status).toBe(EXIT_ENUM_ERROR)
  })

  it.each([TYPO_ENV, '', 'dev', 'prod'])(
    'EV1·EV7: `feeds.ts --env "%s"` → 값과 무관하게 알 수 없는 옵션으로 exit 2 · stdout 침묵',
    (value) => {
      // 정상 count 를 실어 거부 사유가 `--env` 뿐임을 보인다. 정상값(dev·prod)도 막는다 — 환경을 받지 않는다.
      const result = runCli(FEEDS, ['--vault', VAULT, '--env', value, '--count=5'])

      expect(result.status).toBe(EXIT_ENUM_ERROR)
      expect(result.stdout).toBe('')
      expect(result.stderr).toContain("Unknown option '--env'")
    },
  )
})

describe('정상값을 막지 않는다 (EV3 · 🟢pair)', () => {
  it('EV3: `feeds.ts` 를 환경 인자 없이 실행 → exit 0 · env 없는 파싱 가능한 JSON', () => {
    // ★ 과잉 차단 배제. EV1만 있으면 "무조건 exit 2" 인 구현도 통과한다.
    const result = runCli(FEEDS, ['--vault', VAULT, '--count=5'])

    expect(result.status).toBe(0)
    expect(Array.isArray(parseItemRecordsJson(result.stdout).items)).toBe(true)
    expect(JSON.parse(result.stdout)).not.toHaveProperty('env')
  })

  // EV4의 wiki 정상값 arm은 `--env` 자체가 사라졌고, 새 정상 호출은 `scripts/__tests__/wiki.options.test.ts` C-1이 맡는다.
})

// EV6의 wiki arm은 wiki가 `--env` 개념을 잃어 대상 자체가 사라졌다. summary의 미지정=prod
// 축과 이 vault에서 dev/prod 결과가 실제로 갈린다는 앵커는 그대로 유지한다.
describe('미지정은 여전히 fail-closed(prod) 다 (EV6 · 🟢pin)', () => {
  // 전량 계산하는 CLI 를 여러 번 호출해 단독 실행에서 47,680ms·45,041ms 가 걸렸다.
  // 다른 케이스의 hang 감지를 둔하게 하지 않도록 이 케이스에만 타임아웃을 늘린다.
  it(
    'EV6: summary 를 `--env` 없이 실행 → exit 0 이고 **prod 산출**이다 · feeds 는 환경 없이 항목을 낸다',
    { timeout: 120_000 },
    () => {
      // 열거 오타만 exit 2 다. 미지정까지 거부하는 과잉 검증을 배제한다.
      //
      // 기본 summary 실행이 부작용 없는 stdout 조회다 — 이 케이스가 tmp vault 에 캐시를 남기지 않는다.
      const bare = runCli(SUMMARY, ['--vault', VAULT])
      const prod = runCli(SUMMARY, ['--vault', VAULT, '--env', 'prod'])
      const dev = runCli(SUMMARY, ['--vault', VAULT, '--env', 'dev'])

      expect([bare.status, prod.status, dev.status]).toEqual([0, 0, 0])

      // 앵커: 이 vault 는 dev 와 prod 를 **실제로 구분한다**(draft 1건). 구분이 없으면 아래 단언이
      //   "무엇을 줘도 같다" 로 공허하게 통과한다.
      expect(idsOf(dev)).toContain(ID_DRAFT)
      expect(idsOf(prod)).not.toContain(ID_DRAFT)

      expect(idsOf(bare)).toEqual(idsOf(prod))

      // feeds 는 환경을 받지 않고 이 vault 에서 실제로 항목을 낸다("빈 배열" 공허 통과 배제).
      const feedsRun = runCli(FEEDS, ['--vault', VAULT, '--count=5'])
      expect(feedsRun.status).toBe(0)
      expect(parseItemRecordsJson(feedsRun.stdout).items.length).toBeGreaterThan(0)
    },
  )
})
