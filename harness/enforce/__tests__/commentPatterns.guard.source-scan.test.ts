// 주석 금지 패턴(공용 기본 + 프로젝트 추가)이 실제 ESLint 설정을 거쳐 저장소 파일에 걸리는지 확인한다.
// 패턴 목록을 다시 적지 않는다. 설정이 읽는 패턴마다 그 패턴에 걸려야 하는 대표 주석이 있으면
// 제품 코드(scripts·harness)와 테스트 파일에서 lint 해 그 패턴의 안내가 보고되는지 본다.
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import * as core from '@sas/eslint-plugin-common-ts/core'
import { beforeAll, describe, expect, it } from 'vitest'

import { code, tests } from '#eslint-config'
import {
  indexNotice,
  lintWithRule,
  repositoryLinter,
  repositoryRoot,
} from '#harness/test-utils/repositoryPolicy'

const commentRule = 'common-ts/no-reference-patterns'
const projectPatternFile = pathToFileURL(
  path.join(repositoryRoot, 'harness/enforce/comment-restrictions.project.json'),
)

// 패턴 id 별로 걸려야 하는 대표 주석. 설정에 없는 id 의 예시는 건너뛴다.
const blockedComments: Readonly<Record<string, string>> = {
  'numeric-source-reference': '// parse.ts:12 의 분기를 따른다.',
  'temporary-doc-reference': '// docs/memory/ 의 결정을 따른다.',
  'work-history-reference': '// Phase 3 에서 바꾼 동작이다.',
  'temporary-doc-name': '// 배경은 plan.md 에 적었다.',
  'temporary-doc-word': '// 자세한 이유는 PRD 에 있다.',
  'tdd-section-reference': '// tdd.md § 4 를 따른다.',
  'norm-letter-reference': '// 규범 B 를 지킨다.',
  'jsdoc-type-annotation': '/** @param {string} name 문서 이름 */',
  'prettier-ignore': '// prettier-ignore',
}

const allowedComment = '// 이름 있는 선언을 따른다.'

interface CommentCase {
  id: string
  message: string
  comment: string
}

describe('주석 금지 패턴', () => {
  let cases: CommentCase[] = []
  let files: string[] = []

  beforeAll(async () => {
    const patterns = core.loadCommentPatterns({ additionalFile: projectPatternFile })
    assert.ok(patterns.ok, JSON.stringify(patterns))
    cases = patterns.value
      .map(({ id, message }) => ({ id, message, comment: blockedComments[id] }))
      .filter((entry): entry is CommentCase => entry.comment !== undefined)

    const tracked = await core.listTrackedFiles({ repoRoot: repositoryRoot })
    assert.ok(tracked.ok, JSON.stringify(tracked))
    const linter = repositoryLinter()
    const selected = core.selectPaths({ paths: tracked.value, include: code })
    const linted: string[] = []
    for (const file of selected) {
      if (!(await linter.isPathIgnored(file))) linted.push(file)
    }
    const isTest = (file: string) => core.selectPaths({ paths: [file], include: tests }).length > 0
    files = [
      linted.find((file) => file.startsWith('scripts/') && !isTest(file)),
      linted.find((file) => file.startsWith('harness/') && !isTest(file)),
      linted.find((file) => isTest(file)),
    ].filter((file): file is string => file !== undefined)
  }, 60_000)

  it('대표 주석이 있는 설정 패턴과 제품·테스트 파일을 모두 찾는다', () => {
    expect(cases.length).toBeGreaterThan(0)
    expect(files, indexNotice).toHaveLength(3)
  })

  it('설정 패턴마다 대표 주석을 그 패턴의 안내로 보고한다', async () => {
    for (const file of files) {
      for (const { id, message, comment } of cases) {
        const messages = await lintWithRule(
          commentRule,
          file,
          `${comment}\nexport const value = 1\n`,
        )
        expect(
          messages.some((entry) => entry.ruleId === commentRule && entry.message.includes(message)),
          `${file} 에서 ${id} 패턴이 보고되지 않았다: ${JSON.stringify(messages)}`,
        ).toBe(true)
      }
    }
  }, 60_000)

  it('배경을 지금 동작으로 적은 주석은 보고하지 않는다', async () => {
    for (const file of files) {
      const messages = await lintWithRule(
        commentRule,
        file,
        `${allowedComment}\nexport const value = 1\n`,
      )
      expect(messages, file).toEqual([])
    }
  }, 60_000)
})
