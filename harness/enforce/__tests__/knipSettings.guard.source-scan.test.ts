// 실제 Knip 설정(knip.config.ts)이 이 저장소의 소유 코드에서 미사용 항목을 실제로 잡는지 집행한다.
//   · 임시 작업공간에 실제 설정(knip.json)과 카나리 파일을 두고 Knip 을 돌려, JSON 보고로 검출 여부를 본다.
//   · 문제 유형마다 하나씩 심어 보고되는지, 소유 코드 파일 자리마다 심은 미선언 의존성이 모두 보고되는지
//     본다. project 등으로 소유 폴더를 빼면 실패한다.
//   · Knip 이 보고를 줄이는 억제는 ignoreDependencies 하나만 두고, 그 값은 .secretlintrc.json 의 규칙 id 로만
//     쓰이는 패키지뿐이어야 한다. Knip 은 그 id 를 의존성 사용으로 읽지 못한다.
//   · rules·include·exclude 선언 금지는 공용 텍스트 요구 조건(textRequirements 가드의 knip.rules·
//     knip.include·knip.exclude)이 판정한다.
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { beforeAll, describe, expect, it } from 'vitest'

import {
  knipCatches,
  knipCleanFiles,
  knipEntryStubs,
  knipIssueKinds,
  knipReportedFiles,
  runKnip,
} from '#harness/test-utils/knipCanary'
import {
  indexNotice,
  readRepositoryJson,
  repositoryRoot,
  selectOwnedPaths,
  worktreeRepositoryFiles,
} from '#harness/test-utils/repositoryPolicy'
import { secretlintConfigFile } from '#harness/test-utils/secretlintCanary'
import { TOOL_TIMEOUT_MS, stringList } from '#harness/test-utils/toolWorkspace'
import { isPlainObject } from '#scripts/lib/schemaValidator'
import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type { KnipLayout } from '#harness/test-utils/knipCanary'
import type { ToolConfig } from '#harness/test-utils/toolWorkspace'

const knipFile = 'knip.config.ts'

// Knip 이 보는 소유 코드다. 확장자만 좁히는 설정도 드러나게 JavaScript 확장자를 함께 고른다.
const ownedScriptPatterns = ['{scripts,harness}/**/*.{ts,mts,cts,js,mjs,cjs}']

// 추적하는 JavaScript 파일이 없어져도 Knip 이 그 확장자를 계속 보는지 확인하도록 작업공간에만 심는 파일.
const scriptCanary = 'scripts/knipCanaryScript.mjs'

// Knip 작업공간이 설정으로 읽는 이름이라 카나리 자리로 쓰지 않는다.
const knipConfigName = /(?:^|\/)\.?knip(?:\.config)?\.(?:json|jsonc|[cm]?[jt]s)$/u

// 보고를 줄이는 Knip 설정 키다. ignoreDependencies 만 허용하고, workspace 안에 두어도 같다.
const suppressionKeys = [
  'ignore',
  'ignoreFiles',
  'ignoreDependencies',
  'ignoreBinaries',
  'ignoreUnresolved',
  'ignoreMembers',
  'ignoreWorkspaces',
  'ignoreIssues',
  'ignoreExportsUsedInFile',
]

async function loadKnipConfig(): Promise<ToolConfig> {
  const loaded: unknown = await import(pathToFileURL(path.join(repositoryRoot, knipFile)).href)
  assertObjectRecord(loaded)
  const value = loaded.default
  assertObjectRecord(value)
  return value
}

/** 빈 목록·빈 객체·false 는 아무것도 줄이지 않는다. */
function isEffective(value: unknown): boolean {
  if (value === undefined || value === false) return false
  if (Array.isArray(value)) return value.length > 0
  return !isPlainObject(value) || Object.keys(value).length > 0
}

/** 최상위와 workspace 마다 효과가 있는 억제 키. 최상위 ignoreDependencies 는 따로 본다. */
function knipSuppressions(knip: ToolConfig): string[] {
  const workspaces = isPlainObject(knip.workspaces) ? Object.entries(knip.workspaces) : []
  const levels: [string, ToolConfig][] = [
    ['', knip],
    ...workspaces.map(([name, value]): [string, ToolConfig] => [
      `/workspaces/${name}`,
      isPlainObject(value) ? value : {},
    ]),
  ]
  return levels.flatMap(([at, config]) =>
    suppressionKeys
      .filter((key) => isEffective(config[key]))
      .filter((key) => at !== '' || key !== 'ignoreDependencies')
      .map((key) => `${at}/${key}`),
  )
}

