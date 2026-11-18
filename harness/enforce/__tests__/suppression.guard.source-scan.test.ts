// 인라인 억제(eslint·typescript)가 승인표와 맞는지, secretlint 를 끄는 표지가 없는지 집행한다.
// 승인 검사는 ESLint 범위의 코드를, secretlint 금지 검사는 secretlint 처럼 추적 파일 전체를 본다.
// 두 검사는 범위가 달라 따로 부른다. 승인 시각 창은 시계가 필요해 커밋 직전 훅이 따로 본다.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { runSuppressionGrantCheck } from '@sas/eslint-plugin-common-ts/cli'
import { listTrackedEntries } from '@sas/eslint-plugin-common-ts/core'
import { validateSuppressionGrants } from '@sas/eslint-plugin-common-ts/core/pure'
import { describe, expect, it } from 'vitest'

import { code, tests } from '#eslint-config'
import {
  indexNotice,
  lintWithRule,
  readRepositoryJson,
  repositoryRoot,
} from '#harness/test-utils/repositoryPolicy'

import type { SuppressionCheckResult } from '@sas/eslint-plugin-common-ts/cli'
import type { SuppressionGitOptions } from '@sas/eslint-plugin-common-ts/core'

type GrantCheckArguments = Omit<
  SuppressionGitOptions,
  'repoRoot' | 'basePath' | 'mode' | 'snapshot'
>

const REPOSITORY_SCAN_TIMEOUT_MS = 180_000
const GIT_TIMEOUT_MS = 10_000

const grantFile = 'harness/enforce/inline.grants.json'
const suppressionRule = 'common-ts/no-unapproved-suppressions'

// 승인 검사의 인자. 테스트 글롭은 ESLint 의 테스트 범위와 같아야 한다 — 일부만 덮으면 테스트에서
// 이유만으로 허용한 억제를 제품 코드처럼 승인 ID 가 필요한 위반으로 읽는다.
const grantCheck: GrantCheckArguments = {
  include: code,
  exclude: [],
  grantFiles: [grantFile],
  assignedTypes: ['eslint', 'typescript'],
  completeKinds: ['inline'],
  testGlobs: tests,
  projectKind: 'app',
}

// secretlint 금지 검사의 인자. secretlint 는 코드뿐 아니라 문서의 주석 표지도 따르므로 추적 파일 전체를 본다.
// 제외: sas-devc 가 설치한 파일(.claude, 공용 하네스)은 이 저장소 소유가 아니다. docs/prds 는 억제 기능을
// 설명하며 표지 이름을 따옴표로 인용하는데, secretlint 는 인용을 표지로 따르지 않고 공용 검사는 글자로 잡는다.
// 공용 검사는 승인표 없이 금지 검사만 받지 않고, 넘긴 승인표의 항목마다 그 분석기가 배정돼 있어야
// 하므로 승인 검사와 같은 승인표·분석기를 함께 넘긴다.
const secretlintForbidden: GrantCheckArguments = {
  include: ['**/*'],
  exclude: ['.claude/**', 'harness/common-*/**', 'docs/prds/**'],
  grantFiles: [grantFile],
  assignedTypes: grantCheck.assignedTypes,
  forbiddenTypes: ['secretlint'],
  completeKinds: ['inline'],
  testGlobs: tests,
  projectKind: 'app',
}

// 이 파일도 금지 검사 범위에 들므로 표지 문자열을 소스에 그대로 적지 않는다.
const secretlintMarker = ['secretlint', 'disable'].join('-')

function messageOf(result: SuppressionCheckResult): string {
  return `${JSON.stringify(result.diagnostics)}\n${indexNotice}`
}

/** 서브모듈은 파일이 아니라 다른 저장소의 커밋을 가리킨다. 그 안의 파일은 그 저장소가 검사한다. */
async function submodulePaths(root: string): Promise<string[]> {
  const entries = await listTrackedEntries({ repoRoot: root })
  assert.ok(entries.ok, JSON.stringify(entries))
  return entries.value.filter(({ kind }) => kind === 'gitlink').map((entry) => entry.path)
}

async function runFull(root: string, input: GrantCheckArguments): Promise<SuppressionCheckResult> {
  return runSuppressionGrantCheck({
    ...input,
    exclude: [...input.exclude, ...(await submodulePaths(root))],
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

/** 빈 승인표와 주어진 파일을 인덱스에 올린 임시 저장소에서 검사를 돌린다. */
async function inProbeRepository(
  files: Readonly<Record<string, string>>,
  check: (root: string) => Promise<SuppressionCheckResult>,
): Promise<SuppressionCheckResult> {
  const root = mkdtempSync(path.join(tmpdir(), 'wiki-suppression-'))
  try {
    const grants = { $schema: '../common-ts/dist/schemas/grants.schema.json', items: [] }
    const entries = Object.entries({ ...files, [grantFile]: `${JSON.stringify(grants)}\n` })
    for (const [file, source] of entries) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      writeFileSync(path.join(root, file), source)
    }
    git(root, ['init', '--quiet'])
    git(root, ['add', '--', ...entries.map(([file]) => file)])
    return await check(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

describe('인라인 억제 승인', () => {
  it('승인표가 공용 스키마를 따른다', () => {
    const validated = validateSuppressionGrants(readRepositoryJson(grantFile))
    expect(validated.ok, JSON.stringify(validated)).toBe(true)
  })

  it(
    '코드의 eslint·typescript 억제가 모두 승인표와 맞는다',
    async () => {
      const result = await runFull(repositoryRoot, grantCheck)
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
        (root) => runFull(root, grantCheck),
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
      const result = await runFull(repositoryRoot, secretlintForbidden)
      expect(result.status, messageOf(result)).toBe('pass')
    },
    REPOSITORY_SCAN_TIMEOUT_MS,
  )

  it(
    '문서에 적은 secretlint 표지도 위반으로 본다',
    async () => {
      const result = await inProbeRepository(
        { 'docs/note.md': `# 메모\n\n<!-- ${secretlintMarker} -->\n` },
        (root) => runFull(root, secretlintForbidden),
      )
      expect(result.status, JSON.stringify(result.diagnostics)).toBe('violation')
      expect(result.diagnostics).toContainEqual(expect.objectContaining({ path: 'docs/note.md' }))
    },
    REPOSITORY_SCAN_TIMEOUT_MS,
  )
})
