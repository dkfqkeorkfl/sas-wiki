// docs/memory 문서의 링크가 실재하는 파일·제목을 가리키는지 공용 citations 검사로 집행한다.
// docs/memory 는 같은 내용을 한 파일에만 두고 다른 파일은 링크로 가리키므로, 대상 파일을 옮기거나
// 제목을 바꾸면 링크가 조용히 끊긴다. 금지 문구 검사는 하지 않고 인용 검사만 한다(patterns 비움).
// 공용 수집기는 Git 인덱스의 파일만 보므로, 끊긴 링크 사례는 문서를 인덱스에 올린 임시 저장소에서 검사한다.
import * as cli from '@sas/eslint-plugin-common-ts/cli'
import { describe, expect, it } from 'vitest'

import {
  formatRepositoryDiagnostics,
  indexNotice,
  repositoryRoot,
  selectTrackedPaths,
} from '#harness/test-utils/repositoryPolicy'
import { inWorkspaceAsync, runGitIn } from '#harness/test-utils/toolWorkspace'

import type { WorkspaceFiles } from '#harness/test-utils/workspaceFiles'

const REPOSITORY_SCAN_TIMEOUT_MS = 120_000

const memoryDocuments = ['docs/memory/**/*.md']

const memoryDocumentation = {
  documents: memoryDocuments,
  configComments: [],
  exclude: [],
  headingRoots: ['docs/memory'],
  patternIds: [],
}

function checkMemoryCitations(root: string): Promise<cli.CheckResult> {
  return cli.runCitationCheck({
    repoRoot: root,
    basePath: root,
    documentation: memoryDocumentation,
    patterns: [],
  })
}

/** 주어진 문서를 인덱스에 올린 임시 저장소에서 저장소와 같은 입력으로 인용 검사를 돈다. */
function checkProbeMemory(files: WorkspaceFiles): Promise<cli.CheckResult> {
  return inWorkspaceAsync(files, (root) => {
    runGitIn(root, ['init', '--quiet'])
    runGitIn(root, ['add', '--', ...Object.keys(files)])
    return checkMemoryCitations(root)
  })
}

const linkedNote = ['# 링크 대상', '', '## 남은 제약', '', '본문.', ''].join('\n')

function memoryIndex(...links: string[]): string {
  return ['# 색인', '', ...links.map((link) => `- ${link}`), ''].join('\n')
}

function diagnosticCodes(result: cli.CheckResult): string[] {
  return result.diagnostics.map(({ code }) => code)
}

describe('docs/memory 링크', () => {
  it(
    '추적 문서의 링크가 모두 실재하는 파일·제목을 가리킨다',
    async () => {
      const selected = await selectTrackedPaths(memoryDocuments)
      expect(selected.length, indexNotice).toBeGreaterThan(0)

      const result = await checkMemoryCitations(repositoryRoot)
      expect(result.status, formatRepositoryDiagnostics(result.diagnostics)).toBe('pass')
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

    expect(result.status, JSON.stringify(result.diagnostics)).toBe('pass')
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

    expect(result.status).toBe('violation')
    expect(diagnosticCodes(result)).toEqual([`common-ts/citations/${kind}`])
  })
})