/** .secretlintrc.json 의 규칙 id 중 package.json 이 의존성으로 선언한 패키지. */
function secretlintRulePackages(): string[] {
  const rc = readRepositoryJson(secretlintConfigFile)
  const manifest = readRepositoryJson('package.json')
  assertObjectRecord(rc)
  assertObjectRecord(manifest)
  const declared = isPlainObject(manifest.devDependencies) ? manifest.devDependencies : {}
  const rules: unknown[] = Array.isArray(rc.rules) ? rc.rules : []
  return rules
    .map((rule) => (isPlainObject(rule) ? rule.id : undefined))
    .filter((id): id is string => typeof id === 'string' && Object.hasOwn(declared, id))
    .toSorted()
}

describe('Knip 카나리', () => {
  let config: ToolConfig
  let layout: KnipLayout
  let targets: string[] = []

  beforeAll(async () => {
    config = await loadKnipConfig()
    const owned = await selectOwnedPaths(ownedScriptPatterns)
    targets = [...owned, scriptCanary].filter((file) => !knipConfigName.test(file))
    const ownedDir = path.posix.dirname(owned.find((file) => file.startsWith('scripts/')) ?? '')
    layout = { stubs: knipEntryStubs(config, await worktreeRepositoryFiles()), dir: ownedDir }
  })

  it(
    '심은 문제가 없으면 실제 설정의 Knip 이 통과한다',
    () => {
      expect(runKnip(config, knipCleanFiles(config, layout)).status).toBe(0)
    },
    TOOL_TIMEOUT_MS,
  )

  it.each(knipIssueKinds)(
    '%s 를 심으면 실제 설정의 Knip 이 보고하고 실패한다',
    (kind) => {
      expect(knipCatches(kind, config, layout)).toBe(true)
    },
    TOOL_TIMEOUT_MS,
  )

  it(
    '소유 코드 파일 자리마다 심은 미선언 의존성을 실제 설정의 Knip 이 모두 보고한다',
    () => {
      const reported = knipReportedFiles(config, targets)

      expect(targets.length, indexNotice).toBeGreaterThan(1)
      expect(targets.filter((file) => !reported.has(file))).toEqual([])
    },
    TOOL_TIMEOUT_MS,
  )

  it(
    '경로별 이슈 억제(ignoreIssues)를 더한 설정은 미사용 export 를 놓친다',
    () => {
      const weakened = { ...config, ignoreIssues: { '**/*.ts': ['exports'] } }

      expect(knipCatches('exports', weakened, layout)).toBe(false)
    },
    TOOL_TIMEOUT_MS,
  )
})

describe('Knip 억제 설정', () => {
  let config: ToolConfig

  beforeAll(async () => {
    config = await loadKnipConfig()
  })

  it('무시하는 의존성은 .secretlintrc.json 의 규칙 id 로만 쓰이는 패키지뿐이다', () => {
    const packages = secretlintRulePackages()

    expect(packages.length).toBeGreaterThan(0)
    expect(stringList(config.ignoreDependencies).toSorted()).toEqual(packages)
  })

  it(
    'ignoreDependencies 밖에 보고를 줄이는 억제 설정이 없다',
    changeDetectorTest({
      reason:
        '필수(파급력이 큰 값): ignore·ignoreFiles·ignoreIssues 등은 임의 경로·유형의 미사용 항목을 보고에서 빼고, 카나리는 심은 자리만 보므로 다른 경로의 억제를 잡지 못한다. 공용 텍스트 요구 조건은 rules·include·exclude 만 판정한다.',
    }),
    () => {
      expect(knipSuppressions(config)).toEqual([])
    },
  )

  it.each([
    ['ignore', { ignore: ['scripts/lib/**'] }, '/ignore'],
    ['ignoreIssues', { ignoreIssues: { 'scripts/lib/**': ['exports'] } }, '/ignoreIssues'],
    [
      'workspace 안 ignoreDependencies',
      { workspaces: { '.': { ignoreDependencies: ['yaml'] } } },
      '/workspaces/./ignoreDependencies',
    ],
  ])('%s 를 더한 설정은 억제 설정으로 잡힌다', (_label, extra, found) => {
    expect(knipSuppressions({ ...config, ...extra })).toEqual([found])
  })

  it('효과가 없는 빈 값은 억제로 보지 않는다', () => {
    const empty = { ...config, ignoreIssues: {}, ignore: [], workspaces: { '.': {} } }

    expect(knipSuppressions(empty)).toEqual([])
  })
})
