import assert from 'node:assert/strict'
import {
  collectMarkdownBodyComments,
  collectSourceComments,
  forEachComment,
  prepareCommentRepository,
} from '@sas/eslint-plugin-common-ts/core'

import { installedPaths, repositoryRoot } from './repositoryPolicy.ts'
import { inWorkspaceAsync, runGitIn } from './toolWorkspace.ts'

import type { WorkspaceFiles } from './workspaceFiles.ts'
import type {
  CommentVisitor,
  Diagnostic,
  ValidationResult,
} from '@sas/eslint-plugin-common-ts/core'

type CommentRepository = Extract<
  Awaited<ReturnType<typeof prepareCommentRepository>>,
  { ok: true }
>['value']

/**
 * 주석 API가 현재 작업 폴더에서 읽은 인덱스를 재사용한다. 준비가 끝나면 작업 폴더를 되돌린다.
 * @sourceScan
 */
export async function prepareScanRepository(root = repositoryRoot): Promise<CommentRepository> {
  const previous = process.cwd()
  try {
    process.chdir(root)
    const repository = await prepareCommentRepository()
    assert.ok(repository.ok, JSON.stringify(repository))
    return repository.value
  } finally {
    process.chdir(previous)
  }
}

/**
 * 코드와 Markdown 수집기를 한 곳에 등록하고 읽기 실패를 정책 진단과 함께 보고한다.
 * @sourceScan
 */
export async function scanComments(
  repository: CommentRepository,
  include: readonly string[],
  visit: CommentVisitor,
): Promise<readonly Diagnostic[]> {
  const read = await forEachComment(
    {
      include,
      exclude: [...installedPaths, 'sas-devc'].map((root) => `${root}/**`),
      collectors: [
        { match: (file) => /\.(?:[cm]?[jt]s|[jt]sx)$/u.test(file), collect: collectSourceComments },
        { match: (file) => file.endsWith('.md'), collect: collectMarkdownBodyComments },
      ],
    },
    visit,
    repository,
  )
  return diagnosticsOf(read)
}

export function diagnosticsOf(result: ValidationResult<unknown>): readonly Diagnostic[] {
  return result.ok ? [] : result.diagnostics
}

/** 주어진 파일만 인덱스에 올린 임시 저장소에서 실제 검사 입력을 실행한다. */
export function inTrackedWorkspace<T>(
  files: WorkspaceFiles,
  act: (root: string) => Promise<T>,
): Promise<T> {
  return inWorkspaceAsync(files, (root) => {
    runGitIn(root, ['init', '--quiet'])
    runGitIn(root, ['add', '--', ...Object.keys(files)])
    return act(root)
  })
}
