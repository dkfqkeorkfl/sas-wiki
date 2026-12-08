import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { defineGitRunner } from '#scripts/lib/git'
import { loadSchema, validateItem } from '#scripts/lib/schemaValidator'
import { parseObjectJson } from '#scripts/test-utils/payloadBuilders'
import { cleanup, commit, git, initVault, makeOut, writeDoc } from '#scripts/test-utils/tmpGitVault'
import { inspectVault } from '../documentIntegrity.ts'

const sourcePath = 'wiki/concept/source.md'
const sourceId = '0192a000-0000-7000-8000-0000000000aa'
const aId = '0192b000-0000-7000-8000-0000000000bb'
const disabledId = '0192c000-0000-7000-8000-0000000000cc'
const tmpDirs: string[] = []
const koreanMessage: unknown = expect.stringMatching(/\p{Script=Hangul}/u)
const reportSchema = loadSchema(
  fileURLToPath(
    new URL('../../../scripts/schema/wiki-validation-report.schema.json', import.meta.url),
  ),
)

afterEach(() => {
  cleanup(...tmpDirs.splice(0))
})

function seedVault(body: string) {
  const vault = initVault()
  tmpDirs.push(vault)
  writeDoc(vault, 'concept/source', { body, id: sourceId })
  writeDoc(vault, 'concept/a', { body: '## 전망\n\n대상 문서다.\n', id: aId })
  writeDoc(vault, 'tech/disabled', { status: 'disable', id: disabledId })
  commit(vault, 'chore: 문서 생성')
  return vault
}

function inspectAndReadReports(vault: string, env: 'dev' | 'prod' = 'dev') {
  const reportDir = makeOut()
  tmpDirs.push(reportDir)
  let failure: unknown
  try {
    inspectVault({ env, reportDir, vault })
  } catch (error) {
    failure = error
  }
  const json = parseObjectJson(
    readFileSync(path.join(reportDir, `wiki-validation-report.${env}.json`), 'utf8'),
  )
  const text = readFileSync(path.join(reportDir, `wiki-validation-report.${env}.txt`), 'utf8')
  return { failure, json, text }
}

