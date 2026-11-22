// 실제 jscpd 설정(.jscpd.json)이 이 저장소의 소유 코드에서 중복을 실제로 잡는지 집행한다.
//   · 임시 작업공간에 실제 설정과 카나리 파일을 두고 jscpd 를 돌려, 보고서로 검출 여부를 본다.
//   · 소유 코드 파일 자리마다 중복을 심어 모두 보고되는지 본다. 검사 경로·패턴·ignore 를 좁혀 소유 코드를
//     빼면 실패한다. 테스트와 선언 파일은 같은 준비 코드를 일부러 되풀이하거나 생성물이라 빼도 된다.
//   · 설정 선언(ignore 선언·최소 크기 권장값, baseline·failOnNewClones·baselineFromRef·exitCode 0 금지)은
//     공용 텍스트 요구 조건(textRequirements 가드)이 판정한다. 이 가드는 도구가 그 범위를 실제로 보는지를 본다.
import { existsSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { selectPaths } from '@sas/eslint-plugin-common-ts/core/pure'
import { beforeAll, describe, expect, it } from 'vitest'

import {
  distinctSource,
  jscpdCatchesClone,
  jscpdCatchesEmptyScope,
  jscpdClonedFiles,
  jscpdConfigFile,
  reportTotal,
  runJscpd,
} from '#harness/test-utils/jscpdCanary'
import {
  indexNotice,
  readRepositoryJson,
  selectOwnedPaths,
} from '#harness/test-utils/repositoryPolicy'
import { TOOL_TIMEOUT_MS } from '#harness/test-utils/toolWorkspace'
import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type { ToolConfig } from '#harness/test-utils/toolWorkspace'

// 소유 코드다. ESLint 의 code 범위(.ts)에 JavaScript 확장자를 더해 확장자만 좁히는 설정도 드러낸다.
const ownedScriptPatterns = ['{scripts,harness}/**/*.{ts,mts,cts,js,mjs,cjs}']

// 추적하는 JavaScript 파일이 없어져도 jscpd 가 그 확장자를 계속 보는지 확인하도록 작업공간에만 심는 파일.
const scriptCanary = 'scripts/jscpdCanaryScript.mjs'

// jscpd 가 빼도 되는 범위다. 테스트는 같은 준비 코드를 일부러 되풀이하고 선언 파일은 생성물이다.
const optionalExclusions = ['**/*.d.ts', '**/__tests__/**', '**/*.test.ts']

function withoutKey(config: ToolConfig, key: string): ToolConfig {
  return Object.fromEntries(Object.entries(config).filter(([name]) => name !== key))
}

/** jscpd 가 반드시 보는 소유 코드 자리. 빼도 되는 범위는 대상이 아니다. */
async function requiredTargets(): Promise<string[]> {
  const owned = [...(await selectOwnedPaths(ownedScriptPatterns)), scriptCanary]
  const optional = new Set(selectPaths({ paths: owned, include: optionalExclusions }))
  return owned.filter((file) => !optional.has(file))
}

/** 심은 중복 중 jscpd 가 보고하지 않은 자리. */
function missedTargets(config: ToolConfig, targets: readonly string[]): string[] {
  const cloned = jscpdClonedFiles(config, targets)
  return targets.filter((file) => !cloned.has(file))
}

describe('jscpd 카나리', () => {
  let config: ToolConfig
  let targets: string[] = []
  let ownedDir = ''

  beforeAll(async () => {
    const value = readRepositoryJson(jscpdConfigFile)
    assertObjectRecord(value)
    config = value
    targets = await requiredTargets()
    ownedDir = path.posix.dirname(targets.find((file) => file !== scriptCanary) ?? '')
  })

  it('중복이 없으면 실제 설정의 jscpd 가 통과한다', () => {
    const run = runJscpd(config, { [`${ownedDir}/jscpdCanaryDistinct.ts`]: distinctSource() })

    expect(run.status).toBe(0)
    expect(reportTotal(run.report, 'sources')).toBeGreaterThan(0)
  })

  // 카나리는 10줄·약 160토큰의 블록을 되풀이한다. 최소 크기를 그보다 키운 설정도 여기서 실패한다.
  it('소유 폴더의 작은 중복 하나를 실제 설정의 jscpd 가 클론으로 잡고 실패한다', () => {
    expect(jscpdCatchesClone(config, ownedDir)).toBe(true)
  })

  it(
    '소유 코드 파일 자리마다 심은 중복을 실제 설정의 jscpd 가 모두 보고한다',
    () => {
      expect(targets.length, indexNotice).toBeGreaterThan(1)
      expect(missedTargets(config, targets)).toEqual([])
    },
    TOOL_TIMEOUT_MS,
  )

  it(
    '검사 패턴을 .ts 로 좁힌 설정은 JavaScript 소유 코드를 놓친다',
    () => {
      const narrowed = { ...config, pattern: '**/*.ts' }

      expect(missedTargets(narrowed, targets)).toContain(scriptCanary)
    },
    TOOL_TIMEOUT_MS,
  )

  it('분석할 파일이 없으면 실제 설정의 jscpd 가 실패한다', () => {
    expect(jscpdCatchesEmptyScope(config)).toBe(true)
  })

  it('failOnEmpty 를 뺀 설정은 빈 범위를 놓친다', () => {
    expect(jscpdCatchesEmptyScope(withoutKey(config, 'failOnEmpty'))).toBe(false)
  })

  it('작업공간 밖을 가리키는 검사 경로는 폴더를 만들기 전에 실패한다', () => {
    // 다른 실행과 겹치지 않게 이 실행만의 이름을 쓰고, 혹시 만들어지면 지운다.
    const outside = path.join(
      tmpdir(),
      `jscpd-canary-escaped-${String(process.pid)}-${randomUUID()}`,
    )
    const escaping = { ...config, path: [`../${path.basename(outside)}`] }
    try {
      expect(() => runJscpd(escaping, {})).toThrow(/밖을 가리키는 경로다/u)
      expect(existsSync(outside)).toBe(false)
    } finally {
      rmSync(outside, { recursive: true, force: true })
    }
  })
})
