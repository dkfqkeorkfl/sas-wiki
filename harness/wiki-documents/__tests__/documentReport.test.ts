import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { loadSchema, validateItem } from '#scripts/lib/schemaValidator'
import { cleanup, commit, initVault, makeOut, writeDoc } from '#scripts/test-utils/tmpGitVault'
import { inspectVault } from '../documentIntegrity.ts'
import type { InspectionReportResult } from '../documentIntegrity.ts'
import { buildReport, formatReportDiagnostic, writeReport } from '../documentReport.ts'
import type { DocumentReport } from '../documentReport.ts'
import {
  assertError,
  assertObjectArray,
  assertObjectRecord,
  assertString,
  parseObjectJson,
} from '#scripts/test-utils/payloadBuilders'

interface ReportObservation {
  payload: DocumentReport
  write: InspectionReportResult
}

const schema = loadSchema(
  fileURLToPath(
    new URL('../../../scripts/schema/wiki-validation-report.schema.json', import.meta.url),
  ),
)
const id = '0192a000-0000-7000-8000-0000000000aa'
// 합성 토큰을 실행할 때 조립하는 Secretlint 가드와 같은 방식으로 사용자 정보를 만든다.
const demoUserInfo = ['demo', 'mock'].join(':')
const readerUserInfo = ['reader', 'mock'].join(':')

it('진단 한 줄에서 제어 문자를 보이게 하고 URL 사용자 정보를 가린다', () => {
  const line = formatReportDiagnostic({
    code: 'LINK_DESTINATION_INVALID',
    path: 'wiki/example.md',
    line: 9,
    destination: `https://${demoUserInfo}@example.test/path?q=keep`,
    message: '대상\r\n\t\u{1B}\u{7F}\u{85} https://another@docs.test/ 에 연결할 수 없다',
  })

  expect(line).toBe(
    '- LINK_DESTINATION_INVALID wiki/example.md:9 → https://example.test/path?q=keep ' +
      '(대상\\r\\n\\t\\u001b\\u007f\\u0085 https://docs.test/ 에 연결할 수 없다)',
  )
})

it('가드 콘솔에 환경·위치·목적지·사유·코드를 한 줄로 표시한다', () => {
  const line = formatReportDiagnostic(
    {
      code: 'LINK_DESTINATION_INVALID',
      path: 'wiki/concept/source.md',
      line: 9,
      destination: `<a\nhref="https://${demoUserInfo}@example.test/">`,
      message: 'HTML 링크를\r\n쓸 수 없다',
    },
    'prod',
  )

  expect(line).toBe(
    'env=prod wiki/concept/source.md:9 → <a\\nhref="https://example.test/"> ' +
      '(HTML 링크를\\r\\n쓸 수 없다) LINK_DESTINATION_INVALID',
  )
})

it('JSON과 TXT의 링크 목적지와 사유에 URL 사용자 정보를 남기지 않는다', () => {
  const dir = makeOut()
  try {
    const report = buildReport({
      diagnostics: [
        {
          code: 'LINK_DESTINATION_INVALID',
          path: 'wiki/example.md',
          line: 9,
          destination: `<a href="https://${demoUserInfo}@example.test/?q=keep">`,
          message: `대상 ftp://${readerUserInfo}@docs.test/manual 을 확인한다`,
        },
      ],
      env: 'dev',
      excluded: [],
      sourceCommit: null,
      total: 1,
    })
    const { jsonPath, txtPath } = writeReport({ dir, env: 'dev', report })
    assertString(jsonPath)
    assertString(txtPath)
    const json = parseObjectJson(readFileSync(jsonPath, 'utf8'))
    const text = readFileSync(txtPath, 'utf8')

    expect(json.diagnostics).toEqual([
      {
        code: 'LINK_DESTINATION_INVALID',
        path: 'wiki/example.md',
        line: 9,
        destination: '<a href="https://example.test/?q=keep">',
        message: '대상 ftp://docs.test/manual 을 확인한다',
      },
    ])
    expect(text).toContain(
      'wiki/example.md:9 → <a href="https://example.test/?q=keep"> (대상 ftp://docs.test/manual 을 확인한다)',
    )
  } finally {
    cleanup(dir)
  }
})

it('스킴 없는 URL도 가리고 경로와 쿼리와 fragment는 그대로 둔다', () => {
  const line = formatReportDiagnostic({
    code: 'LINK_DESTINATION_INVALID',
    path: 'wiki/example.md',
    line: 3,
    destination: `//${demoUserInfo}@example.test/path@keep?q=//inner@host.test#keep@fragment`,
    message: '다른 목적지를 사용한다',
  })

  expect(line).toBe(
    '- LINK_DESTINATION_INVALID wiki/example.md:3 → ' +
      '//example.test/path@keep?q=//inner@host.test#keep@fragment (다른 목적지를 사용한다)',
  )
})

