// 유지 관리 문서의 링크가 실재하는 파일·제목을 가리키는지 인용 API로 집행한다.
import assert from 'node:assert/strict'
import { prepareMarkdownCitationCheck } from '@sas/eslint-plugin-common-ts/core'
import { describe, expect, it } from 'vitest'

import {
  diagnosticsOf,
  inTrackedWorkspace,
  prepareScanRepository,
  scanComments,
} from '#harness/test-utils/commentScan'
import {
  formatRepositoryDiagnostics,
  indexNotice,
  repositoryRoot,
  selectTrackedPaths,
} from '#harness/test-utils/repositoryPolicy'

import type { WorkspaceFiles } from '#harness/test-utils/workspaceFiles'
import type { Diagnostic } from '@sas/eslint-plugin-common-ts/core'

const REPOSITORY_SCAN_TIMEOUT_MS = 120_000
const memoryDocuments = ['docs/memory/**/*.md']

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

describe('docs/memory 링크', () => {
  it(
    '추적 문서의 링크가 모두 실재하는 파일·제목을 가리킨다',
    async () => {
      const selected = await selectTrackedPaths(memoryDocuments)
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
