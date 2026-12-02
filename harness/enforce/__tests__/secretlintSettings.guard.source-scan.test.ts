// 실제 Secretlint 설정(.secretlintrc.json·.secretlintignore)이 추적 파일 전체에서 비밀값을 실제로 잡는지
// 집행한다.
//   · 임시 작업공간에 실제 설정과 합성 토큰을 심은 파일을 두고 Secretlint 를 돌려, JSON 보고로 검출 여부를
//     본다. 합성 토큰은 저장소에 비밀 모양 문자열을 남기지 않도록 실행할 때 조립한다.
//   · 추적 파일 자리마다 토큰을 심어, 빠지는 자리가 서브모듈(gitlink)뿐인지 본다. 설치본은 커밋되므로
//     검사한다. 확장자·파일 이름·하위 폴더만 빼는 ignore 줄도 여기서 드러난다.
//   · 규칙은 추천 preset 하나를 그대로 쓴다. 규칙 항목의 allows·allowMessageIds·options·severity·preset
//     안 rules 는 검출을 줄이므로 두지 않는다. disabled: true 금지는 공용 텍스트 요구 조건(textRequirements
//     가드의 secretlint.rules.disabled)이 판정한다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { beforeAll, describe, expect, it } from 'vitest'

import {
  gitlinkPaths,
  indexNotice,
  readRepositoryJson,
  repositoryRoot,
  worktreeRepositoryFiles,
} from '#harness/test-utils/repositoryPolicy'
import {
  secretlintCatchesToken,
  secretlintConfigFile,
  secretlintIgnoreFile,
  secretlintReportedFiles,
} from '#harness/test-utils/secretlintCanary'
import { TOOL_TIMEOUT_MS } from '#harness/test-utils/toolWorkspace'
import { isPlainObject } from '#scripts/lib/schemaValidator'
import { assertObjectRecord } from '#scripts/test-utils/payloadBuilders'

import type { ToolConfig } from '#harness/test-utils/toolWorkspace'

// 저장소 secretlint 가 쓰는 검출 규칙 묶음이다. 카나리는 대표 토큰 하나만 심으므로 묶음을 다른 규칙으로
// 바꾸면 카나리 밖의 비밀 유형(AWS·개인키 등)이 빠져도 드러나지 않는다.
const recommendedPreset = '@secretlint/secretlint-rule-preset-recommend'
const githubRule = '@secretlint/secretlint-rule-github'

// 규칙 항목에 둘 수 있는 키. disabled 값은 공용 텍스트 요구 조건이 판정한다.
const ruleEntryKeys: ReadonlySet<string> = new Set(['id', 'disabled'])

// 작업공간이 설정으로 쓰는 자리라 카나리로 덮어쓰지 않는다. 루트는 다른 루트 파일이 대표한다.
const reservedFiles: ReadonlySet<string> = new Set([secretlintConfigFile, secretlintIgnoreFile])

function rulesOf(rc: ToolConfig): unknown[] {
  return Array.isArray(rc.rules) ? rc.rules : []
}

/** 추천 preset 을 그대로 쓰지 않거나 규칙 항목에 검출을 줄이는 키를 둔 자리. */
function ruleProblems(rc: ToolConfig): string[] {
  const rules = rulesOf(rc)
  const hasPreset = rules.some((rule) => isPlainObject(rule) && rule.id === recommendedPreset)
  const keys = rules.flatMap((rule, index) =>
    (isPlainObject(rule) ? Object.keys(rule) : [])
      .filter((key) => !ruleEntryKeys.has(key))
      .map((key) => `/rules/${String(index)}/${key}`),
  )
  return [...(hasPreset ? [] : [`/rules: ${recommendedPreset} 가 없다.`]), ...keys]
}

function withFirstRule(rc: ToolConfig, extra: ToolConfig): ToolConfig {
  const [first] = rulesOf(rc)
  assertObjectRecord(first)
  return { ...rc, rules: [{ ...first, ...extra }] }
}

/** 서브모듈마다 그 안에 둘 카나리 자리. */
function gitlinkTargets(): string[] {
  return gitlinkPaths().map((root) => path.posix.join(root, 'secretlintCanary.txt'))
}

