// 주석 금지 패턴을 실제 코드와 같은 수집기로 읽고 API가 패턴별 안내를 보고하는지 확인한다.
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import * as core from '@sas/eslint-plugin-common-ts/core'
import { beforeAll, describe, expect, it } from 'vitest'

import { code, tests } from '#eslint-config'
import {
  commentSources,
  diagnosticsOf,
  inTrackedWorkspace,
  prepareScanRepository,
  scanComments,
} from '#harness/test-utils/commentScan'
import { indexNotice, repositoryLinter, repositoryRoot } from '#harness/test-utils/repositoryPolicy'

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

async function checkComments(root: string) {
  const patterns = core.loadCommentPatterns({ additionalFile: projectPatternFile })
  assert.ok(patterns.ok, JSON.stringify(patterns))
  const repository = await prepareScanRepository(root)
  const diagnostics: core.Diagnostic[] = []
  const read = await scanComments(repository, commentSources, (input) => {
    diagnostics.push(
      ...diagnosticsOf(core.checkCommentPatterns({ ...input, patterns: patterns.value })),
    )
  })
  return [...read, ...diagnostics]
}

function checkProbeComments(sources: Readonly<Record<string, string>>) {
  return inTrackedWorkspace(sources, checkComments)
}

describe('주석 금지 패턴', () => {
  let cases: CommentCase[] = []
  let files: string[] = []

  beforeAll(async () => {
    const patterns = core.loadCommentPatterns({ additionalFile: projectPatternFile })
    assert.ok(patterns.ok, JSON.stringify(patterns))
    assert.ok(
      patterns.value.every(({ id }) => blockedComments[id] !== undefined),
      '설정 패턴마다 대표 주석이 있어야 한다.',
    )
    cases = patterns.value
      .map(({ id, message }) => ({ id, message, comment: blockedComments[id] }))
      .filter((entry): entry is CommentCase => entry.comment !== undefined)

    const tracked = await core.listWorktreeFiles({ repoRoot: repositoryRoot })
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

  it('추적 코드·설정·셸 주석이 공용·프로젝트 금지 패턴을 지킨다', async () => {
    const diagnostics = await checkComments(repositoryRoot)
    expect(diagnostics, JSON.stringify(diagnostics)).toEqual([])
  }, 120_000)

  it('대표 주석이 있는 설정 패턴과 제품·테스트 파일을 모두 찾는다', () => {
    expect(cases.length).toBeGreaterThan(0)
    expect(files, indexNotice).toHaveLength(3)
  })

  it('설정 패턴마다 대표 주석을 그 패턴의 안내로 보고한다', async () => {
    const sources = Object.fromEntries(
      files.map((file) => [
        file,
        cases.map(({ comment }) => comment).join('\n') + '\nexport const value = 1\n',
      ]),
    )
    const diagnostics = await checkProbeComments(sources)
    for (const file of files) {
      for (const [index, { id, message }] of cases.entries()) {
        expect(diagnostics, `${file}: ${id}`).toContainEqual(
          expect.objectContaining({
            code: 'common-ts/comments/forbidden',
            path: file,
            message,
            line: index + 1,
          }),
        )
      }
    }
  })

  it('배경을 지금 동작으로 적은 주석과 문자열 속 예시는 보고하지 않는다', async () => {
    const sources = Object.fromEntries(
      files.map((file) => [
        file,
        `${allowedComment}\nexport const examples = ${JSON.stringify(Object.values(blockedComments))}\n`,
      ]),
    )
    expect(await checkProbeComments(sources)).toEqual([])
  })

  it('여섯 형식의 금지 표현을 같은 정책으로 보고한다', async () => {
    const forbidden = 'parse.ts:12 의 분기를 따른다.'
    const sources = {
      'eslint.config.ts': `// ${forbidden}\nexport {}\n`,
      'tsconfig.probe.json': `// ${forbidden}\n{}\n`,
      '.github/workflows/probe.yml': `# ${forbidden}\nname: probe\n`,
      '.husky/pre-commit': `# ${forbidden}\ntrue\n`,
      'styles/probe.css': `/* ${forbidden} */\na {}\n`,
      'harness/guide.md': `${forbidden}\n`,
    }
    const diagnostics = await checkProbeComments(sources)
    expect(diagnostics).toHaveLength(Object.keys(sources).length)
    for (const file of Object.keys(sources)) {
      expect(diagnostics).toContainEqual(
        expect.objectContaining({ code: 'common-ts/comments/forbidden', path: file, line: 1 }),
      )
    }
  })
})
