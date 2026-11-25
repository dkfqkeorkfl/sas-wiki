// 코드의 억제는 승인 장부로 대조하고, secretlint 표지는 추적 파일의 원문에서 금지한다.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { prepareSuppressionGrantCheck } from '@sas/eslint-plugin-common-ts/core'
import { validateSuppressionGrants } from '@sas/eslint-plugin-common-ts/core/pure'
import { describe, expect, it } from 'vitest'

import { commonPolicyConfig } from '#eslint-config'
import {
  commentSources,
  diagnosticsOf,
  inTrackedWorkspace,
  prepareScanRepository,
  scanComments,
} from '#harness/test-utils/commentScan'
import {
  formatRepositoryDiagnostics,
  isUnder,
  readRepositoryJson,
  repositoryRoot,
} from '#harness/test-utils/repositoryPolicy'

import type { WorkspaceFiles } from '#harness/test-utils/workspaceFiles'

const REPOSITORY_SCAN_TIMEOUT_MS = 180_000
const grantFile = 'harness/enforce/inline.grants.json'
const schemaPath = '../common-ts/dist/schemas/grants.schema.json'
const forbiddenRules = [
  ...new Set([
    ...commonPolicyConfig.flatMap((block) => Object.keys(block.rules ?? {})),
    '@eslint-community/eslint-comments/no-use',
  ]),
]

async function checkSuppressions(root: string) {
  const repository = await prepareScanRepository(root)
  const prepared = await prepareSuppressionGrantCheck(
    { grantFiles: [grantFile], forbiddenRules },
    repository,
  )
  assert.ok(prepared.ok, JSON.stringify(prepared))
  const read = await scanComments(repository, commentSources, (input) => {
    if (!input.file.endsWith('.md')) prepared.value.observe(input)
  })
  return [...read, ...diagnosticsOf(prepared.value.finish(read.map(({ path: file }) => file)))]
}

function checkProbeSuppressions(files: WorkspaceFiles, items: unknown[] = []) {
  return inTrackedWorkspace(
    { ...files, [grantFile]: JSON.stringify({ $schema: schemaPath, items }) },
    checkSuppressions,
  )
}

function approvedSource(directive: string): string {
  return `// ${directive} -- [approval:sample] 진단 출력 경계를 확인한다.\nconsole.log(1)\n`
}

const suppressionProbe = 'eslint-disable-next-line no-console -- 진단 출력이 필요한 이유'

// 이 파일도 검사하므로 표지 문자열을 조각으로 만든다. 접두어로 계열 전체를 잡는다.
const secretlintMarker = ['secretlint', 'disable'].join('-')
const secretlintExcluded = [
  'sas-devc',
  '.claude',
  'harness/common-ts',
  'harness/common-hooks',
  'harness/common-scripts',
  'docs/prds',
]

async function secretlintMarkers(root: string): Promise<string[]> {
  const tracked = await promisify(execFile)('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 16 * 1024 * 1024,
  })
  return tracked.stdout.split('\0').filter((file) => {
    // 인증 파일은 내용을 열지 않는다.
    return !file ||
      secretlintExcluded.some((excluded) => isUnder(file, excluded)) ||
      file.split('/').some((part) => part === '.npmrc' || part === '.secret')
      ? false
      : readFileSync(path.join(root, file), 'utf8').includes(secretlintMarker)
  })
}

