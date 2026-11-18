// 인라인 억제가 승인표와 맞는지, secretlint 를 끄는 표지가 없는지 집행한다.
// 두 검사의 인자는 package.json 의 suppression:grants·suppression:secretlint 스크립트 한 곳에 있다.
// 커밋 직전 훅은 같은 스크립트에 `--mode pre-commit --now` 를 붙여 승인 시각 창까지 보고, 이 테스트는
// 같은 인자로 시계 없는 full 검사를 돈다. 승인 검사는 ESLint 범위의 코드를, secretlint 금지 검사는
// secretlint 처럼 추적 파일 전체를 보므로 범위가 달라 따로 부른다.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { runSuppressionGrantCheck } from '@sas/eslint-plugin-common-ts/cli'
import { validateSuppressionGrants } from '@sas/eslint-plugin-common-ts/core/pure'
import { describe, expect, it } from 'vitest'

import { code, tests } from '#eslint-config'
import {
  indexNotice,
  lintWithRule,
  readRepositoryJson,
  repositoryRoot,
} from '#harness/test-utils/repositoryPolicy'
import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type { SuppressionCheckResult } from '@sas/eslint-plugin-common-ts/cli'
import type { SuppressionGitOptions } from '@sas/eslint-plugin-common-ts/core'

type GrantCheckArguments = Omit<
  SuppressionGitOptions,
  'repoRoot' | 'basePath' | 'mode' | 'snapshot'
>

const REPOSITORY_SCAN_TIMEOUT_MS = 180_000
const GIT_TIMEOUT_MS = 10_000

const grantScript = 'suppression:grants'
const secretlintScript = 'suppression:secretlint'
const grantCommand = ['common-ts', 'suppression-grants', 'check']
const suppressionRule = 'common-ts/no-unapproved-suppressions'

// 이 파일도 금지 검사 범위에 들므로 표지 문자열을 소스에 그대로 적지 않는다.
const secretlintMarker = ['secretlint', 'disable'].join('-')

const repeated = { type: 'string', multiple: true } as const
const single = { type: 'string' } as const
const grantOptions = {
  include: repeated,
  exclude: repeated,
  grant: repeated,
  'assigned-type': repeated,
  'forbidden-type': repeated,
  'complete-kind': repeated,
  'test-glob': repeated,
  'project-kind': single,
  mode: single,
  now: single,
} as const

const shellSpecial = /[\s$`\\;&|<>()*?[\]{}]/u

/**
 * package.json 스크립트를 셸처럼 단어로 나눈다. 따옴표 밖의 확장·연결 문자는 셸마다 다르게 풀리므로
 * 거부한다. 큰따옴표 안의 확장 문자도 거부한다.
 */
function shellWords(text: string): string[] {
  const words: string[] = []
  for (const match of text.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/gu)) {
    const [, singleQuoted, doubleQuoted, bare] = match
    if (doubleQuoted !== undefined && /[$`\\]/u.test(doubleQuoted)) {
      throw new Error(`큰따옴표 안의 확장 문자를 해석하지 않는다: ${text}`)
    }
    if (bare !== undefined && shellSpecial.test(bare)) {
      throw new Error(`따옴표 밖의 셸 특수 문자를 해석하지 않는다: ${bare}`)
    }
    words.push(singleQuoted ?? doubleQuoted ?? bare ?? '')
  }
  return words
}

function scriptText(name: string): string {
  const manifest = readRepositoryJson('package.json')
  assertObjectRecord(manifest)
  assertObjectRecord(manifest.scripts)
  const text = manifest.scripts[name]
  assert.ok(typeof text === 'string', `package.json 에 ${name} 스크립트가 없다.`)
  return text
}

function projectKindOf(value: string | undefined): 'app' | 'library' | undefined {
  if (value === undefined || value === 'app' || value === 'library') return value
  throw new Error(`알 수 없는 --project-kind: ${value}`)
}

/** 스크립트의 공용 CLI 인자를 API 입력으로 옮긴다. 시각·모드는 훅이 붙이므로 스크립트에 없어야 한다. */
function scriptArguments(name: string): GrantCheckArguments {
  const words = shellWords(scriptText(name))
  expect(words.slice(0, grantCommand.length), name).toEqual(grantCommand)
  const { values } = parseArgs({
    args: words.slice(grantCommand.length),
    options: grantOptions,
    strict: true,
    allowPositionals: false,
  })
  expect(values.mode, `${name} 는 --mode 를 정하지 않는다.`).toBeUndefined()
  expect(values.now, `${name} 는 --now 를 정하지 않는다.`).toBeUndefined()
  const projectKind = projectKindOf(values['project-kind'])
  return {
    include: values.include ?? [],
    exclude: values.exclude ?? [],
    grantFiles: values.grant ?? [],
    assignedTypes: values['assigned-type'] ?? [],
    completeKinds: values['complete-kind'] ?? [],
    ...(values['forbidden-type'] !== undefined && { forbiddenTypes: values['forbidden-type'] }),
    ...(values['test-glob'] !== undefined && { testGlobs: values['test-glob'] }),
    ...(projectKind !== undefined && { projectKind }),
  }
}

const sorted = (values: readonly string[] | undefined) => [...(values ?? [])].toSorted()

function messageOf(result: SuppressionCheckResult): string {
  return `${JSON.stringify(result.diagnostics)}\n${indexNotice}`
}

function runFull(root: string, input: GrantCheckArguments): Promise<SuppressionCheckResult> {
  return runSuppressionGrantCheck({
    ...input,
    repoRoot: root,
    basePath: root,
    mode: 'full',
    snapshot: 'worktree',
  })
}

