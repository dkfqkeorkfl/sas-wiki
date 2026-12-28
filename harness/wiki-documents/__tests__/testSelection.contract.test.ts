// 테스트 수집은 폴더 한 축으로 자동 집행과 수동 회귀를 가른다. scripts 와 harness/enforce 의 테스트는
// test·test:strict(pre-push·CI)·test:watch 가 돌고, harness/wiki-documents 의 하네스 자기 회귀는
// test:harness 계열(test:harness·test:harness:self·test:harness:strict)에서만 수동으로 돈다. 하네스의
// 집행 테스트만 따로 보는 test:harness:enforce 도 있다. 각 명령은 Vitest project 나 설정을 골라
// 실행하므로, 명령이 고르는 project 와 실제로 수집되는 파일의 관계를 확인한다. 명령 문자열을 다시 적어
// 비교하지 않는다. 테스트·뮤테이션 명령은 사본 실행기를 거치므로 실행기 옵션끼리, 실행기 옵션과 Vitest·
// Stryker 설정의 관계, 하한 검사 인자와 보고서 회수 경로도 확인한다. Stryker 의 뮤테이션 대상이 일반
// 커버리지에 드는지는 자동 집행 가드(harness/enforce 의 strykerConfig 가드)가 본다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseCliArguments } from '@sas/eslint-plugin-common-ts/cli'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { describe, expect, it } from 'vitest'

import { selectOwnedPaths } from '#harness/test-utils/repositoryPolicy'
import {
  commandArgs,
  commandArgumentSets,
  commandStages,
  replicaCommand,
  scriptToolStages,
  repoRoot,
  runVitest,
  shellWords,
  withProbe,
} from '#harness/test-utils/vitestProbe'
import {
  assertObjectArray,
  assertObjectRecord,
  assertString,
  parseObjectJson,
} from '#scripts/test-utils/payloadBuilders'

const selfRoot = 'harness/wiki-documents/'
const enforceRoot = 'harness/enforce/'
const indexNotice = 'Git 이 무시하지 않는 미추적 파일도 포함한다.'

interface CollectedFile {
  file: string
  project: string
}

function parseCollected(text: string, base: string): CollectedFile[] {
  const values: unknown = JSON.parse(text)
  assertObjectArray(values)
  return values.map(({ file, projectName }) => {
    assertString(file)
    return {
      file: path.relative(base, file).split(path.sep).join('/'),
      project: typeof projectName === 'string' ? projectName : '',
    }
  })
}

const filesOf = (entries: readonly CollectedFile[]) => entries.map(({ file }) => file).toSorted()

function collectFiles(args: readonly string[], root = repoRoot): string[] {
  const result = runVitest(['list', ...args, '--filesOnly', '--json'], root)
  expect(result.status, result.output).toBe(0)
  return filesOf(parseCollected(result.stdout, root))
}

const collected = (name: string) =>
  commandArgumentSets(name)
    .flatMap((args) => collectFiles(args))
    .toSorted()

function configuredArgSets(name: string): string[][] {
  return commandArgumentSets(name).map((args) => {
    if (!args.includes('--config')) args.push('--config', path.join(repoRoot, 'vitest.config.ts'))
    return args
  })
}

/** `--project <이름>` 쌍으로 고르는 project 이름. */
function projectNamesFromArgs(args: readonly string[]): string[] {
  return args
    .map((arg, index) => (arg === '--project' ? args[index + 1] : undefined))
    .filter((project) => project !== undefined)
}

const selectedProjects = (name: string) =>
  commandArgumentSets(name).flatMap((args) => projectNamesFromArgs(args))

function worktreeTests(): Promise<string[]> {
  return selectOwnedPaths(['**/*.test.ts'])
}

const references = (source: string) =>
  source
    .matchAll(/\b(?:pnpm(?:\s+run)?|npm\s+run|yarn(?:\s+run)?)\s+([\w:-]+)/gu)
    .map((match) => {
      const [, name = ''] = match
      return name
    })
    .toArray()

/** 보고서 회수 앞의 실제 replica 명령을 읽는다. */
function replicaParts(name: string) {
  const command = packageScripts()[name]
  assertString(command)
  const parts = replicaCommand(command.split(' && rm -rf ', 1)[0] ?? '')
  expect(parts, `${name} 가 replica sync 로 감싸지 않았다.`).toBeDefined()
  if (parts === undefined) throw new Error('사본 실행기가 없다.')
  return parts
}

