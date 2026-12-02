// @vitest-environment node
//
// .gitignore·summary 스키마·package.json·출력 경로 소유권을 확인한다 (PL1~PL5).
//
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, describe, expect, it } from 'vitest'

import { cleanup } from '../test-utils/tmpGitVault.ts'
import { seedCleanVault } from '../test-utils/pollutedVault.ts'
import { assertObjectRecord } from '../test-utils/payloadBuilders.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SCRIPT_DIR = path.resolve(HERE, '..')
const REPO_ROOT = path.resolve(HERE, '..', '..')
const SCHEMA_DIR = path.join(SCRIPT_DIR, 'schema')
const SUMMARY = path.join(SCRIPT_DIR, 'summary.ts')

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

const readJson: (file: string) => unknown = (file) => JSON.parse(readFileSync(file, 'utf8'))

describe('배관 — .gitignore (PL1)', () => {
  it('PL1: `cache` 가 추가되고 `node_modules`·`logs` 는 **여전히** 있다', () => {
    // cache·node_modules·logs 항목을 함께 확인해 산출물 제외 규칙을 추가하면서 기존 항목을 지우는 회귀를 막는다.
    const lines = readFileSync(path.join(REPO_ROOT, '.gitignore'), 'utf8')
      .split('\n')
      .map((line) => line.trim())

    expect(lines).toContain('cache')
    expect(lines).toContain('node_modules')
    expect(lines).toContain('logs')
  })
})

describe('배관 — summary 봉투 스키마 (PL2)', () => {
  it('PL2: `env` 가 required 이고 domain 이 선언돼 있다', () => {
    const schema = readJson(path.join(SCHEMA_DIR, 'summary.schema.json'))
    assertObjectRecord(schema)
    const properties = schema.properties
    assertObjectRecord(properties)
    const env = properties.env
    assertObjectRecord(env)

    expect(schema.required).toContain('env')
    expect(env.enum).toEqual(['dev', 'prod'])
    // 앵커: 기존 6키를 밀어내지 않았다(strict 스키마라 누락은 산출물 전체를 죽인다).
    for (const key of ['schemaVersion', 'generatedAt', 'sourceCommit', 'docs', 'tree', 'tags']) {
      expect(schema.required).toContain(key)
    }
  })
})

describe('배관 — 사람용 스크립트 (PL4 · pin)', () => {
  it('PL4: `package.json` 의 `scripts.summary` 가 `node scripts/summary.ts` 그대로다', () => {
    // 진입 파일 경로와 `node` 직행 형태는 PL12 가 관계로도 검사한다. 여기서는 summary 가 추가 인자 없이
    // 실행되는 사람용 스크립트임을 현재 값으로 못박는다.
    const packageJson = readJson(path.join(REPO_ROOT, 'package.json'))
    assertObjectRecord(packageJson)
    const scripts = packageJson.scripts
    assertObjectRecord(scripts)
    expect(scripts.summary).toBe('node scripts/summary.ts')
  })
})

describe('배관 — 산출물 경로 소유권 (PL5 · `--out` 계약)', () => {
  it('PL5: `--out` 로 지정한 tmp **밖에는** 아무것도 쓰지 않는다', { timeout: 120_000 }, () => {
    // ★ `logs`·`cache` 가 명시된 경로가 아니라 스크립트 리포 기준이면, 병렬 테스트가 실 리포의
    //   **고정명 파일 하나**를 두고 경합한다 — 서로의 산출물을 덮어써 무작위로 깨진다.
    //
    // 기본 summary 실행은 stdout 만 내므로 파일 오염 부재만 보면 공허하게 통과한다.
    // tmp 안의 출력 경로를 명시해 지정한 경로에만 쓰는지 확인한다.
    //
    // **실 리포의 `cache/`·`logs/` 로 판정하지 않는다.** 그 둘은 공유 가변 상태다 — 기본 `--vault` 로
    //   도는 다른 스펙(`cli-contract` 의 cwd=repo 케이스)이 같은 스위트에서 그 파일을 정당하게 쓰므로,
    //   존재 비교는 **이 프로세스가 아닌 남의 쓰기**를 잡아 무작위로 red 가 된다(실측). 대신 세 오배선을
    //   **각각 결정적으로** 문다. 실 리포로 샌 경우는 ⓐ 가 이미 배제한다 — 지정한 자리에 파일이 없다.
    //     ⓐ 다른 곳으로 샜다 → 지정한 `--out` 자리에 산출물이 실재하는지 단언
    //     ⓑ cwd 상대 → 스폰의 cwd 를 별도 tmp 로 두고 그 아래가 **비어 있음**을 단언
    //     ⓒ 기본 슬롯 폴백 → `<vault>/cache`·`<vault>/logs` 를 **만들지 않았음**을 단언
    const { vault } = seedCleanVault()
    const spawnCwd = mkdtempSync(path.join(tmpdir(), 'p3-cwd-'))
    const outDir = mkdtempSync(path.join(tmpdir(), 'p3-out-'))
    const reportDir = mkdtempSync(path.join(tmpdir(), 'p3-report-'))
    tmps.push(vault, spawnCwd, outDir, reportDir)

    const run = (script: string, extraArgs: readonly string[]) =>
      spawnSync(process.execPath, [script, '--vault', vault, '--env', 'dev', ...extraArgs], {
        cwd: spawnCwd,
        encoding: 'utf8',
        env: {
          ...process.env,
          GIT_CONFIG_COUNT: '1',
          GIT_CONFIG_KEY_0: 'safe.directory',
          GIT_CONFIG_VALUE_0: vault,
          SOURCE_DATE_EPOCH: '1700000000',
        },
      })

    const summaryRun = run(SUMMARY, ['--out', path.join(outDir, 'summary.dev.json')])

    // 앵커 ⓐ: 두 실행이 **성공했고** 지정한 자리에 실제로 산출물이 생겼다(부재 단언이 "아무 일도
    //   안 했다" 로 통과하는 것을 배제한다 — 깨끗한 vault 는 게이트를 통과해야 한다).
    expect(summaryRun.status, summaryRun.stderr).toBe(0)

    // --out 은 지정한 경로 하나만 쓴다. 파일 목록을 정확히 비교해 잉여 산출물도 잡는다.
    expect(readdirSync(outDir).toSorted(), summaryRun.stderr).toEqual(['summary.dev.json'])
    // 리포트 2형식은 `--out <dir>` 아래에만 생긴다(D5 · 파일명은 스크립트가 정한다).
    expect(readdirSync(reportDir)).toEqual([])

    // ⓑ cwd 아래에는 아무것도 만들지 않았다.
    expect(readdirSync(spawnCwd)).toEqual([])

    // ⓒ 경로를 명시했으므로 vault 의 **기본 슬롯으로 폴백하지 않았다**.
    expect(existsSync(path.join(vault, 'cache'))).toBe(false)
    expect(existsSync(path.join(vault, 'logs'))).toBe(false)
  })
})
