import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { cleanup, commit, feedCommit, initVault, writeDoc } from '#scripts/test-utils/tmpGitVault'
import { inspectVault } from '../documentIntegrity.ts'
import { loadSchema, validateItem } from '#scripts/lib/schemaValidator'
import {
  assertError,
  assertObjectArray,
  parseObjectJson,
} from '#scripts/test-utils/payloadBuilders'
const REPORT_SCHEMA = fileURLToPath(
  new URL('../../../scripts/schema/wiki-validation-report.schema.json', import.meta.url),
)
const ID_A = '0192a000-0000-7000-8000-0000000000aa'
const REL_A = 'company/삼성전자'
const STRAY_PATH = 'wiki/concept/메모장.md'
const DUP_REL = 'company/복제'
const DUP_PATH = 'wiki/company/복제.md'
const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})
describe('문서 검사 계약 회귀', () => {
  it(
    'PL11: 제외가 실제로 일어난 vault 에서 리포트가 제외 진단을 싣고 스키마가 선언한다',
    { timeout: 300_000 },
    () => {
      // 진단 채널이다 — 사유는 아티팩트가 아니라 **리포트**가 받는다(D-C: 부정 정보를 발행물에 싣지 않는다).
      // 앵커: 전부 비어 있는 vault 로 통과하는 것을 배제하려고 **제외가 실재하는** vault 를 만든다.
      const vault = initVault()
      tmps.push(vault)
      writeDoc(vault, REL_A, {
        body: '## 정의\n\n본문.\n',
        id: ID_A,
        title: '삼성전자',
        type: 'company',
      })
      // frontmatter 가 없는 `.md` — 문서 후보이되 문서가 아니다(stray). 이것을 가리키는 피드는
      //   id 를 읽을 수 없어 문서가 남지 않으므로 드랍된다(`dropped-feed` 보고는 집행 테스트의 몫).
      mkdirSync(path.join(vault, 'wiki', 'concept'), { recursive: true })
      writeFileSync(path.join(vault, STRAY_PATH), '그냥 메모다. frontmatter 가 없다.\n')
      commit(vault, 'chore: 문서 1건 + 메모 1건')
      writeFileSync(path.join(vault, STRAY_PATH), '메모를 고쳤다. 여전히 frontmatter 가 없다.\n')
      feedCommit(vault, {
        date: '2026-05-01T00:00:00Z',
        subject: '메모장 소식',
      })
      // 같은 id 를 쓴 복제 문서 — 두 문서가 함께 DUPLICATE_ID 로 제외된다. 이 문서를 가리킨 피드는
      //   읽은 id 를 그대로 싣고 생존한다.
      writeDoc(vault, DUP_REL, { id: ID_A, title: '복제', type: 'company' })
      commit(vault, 'chore: 같은 id 의 복제 문서')
      writeDoc(vault, DUP_REL, {
        body: '## 정의\n\n복제본을 고쳤다.\n',
        id: ID_A,
        title: '복제',
        type: 'company',
      })
      feedCommit(vault, {
        date: '2026-05-02T00:00:00Z',
        subject: '복제 문서 소식',
      })

      // PL11: 리포트는 **생성기 발행물에 포함되지 않고**
      //   문서 검사 경로로 이사한다. 그래서 생성 주체와 읽는 경로를 함께 옮긴다 —
      //   **제외 진단(경로·사유 코드)이 리포트로 전달되는 계약**이 이 케이스의 본체다.
      //   ★ 이 vault 는 frontmatter 없는 문서(INVALID_FRONTMATTER 제외)가 실재하므로 문서 검사가
      //     fail-loud 로 끊는다 — exit 는 0 이 아니다. **그래도 리포트는
      //     기록돼야 한다**: 진단 채널은 게이트가 통과할 때가 아니라 **막힐 때** 가장 필요하고, D5 가
      //     리포트 내용으로 지정한 것(무엇이 어떤 사유로 제외됐고 어떤 피드가 그것을 가리켰는가)이
      //     정확히 그 상황의 정보다. 그래서 exit code 를 단언하지 않고 **리포트 실재**를 앵커로 쓴다.
      const reportDir = mkdtempSync(path.join(tmpdir(), 'p5-report-'))
      tmps.push(reportDir)
      let failure: unknown
      try {
        inspectVault({ vault, env: 'dev', reportDir })
      } catch (error) {
        failure = error
      }
      expect(failure).toBeDefined()
      assertError(failure)

      // 앵커: 리포트 2형식이 **지정한 디렉토리에** 실제로 생겼다(읽기 실패로 뭉개지는 것을 배제).
      const reportJson = path.join(reportDir, 'wiki-validation-report.dev.json')
      expect(existsSync(reportJson), failure.message).toBe(true)
      expect(
        existsSync(path.join(reportDir, 'wiki-validation-report.dev.txt')),
        failure.message,
      ).toBe(true)
      const report = parseObjectJson(readFileSync(reportJson, 'utf8'))
      assertObjectArray(report.excluded)

      // 제외된 문서 3건이 경로와 사유 코드로 리포트에 실린다(복제 두 문서 + 머리말 없는 메모).
      expect(
        report.excluded
          .map((entry) => `${String(entry.path)} ${String(entry.reasonCode)}`)
          .toSorted(),
      ).toEqual(
        [
          'wiki/company/삼성전자.md DUPLICATE_ID',
          `${DUP_PATH} DUPLICATE_ID`,
          `${STRAY_PATH} INVALID_FRONTMATTER`,
        ].toSorted(),
      )
      // 판정·통계를 싣던 키는 리포트에 없다 — 피드는 문서 상태를 판정하지 않는다.
      for (const removed of ['invalidExcludedRefs', 'prunedFeeds', 'unresolvedPaths']) {
        expect(Object.hasOwn(report, removed), removed).toBe(false)
      }

      // 실제로 기록한 리포트를 스키마가 수용하고, 선언하지 않은 키는 거절한다. 스키마가 strict
      //   (`additionalProperties:false`)라 리포트와 스키마가 어긋나면 이 대조가 실패한다.
      const schema = loadSchema(REPORT_SCHEMA)
      expect(validateItem(report, schema, '$')).toEqual([])
      expect(validateItem({ ...report, extraKey: 'evil/forged' }, schema, '$')).not.toEqual([])
    },
  )

  it('본문 진단은 제외 사유를 바꾸거나 포함·제외 집계에 더해지지 않는다', () => {
    const vault = initVault()
    const reportDir = mkdtempSync(path.join(tmpdir(), 'wiki-body-report-'))
    try {
      writeDoc(vault, 'concept/source', {
        id: ID_A,
        body: '## 개요\n\n[누락](missing.md)\n',
      })
      writeDoc(vault, 'concept/tampered', { id: '0192b000-0000-7000-8000-0000000000bb' })
      commit(vault, 'chore: 원본 문서 생성')

      writeDoc(vault, 'concept/tampered', { id: '0192c000-0000-7000-8000-0000000000cc' })
      const duplicateId = '0192d000-0000-7000-8000-0000000000dd'
      writeDoc(vault, 'concept/duplicate-a', { id: duplicateId })
      writeDoc(vault, 'concept/duplicate-b', { id: duplicateId })
      writeFileSync(path.join(vault, 'wiki/concept/notes.md'), '프론트매터가 없는 메모다.\n')
      commit(vault, 'chore: 문서 변경과 메모 추가')

      let failure: unknown
      try {
        inspectVault({ vault, env: 'dev', reportDir })
      } catch (error) {
        failure = error
      }
      const report = parseObjectJson(
        readFileSync(path.join(reportDir, 'wiki-validation-report.dev.json'), 'utf8'),
      )
      assertObjectArray(report.excluded)
      const koreanMessage: unknown = expect.stringMatching(/\p{Script=Hangul}/u)

      expect({
        exclusionFailed:
          failure instanceof Error && failure.message.includes('INVALID_FRONTMATTER'),
        diagnostics: report.diagnostics,
        summary: report.summary,
        excluded: report.excluded
          .map(({ path, reasonCode }) => `${String(path)} ${String(reasonCode)}`)
          .toSorted(),
      }).toEqual({
        exclusionFailed: true,
        diagnostics: [
          {
            path: 'wiki/concept/source.md',
            line: 10,
            code: 'LINK_TARGET_MISSING',
            message: koreanMessage,
            destination: 'missing.md',
          },
        ],
        summary: { total: 5, included: 1, excluded: 4 },
        excluded: [
          'wiki/concept/duplicate-a.md DUPLICATE_ID',
          'wiki/concept/duplicate-b.md DUPLICATE_ID',
          'wiki/concept/notes.md INVALID_FRONTMATTER',
          'wiki/concept/tampered.md ID_TAMPERED',
        ],
      })
    } finally {
      cleanup(vault, reportDir)
    }
  })

  it('이전 리포트와 진단이 추가된 리포트를 읽되 선언하지 않은 키는 거부한다', () => {
    const schema = loadSchema(REPORT_SCHEMA)
    const previous = {
      schemaVersion: 1,
      env: 'prod',
      generatedAt: '2026-05-01T01:00:00.000Z',
      sourceCommit: '0123456789abcdef0123456789abcdef01234567',
      summary: { total: 1, included: 1, excluded: 0 },
      excluded: [],
    }
    const link = {
      path: 'wiki/concept/source.md',
      line: 11,
      code: 'LINK_ANCHOR_MISSING',
      message: '앵커를 찾을 수 없다',
      destination: 'target.md#missing',
    }
    const current = {
      ...previous,
      diagnostics: [
        link,
        {
          path: 'wiki/concept/target.md',
          line: 8,
          code: 'HEADING_H1',
          message: '본문에 h1을 쓸 수 없다',
        },
      ],
    }

    expect({
      previous: validateItem(previous, schema, '$'),
      current: validateItem(current, schema, '$'),
      unknownReportKey: validateItem({ ...current, unexpected: true }, schema, '$').length > 0,
      unknownDiagnosticKey:
        validateItem({ ...current, diagnostics: [{ ...link, unexpected: true }] }, schema, '$')
          .length > 0,
    }).toEqual({
      previous: [],
      current: [],
      unknownReportKey: true,
      unknownDiagnosticKey: true,
    })
  })
})