describe('인라인 억제 승인', () => {
  it('승인표가 공용 스키마를 따른다', () => {
    const validated = validateSuppressionGrants(readRepositoryJson(grantFile))
    expect(validated.ok, JSON.stringify(validated)).toBe(true)
  })

  it(
    '코드·설정·셸의 억제가 모두 승인표와 맞는다',
    async () => {
      const diagnostics = await checkSuppressions(repositoryRoot)
      expect(diagnostics, formatRepositoryDiagnostics(diagnostics)).toEqual([])
    },
    REPOSITORY_SCAN_TIMEOUT_MS,
  )

  it.each([
    ['제품 코드', 'scripts/lib/sample.ts'],
    ['테스트 코드', 'scripts/lib/__tests__/sample.test.ts'],
    ['루트 설정', 'eslint.config.ts'],
    ['테스트 설정', 'vitest.config.strict.ts'],
    ['변이 설정', 'stryker.config.ts'],
    ['미사용 코드 설정', 'knip.config.ts'],
  ])('%s의 승인 없는 억제를 위반으로 본다', async (_label, file) => {
    const diagnostics = await checkProbeSuppressions({
      [file]: `// ${suppressionProbe}\nconsole.log(1)\n`,
    })
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: 'common-ts/grants/missing', path: file, line: 1 }),
    ])
  })

  it.each([
    ['JSONC 설정', 'tsconfig.probe.json', `// ${suppressionProbe}\n{}\n`],
    ['YAML 설정', '.github/workflows/probe.yml', `# ${suppressionProbe}\nname: probe\n`],
    ['커밋 훅', '.husky/pre-commit', `# ${suppressionProbe}\ntrue\n`],
    ['푸시 훅', '.husky/pre-push', `# ${suppressionProbe}\ntrue\n`],
    ['셸 스크립트', 'tools/probe.sh', `# ${suppressionProbe}\ntrue\n`],
    ['CSS 파일', 'styles/probe.css', `/* ${suppressionProbe} */\na {}\n`],
  ])('%s의 승인 없는 억제도 위반으로 본다', async (_label, file, source) => {
    const diagnostics = await checkProbeSuppressions({ [file]: source })
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: 'common-ts/grants/missing', path: file, line: 1 }),
    ])
  })

  it('Markdown 본문의 억제 예시는 장부와 대조하지 않는다', async () => {
    expect(await checkProbeSuppressions({ 'harness/guide.md': `${suppressionProbe}\n` })).toEqual(
      [],
    )
  })

  it('승인한 지시문은 통과하고 같은 태그로 규칙을 바꾸면 위반으로 본다', async () => {
    const file = 'scripts/lib/sample.ts'
    const directive = 'eslint-disable-next-line no-console'
    const grants = [
      {
        id: 'sample',
        kind: 'inline',
        type: 'eslint',
        file,
        directive,
        reason: '진단 출력 경계를 확인한다.',
        lines: 1,
        count: 1,
      },
    ]
    expect(await checkProbeSuppressions({ [file]: approvedSource(directive) }, grants)).toEqual([])
    const changed = await checkProbeSuppressions(
      { [file]: approvedSource(`${directive}, no-alert`) },
      grants,
    )
    expect(changed).toContainEqual(
      expect.objectContaining({ code: 'common-ts/grants/missing', path: file }),
    )
  })

  it.each(forbiddenRules)('보호 규칙 %s는 승인 장부가 있어도 끄지 못한다', async (rule) => {
    const file = 'scripts/lib/sample.ts'
    const directive = `eslint-disable-next-line ${rule}`
    const diagnostics = await checkProbeSuppressions(
      {
        [file]: `// ${directive} -- [approval:protected] 보호 규칙의 금지를 확인한다.\nexport const value = 1\n`,
      },
      [
        {
          id: 'protected',
          kind: 'inline',
          type: 'eslint',
          file,
          directive,
          reason: '보호 규칙의 금지를 확인한다.',
          lines: 1,
          count: 1,
        },
      ],
    )
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: 'common-ts/suppression-grants/marker', path: file, line: 1 }),
    ])
  })
})

describe('secretlint 억제 금지', () => {
  it('검사 대상 추적 파일 어디에도 secretlint를 끄는 표지가 없다', async () => {
    expect(await secretlintMarkers(repositoryRoot)).toEqual([])
  })

  it('표지가 없는 임시 저장소는 통과한다', async () => {
    const result = await inTrackedWorkspace(
      { 'docs/note.md': '# 메모\n본문.\n' },
      secretlintMarkers,
    )
    expect(result).toEqual([])
  })

  it.each(['', '-line', '-next-line'])(
    '문서·코드·셸 훅의 표지 계열 %s를 위반으로 본다',
    async (suffix) => {
      const files = {
        'docs/note.md': `<!-- ${secretlintMarker}${suffix} -->\n`,
        'scripts/lib/sample.ts': `// ${secretlintMarker}${suffix}\n`,
        '.husky/pre-commit': `# ${secretlintMarker}${suffix}\n`,
      }
      const result = await inTrackedWorkspace(files, secretlintMarkers)
      expect(result.toSorted()).toEqual(Object.keys(files).toSorted())
    },
  )

  it('승인된 제외 폴더의 표지는 검사하지 않는다', async () => {
    const files = Object.fromEntries(
      secretlintExcluded.map((root) => [`${root}/note.txt`, secretlintMarker]),
    )
    const result = await inTrackedWorkspace(files, secretlintMarkers)
    expect(result).toEqual([])
  })
})
