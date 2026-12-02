// secretlint 를 주어진 설정·ignore 로 임시 작업공간에서 돌려, 심은 합성 토큰을 보고하는지 관측한다.
import assert from 'node:assert/strict'
import { symlinkSync } from 'node:fs'
import path from 'node:path'

import { isPlainObject } from '#scripts/lib/schemaValidator'

import { repositoryRoot } from './repositoryPolicy.ts'
import { inWorkspace, runTool, textOf } from './toolWorkspace.ts'

import type { ToolConfig } from './toolWorkspace.ts'
import type { WorkspaceFiles } from './workspaceFiles.ts'

export const secretlintConfigFile = '.secretlintrc.json'
export const secretlintIgnoreFile = '.secretlintignore'

/** 저장소에 비밀 모양 문자열을 남기지 않도록 실행할 때 조립한다. */
function syntheticToken(): string {
  return `${['gh', 'p_'].join('')}0123456789abcdefghijklmnopqrstuvwxyz`
}

function hasMessages(entry: ToolConfig): boolean {
  return Array.isArray(entry.messages) && entry.messages.length > 0
}

function secretlintReported(root: string, stdout: string): Set<string> {
  const parsed: unknown = JSON.parse(stdout)
  assert.ok(Array.isArray(parsed), 'secretlint JSON 출력이 배열이 아니다.')
  const entries: unknown[] = parsed
  const files = entries
    .filter((entry): entry is ToolConfig => isPlainObject(entry) && hasMessages(entry))
    .map((entry) => path.relative(root, textOf(entry.filePath)).split(path.sep).join('/'))
  return new Set(files)
}

function runSecretlint(rc: ToolConfig, ignoreText: string, files: WorkspaceFiles) {
  const workspace = {
    [secretlintConfigFile]: `${JSON.stringify(rc)}\n`,
    [secretlintIgnoreFile]: ignoreText,
    ...files,
  }
  return inWorkspace(workspace, (root) => {
    // preset 규칙 패키지를 설정 파일 위치에서 찾으므로 저장소의 의존성을 잇는다.
    symlinkSync(path.join(repositoryRoot, 'node_modules'), path.join(root, 'node_modules'), 'dir')
    const run = runTool('secretlint', ['--format', 'json', '--maskSecrets', '**/*'], root)
    assert.ok(run.status === 0 || run.status === 1, `secretlint 실행 오류(${String(run.status)})`)
    return { status: run.status, reported: secretlintReported(root, run.stdout) }
  })
}

/** 파일마다 합성 토큰을 심고, secretlint 가 보고한 파일을 돌려준다. */
export function secretlintReportedFiles(
  rc: ToolConfig,
  ignoreText: string,
  files: readonly string[],
): Set<string> {
  const planted = Object.fromEntries(files.map((file) => [file, `canary=${syntheticToken()}\n`]))
  return runSecretlint(rc, ignoreText, planted).reported
}

export function secretlintCatchesToken(rc: ToolConfig, ignoreText: string, dir: string): boolean {
  const file = path.posix.join(dir, 'secretlintCanaryToken.txt')
  const run = runSecretlint(rc, ignoreText, { [file]: `canary=${syntheticToken()}\n` })
  return run.status === 1 && run.reported.has(file)
}
