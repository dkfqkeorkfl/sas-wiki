// 테스트 수집은 폴더 한 축으로 자동 집행과 수동 회귀를 가른다. scripts 와 harness/enforce 의 테스트는
// test·test:coverage(pre-push·CI)가, harness/wiki-documents 의 하네스 자기 회귀는 test:harness 가
// 수동으로 돈다. 각 명령은 Vitest project 를 골라 실행하므로, 명령이 고르는 project 와 실제로 수집되는
// 파일의 관계를 확인한다. 명령 문자열을 다시 적어 비교하지 않는다.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { describe, expect, it } from 'vitest'

import { commandArgs, repoRoot, runVitest, withProbe } from '#harness/test-utils/vitestProbe'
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

const isWrapped = (command: unknown) =>
  typeof command === 'string' && command.startsWith('node scripts/testSandbox.ts ')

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
    'test·test:harness 는 느린 마운트 래퍼를 거치고 test:coverage 는 직접 계측한다',
    changeDetectorTest({
      reason:
        'WSL 9p 의 저장소를 직접 검사하면 시간 초과가 나고 임시 사본에 쓴 커버리지 보고서는 CI 작업 트리에 남지 않는다. 수집 시험은 Vitest 를 직접 실행해 실제 래퍼 사용과 계측을 확인하지 못한다.',
    }),
    () => {
      const pkg = parseObjectJson(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
      assertObjectRecord(pkg.scripts)
      const { test, 'test:harness': harness, 'test:coverage': coverage } = pkg.scripts

      expect(isWrapped(test)).toBe(true)
      expect(isWrapped(harness)).toBe(true)
      expect(isWrapped(coverage)).toBe(false)
      expect(commandArgs('test:coverage')).toContain('--coverage')
    },
  )

  it.each([
    [
      '래퍼 앞머리와 설정 인자',
      'node scripts/testSandbox.ts vitest run --config vitest.other.config.ts',
      ['--config', path.join(repoRoot, 'vitest.other.config.ts')],
    ],
    [
      '래퍼 앞머리와 project 선택',
      'node scripts/testSandbox.ts vitest run --project first --project second',
      ['--project', 'first', '--project', 'second'],
    ],
    ['래퍼 앞머리만', 'node scripts/testSandbox.ts vitest run', []],
    ['앞머리 없는 직접 실행', 'vitest run --coverage', ['--coverage']],
  ])('commandArgs 는 %s 에서 vitest run 뒤 인자를 돌려준다', (_label, command, expected) => {
    expect(commandArgs('probe', { probe: command })).toEqual(expected)
  })

  it.each([
    'node scripts/other.ts vitest run',
    'node scripts/testSandbox.ts vitest list',
    'node scripts/testSandbox.ts node scripts/testSandbox.ts vitest run',
    'node scripts/testSandbox.ts vitest run && echo leaked',
    'pnpm exec vitest run',
    'node vitest run',
  ])('commandArgs 는 다른 앞머리·명령 `%s` 를 거부한다', (command) => {
    expect(() => commandArgs('probe', { probe: command })).toThrow(/직접 Vitest run 명령/u)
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