it.each([
  {
    name: '작은따옴표가 든 사용자 정보',
    source: `https://${["o'brien", 'pw'].join(':')}@host.test`,
    expected: 'https://host.test',
  },
  {
    name: '토큰 맨 앞의 스킴 없는 URL',
    source: `//${demoUserInfo}@host.test`,
    expected: '//host.test',
  },
  {
    name: '작은따옴표 HTML 속성의 URL',
    source: `<a href='https://${demoUserInfo}@host.test/q'>`,
    expected: "<a href='https://host.test/q'>",
  },
  {
    name: '큰따옴표 HTML 속성의 URL',
    source: `<a href="https://${["o'brien", 'pw'].join(':')}@host.test/q">`,
    expected: '<a href="https://host.test/q">',
  },
  {
    name: '따옴표 없는 HTML 속성의 URL',
    source: `<a href=//${demoUserInfo}@host.test/q>`,
    expected: '<a href=//host.test/q>',
  },
  {
    name: '등호 앞에 공백이 있는 HTML 속성의 URL',
    source: `<a href =//${demoUserInfo}@host.test/q>`,
    expected: '<a href =//host.test/q>',
  },
  {
    name: '등호 앞에 공백이 있는 HTML 속성의 스킴 URL',
    source: `<a href =https://${demoUserInfo}@host.test/q>`,
    expected: '<a href =https://host.test/q>',
  },
  {
    name: '상대 경로의 이중 슬래시',
    source: 'folder//preview@team.md',
    expected: 'folder//preview@team.md',
  },
  {
    name: '상대 목적지의 쿼리 값',
    source: 'draft.md?next=//preview@docs.test',
    expected: 'draft.md?next=//preview@docs.test',
  },
])('$name 항목은 URL의 사용자 정보만 가린다', ({ source, expected }) => {
  const line = formatReportDiagnostic({
    code: 'LINK_DESTINATION_INVALID',
    path: 'wiki/example.md',
    line: 3,
    destination: source,
    message: '다른 목적지를 사용한다',
  })

  expect(line).toBe(
    `- LINK_DESTINATION_INVALID wiki/example.md:3 → ${expected} (다른 목적지를 사용한다)`,
  )
})

it('URL 없는 긴 단어를 한 줄에 그대로 출력한다', () => {
  const word = 'x'.repeat(250_000)
  const line = formatReportDiagnostic({
    code: 'HEADING_ID_EMPTY',
    path: 'wiki/example.md',
    line: 3,
    message: word,
  })

  expect(line).toBe(`- HEADING_ID_EMPTY wiki/example.md:3 (${word})`)
})

