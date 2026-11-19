// 테스트 수집은 폴더 한 축으로 자동 집행과 수동 회귀를 가른다. scripts 와 harness/enforce 의 테스트는
// test·test:coverage(pre-push·CI)가, harness/wiki-documents 의 하네스 자기 회귀는 test:harness 가
// 수동으로 돈다. 각 명령은 Vitest project 를 골라 실행하므로, 명령이 고르는 project 와 실제로 수집되는
// 파일의 관계를 확인한다. 명령 문자열을 다시 적어 비교하지 않는다. 세 명령은 사본 실행기를 거치므로
// 실행기 옵션끼리, 그리고 실행기 옵션과 Vitest 설정의 관계도 확인한다.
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

function collected(name: string) {
  const result = runVitest(['list', ...commandArgs(name), '--filesOnly', '--json'])
  expect(result.status, result.output).toBe(0)
  return filesOf(parseCollected(result.stdout, repoRoot))
}

function configuredArgs(name: string): string[] {
  const args = commandArgs(name)
  if (!args.includes('--config')) args.push('--config', path.join(repoRoot, 'vitest.config.ts'))
  return args
}

/** 명령이 `--project` 로 고르는 project 이름. */
function selectedProjects(name: string): string[] {
  const args = commandArgs(name)
  return args
    .map((arg, index) => (arg === '--project' ? args[index + 1] : undefined))
    .filter((project) => project !== undefined)
}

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

const copiedTestScripts = ['test', 'test:coverage', 'test:harness'] as const

function packageScripts(): Record<string, unknown> {
  const pkg = parseObjectJson(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  assertObjectRecord(pkg.scripts)
  return pkg.scripts
}

/** 저장소 vitest.config.ts 가 정한 커버리지 보고서 폴더. 설정을 실제로 불러와 읽는다. */
async function coverageReportsDirectory(): Promise<unknown> {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, 'vitest.config.ts')).href)
  assertObjectRecord(loaded)
  const { default: config } = loaded
  assertObjectRecord(config)
  assertObjectRecord(config.test)
  assertObjectRecord(config.test.coverage)
  return config.test.coverage.reportsDirectory
}

/** 실제 스크립트를 사본 실행기 옵션으로 나눈다. copy run 이 아니면 실패한다. */
function copyRunOptions(name: string): string[] {
  const parts = copyRunParts(packageScripts()[name])
  expect(parts, `${name} 가 common-ts copy run 으로 감싸지 않았다.`).toBeDefined()
  return parts?.options ?? []
}