describe('실제 문서 검사에서 표준 링크와 제목을 집행한다', () => {
  it('정확한 상대 경로와 자기 제목, 비활성 문서, 외부 https를 허용한다', () => {
    const vault = seedVault(
      '## 개요\n\n[대상](a.md) [제목](a.md#전망) [자기 제목](#개요) ' +
        '[비활성](../tech/disabled.md) [외부](https://example.com/a?q=1#b)\n',
    )
    // 다른 폴더에 파일명이 같은 문서가 있어도 각 상대 경로는 정확한 대상을 가리킨다.
    writeDoc(vault, 'tech/a', {
      body: '## 구조\n\n다른 폴더의 동명 문서다.\n',
      id: '0192d000-0000-7000-8000-0000000000dd',
    })
    commit(vault, 'chore: 동명 문서 생성')

    const result = inspectAndReadReports(vault)
    expect({ failure: result.failure, diagnostics: result.json.diagnostics }).toEqual({
      failure: undefined,
      diagnostics: [],
    })
  })

  it.each([
    { name: '위키링크 잔존', body: '## 개요\n\n[[a]]\n', code: 'WIKILINK_REMAINS', line: 10 },
    {
      name: '금지 스킴',
      body: '## 개요\n\n[글](javascript:x)\n',
      code: 'LINK_SCHEME_INVALID',
      line: 10,
      destination: 'javascript:x',
    },
    {
      name: '내부 쿼리',
      body: '## 개요\n\n[글](a.md?x=1)\n',
      code: 'LINK_DESTINATION_INVALID',
      line: 10,
      destination: 'a.md?x=1',
    },
    {
      name: '빈 fragment',
      body: '## 개요\n\n[글](a.md#)\n',
      code: 'LINK_DESTINATION_INVALID',
      line: 10,
      destination: 'a.md#',
    },
    {
      name: '없는 문서',
      body: '## 개요\n\n[글](missing.md)\n',
      code: 'LINK_TARGET_MISSING',
      line: 10,
      destination: 'missing.md',
    },
    {
      name: '다른 문서의 없는 앵커',
      body: '## 개요\n\n[정상](a.md#전망) [글](a.md#없는-제목)\n',
      code: 'LINK_ANCHOR_MISSING',
      line: 10,
      destination: 'a.md#없는-제목',
    },
    {
      name: '같은 문서의 없는 앵커',
      body: '## 개요\n\n[정상](#개요) [글](#없는-제목)\n',
      code: 'LINK_ANCHOR_MISSING',
      line: 10,
      destination: '#없는-제목',
    },
    { name: '본문 h1', body: '# 큰 제목\n', code: 'HEADING_H1', line: 8 },
    {
      name: '중복 제목 id',
      body: '## 개요\n\n### 개요\n',
      code: 'HEADING_ID_DUPLICATE',
      line: 10,
    },
    { name: '빈 제목 id', body: '## ★\n', code: 'HEADING_ID_EMPTY', line: 8 },
  ])('$name 위반으로 실패하기 전에 리포트에 원문 위치와 사유를 쓴다', (fixture) => {
    const { failure, json, text } = inspectAndReadReports(seedVault(fixture.body))
    const { code, line, destination } = fixture

    expect({ failed: failure instanceof Error, diagnostics: json.diagnostics }).toEqual({
      failed: true,
      diagnostics: [
        {
          path: 'wiki/concept/source.md',
          line,
          code,
          message: koreanMessage,
          ...(destination !== undefined && { destination }),
        },
      ],
    })
    expect(validateItem(json, reportSchema, '$')).toEqual([])
    const location = `${sourcePath}:${String(line)}`
    const expectedLocation = destination === undefined ? location : `${location} → ${destination} (`
    expect(text).toContain(expectedLocation)
  })

  it('디코딩한 앵커에 개행이 있어도 텍스트 리포트의 진단은 한 줄이다', () => {
    const vault = seedVault('## 개요\n\n[글](a.md#없는%0A앵커)\n')
    const { text } = inspectAndReadReports(vault)

    const diagnosticLines = text.split('\n').filter((line) => line.includes('LINK_ANCHOR_MISSING'))
    expect(diagnosticLines).toEqual([expect.stringContaining('없는\\n앵커')])
  })

  it('리포트 전달 경로가 없으면 정책 오류에 링크의 위치와 목적지와 사유가 남는다', () => {
    const vault = makeOut()
    tmpDirs.push(vault)
    writeDoc(vault, 'concept/source', { body: '## 개요\n\n[글](missing.md)\n', id: sourceId })
    const sha = 'a'.repeat(40)
    const runGit = defineGitRunner((args) => {
      if (args.includes('--follow')) {
        return [sha, '\t2026-05-01T01:00:00+00:00\n\nA\t', sourcePath, '\n'].join('')
      }
      return args.includes('--verify') ? sha : ''
    })

    expect(() => inspectVault({ vault, runGit })).toThrow(
      /wiki\/concept\/source\.md:10 → missing\.md \(\p{Script=Hangul}[^\n]+\)/u,
    )
    const reported: string[] = []
    expect(() =>
      inspectVault({
        vault,
        runGit,
        onReport(report) {
          const diagnostics = report.diagnostics ?? []
          for (const { code } of diagnostics) reported.push(code)
        },
      }),
    ).toThrow(new Error('문서 본문·링크 위반 1건을 발견했습니다.'))
    expect(reported).toEqual(['LINK_TARGET_MISSING'])
  })

  it('같은 파일명이 다른 폴더에 있어도 현재 폴더의 없는 대상은 실패한다', () => {
    const vault = seedVault('## 개요\n\n[글](elsewhere.md)\n')
    writeDoc(vault, 'tech/elsewhere', { id: '0192e000-0000-7000-8000-0000000000ee' })
    commit(vault, 'chore: 다른 폴더에 문서 생성')

    const { failure, json } = inspectAndReadReports(vault)
    expect({ failed: failure instanceof Error, diagnostics: json.diagnostics }).toEqual({
      failed: true,
      diagnostics: [
        {
          path: 'wiki/concept/source.md',
          line: 10,
          code: 'LINK_TARGET_MISSING',
          message: koreanMessage,
          destination: 'elsewhere.md',
        },
      ],
    })
  })
})