/** 사본 실행기 옵션의 값. `--name value` 와 `--name=value` 를 모두 읽는다. */
function optionValues(options: readonly string[], name: string): string[] {
  const values: string[] = []
  for (const [index, option] of options.entries()) {
    if (option === name) values.push(options[index + 1] ?? '')
    else if (option.startsWith(`${name}=`)) values.push(option.slice(name.length + 1))
  }
  return values
}

/** 사본 실행기 안에서 `vitest run` 을 도는 스크립트. */
const copiedTestScripts = [
  'test',
  'test:strict',
  'test:harness',
  'test:harness:enforce',
  'test:harness:self',
  'test:harness:strict',
] as const
/** 순서 섞기와 커버리지를 켠 설정으로 도는 스크립트. 제품용과 하네스용이 하나씩이다. */
const strictScripts = ['test:strict', 'test:harness:strict'] as const
/** 사본 실행기 안에서 Stryker 를 돌고 같은 사본에서 파일별 하한을 검사하는 스크립트. */
const mutationScripts = ['test:mutation', 'test:harness:mutation', 'test:mutation:all'] as const

function packageScripts(): Record<string, unknown> {
  const pkg = parseObjectJson(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  assertObjectRecord(pkg.scripts)
  return pkg.scripts
}

/** 저장소 설정 파일의 default export. 설정을 실제로 불러와 읽는다. */
async function loadDefaultExport(file: string): Promise<Record<string, unknown>> {
  const loaded: unknown = await import(pathToFileURL(path.resolve(repoRoot, file)).href)
  assertObjectRecord(loaded)
  const { default: config } = loaded
  assertObjectRecord(config)
  return config
}

/** 스크립트가 `--config` 로 고른 Vitest 설정 파일. 없으면 Vitest 가 찾는 저장소 기본 설정이다. */
function vitestConfigOf(name: string): string {
  const args = configuredArgSets(name)[0] ?? []
  return args[args.indexOf('--config') + 1] ?? ''
}

/** 스크립트가 쓰는 Vitest 설정의 `test` 항목. */
async function vitestTestOptions(name: string): Promise<Record<string, unknown>> {
  const config = await loadDefaultExport(vitestConfigOf(name))
  assertObjectRecord(config.test)
  return config.test
}

/** 스크립트가 쓰는 Vitest 설정의 커버리지 보고서 폴더. */
async function coverageReportsDirectory(name: string): Promise<unknown> {
  const { coverage } = await vitestTestOptions(name)
  assertObjectRecord(coverage)
  return coverage.reportsDirectory
}

/** 하한 검사와 증분 파일은 Stryker 와 같은 사본에서 읽고 쓴다. */
function mutationScript(name: string) {
  const [run, floor, ...extra] = scriptToolStages(name, packageScripts())
  expect(extra).toEqual([])
  expect(run?.words.slice(0, 2)).toEqual(['stryker', 'run'])
  expect(floor?.words.slice(0, 3)).toEqual(['common-ts', 'mutation-floor', 'check'])
  expect(floor?.copied).toBe(run?.copied)
  const strykerConfig = run?.words[2]
  assertString(strykerConfig)
  return {
    strykerConfig,
    runArgs: run?.words.slice(3) ?? [],
    floorArgs: floor?.words.slice(3) ?? [],
  }
}

/** test:watch 의 단어. 실행 형태와 project 관계를 각각 확인하는 데 쓴다. */
function watchWords(): string[] {
  const command = packageScripts()['test:watch']
  return typeof command === 'string' ? (shellWords(command)?.map(({ text }) => text) ?? []) : []
}

const watchProjects = () => projectNamesFromArgs(watchWords())

const sorted = (values: readonly string[]) => values.toSorted()

describe('자동 집행과 수동 회귀의 수집 계약', () => {
  it(
    'test:watch 는 사본 실행기 없이 vitest --watch 로 직접 실행한다',
    changeDetectorTest({
      reason:
        '권장(기존 실행 형태 유지): sas-devc 와 같은 vitest --watch 형태로 실행하며 감시 모드는 사본 실행기를 거치지 않는다. 사본에서 감시하면 원본 편집이 자동 동기화되지 않아 변경을 놓친다. 감시 프로세스는 종료하지 않으므로 일반 수집 시험에서 실행 형태를 확인하지 않는다.',
    }),
    () => {
      const words = watchWords()

      expect(words[0], 'test:watch: 직접 vitest 명령이 아니다.').toBe('vitest')
      expect(words, 'test:watch: 감시 모드가 아니다.').toContain('--watch')
    },
  )

  it('훅·CI·자동 명령의 간접 실행에도 수동 회귀를 연결하지 않는다', () => {
    const pkg = parseObjectJson(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
    assertObjectRecord(pkg.scripts)
    const { scripts } = pkg
    const automaticSources = [
      '.lefthook/pre-push/verify.sh',
      'lefthook.yml',
      '.github/workflows/ci.yml',
    ].map((file) =>
      readFileSync(path.join(repoRoot, file), 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .join('\n'),
    )
    const pending = ['test', 'test:strict', 'build', 'build-dev', 'prepare']
    const visited = new Set<string>()
    for (const source of automaticSources) {
      expect(source).not.toMatch(/\btest:harness\b/u)
      pending.push(...references(source))
    }
    while (pending.length > 0) {
      const name = pending.pop()
      assertString(name)
      if (visited.has(name)) continue
      visited.add(name)
      for (const key of [name, `pre${name}`, `post${name}`]) {
        const command = scripts[key] ?? ''
        assertString(command)
        expect(command, `${key}가 수동 회귀를 자동 호출합니다.`).not.toMatch(/\btest:harness\b/u)
        pending.push(...references(command))
      }
    }
  })

  // 하네스 자기 회귀는 하네스를 고칠 때만 돈다. 자동 명령이 그 project 를 고르면 push·CI 마다 돈다.
  it('자동 명령은 같은 project 를 고르고, 자기 회귀 project 는 test:harness 계열만 고른다', () => {
    const automatic = selectedProjects('test')
    const enforce = selectedProjects('test:harness:enforce')
    const self = selectedProjects('test:harness:self')

    expect(automatic.length).toBeGreaterThan(0)
    expect(enforce.length).toBeGreaterThan(0)
    expect(self.length).toBeGreaterThan(0)
    expect(sorted(selectedProjects('test:strict'))).toEqual(sorted(automatic))
    expect(sorted(watchProjects())).toEqual(sorted(automatic))
    expect(self.filter((name) => automatic.includes(name))).toEqual([])
    expect(enforce.filter((name) => !automatic.includes(name))).toEqual([])
    expect(sorted(selectedProjects('test:harness'))).toEqual(sorted([...enforce, ...self]))
  })

  // 루트의 빈 수집 실패는 project 하나가 비어도 다른 project 에 파일이 있으면 걸리지 않는다.
  it('명령이 고르는 project 마다 테스트를 하나 이상 수집한다', () => {
    const selected = [
      ...copiedTestScripts.flatMap((name) => selectedProjects(name)),
      ...watchProjects(),
    ]
    const result = runVitest(['list', '--filesOnly', '--json'])
    expect(result.status, result.output).toBe(0)
    const byProject = Map.groupBy(parseCollected(result.stdout, repoRoot), ({ project }) => project)

    expect(selected.length).toBeGreaterThan(0)
    for (const name of selected) {
      const count = byProject.get(name)?.length ?? 0
      expect(count, `${name} project 가 테스트를 수집하지 않는다.`).toBeGreaterThan(0)
    }
  }, 60_000)

  it('실제 명령은 폴더 한 축으로 작업 트리 테스트를 겹치지 않게 나눠 수집한다', async () => {
    const automatic = collected('test')
    const strict = collected('test:strict')
    const enforce = collected('test:harness:enforce')
    const self = collected('test:harness:self')
    const harness = collected('test:harness')
    const harnessStrict = collected('test:harness:strict')
    const tracked = await worktreeTests()

    expect(strict).toEqual(automatic)
    expect(self.filter((file) => automatic.includes(file))).toEqual([])
    expect([...automatic, ...self].toSorted(), indexNotice).toEqual(tracked)
    expect(self, indexNotice).toEqual(tracked.filter((file) => file.startsWith(selfRoot)))
    expect(enforce, indexNotice).toEqual(automatic.filter((file) => file.startsWith(enforceRoot)))
    expect(enforce.length, indexNotice).toBeGreaterThan(0)
    expect(harness).toEqual(sorted([...enforce, ...self]))
    expect(harnessStrict).toEqual(harness)
  }, 180_000)

  it('집행 폴더는 종류와 무관하게 자동으로, 자기 회귀 폴더는 가드여도 수동으로 수집한다', () => {
    withProbe(({ root, write }) => {
      const product = ['scripts/__tests__/feature.contract.test.ts']
      const enforce = [
        'harness/enforce/__tests__/example.guard.test.ts',
        'harness/enforce/__tests__/example.contract.source-scan.test.ts',
      ].toSorted()
      const automatic = sorted([...product, ...enforce])
      const manual = [
        'harness/wiki-documents/__tests__/example.test.ts',
        'harness/wiki-documents/__tests__/example.guard.test.ts',
      ].toSorted()
      for (const file of [...automatic, ...manual]) {
        write(file, "import { it } from 'vitest'; it('fixture', () => {})\n")
      }
      const selections = [
        ['test', automatic],
        ['test:strict', automatic],
        ['test:harness:enforce', enforce],
        ['test:harness:self', manual],
        ['test:harness', sorted([...enforce, ...manual])],
        ['test:harness:strict', sorted([...enforce, ...manual])],
      ] as const
      for (const [name, expected] of selections) {
        expect(
          configuredArgSets(name)
            .flatMap((args) => collectFiles([...args, '--root', root], root))
            .toSorted(),
        ).toEqual(expected)
      }
    })
  }, 180_000)

  it.each(copiedTestScripts)('%s는 빈 수집을 실패로 전달한다', (name) => {
    withProbe(({ root }) => {
      for (const args of configuredArgSets(name)) {
        const result = runVitest(['run', ...args, '--root', root], root)
        expect(result.status, result.output).not.toBe(0)
        expect(result.output).toContain('No test files found')
      }
    })
  })

  it(
    '테스트·뮤테이션 스크립트는 사본 실행기를 거친다',
    changeDetectorTest({
      reason:
        '필수(파급력이 큰 값): 사본 실행기를 거치지 않으면 WSL 9p 위 저장소에서 테스트와 Stryker 가 원본을 직접 읽어 시간 초과로 실패한다. 수집 시험은 Vitest 를 직접 실행해 실제 래퍼 사용을 확인하지 못한다.',
    }),
    () => {
      const scripts = packageScripts()

      for (const name of copiedTestScripts) {
        expect(replicaParts(name).destination, String(scripts[name])).toBeTruthy()
      }
      for (const name of mutationScripts) expect(replicaParts(name).destination).toBeTruthy()
    },
  )

  it(
    'test:strict·test:harness:strict 의 설정은 커버리지를 켜고 파일과 테스트의 순서를 섞는다',
    changeDetectorTest({
      reason:
        '필수(파급력이 큰 값): 두 스크립트는 --coverage 인자 없이 설정으로 계측한다. coverage.enabled 가 꺼지면 pre-push·CI 의 test:strict 가 커버리지 하한 없이 테스트만 돌고, 순서 섞기가 꺼지면 앞 테스트의 상태에 기대는 테스트가 고정 순서에서 통과해 드러나지 않는다. 계측과 무작위 순서를 실제 실행으로 확인하려면 저장소 전체 테스트를 커버리지와 함께 여러 번 돌려야 해 일반 테스트 시간 안에 들지 않는다.',
    }),
    async () => {
      for (const name of strictScripts) {
        const options = await vitestTestOptions(name)
        assertObjectRecord(options.coverage)
        assertObjectRecord(options.sequence)

        expect(options.coverage.enabled, name).toBe(true)
        expect(options.sequence.shuffle, name).toEqual({ files: true, tests: true })
      }
    },
  )

  it('테스트는 사본을 공유하고 뮤테이션 범위마다 별도 사본을 쓴다', () => {
    const tests = copiedTestScripts.map((name) => replicaParts(name).destination)
    const mutations = mutationScripts.map((name) => replicaParts(name).destination)
    expect(new Set(tests).size).toBe(1)
    expect(new Set(mutations).size).toBe(mutationScripts.length)
    expect(mutations).not.toContain(tests[0])
  })

  it.each(strictScripts)('%s 는 성공 뒤 자기 커버리지 보고서를 원본으로 회수한다', async (name) => {
    const directory = await coverageReportsDirectory(name)
    assertString(directory)
    const command = packageScripts()[name]
    assertString(command)
    const { destination } = replicaParts(name)
    expect(
      command.endsWith(
        ` && rm -rf ${directory} && mkdir -p logs && cp -R ${destination}/${directory} ${directory}`,
      ),
    ).toBe(true)
  })

  it('제품 커버리지와 하네스 커버리지는 서로 다른 폴더에 쓴다', async () => {
    const directories = await Promise.all(
      strictScripts.map((name) => coverageReportsDirectory(name)),
    )
    expect(new Set(directories).size).toBe(strictScripts.length)
  })

  it(
    '엄격 실행은 계측 대상을 먼저 돌리고 집행 테스트는 기본 설정에서 순서만 섞는다',
    changeDetectorTest({
      reason:
        '필수(계측 범위 보호): 집행 테스트는 위키 전체를 통과시키는 검사라 그 커버리지가 제품 동작 검증을 뜻하지 않는다. 제품 또는 하네스 self 만 먼저 계측하고 집행 테스트를 별도 실행해야 하한이 해당 범위의 검증을 나타낸다. 일반 수집 시험은 계측과 실행 순서를 확인하지 못한다.',
    }),
    async () => {
      for (const name of strictScripts) {
        const sets = commandArgumentSets(name)
        expect(sets, name).toHaveLength(2)
        const projects = optionValues(sets[0] ?? [], '--project')
        const config = await vitestTestOptions(name)
        assertObjectArray(config.projects)
        const configured = config.projects.map(({ test: project }) => {
          assertObjectRecord(project)
          return project.name
        })
        const selected = projects.length > 0 ? projects : configured
        expect(selected, name).toEqual([name === 'test:strict' ? 'scripts' : 'harness-self'])
        expect(selected, name).not.toContain('harness-enforce')
        expect(sets[1], name).toEqual([
          '--config',
          path.join(repoRoot, 'vitest.config.ts'),
          '--project',
          'harness-enforce',
          '--sequence.shuffle',
        ])
        const base = await loadDefaultExport('vitest.config.ts')
        assertObjectRecord(base.test)
        assertObjectRecord(base.test.coverage)
        expect(base.test.coverage.enabled, name).not.toBe(true)
      }
    },
  )

  it('제자리 스크립트와 사본은 같은 도구 선택을 쓴다', () => {
    expect(scriptToolStages('test:strict', packageScripts()).map(({ words }) => words)).toEqual(
      scriptToolStages('test:ci', packageScripts()).map(({ words }) => words),
    )
    expect(scriptToolStages('test:ci', packageScripts()).every(({ copied }) => !copied)).toBe(true)
    expect(scriptToolStages('test:mutation', packageScripts()).map(({ words }) => words)).toEqual(
      scriptToolStages('test:mutation:ci', packageScripts()).map(({ words }) => words),
    )
  })

  it.each([
    ['vitest run --project first', ['--project', 'first']],
    ['pnpm exec vitest run --project first', ['--project', 'first']],
    [
      'vitest run --config vitest.other.config.ts',
      ['--config', path.join(repoRoot, 'vitest.other.config.ts')],
    ],
  ])('commandArgs 는 직접 명령 %s 의 인자를 읽는다', (command, expected) => {
    expect(commandArgs('probe', { probe: command })).toEqual(expected)
  })

  it.each([
    'node scripts/testSandbox.ts vitest run',
    'vitest run && echo leaked',
    'vitest run || true',
    'common-ts replica sync --dest /tmp/x',
    `common-ts replica sync --dest /tmp/x --run "vitest run"`,
    `common-ts replica sync --dest /tmp/x --run "sh -c 'pnpm install --offline --frozen-lockfile --ignore-scripts && vitest run || true'"`,
  ])('commandArgs 는 실패 전달이나 실행 경계를 어긴 %s 를 거부한다', (command) => {
    expect(() => commandArgs('probe', { probe: command })).toThrow(/직접 Vitest run 명령/u)
  })

  it(
    'CI 진입점은 제품 테스트와 제품 뮤테이션 두 개만 둔다',
    changeDetectorTest({
      reason:
        '권장(상류 스크립트 구조 유지): CI 직접 실행은 두 진입점만 두고 나머지 사본은 도구를 인라인으로 실행한다. 별칭이 늘어도 동작 시험은 통과하므로 별도로 구조를 고정한다.',
    }),
    () => {
      const scripts = packageScripts()
      expect(
        Object.keys(scripts)
          .filter((name) => name.endsWith(':ci'))
          .toSorted(),
      ).toEqual(['test:ci', 'test:mutation:ci'])
      for (const name of [
        ...copiedTestScripts,
        ...mutationScripts,
        'test:mutation:force',
        'test:harness:mutation:force',
      ]) {
        const stages = commandStages(String(scripts[name]))
        expect(
          stages.every(({ copied }) => copied),
          name,
        ).toBe(true)
        const aliases = stages.filter(({ words }) => words[0] === 'pnpm' && words[1] === 'run')
        const expectedAliases: Record<string, string[]> = {
          'test:strict': ['test:ci'],
          'test:mutation': ['test:mutation:ci'],
        }
        expect(
          aliases.map(({ words }) => words[2]),
          name,
        ).toEqual(expectedAliases[name] ?? [])
      }
    },
  )

  it('스크립트 순환과 실패 뒤 성공으로 바꾸는 연결을 거부한다', () => {
    expect(() => commandArgs('a', { a: 'pnpm run b', b: 'pnpm run a' })).toThrow()
    expect(() => commandStages('vitest run; true')).toThrow(/셸 문법/u)
    expect(shellWords('vitest run "')).toBeUndefined()
  })

  it('검사기를 무력화하면 기존 위반 회귀가 실패한다', () => {
    withProbe(({ copy, write, run }) => {
      copy('harness/wiki-documents/__tests__/documentRules.test.ts')
      write(
        'harness/wiki-documents/documentRules.ts',
        'export function inspectDocument() { return [] }\n',
      )
      const result = run()
      expect(result.status, result.output).not.toBe(0)
      expect(result.output).toContain('AssertionError')
      expect(result.output).not.toContain('Cannot find')
    })
  })
})

async function strykerConfig(name: string): Promise<Record<string, unknown>> {
  return loadDefaultExport(mutationScript(name).strykerConfig)
}

describe('뮤테이션 실행과 파일별 하한 검사의 연결', () => {
  it.each(mutationScripts)('%s 하한 검사 인자를 공용 CLI 가 받아들인다', (name) => {
    const { floorArgs } = mutationScript(name)
    const parsed = parseCliArguments(['mutation-floor', 'check', ...floorArgs])
    expect(parsed.ok, JSON.stringify(parsed)).toBe(true)
  })

  it.each(mutationScripts)(
    '%s 는 같은 범위의 보고서와 증분 파일을 쓰고 성공 뒤 보고서를 회수한다',
    async (name) => {
      const config = await strykerConfig(name)
      assertObjectRecord(config.jsonReporter)
      const file = config.jsonReporter.fileName
      assertString(file)
      const { runArgs, floorArgs } = mutationScript(name)
      expect(optionValues(floorArgs, '--report')).toEqual([file])
      const directory = path.posix.dirname(file)
      expect(runArgs).toContain('--incremental')
      expect(optionValues(runArgs, '--incrementalFile')).toEqual([
        `${directory}/stryker-incremental.json`,
      ])
      const command = packageScripts()[name]
      assertString(command)
      expect(
        command.endsWith(
          ` && rm -rf ${directory} && mkdir -p logs && cp -R ${replicaParts(name).destination}/${directory} ${directory}`,
        ),
      ).toBe(true)
    },
  )

  it('세 뮤테이션 범위는 서로 다른 보고서와 증분 파일을 쓴다', async () => {
    const reports = await Promise.all(
      mutationScripts.map(async (name) => {
        const config = await strykerConfig(name)
        assertObjectRecord(config.jsonReporter)
        return config.jsonReporter.fileName
      }),
    )
    expect(new Set(reports).size).toBe(mutationScripts.length)
  })

  it.each(['test:mutation', 'test:harness:mutation'])(
    '%s 강제 실행은 같은 사본과 증분 파일에 force 만 더한다',
    (name) => {
      const forced = `${name}:force`
      expect(replicaParts(forced).destination).toBe(replicaParts(name).destination)
      const normal = mutationScript(name)
      const force = mutationScript(forced)
      expect(force.strykerConfig).toBe(normal.strykerConfig)
      expect(force.floorArgs).toEqual(normal.floorArgs)
      expect(force.runArgs.filter((arg) => arg !== '--force')).toEqual(normal.runArgs)
      expect(force.runArgs).toContain('--force')
    },
  )
})