describe('자동 집행과 수동 회귀의 수집 계약', () => {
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
    const pending = ['test', 'test:coverage', 'build', 'build-dev', 'prepare']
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

  it('자동 명령 둘은 같은 project 를, 수동 명령은 겹치지 않는 project 를 고른다', () => {
    const automatic = selectedProjects('test')
    const manual = selectedProjects('test:harness')

    expect(automatic.length).toBeGreaterThan(0)
    expect(manual.length).toBeGreaterThan(0)
    expect(selectedProjects('test:coverage').toSorted()).toEqual(automatic.toSorted())
    expect(manual.filter((name) => automatic.includes(name))).toEqual([])
  })

  // 루트의 빈 수집 실패는 project 하나가 비어도 다른 project 에 파일이 있으면 걸리지 않는다.
  it('명령이 고르는 project 마다 테스트를 하나 이상 수집한다', () => {
    const selected = ['test', 'test:coverage', 'test:harness'].flatMap((name) =>
      selectedProjects(name),
    )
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
    const coverage = collected('test:coverage')
    const manual = collected('test:harness')
    const tracked = trackedTests()

    expect(coverage).toEqual(automatic)
    expect(manual.filter((file) => automatic.includes(file))).toEqual([])
    expect([...automatic, ...manual].toSorted(), indexNotice).toEqual(tracked)
    expect(manual, indexNotice).toEqual(tracked.filter((file) => file.startsWith(selfRoot)))
    expect(
      automatic.some((file) => file.startsWith(enforceRoot)),
      indexNotice,
    ).toBe(true)
  }, 60_000)

  it('집행 폴더는 종류와 무관하게 자동으로, 자기 회귀 폴더는 가드여도 수동으로 수집한다', () => {
    withProbe(({ root, write }) => {
      const automatic = [
        'scripts/__tests__/feature.contract.test.ts',
        'harness/enforce/__tests__/example.guard.test.ts',
        'harness/enforce/__tests__/example.contract.source-scan.test.ts',
      ].toSorted()
      const manual = [
        'harness/wiki-documents/__tests__/example.test.ts',
        'harness/wiki-documents/__tests__/example.guard.test.ts',
      ].toSorted()
      for (const file of [...automatic, ...manual]) {
        write(file, "import { it } from 'vitest'; it('fixture', () => {})\n")
      }
      const collect = (name: string) => {
        const args = configuredArgs(name)
        const result = runVitest(['list', ...args, '--root', root, '--filesOnly', '--json'], root)
        expect(result.status, result.output).toBe(0)
        return filesOf(parseCollected(result.stdout, root))
      }
      expect(collect('test')).toEqual(automatic)
      expect(collect('test:coverage')).toEqual(automatic)
      expect(collect('test:harness')).toEqual(manual)
    })
  }, 60_000)

  it.each(['test', 'test:coverage', 'test:harness'])('%s는 빈 수집을 실패로 전달한다', (name) => {
    withProbe(({ root }) => {
      const args = configuredArgs(name)
      const result = runVitest(['run', ...args, '--root', root], root)
      expect(result.status, result.output).not.toBe(0)
      expect(result.output).toContain('No test files found')
    })
  })

  it(
    'test·test:coverage·test:harness 는 사본 실행기를 거치고 test:coverage 는 계측한다',
    changeDetectorTest({
      reason:
        '필수(파급력이 큰 값): 사본 실행기를 거치지 않으면 WSL 9p 위 저장소에서 테스트가 원본을 직접 읽어 시간 초과로 실패하고, test:coverage 에 --coverage 가 없으면 커버리지 하한 없이 테스트만 돈다. 실행기가 사본을 고르는지는 원본의 마운트 종류에 따라 달라 일반 테스트에서 재현할 수 없고, 수집 시험은 Vitest 를 직접 실행해 실제 래퍼 사용과 계측을 확인하지 못한다.',
    }),
    () => {
      const scripts = packageScripts()

      for (const name of copiedTestScripts) {
        expect(isCopyRun(scripts[name]), `${name}: ${String(scripts[name])}`).toBe(true)
      }
      expect(commandArgs('test:coverage')).toContain('--coverage')
    },
  )

  it(
    '사본 실행 세 스크립트는 사본·제자리 선택을 실행기의 마운트 판정에 맡긴다',
    changeDetectorTest({
      reason:
        '필수(파급력이 큰 값): --mode copy 를 적으면 사본이 필요 없는 Linux·CI 에서도 매번 작업 트리를 복사하고 설치하며, --mode in-place 를 적으면 WSL 9p 위 저장소에서 원본을 직접 읽어 시간 초과가 난다. 기본 선택(auto)은 원본의 마운트 종류에 따라 달라 일반 테스트에서 재현할 수 없다.',
    }),
    () => {
      for (const name of copiedTestScripts) {
        expect(optionValues(copyRunOptions(name), '--mode'), name).toEqual([])
      }
    },
  )

  // 목적지 하나는 원본 하나만 받는다. 세 스크립트가 같은 사본을 쓰면 동기화·설치를 한 번만 치른다.
  it('사본 실행 세 스크립트는 같은 사본 목적지를 함께 쓴다', () => {
    const destinations = copiedTestScripts.map((name) =>
      optionValues(copyRunOptions(name), '--dest'),
    )

    for (const values of destinations) expect(values).toHaveLength(1)
    expect(new Set(destinations.flat()).size).toBe(1)
  })

  it('test:coverage 는 Vitest 커버리지 보고서 폴더를 원본으로 회수한다', async () => {
    const reportsDirectory = await coverageReportsDirectory()
    const collected = optionValues(copyRunOptions('test:coverage'), '--collect')

    expect(reportsDirectory, 'vitest.config.ts 에 coverage.reportsDirectory 가 없다.').toBeTypeOf(
      'string',
    )
    expect(collected).toHaveLength(1)
    const [pattern = ''] = collected
    // 글롭 문자가 없는 패턴은 파일 하나를 가리킨다. 보고서는 폴더이므로 글롭으로 폴더 아래를 고른다.
    expect(globRoot(pattern), pattern).not.toBe(pattern)
    expect(globRoot(pattern)).toBe(path.posix.normalize(String(reportsDirectory)))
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
