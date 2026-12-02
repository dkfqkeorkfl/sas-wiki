// 유지 관리 문서의 링크가 실재하는 파일·제목을 가리키는지 인용 API로 집행한다.
import assert from 'node:assert/strict'
import {
  prepareCommentCitationCheck,
  prepareMarkdownCitationCheck,
} from '@sas/eslint-plugin-common-ts/core'
import { describe, expect, it } from 'vitest'

import {
  commentSources,
  diagnosticsOf,
  inTrackedWorkspace,
  prepareScanRepository,
  scanComments,
} from '#harness/test-utils/commentScan'
import {
  formatRepositoryDiagnostics,
  indexNotice,
  repositoryRoot,
  selectWorktreePaths,
} from '#harness/test-utils/repositoryPolicy'

import type { WorkspaceFiles } from '#harness/test-utils/workspaceFiles'
import type { Diagnostic } from '@sas/eslint-plugin-common-ts/core'

const REPOSITORY_SCAN_TIMEOUT_MS = 120_000
const memoryDocuments = ['docs/memory/**/*.md']

async function checkSourceCitations(root: string): Promise<Diagnostic[]> {
  const repository = await prepareScanRepository(root)
  const options = { headingRoots: ['docs', 'scripts', 'harness'] }
  const comments = await prepareCommentCitationCheck(options, repository)
  const markdown = await prepareMarkdownCitationCheck(options, repository)
  assert.ok(comments.ok, JSON.stringify(comments))
  assert.ok(markdown.ok, JSON.stringify(markdown))
  const diagnostics: Diagnostic[] = []
  const read = await scanComments(repository, commentSources, async (input) => {
    const check = input.file.endsWith('.md') ? markdown : comments
    diagnostics.push(...diagnosticsOf(await check.value(input)))
  })
  return [...read, ...diagnostics]
}

async function checkMemoryCitations(root: string): Promise<Diagnostic[]> {
  const repository = await prepareScanRepository(root)
  const prepared = await prepareMarkdownCitationCheck({ headingRoots: ['docs/memory'] }, repository)
  assert.ok(prepared.ok, JSON.stringify(prepared))
  const diagnostics: Diagnostic[] = []
  const read = await scanComments(repository, memoryDocuments, async (input) => {
    diagnostics.push(...diagnosticsOf(await prepared.value(input)))
  })
  return [...read, ...diagnostics]
}

function checkProbeMemory(files: WorkspaceFiles): Promise<Diagnostic[]> {
  return inTrackedWorkspace(files, checkMemoryCitations)
}

const linkedNote = ['# 링크 대상', '', '## 남은 제약', '', '본문.', ''].join('\n')

function memoryIndex(...links: string[]): string {
  return ['# 색인', '', ...links.map((link) => `- ${link}`), ''].join('\n')
}

function diagnosticCodes(diagnostics: readonly Diagnostic[]): string[] {
  return diagnostics.map(({ code }) => code)
}

describe('코드·설정·셸의 인용', () => {
  it(
    '추적 주석의 파일·선언·제목이 실재한다',
    async () => {
      const diagnostics = await checkSourceCitations(repositoryRoot)
      expect(diagnostics, formatRepositoryDiagnostics(diagnostics)).toEqual([])
    },
    REPOSITORY_SCAN_TIMEOUT_MS,
  )

  it('여섯 형식의 없는 인용을 보고하고 실재하는 대상을 받아들인다', async () => {
    const invalid = '@fileRef "./missing.ts"'
    const valid = '@headingRef "./guide.md#사용법"'
    const sources = {
      'harness/probe.ts': `// ${invalid}\n// ${valid}\nexport {}\n`,
      'harness/tsconfig.probe.json': `// ${invalid}\n// ${valid}\n{}\n`,
      'harness/probe.yaml': `# ${invalid}\n# ${valid}\nname: probe\n`,
      'harness/probe.sh': `# ${invalid}\n# ${valid}\ntrue\n`,
      'harness/probe.css': `/* ${invalid} */\n/* ${valid} */\na {}\n`,
      'harness/probe.md': '[없는 대상](missing.ts)\n\n[사용법](guide.md#사용법)\n',
    }
    await inTrackedWorkspace({ ...sources, 'harness/guide.md': '# 사용법\n' }, async (root) => {
      const diagnostics = await checkSourceCitations(root)
      expect(diagnostics).toHaveLength(Object.keys(sources).length)
      for (const file of Object.keys(sources)) {
        expect(diagnostics).toContainEqual(
          expect.objectContaining({
            code: 'common-ts/citations/missing-path',
            path: file,
            line: 1,
          }),
        )
      }
    })
  })
})

describe('docs/memory 링크', () => {
  it(
    '추적 문서의 링크가 모두 실재하는 파일·제목을 가리킨다',
    async () => {
      const selected = await selectWorktreePaths(memoryDocuments)
      expect(selected.length, indexNotice).toBeGreaterThan(0)

      const result = await checkMemoryCitations(repositoryRoot)
      expect(result, formatRepositoryDiagnostics(result)).toEqual([])
    },
    REPOSITORY_SCAN_TIMEOUT_MS,
  )

  it('실재하는 파일·제목·위키링크를 가리키면 통과한다', async () => {
    const result = await checkProbeMemory({
      'docs/memory/INDEX.md': memoryIndex(
        '[대상](follow-ups/note.md)',
        '[제목](<follow-ups/note.md#남은 제약>)',
        '[[note]]',
      ),
      'docs/memory/follow-ups/note.md': linkedNote,
    })

    expect(result).toEqual([])
  })

  it.each([
    ['없는 파일을 가리키는 링크', '[옮긴 문서](follow-ups/moved.md)', 'missing-path'],
    ['없는 제목을 가리키는 링크', '[바꾼 제목](<follow-ups/note.md#지난 제약>)', 'missing-heading'],
    ['없는 문서를 가리키는 위키링크', '[[moved-note]]', 'missing-path'],
  ])('%s를 위반으로 본다', async (_label, link, kind) => {
    const result = await checkProbeMemory({
      'docs/memory/INDEX.md': memoryIndex(link),
      'docs/memory/follow-ups/note.md': linkedNote,
    })

    expect(diagnosticCodes(result)).toEqual([`common-ts/citations/${kind}`])
  })
})