describe('문서 검사 환경과 게이트 우선순위', () => {
  it('공개 문서에서 draft를 가리키면 dev에서 통과하고 prod에서 대상 누락이 된다', () => {
    const vault = seedVault('## 개요\n\n[초안](../dev/draft.md)\n')
    writeDoc(vault, 'dev/draft', { id: '0192d000-0000-7000-8000-0000000000dd' })
    commit(vault, 'chore: 초안 생성')

    const dev = inspectAndReadReports(vault, 'dev')
    const prod = inspectAndReadReports(vault, 'prod')
    expect({
      dev: { failure: dev.failure, diagnostics: dev.json.diagnostics },
      prod: { failed: prod.failure instanceof Error, diagnostics: prod.json.diagnostics },
    }).toEqual({
      dev: { failure: undefined, diagnostics: [] },
      prod: {
        failed: true,
        diagnostics: [
          {
            path: 'wiki/concept/source.md',
            line: 10,
            code: 'LINK_TARGET_MISSING',
            message: koreanMessage,
            destination: '../dev/draft.md',
          },
        ],
      },
    })
  })

  it('draft 안의 잘못된 링크는 dev에서 실패하고 prod에서는 검사하지 않는다', () => {
    const vault = seedVault('## 개요\n\n[정상](a.md)\n')
    writeDoc(vault, 'dev/draft', {
      body: '## 초안\n\n[누락](missing.md)\n',
      id: '0192d000-0000-7000-8000-0000000000dd',
    })
    commit(vault, 'chore: 초안 생성')

    const dev = inspectAndReadReports(vault, 'dev')
    const prod = inspectAndReadReports(vault, 'prod')
    expect({
      dev: { failed: dev.failure instanceof Error, diagnostics: dev.json.diagnostics },
      prod: { failure: prod.failure, diagnostics: prod.json.diagnostics },
    }).toEqual({
      dev: {
        failed: true,
        diagnostics: [
          {
            path: 'wiki/dev/draft.md',
            line: 10,
            code: 'LINK_TARGET_MISSING',
            message: koreanMessage,
            destination: 'missing.md',
          },
        ],
      },
      prod: { failure: undefined, diagnostics: [] },
    })
  })

  it('커밋 규약과 링크를 동시에 위반하면 링크를 리포트에 쓰고 커밋 규약으로 먼저 실패한다', () => {
    const vault = seedVault('## 개요\n\n[글](missing.md)\n')
    git(vault, ['rm', '-q', 'wiki/concept/a.md'])
    writeDoc(vault, 'tech/new', {
      body: '## 역사\n\n다른 문서와 겹치지 않는 새 문서다. 세대별 반도체 공정과 공급망을 따로 정리한다.\n',
      id: '0192d000-0000-7000-8000-0000000000dd',
    })
    commit(vault, 'chore: 문서 추가와 삭제')

    const { failure, json } = inspectAndReadReports(vault)
    expect({
      conventionFailed: failure instanceof Error && failure.message.includes('컨벤션 위반'),
      diagnostics: json.diagnostics,
    }).toEqual({
      conventionFailed: true,
      diagnostics: [
        {
          path: 'wiki/concept/source.md',
          line: 10,
          code: 'LINK_TARGET_MISSING',
          message: koreanMessage,
          destination: 'missing.md',
        },
      ],
    })
  })
})
