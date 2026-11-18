// @vitest-environment node
//
// (전역) 레거시 토큰 가드 (LG1) — 테스트 파일 텍스트를 직접 읽는다.
//
// 케이스별 검증 대상:
//   LG1 — 신규 파일 8건 중 sas-wiki 소관 7건이 갖춰지지 않았다면 파일 부재로 실패한다.
// prod 누출 가드(LK1·LK2)는 `feedVisibility.visibility.test.ts` 에 있다.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { stripCodeComments } from '../test-utils/trackedScan.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
/** sas-wiki 리포 루트 — `scripts/__tests__` 의 두 단계 위. cwd 무관(import.meta.url 파생). */
const REPO_ROOT = path.resolve(HERE, '..', '..')

/** 이 phase 가 신설하는 테스트 파일(§3.0) 중 **sas-wiki 소관 7건**. 경로는 리터럴이다. */
const NEW_TEST_FILES = [
  'scripts/lib/__tests__/feedSurvival.test.ts',
  'scripts/lib/__tests__/gitWalk.invariant.test.ts',
  'harness/wiki-documents/__tests__/documentInvariantsCommitChanges.commits.test.ts',
  'scripts/__tests__/feedLifecycle.invariant.test.ts',
  'scripts/__tests__/build.contract.test.ts',
  'harness/wiki-documents/__tests__/documentIntegrity.options.test.ts',
  'harness/wiki-documents/__tests__/documentInvariants.contract.test.ts',
  'scripts/__tests__/feedVisibility.visibility.test.ts',
]

/**
 * 레거시 컨벤션 접두사 토큰. **이 상수 이름이 유일한 우회로**다 — 아래 스캔이 원시 토큰을 직접 적은
 * 줄만 잡도록, 가드 자신의 술어는 이 이름을 경유한다(자기참조로 스스로를 offender 로 세지 않는다).
 */
const LEGACY_PREFIX_RE = /uwiki|cwiki/

describe('레거시 토큰 가드 — 신규 파일 한정 (LG1)', () => {
  it('LG1: 기능·정책 테스트의 현재 소유 파일이 전부 존재하고 각각 최소 1건의 it 를 갖는다(앵커)', () => {
    // 부재 단언(아래 케이스) 앞에 **파일이 실재하고 비어 있지 않다**를 먼저 세운다 — 빈 파일이나
    //   없는 파일에서는 "토큰 0건" 이 자동으로 참이 되어 가드가 공허해진다.
    for (const rel of NEW_TEST_FILES) {
      const full = path.join(REPO_ROOT, rel)
      expect(existsSync(full), rel).toBe(true)
      expect(
        readFileSync(full, 'utf8').split(/\bit(?:\.each)?\(/).length - 1,
        rel,
      ).toBeGreaterThanOrEqual(1)
    }
  })

  it('LG1: 신규 파일은 레거시 접두사를 **입력**으로 쓰지 않는다(부재를 단언하는 자리만 허용)', () => {
    // 범위를 신규 파일로 **명시적으로 좁힌다** — 기존 파일의 소거는 레거시 스윕 소관이고,
    //   여기서 넓히면 §4 원장 밖 변경이 대량 발생한다(§9).
    // 비컨벤션 접두사가 필요한 픽스처는 `chore:` 등 임의값을 쓴다. 예외는 딱 하나 —
    //   "그 토큰이 진단 메시지에 없어야 한다" 를 단언하는 줄(FO8)은 토큰을 적을 수밖에 없다.
    for (const rel of NEW_TEST_FILES) {
      const code = stripCodeComments(readFileSync(path.join(REPO_ROOT, rel), 'utf8'), rel)
      const offenders = code
        .split('\n')
        .filter((line) => LEGACY_PREFIX_RE.test(line))
        .filter((line) => !/not\.(?:toMatch|toContain)|LEGACY_PREFIX_RE/.test(line))

      expect(offenders, rel).toEqual([])
    }
  })
})
