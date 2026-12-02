// Prettier 와 tsc 가 sas-devc 설치본·서브모듈을 빼고 이 저장소의 소유 코드를 모두 보는지 집행한다.
//   · Prettier 는 실제 .prettierignore 로 getFileInfo 에 묻는다. 설치본·서브모듈은 그 아래 첫 추적 파일의
//     폴더에 둔 가상 파일로 묻고, 소유 코드는 추적 파일마다 묻는다. 무시 여부만 보므로 설정을 찾지 않는다
//     (찾으면 설치본 폴더의 Prettier 설정이 이 저장소에 없는 플러그인을 불러오다 실패한다).
//   · tsc 는 실제 tsconfig.json 을 TypeScript 로 해석한 파일 집합으로 본다. 설치본·서브모듈 아래 파일이
//     하나도 없고 소유 코드 파일은 모두 들어 있어야 한다.
//   · ignore 파일의 node_modules/ 줄과 tsconfig 의 exclude 선언은 공용 텍스트 요구 조건(textRequirements
//     가드의 prettier.ignoreFile·typescript.exclude)이 판정한다. 이 가드는 도구가 그 범위를 실제로 보는지를
//     본다.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { getFileInfo } from 'prettier'
import ts from 'typescript'
import { beforeAll, describe, expect, it } from 'vitest'

import { code } from '#eslint-config'
import {
  foreignPaths,
  indexNotice,
  isUnder,
  plantDirectory,
  repositoryRoot,
  selectOwnedPaths,
  worktreeRepositoryFiles,
  tsconfigFile,
} from '#harness/test-utils/repositoryPolicy'
import { inWorkspaceAsync } from '#harness/test-utils/toolWorkspace'
import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type { ToolConfig } from '#harness/test-utils/toolWorkspace'

const prettierIgnoreFile = '.prettierignore'

interface Scope {
  tracked: string[]
  owned: string[]
  foreign: string[]
}

async function prettierProblems(scope: Scope, ignorePath: string): Promise<string[]> {
  const foreign = scope.foreign.map((root) => ({
    file: path.posix.join(plantDirectory(root, scope.tracked), 'prettierCanary.ts'),
    ignored: true,
  }))
  const owned = scope.owned.map((file) => ({ file, ignored: false }))
  const problems: string[] = []
  for (const { file, ignored } of [...foreign, ...owned]) {
    const info = await getFileInfo(path.join(repositoryRoot, file), {
      ignorePath,
      resolveConfig: false,
    })
    if (info.ignored !== ignored) problems.push(`${file}: prettier ignored=${String(info.ignored)}`)
  }
  return problems
}

function readTsconfig(): ToolConfig {
  const text = readFileSync(path.join(repositoryRoot, tsconfigFile), 'utf8')
  const parsed = ts.parseConfigFileTextToJson(tsconfigFile, text)
  assert.equal(parsed.error, undefined, `${tsconfigFile} 을 읽지 못했다.`)
  const config: unknown = parsed.config
  assertObjectRecord(config)
  return config
}

function tscFileNames(tsconfig: ToolConfig): string[] {
  const parsed = ts.parseJsonConfigFileContent(tsconfig, ts.sys, repositoryRoot)
  assert.equal(parsed.errors.length, 0, 'tsconfig 를 해석하지 못했다.')
  return parsed.fileNames.map((file) =>
    path.relative(repositoryRoot, file).split(path.sep).join('/'),
  )
}

function tscProblems(scope: Scope, tsconfig: ToolConfig): string[] {
  const program = tscFileNames(tsconfig)
  const programSet = new Set(program)
  const included = program.filter((file) => scope.foreign.some((root) => isUnder(file, root)))
  const missing = scope.owned.filter((file) => !programSet.has(file))
  return [
    ...included.map((file) => `${file}: tsc 검사 대상이다.`),
    ...missing.map((file) => `${file}: tsc 검사 대상이 아니다.`),
  ]
}

function withoutKey(config: ToolConfig, key: string): ToolConfig {
  return Object.fromEntries(Object.entries(config).filter(([name]) => name !== key))
}

describe('Prettier·tsc 범위', () => {
  let scope: Scope

  beforeAll(async () => {
    scope = {
      tracked: await worktreeRepositoryFiles(),
      owned: await selectOwnedPaths(code),
      foreign: foreignPaths(),
    }
  })

  it('Prettier 는 설치본·서브모듈을 빼고 소유 코드는 모두 검사한다', async () => {
    const ignorePath = path.join(repositoryRoot, prettierIgnoreFile)

    expect(scope.owned.length, indexNotice).toBeGreaterThan(0)
    expect(await prettierProblems(scope, ignorePath)).toEqual([])
  })

  it('설치본 줄을 지운 Prettier 무시 파일은 범위 대조에서 실패한다', async () => {
    const problems = await inWorkspaceAsync({ prettierignore: 'node_modules/\n' }, (root) =>
      prettierProblems(scope, path.join(root, 'prettierignore')),
    )

    expect(problems).toHaveLength(scope.foreign.length)
  })

  it('tsc 는 설치본·서브모듈을 빼고 소유 코드는 모두 검사한다', () => {
    expect(tscProblems(scope, readTsconfig())).toEqual([])
  })

  it('exclude 를 지운 tsconfig 는 범위 대조에서 실패한다', () => {
    const weakened = withoutKey(readTsconfig(), 'exclude')

    expect(tscProblems(scope, weakened)).not.toEqual([])
  })
})
