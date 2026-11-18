// @vitest-environment node
//
// 제거한 값의 부재 중 저장소 파일을 직접 읽는 겹 — 모듈 잔재(MD2·MD3)와 텍스트 잔재(DV0~DV6).
//
// 텍스트 겹은 README 등 실행으로 관측할 수 없는 자리의 잔재를 검사한다. 스키마·산출물·모듈 로드 겹은
// `deadValues.guard.test.ts` 에 있다. 텍스트 스캔만으로는 다른 export 이름으로 복원한 계산 모듈까지
// 검출할 수 없어 그 파일의 MD1 과 함께 둔다.
//
// 자기 파일도 스캔한다. 판정 토큰은 `test-utils/deadValueTokens.ts` 가 런타임에 조립해 소스의 자기 히트를
// 피한다. 면제 목록은 비어 있어야 하며 DV6 이 이를 확인한다. 주석에도 판정 토큰 리터럴을 적지 않는다.
// 부재 단언에는 위험이 실제로 존재하는 대조군을 둔다.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, describe, expect, it } from 'vitest'

import { DEAD_VALUE_TOKENS } from '../test-utils/deadValueTokens.ts'
import { cleanup } from '../test-utils/tmpGitVault.ts'
import { listTracked, scanTracked } from '../test-utils/trackedScan.ts'

/** 삭제되는 계산 모듈이 리포에서 유일하게 쓰던 내장 모듈 지정자(판정 토큰과 같은 이유로 조각이다). */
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
const REPO_ROOT = path.resolve(HERE, '..', '..')

/**
 * 면제 목록은 비어 있어야 한다. 항목이 하나라도 생기면 DV6 이 실패한다.
 */
const SCAN_EXEMPTIONS: string[] = []

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

// ────────────────────────────────────────────────────────────────────────────
// 겹3 MD — 계산 모듈 부재를 추적 목록과 소스 텍스트로 확인한다.
// ────────────────────────────────────────────────────────────────────────────

describe('겹3 모듈그래프 — 계산 모듈 부재 (MD1~MD3)', () => {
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
