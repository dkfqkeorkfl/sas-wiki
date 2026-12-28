// 코드·설정·셸의 억제 주석을 공용 검사로 승인 장부와 대조한다.
import assert from 'node:assert/strict'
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
  return `// ${directive} -- sample; 진단 출력 경계를 확인한다.\nconsole.log(1)\n`
}

const suppressionProbe = 'eslint-disable-next-line no-console -- 진단 출력이 필요한 이유'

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
    ['훅 설정', 'lefthook.yml', `# ${suppressionProbe}\ntrue\n`],
    ['푸시 훅', '.lefthook/pre-push/verify.sh', `# ${suppressionProbe}\ntrue\n`],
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
        [file]: `// ${directive} -- protected; 보호 규칙의 금지를 확인한다.\nexport const value = 1\n`,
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
