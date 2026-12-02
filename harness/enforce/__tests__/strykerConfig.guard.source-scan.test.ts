// Stryker 의 뮤테이션 대상이 같은 범위를 재는 일반 커버리지 안에 모두 드는지 공용 stryker-config 검사로
// 집행한다(sas-devc 의 같은 이름 가드를 옮겼다).
//   · 제품 뮤테이션(stryker.config.ts)은 제품 커버리지(vitest.config.strict.ts)와, 하네스 뮤테이션
//     (stryker.config.harness.ts)은 하네스 커버리지(vitest.config.strict-harness.ts)와 짝이다.
//   · 대상이 커버리지 밖에 있으면 커버리지 하한이 보지 않는 코드의 점수만 재게 된다. 공용 검사는 현재
//     작업 트리 파일로 두 선택을 계산하고, 원본 설정이 testFiles 를 선언해도 위반으로 본다.
//   · Stryker 가 기본값을 채우기 전의 원본 설정 값(mutate, 선언했을 때의 testFiles)과 실제로 불러온
//     Vitest 설정의 coverage include·exclude 를 넘긴다.
//   · 뮤테이션 스크립트가 고르는 설정·하한 검사 인자·보고서 회수는 수동 회귀(testSelection 계약)가 본다.
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { runStrykerConfigCheck } from '@sas/eslint-plugin-common-ts/cli'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { beforeAll, describe, expect, it } from 'vitest'

import {
  readRepositoryJson,
  repositoryRoot,
  selectWorktreePaths,
} from '#harness/test-utils/repositoryPolicy'
import { scriptToolStages } from '#harness/test-utils/vitestProbe'
import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type { CheckResult } from '@sas/eslint-plugin-common-ts/cli'

// 공용 수집기가 추적 파일의 메타데이터를 확인한다. 느린 마운트에서는 수 초가 걸릴 수 있다.
const COLLECT_TIMEOUT_MS = 30_000

interface MutationPair {
  label: string
  stryker: string
  vitest: string
  scripts: string[]
}

const pairs: readonly MutationPair[] = [
  {
    label: '전체',
    stryker: 'stryker.config.all.ts',
    vitest: 'vitest.config.mutation-all.ts',
    scripts: ['test:mutation:all'],
  },
  {
    label: '제품',
    stryker: 'stryker.config.ts',
    vitest: 'vitest.config.strict.ts',
    scripts: ['test:mutation', 'test:mutation:force', 'test:mutation:ci'],
  },
  {
    label: '하네스',
    stryker: 'stryker.config.harness.ts',
    vitest: 'vitest.config.strict-harness.ts',
    scripts: ['test:harness:mutation', 'test:harness:mutation:force'],
  },
]

interface RawStryker {
  mutate: string[]
  testFiles?: unknown
}

interface CoverageSelection {
  include: string[]
  exclude: string[]
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

/** 저장소 설정 파일의 default export. 설정 파일을 실제로 불러와 읽는다. */
async function loadDefaultExport(file: string): Promise<Record<string, unknown>> {
  const loaded: unknown = await import(pathToFileURL(path.join(repositoryRoot, file)).href)
  assertObjectRecord(loaded)
  const { default: config } = loaded
  assertObjectRecord(config)
  return config
}

/** 공용 검사가 보는 원본 선택 값만 넘긴다. testFiles 는 선언했을 때만 넘긴다. */
async function rawStryker(file: string): Promise<RawStryker> {
  const config = await loadDefaultExport(file)
  const { mutate } = config
  assert.ok(isStringList(mutate), `${file}: mutate 목록이 없다.`)
  return { mutate, ...(Object.hasOwn(config, 'testFiles') && { testFiles: config.testFiles }) }
}

async function coverage(file: string): Promise<CoverageSelection> {
  const config = await loadDefaultExport(file)
  assertObjectRecord(config.test)
  assertObjectRecord(config.test.coverage)
  const { include, exclude } = config.test.coverage
  assert.ok(isStringList(include) && isStringList(exclude), `${file}: coverage 목록이 없다.`)
  return { include, exclude }
}

/** Stryker 의 mutate 가 고르는 추적 파일. 느낌표로 시작하는 패턴은 제외다. */
async function mutationTargets(raw: RawStryker): Promise<string[]> {
  const include = raw.mutate.filter((pattern) => !pattern.startsWith('!'))
  const selected = await selectWorktreePaths(include)
  const excluded = new Set(
    await selectWorktreePaths(
      raw.mutate.filter((pattern) => pattern.startsWith('!')).map((pattern) => pattern.slice(1)),
    ),
  )
  return selected.filter((file) => !excluded.has(file))
}

async function strykerCheck(strykerFile: string, vitestFile: string): Promise<CheckResult> {
  return runStrykerConfigCheck({
    repoRoot: repositoryRoot,
    basePath: repositoryRoot,
    rawStryker: await rawStryker(strykerFile),
    coverage: await coverage(vitestFile),
  })
}

describe.each(pairs)('$label Stryker 설정', ({ stryker, vitest, scripts }) => {
  let selected: string[] = []
  let result: CheckResult | undefined

  beforeAll(async () => {
    selected = await mutationTargets(await rawStryker(stryker))
    result = await strykerCheck(stryker, vitest)
  }, COLLECT_TIMEOUT_MS)

  it('실제 mutate 대상이 있고 모두 같은 범위의 일반 커버리지에 든다', () => {
    assert.ok(result)

    expect(selected.length).toBeGreaterThan(0)
    expect(result).toMatchObject({ status: 'pass', diagnostics: [] })
  })

  it(
    '진입 스크립트가 해당 범위의 설정만 실행한다',
    changeDetectorTest({
      reason:
        '필수(뮤테이션 범위 보호): CI 제품 진입점에 자체 하네스까지 포함하면 공용 정책의 제품 범위와 달라진다. 각 진입점의 실제 설정 연결을 고정해야 설정 자체의 커버리지 검사만 통과한 범위 교체를 잡는다.',
    }),
    () => {
      const manifest = readRepositoryJson('package.json')
      assertObjectRecord(manifest)
      assertObjectRecord(manifest.scripts)
      for (const name of scripts) {
        const stages = scriptToolStages(name, manifest.scripts)
        expect(
          stages.filter(({ words }) => words[0] === 'stryker').map(({ words }) => words[2]),
          name,
        ).toEqual([stryker])
      }
    },
  )
})

describe('짝이 어긋난 설정', () => {
  it(
    '제품 뮤테이션 대상을 하네스 커버리지와 짝지으면 위반으로 본다',
    async () => {
      const result = await strykerCheck('stryker.config.ts', 'vitest.config.strict-harness.ts')

      expect(result.status, JSON.stringify(result.diagnostics)).toBe('violation')
    },
    COLLECT_TIMEOUT_MS,
  )
})

describe('뮤테이션 대상의 분할', () => {
  it(
    '제품과 하네스는 겹치지 않고 전체는 두 범위의 합집합이다',
    async () => {
      const product = await mutationTargets(await rawStryker('stryker.config.ts'))
      const harness = await mutationTargets(await rawStryker('stryker.config.harness.ts'))
      const all = await mutationTargets(await rawStryker('stryker.config.all.ts'))
      expect(product.filter((file) => harness.includes(file))).toEqual([])
      expect(all.toSorted()).toEqual([...product, ...harness].toSorted())
    },
    COLLECT_TIMEOUT_MS,
  )
})