describe('문서 집행 보고와 실패 관측', () => {
  it.each(['dev', 'prod'] as const)(
    '%s의 JSON/TXT가 같은 커밋·총계를 담고 스키마를 지킨다',
    (env) => {
      const vault = initVault(),
        reportDir = makeOut()
      try {
        writeDoc(vault, 'concept/문서', { id })
        const sha = commit(vault, 'chore: 문서 생성')
        let observed: DocumentReport | undefined
        const result = inspectVault({
          vault,
          env,
          reportDir,
          onReport(report) {
            observed = report
          },
        })
        assertString(result.report.jsonPath)
        assertString(result.report.txtPath)
        const report = parseObjectJson(readFileSync(result.report.jsonPath, 'utf8'))
        const text = readFileSync(result.report.txtPath, 'utf8')
        expect(path.basename(result.report.jsonPath)).toBe(`wiki-validation-report.${env}.json`)
        expect(path.basename(result.report.txtPath)).toBe(`wiki-validation-report.${env}.txt`)
        expect(validateItem(report, schema)).toEqual([])
        expect(report).toEqual(observed)
        expect(report.sourceCommit).toBe(sha)
        expect(text).toContain(sha)
        expect(text).toContain('total=1 included=1 excluded=0')
        expect(result.summary.sourceCommit).toBe(sha)
        expect(existsSync(path.join(vault, 'cache'))).toBe(false)
      } finally {
        cleanup(vault, reportDir)
      }
    },
  )

  it('보고 경로가 없으면 파일을 만들지 않으면서 같은 사실을 알린다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'concept/문서', { id })
      commit(vault, 'chore: 문서 생성')
      let observed: DocumentReport | undefined
      const { report } = inspectVault({
        vault,
        env: 'dev',
        onReport(value) {
          observed = value
        },
      })
      expect(report).toEqual({ error: null, jsonPath: null, txtPath: null })
      assertObjectRecord(observed)
      expect(observed.summary).toEqual({ total: 1, included: 1, excluded: 0 })
      expect(existsSync(path.join(vault, 'logs'))).toBe(false)
    } finally {
      cleanup(vault)
    }
  })

  it.each([false, true])(
    '쓰기 실패는 성공이 되지 않고 정책 동시 실패($0)도 관측된다',
    (duplicate) => {
      const vault = initVault(),
        out = makeOut()
      try {
        writeDoc(vault, 'concept/문서', { id })
        if (duplicate) writeDoc(vault, 'concept/복사', { id })
        commit(vault, 'chore: 문서 생성')
        const blocker = path.join(out, 'file')
        writeFileSync(blocker, 'directory blocker')
        let observed: ReportObservation | undefined
        let detail: unknown
        expect(() => {
          try {
            inspectVault({
              vault,
              env: 'dev',
              reportDir: path.join(blocker, 'logs'),
              onReport(payload, write) {
                observed = { payload, write }
              },
            })
          } catch (error) {
            assertError(error)
            detail = error.message
            throw error
          }
        }).toThrow(/리포트 쓰기 실패/)
        assertObjectRecord(observed)
        expect(observed.write.error).toBeTruthy()
        expect(detail).toContain(observed.write.error)
        expect(observed.payload.summary.excluded).toBe(duplicate ? 2 : 0)
        expect(detail).toContain(duplicate ? 'DUPLICATE_ID' : observed.write.error)
      } finally {
        cleanup(vault, out)
      }
    },
  )

  it('정책 실패와 보고서 쓰기 실패가 함께 나면 원래 정책 오류를 Error.cause 로 남긴다', () => {
    const vault = initVault(),
      out = makeOut()
    try {
      writeDoc(vault, 'concept/문서', { id })
      writeDoc(vault, 'concept/복사', { id })
      commit(vault, 'chore: 문서 생성')
      const blocker = path.join(out, 'file')
      writeFileSync(blocker, 'directory blocker')
      let thrown: unknown
      try {
        inspectVault({ vault, env: 'dev', reportDir: path.join(blocker, 'logs') })
      } catch (error) {
        thrown = error
      }

      assertError(thrown)
      expect(thrown.message).toMatch(/리포트 쓰기 실패/u)
      assertError(thrown.cause)
      expect(thrown.cause.message).toMatch(/DUPLICATE_ID/u)
      expect(thrown.cause.message).not.toMatch(/리포트 쓰기 실패/u)
    } finally {
      cleanup(vault, out)
    }
  })

  it('정책 실패 전 제외와 참조의 진단을 파일과 관측 채널에 남긴다', () => {
    const vault = initVault(),
      reportDir = makeOut()
    try {
      writeDoc(vault, 'concept/문서', { id })
      writeDoc(vault, 'concept/복사', { id })
      commit(vault, 'chore: 문서 생성')
      let observed: DocumentReport | undefined
      expect(() =>
        inspectVault({
          vault,
          env: 'dev',
          reportDir,
          onReport(value) {
            observed = value
          },
        }),
      ).toThrow(/DUPLICATE_ID/)
      const saved = parseObjectJson(
        readFileSync(path.join(reportDir, 'wiki-validation-report.dev.json'), 'utf8'),
      )
      expect(saved).toEqual(observed)
      assertObjectArray(saved.excluded)
      expect(
        saved.excluded
          .map((entry) => entry.path)
          .toSorted((a, b) => (String(a) < String(b) ? -1 : Number(String(a) > String(b)))),
      ).toEqual(['wiki/concept/문서.md', 'wiki/concept/복사.md'])
      expect(validateItem(saved, schema)).toEqual([])
    } finally {
      cleanup(vault, reportDir)
    }
  })
})

// 문서 안에서 `needle` 을 담은 첫 줄. 없으면 빈 문자열이다.
function lineWith(text: string, needle: string) {
  return text.split('\n').find((line) => line.includes(needle)) ?? ''
}