function git(root: string, args: readonly string[]): void {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: GIT_TIMEOUT_MS })
  assert.equal(result.status, 0, `git ${args.join(' ')}\n${result.stderr}`)
}

/** 빈 승인표와 주어진 파일을 인덱스에 올린 임시 저장소에서 스크립트 인자 그대로 full 검사를 돈다. */
async function inProbeRepository(
  files: Readonly<Record<string, string>>,
  input: GrantCheckArguments,
): Promise<SuppressionCheckResult> {
  const root = mkdtempSync(path.join(tmpdir(), 'wiki-suppression-'))
  try {
    const grants = `${JSON.stringify({ $schema: '../common-ts/dist/schemas/grants.schema.json', items: [] })}\n`
    const tables = Object.fromEntries(input.grantFiles.map((file) => [file, grants]))
    const entries = Object.entries({ ...files, ...tables })
    for (const [file, source] of entries) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      writeFileSync(path.join(root, file), source)
    }
    git(root, ['init', '--quiet'])
    git(root, ['add', '--', ...entries.map(([file]) => file)])
    return await runFull(root, input)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

describe('억제 검사 스크립트', () => {
  it('승인 검사는 ESLint 의 코드·테스트 범위를 그대로 본다', () => {
    const grants = scriptArguments(grantScript)

    expect(sorted(grants.include)).toEqual(sorted(code))
    expect(sorted(grants.testGlobs)).toEqual(sorted(tests))
    expect(grants.grantFiles.length).toBeGreaterThan(0)
  })

  it('금지 검사는 승인 검사와 같은 승인표·분석기·테스트 범위에 secretlint 금지를 더한다', () => {
    const grants = scriptArguments(grantScript)
    const forbidden = scriptArguments(secretlintScript)

    expect(sorted(forbidden.grantFiles)).toEqual(sorted(grants.grantFiles))
    expect(sorted(forbidden.assignedTypes)).toEqual(sorted(grants.assignedTypes))
    expect(sorted(forbidden.completeKinds)).toEqual(sorted(grants.completeKinds))
    expect(sorted(forbidden.testGlobs)).toEqual(sorted(grants.testGlobs))
    expect(forbidden.projectKind).toBe(grants.projectKind)
    expect(forbidden.forbiddenTypes).toContain('secretlint')
  })

  it('스크립트 단어 나누기는 따옴표를 풀고 셸 확장 문자를 거부한다', () => {
    expect(
      shellWords(`common-ts check --include '{a,b}/**/*.ts' --exclude "docs/x" plain`),
    ).toEqual(['common-ts', 'check', '--include', '{a,b}/**/*.ts', '--exclude', 'docs/x', 'plain'])
    expect(() => shellWords('common-ts check --include **/*.ts')).toThrow(/셸 특수 문자/u)
    expect(() => shellWords('common-ts check --now "$now"')).toThrow(/확장 문자/u)
  })
})

describe('인라인 억제 승인', () => {
  it('승인표가 공용 스키마를 따른다', () => {
    for (const file of scriptArguments(grantScript).grantFiles) {
      const validated = validateSuppressionGrants(readRepositoryJson(file))
      expect(validated.ok, `${file}: ${JSON.stringify(validated)}`).toBe(true)
    }
  })

  it(
    '코드의 억제가 모두 승인표와 맞는다',
    async () => {
      const result = await runFull(repositoryRoot, scriptArguments(grantScript))
      expect(result.status, messageOf(result)).toBe('pass')
    },
    REPOSITORY_SCAN_TIMEOUT_MS,
  )

  it(
    '승인 없는 eslint 억제를 위반으로 본다',
    async () => {
      const result = await inProbeRepository(
        {
          'scripts/lib/sample.ts':
            '// eslint-disable-next-line no-console -- 진단 출력이 필요한 이유\nconsole.log(1)\n',
        },
        scriptArguments(grantScript),
      )
      expect(result.status, JSON.stringify(result.diagnostics)).toBe('violation')
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({ path: 'scripts/lib/sample.ts' }),
      )
    },
    REPOSITORY_SCAN_TIMEOUT_MS,
  )

  it('실제 설정의 lint 가 승인 없는 억제 주석을 보고한다', async () => {
    const unapproved = await lintWithRule(
      suppressionRule,
      'scripts/lib/unapprovedSuppression.ts',
      '// eslint-disable-next-line no-console -- 진단 출력이 필요한 이유\nconsole.log(1)\n',
    )
    const clean = await lintWithRule(
      suppressionRule,
      'scripts/lib/unapprovedSuppression.ts',
      'export const enabled = true\n',
    )

    expect(unapproved).toContainEqual(expect.objectContaining({ ruleId: suppressionRule }))
    expect(clean).toEqual([])
  }, 60_000)
})

describe('secretlint 억제 금지', () => {
  it(
    '추적 파일 어디에도 secretlint 를 끄는 표지가 없다',
    async () => {
      const result = await runFull(repositoryRoot, scriptArguments(secretlintScript))
      expect(result.status, messageOf(result)).toBe('pass')
    },
    REPOSITORY_SCAN_TIMEOUT_MS,
  )

  it(
    '문서에 적은 secretlint 표지도 위반으로 본다',
    async () => {
      const result = await inProbeRepository(
        { 'docs/note.md': `# 메모\n\n<!-- ${secretlintMarker} -->\n` },
        scriptArguments(secretlintScript),
      )
      expect(result.status, JSON.stringify(result.diagnostics)).toBe('violation')
      expect(result.diagnostics).toContainEqual(expect.objectContaining({ path: 'docs/note.md' }))
    },
    REPOSITORY_SCAN_TIMEOUT_MS,
  )
})
