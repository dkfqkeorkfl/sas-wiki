// 검사 도구를 임시 작업공간에서 저장소에 설치된 실행 파일로 돌리는 공통부다. 도구별 카나리 모듈이
// 작업공간에 설정과 카나리 파일을 두고 도구가 무엇을 보고하는지 관측할 때 쓴다.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { repositoryRoot } from './repositoryPolicy.ts'
import { writeWorkspaceFiles } from './workspaceFiles.ts'

import type { WorkspaceFiles } from './workspaceFiles.ts'

/** 도구 설정·출력을 파싱한 JSON 객체. */
export type ToolConfig = Record<string, unknown>

/** 도구 한 번 실행의 시간 상한. 카나리를 여러 번 돌리는 테스트는 이보다 긴 상한을 쓴다. */
export const TOOL_TIMEOUT_MS = 60_000

export interface ToolRun {
  status: number | null
  stdout: string
  stderr: string
}

export function runTool(name: string, args: readonly string[], cwd: string): ToolRun {
  const result = spawnSync(path.join(repositoryRoot, 'node_modules/.bin', name), args, {
    cwd,
    encoding: 'utf8',
    timeout: TOOL_TIMEOUT_MS,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  })
  assert.equal(result.error, undefined, `${name} 를 실행하지 못했다: ${String(result.error)}`)
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

/** 임시 저장소에서 Git 한 번의 시간 상한. */
const GIT_TIMEOUT_MS = 10_000

/** 임시 작업공간에서 Git 을 실행한다. 실패하면 명령과 stderr 를 담아 단언을 깨뜨린다. */
export function runGitIn(root: string, args: readonly string[]): void {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: GIT_TIMEOUT_MS })
  assert.equal(result.status, 0, `git ${args.join(' ')}\n${result.stderr}`)
}

export function inWorkspace<T>(files: WorkspaceFiles, act: (root: string) => T): T {
  const root = mkdtempSync(path.join(tmpdir(), 'wiki-settings-'))
  try {
    writeWorkspaceFiles(root, files)
    return act(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

export async function inWorkspaceAsync<T>(
  files: WorkspaceFiles,
  act: (root: string) => Promise<T>,
): Promise<T> {
  const root = mkdtempSync(path.join(tmpdir(), 'wiki-settings-'))
  try {
    writeWorkspaceFiles(root, files)
    return await act(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/** 설정 값 중 문자열 항목만. 배열이 아니면 빈 목록이다. */
export function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

export function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}
