import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { listWorktreeFiles, selectPaths } from '@sas/eslint-plugin-common-ts/core'
import { ESLint } from 'eslint'

import eslintConfig from '#eslint-config'

/** 공용 검사기는 끝에 구분자가 없는 절대 경로를 저장소 루트로 받는다. */
export const repositoryRoot = path.resolve(fileURLToPath(new URL('../../', import.meta.url)))

/** 타입 검사 게이트가 쓰고 검사 범위 가드가 확인하는 tsconfig. */
export const tsconfigFile = 'tsconfig.json'

/**
 * sas-devc install.sh 가 이 저장소에 배치하는 폴더. 그 저장소가 품질을 검사하므로 이 저장소의 품질
 * 도구(ESLint·Knip·jscpd·Prettier·tsc)는 빼고, 커밋되므로 Secretlint 는 검사한다.
 */
export const installedPaths: readonly string[] = [
  '.claude',
  '.codex',
  '.devcontainer',
  'harness/common-hooks',
  'harness/common-scripts',
  'harness/common-ts',
]

const GIT_TIMEOUT_MS = 10_000

/** Git 인덱스의 서브모듈(gitlink) 경로. 별도 저장소라 이 저장소의 어떤 검사 도구도 보지 않는다. */
export function gitlinkPaths(): string[] {
  const result = spawnSync('git', ['-c', 'core.quotepath=false', 'ls-files', '--stage', '-z'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: GIT_TIMEOUT_MS,
  })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout
    .split('\0')
    .filter((entry) => entry.startsWith('160000 '))
    .map((entry) => entry.split('\t', 2)[1] ?? '')
    .toSorted()
}

/** 파일이 루트 경로 자체이거나 그 아래에 있는가. 루트 `.` 는 모든 파일을 담는다. */
export function isUnder(file: string, root: string): boolean {
  return root === '.' || file === root || file.startsWith(`${root}/`)
}

/** 이 저장소가 소유하지 않는 경로: sas-devc 설치본과 서브모듈. */
export function foreignPaths(): string[] {
  return [...installedPaths, ...gitlinkPaths()].toSorted()
}

/**
 * 루트 아래 첫 추적 파일의 폴더(추적 파일이 없으면 루트 자체). 도구에 묻는 가상 파일을 그 자리에 두면
 * 루트 전체가 아니라 하위 폴더만 빼는 설정도 드러난다.
 */
export function plantDirectory(root: string, tracked: readonly string[]): string {
  const first = tracked.filter((file) => file !== root && isUnder(file, root)).toSorted()[0]
  return first === undefined ? root : path.posix.dirname(first)
}

/**
 * 공용 수집기는 현재 작업 트리의 파일을 고른다. Git 이 무시하지 않는 미추적 파일도 포함하며,
 * 작업 트리에서 지운 추적 파일과 서브모듈·디렉터리는 제외한다.
 */
export const indexNotice = '공용 검사는 작업 트리 기준이며 Git 이 무시하지 않는 미추적 파일도 본다.'

export function formatRepositoryDiagnostics(diagnostics: unknown): string {
  return `${JSON.stringify(diagnostics)}\n${indexNotice}`
}

/**
 * 공용 검사기와 같은 방식으로 작업 트리에서 검사 범위에 해당하는 경로를 고른다.
 *
 * @sourceScan
 */
export async function selectWorktreePaths(include: readonly string[]): Promise<string[]> {
  const tracked = await listWorktreeFiles({ repoRoot: repositoryRoot })
  assert.ok(tracked.ok, JSON.stringify(tracked))
  return selectPaths({ paths: tracked.value, include })
}

/**
 * 검사 범위 패턴에 드는 작업 트리 파일 중 설치본·서브모듈 밖에 있는 이 저장소 소유 파일.
 *
 * @sourceScan
 */
export async function selectOwnedPaths(include: readonly string[]): Promise<string[]> {
  const foreign = foreignPaths()
  const selected = await selectWorktreePaths(include)
  return selected.filter((file) => foreign.every((root) => !isUnder(file, root))).toSorted()
}

/**
 * 작업 트리 파일 전체. 미추적 파일도 담고 서브모듈(gitlink)은 담지 않는다.
 *
 * @sourceScan
 */
export async function worktreeRepositoryFiles(): Promise<string[]> {
  const tracked = await listWorktreeFiles({ repoRoot: repositoryRoot })
  assert.ok(tracked.ok, JSON.stringify(tracked))
  return tracked.value
}

export function readRepositoryJson(file: string): unknown {
  return JSON.parse(readFileSync(path.join(repositoryRoot, file), 'utf8'))
}

/** 실제 ESLint 설정을 그대로 쓰는 host. 공용 검사와 lint 확인이 같은 설정을 본다. */
export function repositoryLinter(): ESLint {
  return new ESLint({ cwd: repositoryRoot, overrideConfigFile: true, overrideConfig: eslintConfig })
}