// README 「문서 검사」는 TXT 보고서를 JSON 과 같은 내용의 사람용 보고서로 정한다. 제외
//   진단이 TXT 에도 남아야 사람이 JSON 을 열지 않고 원인을 찾는다. 줄 모양은 정하지 않고, JSON 의 각
//   값이 TXT 에 있는지만 본다(집계는 JSON 의 키 이름 옆에 값이 있는지 본다).
describe('TXT 보고서는 JSON 보고서와 같은 진단을 담는다', () => {
  const excludedWithoutId = {
    id: null,
    message: 'frontmatter 블록이 없습니다',
    path: 'wiki/concept/머리말없음.md',
    reasonCode: 'INVALID_FRONTMATTER',
  }
  const excludedWithId = {
    id: '0192a000-0000-7000-8000-0000000000ab',
    message: '살아 있는 문서끼리 id 가 겹칩니다',
    path: 'wiki/concept/복사본.md',
    reasonCode: 'DUPLICATE_ID',
  }

  // 진단 항목이 든 보고서를 써서 JSON 과 TXT 를 함께 읽는다. 집계는 서로 다른 값으로 구분한다.
  function writeDiagnosticReport(env: 'dev' | 'prod', dir: string) {
    const written = writeReport({
      dir,
      env,
      report: buildReport({
        env,
        excluded: [excludedWithoutId, excludedWithId],
        sourceCommit: 'fedcba9876543210fedcba9876543210fedcba98',
        total: 6,
      }),
    })
    assertString(written.jsonPath)
    assertString(written.txtPath)
    return {
      json: parseObjectJson(readFileSync(written.jsonPath, 'utf8')),
      text: readFileSync(written.txtPath, 'utf8'),
    }
  }

  it.each(['dev', 'prod'] as const)(
    '%s 보고서의 TXT 첫 줄은 `wiki validation report <생성 시각>` 이다',
    (env) => {
      const dir = makeOut()
      try {
        const { json, text } = writeDiagnosticReport(env, dir)

        // 사람용 보고서의 제목 줄은 파일 이름(문서 검사 리포트)과 같은 대상을 말한다.
        assertString(json.generatedAt)
        expect(text.split('\n', 1)[0]).toBe(`wiki validation report ${json.generatedAt}`)
      } finally {
        cleanup(dir)
      }
    },
  )

  it.each(['dev', 'prod'] as const)(
    '%s 보고서의 TXT 에 생성 시각·sourceCommit·env·집계 세 값이 JSON 과 같게 있다',
    (env) => {
      const dir = makeOut()
      try {
        const { json, text } = writeDiagnosticReport(env, dir)

        assertString(json.generatedAt)
        expect(text).toContain(json.generatedAt)
        expect(text).toContain('fedcba9876543210fedcba9876543210fedcba98')
        expect(text).toMatch(new RegExp(String.raw`env\W+${env}\b`, 'u'))
        assertObjectRecord(json.summary)
        const counts = { ...json.summary }
        expect(counts).toEqual({ excluded: 2, included: 4, total: 6 })
        for (const [key, value] of Object.entries(counts)) {
          expect(text, key).toMatch(new RegExp(String.raw`\b${key}\W*${String(value)}\b`, 'u'))
        }
      } finally {
        cleanup(dir)
      }
    },
  )

  it('TXT 의 제외 항목마다 경로·사유 코드·id(없으면 null)·사유가 한 줄에 있다', () => {
    const dir = makeOut()
    try {
      const { text } = writeDiagnosticReport('dev', dir)

      const withoutId = lineWith(text, excludedWithoutId.path)
      expect(withoutId).toContain(excludedWithoutId.reasonCode)
      expect(withoutId).toContain(excludedWithoutId.message)
      expect(withoutId).toMatch(/\bnull\b/u)
      const withId = lineWith(text, excludedWithId.path)
      expect(withId).toContain(excludedWithId.reasonCode)
      expect(withId).toContain(excludedWithId.message)
      expect(withId).toContain(excludedWithId.id)
    } finally {
      cleanup(dir)
    }
  })

  it('링크 목적지와 사유를 JSON에 보존하고 TXT에서는 경로와 원문 줄에 붙인다', () => {
    const dir = makeOut()
    try {
      const input = {
        env: 'dev' as const,
        excluded: [],
        sourceCommit: 'fedcba9876543210fedcba9876543210fedcba98',
        total: 1,
        diagnostics: [
          {
            path: 'wiki/concept/source.md',
            line: 12,
            code: 'LINK_TARGET_MISSING' as const,
            message: '이 환경에서 대상 문서를 찾을 수 없다',
            destination: 'missing.md',
          },
        ],
      }
      const written = writeReport({ dir, env: 'dev', report: buildReport(input) })
      assertString(written.jsonPath)
      assertString(written.txtPath)
      const json = parseObjectJson(readFileSync(written.jsonPath, 'utf8'))
      const text = readFileSync(written.txtPath, 'utf8')

      expect(json.diagnostics).toEqual([
        {
          path: 'wiki/concept/source.md',
          line: 12,
          code: 'LINK_TARGET_MISSING',
          message: '이 환경에서 대상 문서를 찾을 수 없다',
          destination: 'missing.md',
        },
      ])
      expect(text).toContain(
        'wiki/concept/source.md:12 → missing.md (이 환경에서 대상 문서를 찾을 수 없다)',
      )
    } finally {
      cleanup(dir)
    }
  })
})
