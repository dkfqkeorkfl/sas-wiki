// 테스트 수집은 폴더 한 축으로 자동 집행과 수동 회귀를 가른다. scripts 와 harness/enforce 의 테스트는
// test·test:strict(pre-push·CI)·test:watch 가 돌고, harness/wiki-documents 의 하네스 자기 회귀는
// test:harness 계열(test:harness·test:harness:self·test:harness:strict)에서만 수동으로 돈다. 하네스의
// 집행 테스트만 따로 보는 test:harness:enforce 도 있다. 각 명령은 Vitest project 나 설정을 골라
// 실행하므로, 명령이 고르는 project 와 실제로 수집되는 파일의 관계를 확인한다. 명령 문자열을 다시 적어
// 비교하지 않는다. 테스트·뮤테이션 명령은 사본 실행기를 거치므로 실행기 옵션끼리, 실행기 옵션과 Vitest·
// Stryker 설정의 관계, 뮤테이션 하한 검사 인자와 Stryker 설정의 관계도 확인한다.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { describe, expect, it } from 'vitest'

import {
  commandArgs,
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
const indexNotice = '추적 파일은 Git 인덱스 기준이다. 새 테스트 파일은 git add 뒤 비교된다.'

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

const collected = (name: string) => collectFiles(commandArgs(name))

function configuredArgs(name: string): string[] {
  const args = commandArgs(name)
  if (!args.includes('--config')) args.push('--config', path.join(repoRoot, 'vitest.config.ts'))
  return args
}

/** `--project <이름>` 쌍으로 고르는 project 이름. */
function projectNamesFromArgs(args: readonly string[]): string[] {
  return args
    .map((arg, index) => (arg === '--project' ? args[index + 1] : undefined))
    .filter((project) => project !== undefined)
}

const selectedProjects = (name: string) => projectNamesFromArgs(commandArgs(name))

function trackedTests(): string[] {
  return execFileSync('git', ['ls-files', '-z', '--', '*.test.ts'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean)
    .toSorted()
}

const references = (source: string) =>
  source
    .matchAll(/\b(?:pnpm(?:\s+run)?|npm\s+run|yarn(?:\s+run)?)\s+([\w:-]+)/gu)
    .map((match) => {
      const [, name = ''] = match
      return name
    })
    .toArray()

interface CopyRunParts {
  /** `common-ts copy run` 과 `--` 사이의 사본 실행기 옵션. */
  options: string[]
  /** 따옴표 밖 첫 단독 `--` 뒤의 도구 명령. */
  tool: string[]
}

const copyRunPrefix = ['common-ts', 'copy', 'run']

/** `common-ts copy run <옵션> -- <도구>` 형태면 옵션과 도구 명령으로 나눈다. */
function copyRunParts(command: unknown): CopyRunParts | undefined {
  if (typeof command !== 'string') return undefined
  const words = shellWords(command)
  if (words === undefined) return undefined
  const isPrefixed = copyRunPrefix.every((word, index) => {
    const current = words[index]
    return current?.text === word && !current.quoted
  })
  const separator = words.findIndex(({ text, quoted }) => text === '--' && !quoted)
  if (!isPrefixed || separator === -1) return undefined
  return {
    options: words.slice(copyRunPrefix.length, separator).map(({ text }) => text),
    tool: words.slice(separator + 1).map(({ text }) => text),
  }
}

const isCopyRun = (command: unknown) => {
  const tool = copyRunParts(command)?.tool
  return tool?.[0] === 'vitest' && tool[1] === 'run'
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

/** 글롭 문자가 없는 앞쪽 경로. 사본 실행기는 이 폴더를 회수 대상으로 삼는다. */
function globRoot(pattern: string): string {
  const segments = pattern.split('/')
  const glob = segments.findIndex((segment) => /[*?[\]{}!]/u.test(segment))
  return (glob === -1 ? segments : segments.slice(0, glob)).join('/')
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
/** 사본 실행기 안에서 Stryker 를 돌고 원본에서 파일별 하한을 검사하는 스크립트. */
const mutationScripts = ['test:mutation', 'test:harness:mutation'] as const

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
  const args = configuredArgs(name)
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

/** 실제 스크립트를 사본 실행기 옵션으로 나눈다. copy run 이 아니면 실패한다. */
function copyRunOptions(name: string): string[] {
  const [first = ''] = scriptStages(name)
  const parts = copyRunParts(first)
  expect(parts, `${name} 가 common-ts copy run 으로 감싸지 않았다.`).toBeDefined()
  return parts?.options ?? []
}

/** `&&` 로 이은 스크립트의 단계. 뮤테이션 스크립트는 Stryker 실행 뒤 하한 검사를 잇는다. */
function scriptStages(name: string): string[] {
  const command = packageScripts()[name]
  expect(command, `package.json 에 ${name} 스크립트가 없다.`).toBeTypeOf('string')
  return typeof command === 'string' ? command.split(' && ') : []
}

/** 하한 검사 단계의 단어. `common-ts mutation-floor check` 로 시작하지 않으면 undefined 다. */
function mutationFloorWords(stage: string): string[] | undefined {
  const words = shellWords(stage)?.map(({ text }) => text)
  const prefix = ['common-ts', 'mutation-floor', 'check']
  return words !== undefined && prefix.every((word, index) => words[index] === word)
    ? words.slice(prefix.length)
    : undefined
}

interface MutationScript {
  /** 사본 실행기 옵션. */
  copyOptions: string[]
  /** `stryker run` 이 받는 설정 파일. */
  strykerConfig: string
  /** 하한 검사기 인자. */
  floorArgs: string[]
}

/** 뮤테이션 스크립트를 사본 실행기 안의 Stryker 실행과 원본의 하한 검사 두 단계로 나눈다. */
function mutationScript(name: string): MutationScript {
  const stages = scriptStages(name)
  expect(stages, `${name}: Stryker 실행과 하한 검사 두 단계를 && 로 잇지 않았다.`).toHaveLength(2)
  const [run = '', floor = ''] = stages
  const parts = copyRunParts(run)
  expect(
    parts?.tool.slice(0, 2),
    `${name}: 사본 실행기 안에서 stryker run 을 돌지 않는다.`,
  ).toEqual(['stryker', 'run'])
  const floorArgs = mutationFloorWords(floor)
  expect(floorArgs, `${name}: 둘째 단계가 common-ts mutation-floor check 가 아니다.`).toBeDefined()
  const strykerConfig = parts?.tool[2] ?? ''
  expect(strykerConfig, `${name}: stryker run 에 설정 파일을 주지 않았다.`).not.toBe('')
  return { copyOptions: parts?.options ?? [], strykerConfig, floorArgs: floorArgs ?? [] }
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
      '.husky/pre-push',
      '.husky/pre-commit',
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

  it('실제 명령은 폴더 한 축으로 모든 추적 테스트를 겹치지 않게 나눠 수집한다', () => {
    const automatic = collected('test')
    const strict = collected('test:strict')
    const enforce = collected('test:harness:enforce')
    const self = collected('test:harness:self')
    const harness = collected('test:harness')
    const harnessStrict = collected('test:harness:strict')
    const tracked = trackedTests()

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
        expect(collectFiles([...configuredArgs(name), '--root', root], root)).toEqual(expected)
      }
    })
  }, 180_000)

  it.each(copiedTestScripts)('%s는 빈 수집을 실패로 전달한다', (name) => {
    withProbe(({ root }) => {
      const args = configuredArgs(name)
      const result = runVitest(['run', ...args, '--root', root], root)
      expect(result.status, result.output).not.toBe(0)
      expect(result.output).toContain('No test files found')
    })
  })

  it(
    '테스트·뮤테이션 스크립트는 사본 실행기를 거친다',
    changeDetectorTest({
      reason:
        '필수(파급력이 큰 값): 사본 실행기를 거치지 않으면 WSL 9p 위 저장소에서 테스트와 Stryker 가 원본을 직접 읽어 시간 초과로 실패한다. 실행기가 사본을 고르는지는 원본의 마운트 종류에 따라 달라 일반 테스트에서 재현할 수 없고, 수집 시험은 Vitest 를 직접 실행해 실제 래퍼 사용을 확인하지 못한다.',
    }),
    () => {
      const scripts = packageScripts()

      for (const name of copiedTestScripts) {
        expect(isCopyRun(scripts[name]), `${name}: ${String(scripts[name])}`).toBe(true)
      }
      for (const name of mutationScripts)
        expect(mutationScript(name).copyOptions.length).toBeGreaterThan(0)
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

  it(
    '사본 실행 스크립트는 사본·제자리 선택을 실행기의 마운트 판정에 맡긴다',
    changeDetectorTest({
      reason:
        '필수(파급력이 큰 값): --mode copy 를 적으면 사본이 필요 없는 Linux·CI 에서도 매번 작업 트리를 복사하고 설치하며, --mode in-place 를 적으면 WSL 9p 위 저장소에서 원본을 직접 읽어 시간 초과가 난다. 기본 선택(auto)은 원본의 마운트 종류에 따라 달라 일반 테스트에서 재현할 수 없다.',
    }),
    () => {
      for (const name of [...copiedTestScripts, ...mutationScripts]) {
        expect(optionValues(copyRunOptions(name), '--mode'), name).toEqual([])
      }
    },
  )

  // 목적지 하나는 원본 하나만 받는다. 테스트 스크립트가 같은 사본을 쓰면 동기화·설치를 한 번만 치른다.
  it('테스트 사본 실행 스크립트는 같은 사본 목적지를 함께 쓴다', () => {
    const destinations = copiedTestScripts.map((name) =>
      optionValues(copyRunOptions(name), '--dest'),
    )

    for (const values of destinations) expect(values).toHaveLength(1)
    expect(new Set(destinations.flat()).size).toBe(1)
  })

  // 같은 목적지를 동시에 쓰면 뒤 실행이 앞 실행이 끝나기를 기다린다. 오래 도는 뮤테이션이 테스트 사본이나
  // 다른 뮤테이션 사본을 붙잡지 않게 목적지를 나눈다.
  it('뮤테이션 스크립트는 테스트 사본과도, 서로와도 다른 사본 목적지를 쓴다', () => {
    const [testDestination] = optionValues(copyRunOptions('test'), '--dest')
    const destinations = mutationScripts.map((name) => optionValues(copyRunOptions(name), '--dest'))

    for (const values of destinations) expect(values).toHaveLength(1)
    const flat = destinations.flat()
    expect(new Set(flat).size).toBe(mutationScripts.length)
    expect(flat).not.toContain(testDestination)
  })

  it.each(strictScripts)(
    '%s 는 자기 설정의 커버리지 보고서 폴더를 원본으로 회수한다',
    async (name) => {
      const reportsDirectory = await coverageReportsDirectory(name)
      const collected = optionValues(copyRunOptions(name), '--collect')

      expect(reportsDirectory, `${name} 설정에 coverage.reportsDirectory 가 없다.`).toBeTypeOf(
        'string',
      )
      expect(collected).toHaveLength(1)
      const [pattern = ''] = collected
      // 글롭 문자가 없는 패턴은 파일 하나를 가리킨다. 보고서는 폴더이므로 글롭으로 폴더 아래를 고른다.
      expect(globRoot(pattern), pattern).not.toBe(pattern)
      expect(globRoot(pattern)).toBe(path.posix.normalize(String(reportsDirectory)))
    },
  )

  // 같은 폴더에 쓰면 나중에 돈 쪽의 보고서가 앞 보고서를 덮어 제품 커버리지와 하네스 커버리지가 섞인다.
  it('제품 커버리지와 하네스 커버리지는 서로 다른 보고서 폴더에 쓴다', async () => {
    const directories = await Promise.all(
      strictScripts.map(async (name) =>
        path.posix.normalize(String(await coverageReportsDirectory(name))),
      ),
    )

    expect(new Set(directories).size).toBe(strictScripts.length)
  })

  const copyRun =
    'common-ts copy run --dest /tmp/x --prepare "pnpm install --offline --frozen-lockfile --ignore-scripts" --prepare-when pnpm-lock.yaml --prepare-when "harness/common-ts/**" --map-paths'

  it.each([
    [
      '사본 실행기 앞머리와 project 선택',
      `${copyRun} -- vitest run --project first --project second`,
      ['--project', 'first', '--project', 'second'],
    ],
    [
      '사본 실행기 앞머리와 설정 인자',
      `${copyRun} -- vitest run --config vitest.other.config.ts`,
      ['--config', path.join(repoRoot, 'vitest.other.config.ts')],
    ],
    [
      '사본 실행기 앞머리와 계측·회수',
      `${copyRun} --collect "logs/coverage/**" -- vitest run --coverage --project first`,
      ['--coverage', '--project', 'first'],
    ],
    ['사본 실행기 앞머리만', 'common-ts copy run --dest /tmp/x -- vitest run', []],
    ['앞머리 없는 직접 실행', 'vitest run --coverage', ['--coverage']],
  ])('commandArgs 는 %s 에서 vitest run 뒤 인자를 돌려준다', (_label, command, expected) => {
    expect(commandArgs('probe', { probe: command })).toEqual(expected)
  })

  it.each([
    'node scripts/testSandbox.ts vitest run',
    'node scripts/other.ts vitest run',
    'common-ts copy run --dest /tmp/x -- vitest list',
    'common-ts copy run --dest /tmp/x -- vitest run && echo leaked',
    'common-ts copy run --dest /tmp/x vitest run',
    'common-ts copy run --dest /tmp/x --prepare "true -- vitest run --project first"',
    'common-ts copy run --dest /tmp/x -- common-ts copy run --dest /tmp/y -- vitest run',
    'pnpm exec vitest run',
    'node vitest run',
  ])('commandArgs 는 다른 앞머리·명령 `%s` 를 거부한다', (command) => {
    expect(() => commandArgs('probe', { probe: command })).toThrow(/직접 Vitest run 명령/u)
  })

  it('copyRunParts 는 단어 중간의 따옴표를 풀어 옵션 값을 읽는다', () => {
    const parts = copyRunParts(
      'common-ts copy run --dest /tmp/x --collect logs/"coverage/**" -- vitest run',
    )

    expect(optionValues(parts?.options ?? [], '--collect')).toEqual(['logs/coverage/**'])
    expect(parts?.tool).toEqual(['vitest', 'run'])
  })

  it('copyRunParts 는 닫히지 않은 따옴표가 있는 스크립트를 해석하지 않는다', () => {
    expect(
      copyRunParts('common-ts copy run --collect "logs/coverage -- vitest run'),
    ).toBeUndefined()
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

/** 하한 검사기 `--options` 의 JSON. */
function floorOptions(name: string): Record<string, unknown> {
  const values = optionValues(mutationScript(name).floorArgs, '--options')
  expect(values, `${name}: 하한 검사에 --options 가 하나가 아니다.`).toHaveLength(1)
  return parseObjectJson(values[0] ?? '')
}

async function strykerConfig(name: string): Promise<Record<string, unknown>> {
  return loadDefaultExport(mutationScript(name).strykerConfig)
}

describe('뮤테이션 실행과 파일별 하한 검사의 연결', () => {
  // 하한 검사기는 보고서의 mutate 와 기대 범위가 순서까지 같아야 통과한다. 둘이 어긋나면 뮤테이션을 다
  // 돌린 뒤에야 하한 검사가 입력 오류로 끝난다.
  it.each(mutationScripts)(
    '%s 하한 검사의 기대 범위는 그 Stryker 설정의 mutate 와 같다',
    async (name) => {
      const config = await strykerConfig(name)
      const options = floorOptions(name)

      expect(Array.isArray(config.mutate), `${name}: Stryker 설정에 mutate 가 없다.`).toBe(true)
      expect(options.expectedMutate).toEqual(config.mutate)
    },
  )

  // 하한 검사는 원본에서 돈다. 사본의 보고서를 회수하지 않거나 다른 파일을 읽으면 옛 보고서를 검사한다.
  it.each(mutationScripts)(
    '%s 하한 검사는 Stryker 가 쓰고 원본으로 회수한 JSON 보고서를 읽는다',
    async (name) => {
      const config = await strykerConfig(name)
      assertObjectRecord(config.jsonReporter)
      const reportFile = config.jsonReporter.fileName
      assertString(reportFile)
      const { copyOptions, floorArgs } = mutationScript(name)
      const reports = optionValues(floorArgs, '--report')
      const collected = optionValues(copyOptions, '--collect')

      expect(reports).toEqual([reportFile])
      expect(collected).toHaveLength(1)
      const root = globRoot(collected[0] ?? '')
      expect(path.posix.normalize(reportFile).startsWith(`${path.posix.normalize(root)}/`)).toBe(
        true,
      )
    },
  )

  it('두 뮤테이션 스크립트는 서로 다른 보고서를 쓰고 읽는다', async () => {
    const reports = await Promise.all(
      mutationScripts.map(async (name) => {
        const config = await strykerConfig(name)
        assertObjectRecord(config.jsonReporter)
        return config.jsonReporter.fileName
      }),
    )

    expect(new Set(reports).size).toBe(mutationScripts.length)
  })
})