describe('Secretlint 카나리', () => {
  let rc: ToolConfig
  let ignoreText = ''
  let ownedDir = ''
  let ownedTargets: string[] = []

  beforeAll(async () => {
    const value = readRepositoryJson(secretlintConfigFile)
    assertObjectRecord(value)
    rc = value
    ignoreText = readFileSync(path.join(repositoryRoot, secretlintIgnoreFile), 'utf8')
    const tracked = await worktreeRepositoryFiles()
    ownedTargets = tracked.filter((file) => !reservedFiles.has(file))
    ownedDir = path.posix.dirname(tracked.find((file) => file.startsWith('scripts/')) ?? '')
  })

  it('실제 설정의 Secretlint 가 소유 폴더의 합성 토큰을 잡는다', () => {
    expect(secretlintCatchesToken(rc, ignoreText, ownedDir)).toBe(true)
  })

  it('preset 을 뺀 설정은 합성 토큰을 놓친다', () => {
    expect(secretlintCatchesToken({ ...rc, rules: [] }, ignoreText, ownedDir)).toBe(false)
  })

  it('preset 안 GitHub 규칙의 메시지를 허용한 설정은 합성 토큰을 놓친다', () => {
    const nested = withFirstRule(rc, {
      rules: [{ id: githubRule, allowMessageIds: ['GITHUB_TOKEN'] }],
    })

    expect(secretlintCatchesToken(nested, ignoreText, ownedDir)).toBe(false)
  })

  it(
    '추적 파일 자리마다 심은 토큰을 모두 잡고 서브모듈 안의 토큰만 건너뛴다',
    () => {
      const submodule = gitlinkTargets()
      const reported = secretlintReportedFiles(rc, ignoreText, [...ownedTargets, ...submodule])

      expect(ownedTargets.length, indexNotice).toBeGreaterThan(0)
      expect(submodule.length).toBeGreaterThan(0)
      expect(ownedTargets.filter((file) => !reported.has(file))).toEqual([])
      expect(submodule.filter((file) => reported.has(file))).toEqual([])
    },
    TOOL_TIMEOUT_MS,
  )

  it(
    '확장자 하나(*.json)를 빼는 ignore 줄은 그 추적 파일들의 토큰을 놓친다',
    () => {
      const reported = secretlintReportedFiles(rc, `${ignoreText}\n*.json\n`, ownedTargets)
      const missed = ownedTargets.filter((file) => !reported.has(file))

      expect(missed.length).toBeGreaterThan(0)
      expect(missed.every((file) => file.endsWith('.json'))).toBe(true)
    },
    TOOL_TIMEOUT_MS,
  )
})

describe('Secretlint 규칙 설정', () => {
  it(
    '실제 설정은 추천 preset 을 쓰고 규칙 항목에 검출을 줄이는 키가 없다',
    changeDetectorTest({
      reason:
        '필수(시크릿 보호): 규칙 묶음 교체와 allows·allowMessageIds·options·severity·preset 안 rules 는 카나리가 심은 대표 토큰 밖의 비밀 유형 검출을 줄여도 드러나지 않는다. 공용 텍스트 요구 조건은 disabled 만 판정한다.',
    }),
    () => {
      const rc = readRepositoryJson(secretlintConfigFile)
      assertObjectRecord(rc)

      expect(ruleProblems(rc)).toEqual([])
    },
  )

  it('추천 preset 을 다른 규칙으로 바꾼 설정은 잡힌다', () => {
    expect(ruleProblems({ rules: [{ id: githubRule }] })).toEqual([
      `/rules: ${recommendedPreset} 가 없다.`,
    ])
  })

  it.each([
    ['allows', 'allows', ['/canary/']],
    ['allowMessageIds', 'allowMessageIds', ['AWSAccessKeyID']],
    ['options', 'options', { allows: ['/canary/'] }],
    ['severity', 'severity', 'info'],
    ['preset 안 rules', 'rules', [{ id: githubRule, allowMessageIds: ['GITHUB_TOKEN'] }]],
  ])('규칙 항목에 %s 를 더한 설정은 잡힌다', (_label, key, value) => {
    const rc = { rules: [{ id: recommendedPreset, [key]: value }] }

    expect(ruleProblems(rc)).toEqual([`/rules/0/${key}`])
  })
})
