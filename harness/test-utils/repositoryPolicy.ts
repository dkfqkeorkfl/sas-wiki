import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { listTrackedFiles, selectPaths } from '@sas/eslint-plugin-common-ts/core'
import { ESLint } from 'eslint'

import eslintConfig from '#eslint-config'

import type { Linter } from 'eslint'

/** 공용 검사기는 끝에 구분자가 없는 절대 경로를 저장소 루트로 받는다. */
export const repositoryRoot = path.resolve(fileURLToPath(new URL('../../', import.meta.url)))

/** 타입 검사 게이트가 쓰고 설정 약화 가드가 범위를 검사하는 tsconfig. */
export const tsconfigFile = 'tsconfig.json'

/**
 * 공용 수집기는 Git 인덱스에 있는 파일만 고른다. 아직 추가하지 않은 새 파일은 로컬에서 통과해도
 * 커밋·CI 에서 처음 검사되므로 실패 메시지마다 이 안내를 붙인다.
 */
export const indexNotice = '공용 검사는 Git 인덱스의 파일만 본다. 새 파일은 git add 뒤 검사된다.'

export function formatRepositoryDiagnostics(diagnostics: unknown): string {
  return `${JSON.stringify(diagnostics)}\n${indexNotice}`
}

/**
 * 공용 검사기와 같은 방식으로 Git 인덱스에서 검사 범위에 해당하는 경로를 고른다.
 *
 * @sourceScan
 */
export async function selectTrackedPaths(include: readonly string[]): Promise<string[]> {
  const tracked = await listTrackedFiles({ repoRoot: repositoryRoot })
  assert.ok(tracked.ok, JSON.stringify(tracked))
  return selectPaths({ paths: tracked.value, include })
}

export function readRepositoryJson(file: string): unknown {
  return JSON.parse(readFileSync(path.join(repositoryRoot, file), 'utf8'))
}

/** 실제 ESLint 설정을 그대로 쓰는 host. 공용 검사와 lint 확인이 같은 설정을 본다. */
export function repositoryLinter(): ESLint {
  return new ESLint({ cwd: repositoryRoot, overrideConfigFile: true, overrideConfig: eslintConfig })
}

/**
 * 실제 설정에서 규칙 하나만 돌려 주어진 소스를 저장소 안 경로로 lint 한다. 타입 정보가 필요 없는
 * 규칙만 확인하므로 type-aware 파서 초기화는 끈다. 경로는 실제로 없는 파일이어도 된다.
 */
export async function lintWithRule(
  ruleId: string,
  file: string,
  source: string,
): Promise<Linter.LintMessage[]> {
  const linter = new ESLint({
    cwd: repositoryRoot,
    overrideConfigFile: true,
    overrideConfig: [
      ...eslintConfig,
      { languageOptions: { parserOptions: { projectService: false, project: false } } },
    ],
    ruleFilter: (rule) => rule.ruleId === ruleId,
  })
  const results = await linter.lintText(source, { filePath: path.join(repositoryRoot, file) })
  return results.flatMap(({ messages }) => messages)
}
