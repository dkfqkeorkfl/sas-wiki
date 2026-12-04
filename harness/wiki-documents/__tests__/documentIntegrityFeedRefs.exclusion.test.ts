// 문서 검사가 제외한 문서와 그 문서를 가리킨 피드.
//
// 문서 검사는 작성 규칙을 어긴 문서를 summary 에서 빼고 경로와 사유 코드로 진단한다. 피드 해석은
//   그 결과를 보지 않는다 — 피드는 커밋이 건드린 경로에서 읽은 id 를 그대로 싣고, 제외된 문서인지는
//   소비자가 summary 와 대조해 안다. 그래서 검사 리포트에는 피드 참조를 걷어 낸 개수나 경로 같은
//   통계가 없고, 제외 진단은 문서 경로와 사유 코드로 남는다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { changeDetectorTest } from '@sas/eslint-plugin-common-ts/vitest/change-detector'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { makeGitRunner } from '#scripts/lib/git'
import { collectHeadDocuments } from '#scripts/lib/headState'
import { parseVault } from '#scripts/lib/parseVault'
import { loadSchema } from '#scripts/lib/schemaValidator'
import {
  assertSchemaObject,
  parseObjectJson,
  readSchemaRequired,
} from '#scripts/test-utils/payloadBuilders'
import {
  cleanup,
  commit,
  feedCommit,
  initVault,
  makeOut,
  writeDoc,
} from '#scripts/test-utils/tmpGitVault'

import { inspectVault } from '../documentIntegrity.ts'
import { auditHeadDocState } from '../documentState.ts'

const ID_PUBLIC = '0193c000-0000-7000-8000-0000000000a1'
const ID_SHARED = '0193c000-0000-7000-8000-0000000000b2'
const ID_INVALID = '0193c000-0000-7000-8000-0000000000c3'

const SCHEMA_DIR = fileURLToPath(new URL('../../../scripts/schema/', import.meta.url))
const REMOVED_REPORT_FIELDS = ['invalidExcludedRefs', 'prunedFeeds', 'unresolvedPaths']

let vault: string
let reportDir: string

beforeEach(() => {
  vault = initVault()
  reportDir = makeOut()
})

afterEach(() => {
  cleanup(vault, reportDir)
})

interface SeededFeeds {
  duplicate: string
  invalid: string
  valid: string
}

/**
 * 정상 문서 1건, 같은 id 의 두 문서(DUPLICATE_ID), status 가 허용값이 아닌 문서(SCHEMA_VIOLATION)를
 * 만들고, 각 문서를 하나씩 가리키는 피드 세 건을 남긴다.
 */
function seedExcludedDocs(): SeededFeeds {
  writeDoc(vault, 'concept/정상', { id: ID_PUBLIC })
  writeDoc(vault, 'concept/원본', { id: ID_SHARED })
  writeDoc(vault, 'concept/복사본', { id: ID_SHARED })
  writeDoc(vault, 'concept/위반', { id: ID_INVALID, status: 'unknown-status' })
  commit(vault, 'chore: 정상·중복·위반 문서 생성')
  const valid = touchDoc('concept/정상', { id: ID_PUBLIC }, '정상 문서 소식')
  const duplicate = touchDoc('concept/원본', { id: ID_SHARED }, '중복 문서 소식')
  const invalid = touchDoc(
    'concept/위반',
    { id: ID_INVALID, status: 'unknown-status' },
    '위반 문서 소식',
  )
  return { duplicate, invalid, valid }
}

/** 문서 본문을 고치고 그 문서를 가리키는 `feed:` 커밋을 남긴다. 피드 id(12자)를 돌려준다. */
function touchDoc(rel: string, fields: { id: string; status?: string }, subject: string) {
  writeDoc(vault, rel, { ...fields, body: `## 정의\n\n${subject} 갱신.\n` })
  return feedCommit(vault, { subject }).slice(0, 12)
}

function inspectWithReport() {
  inspectVault({ env: 'dev', reportDir, vault })
}

function readReport(extension: 'json' | 'txt') {
  return readFileSync(path.join(reportDir, `wiki-validation-report.dev.${extension}`), 'utf8')
}

describe('제외된 문서를 가리킨 피드', () => {
  it('문서 검사가 제외한 문서를 가리킨 피드도 그 문서의 id 를 싣는다', () => {
    const feeds = seedExcludedDocs()
    const runGit = makeGitRunner(vault)
    const headState = auditHeadDocState(collectHeadDocuments(vault), 'dev', {
      runGit,
      schemaDir: SCHEMA_DIR,
    })

    const { wire } = parseVault(vault, 'dev', { headState, runGit })

    // 전제: 두 문서가 실제로 중복·스키마 위반으로 제외됐다.
    expect(headState.excluded.map((entry) => entry.reasonCode).toSorted()).toEqual([
      'DUPLICATE_ID',
      'DUPLICATE_ID',
      'SCHEMA_VIOLATION',
    ])
    expect(wire.items.map(({ docs, id }) => ({ docs: docs.map((doc) => doc.id), id }))).toEqual([
      { docs: [ID_INVALID], id: feeds.invalid },
      { docs: [ID_SHARED], id: feeds.duplicate },
      { docs: [ID_PUBLIC], id: feeds.valid },
    ])
  })

  it('제외 진단은 오류와 리포트에 문서 경로와 사유 코드로 남는다', () => {
    seedExcludedDocs()

    expect(inspectWithReport).toThrow(/wiki\/concept\/위반\.md: SCHEMA_VIOLATION/u)
    expect(readReport('txt')).toContain('- SCHEMA_VIOLATION wiki/concept/위반.md')
    expect(readReport('txt')).toContain('- DUPLICATE_ID wiki/concept/원본.md')
  })

  // temporary(task): 피드 참조를 걷어 내던 판정을 지우면서 그 통계 필드가 리포트 스키마와 실제
  //   리포트(JSON·TXT)에서 함께 빠졌는지 확인한다. 리포트 필드 전체를 대조하는 기존 계약 테스트가
  //   남은 필드 기준으로 개정되면 지운다.
  it(
    '검사 리포트에 걷어 낸 피드 참조의 통계 필드가 없다',
    changeDetectorTest({
      reason:
        '리포트 스키마는 추가 필드를 거부하므로 필드를 코드와 스키마 한쪽에서만 지우면 리포트가 자기 스키마를 어긴다. 판정이 사라진 뒤에도 남은 통계는 언제나 0 이라 읽는 사람을 오도한다. 세 곳에서 함께 사라졌는지 고정한다.',
    }),
    () => {
      seedExcludedDocs()
      const schema = loadSchema(path.join(SCHEMA_DIR, 'wiki-validation-report.schema.json'))
      assertSchemaObject(schema)

      expect(inspectWithReport).toThrow(/SCHEMA_VIOLATION/u)
      const reportKeys = Object.keys(parseObjectJson(readReport('json')))

      expect(reportKeys).toContain('excluded')
      for (const field of REMOVED_REPORT_FIELDS) {
        expect
          .soft(Object.keys(schema.properties ?? {}), `스키마 properties: ${field}`)
          .not.toContain(field)
        expect.soft(readSchemaRequired(schema), `스키마 required: ${field}`).not.toContain(field)
        expect.soft(reportKeys, `리포트 JSON: ${field}`).not.toContain(field)
        expect.soft(readReport('txt'), `리포트 TXT: ${field}`).not.toContain(`${field}=`)
      }
    },
  )
})
