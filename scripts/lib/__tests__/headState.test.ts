// @vitest-environment node
//
// HEAD 문서 상태(`scripts/lib/headState.ts`)의 계약.
//
// · `collectHeadDocuments` — vault 의 `wiki/` 아래 `.md` 만 모아 파싱한다. frontmatter 가 없는 파일은
//   문서가 아니라 떠돌이 경로(`strayDocPaths`, 리포 상대 POSIX)로 따로 모은다. 파싱이 던지면 어느
//   파일인지(리포 상대 경로)와 원래 오류(`cause`)를 함께 알린다.
// · `docPath` — 제외 목록과 피드 해석이 공유하는 리포 상대 경로(`wiki/<relPath>.md`).
// · `createHeadDocState` — 이미 계산한 제외 목록을 문서 집합에 투영한다.
//   - 제외 경로의 문서는 `invalidDocs` 로 가고 `visibleDocs`·`headDocs` 에서 빠진다.
//   - prod 는 draft(플래그 또는 `dev/` 폴더) 문서를 `visibleDocs` 에서 뺀다. dev 는 남긴다.
//   - `invalidRefs` 는 제외 문서 중 문자열 id 를 가진 것만 (경로, id) 로 담는다.
//   - `headDocs` 는 제외되지 않은 모든 문서(draft 포함)를 담는다. id 가 없으면 relPath 로 대신하고,
//     id 가 문자열이 아니면 담지 않는다. 각 항목은 draft 여부와 리포 상대 경로를 갖는다.
//   - 제외 목록을 주지 않으면 빈 목록으로 본다.
//
// 관측 층: 임시 디렉터리에 실제 파일을 쓰고 실제 파서로 읽는다(git 은 필요 없다).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import { assertError } from '#scripts/test-utils/payloadBuilders'
import { cleanup } from '#scripts/test-utils/tmpGitVault'
import { collectHeadDocuments, createHeadDocState, docPath } from '../headState.ts'

import type { HeadDocExclusion, HeadDocument } from '../headState.ts'

const ID_PUBLIC = '0192a000-0000-7000-8000-0000000000a1'
const ID_DRAFT = '0192a000-0000-7000-8000-0000000000a2'
const ID_DEV = '0192a000-0000-7000-8000-0000000000a3'
const ID_EXCLUDED = '0192a000-0000-7000-8000-0000000000a4'

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

function makeVault() {
  const vault = mkdtempSync(path.join(tmpdir(), 'head-state-'))
  tmps.push(vault)
  return vault
}

/** vault 상대 경로에 원문 그대로 파일을 쓴다. */
function writeFile(vault: string, rel: string, text: string) {
  const file = path.join(vault, ...rel.split('/'))
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
  return file
}

function frontmatterDoc(lines: readonly string[]) {
  return `---\n${lines.join('\n')}\n---\n\n본문\n`
}

/**
 * 갈래마다 문서 하나씩:
 * 공개 · 플래그 draft · `dev/` 폴더 draft · 제외(유효 id) · 제외(id 없음) · id 없는 공개 · 숫자 id 공개.
 */
function seedStateVault() {
  const vault = makeVault()
  writeFile(vault, 'wiki/company/공개.md', frontmatterDoc([`id: '${ID_PUBLIC}'`, 'type: concept']))
  writeFile(
    vault,
    'wiki/company/초안.md',
    frontmatterDoc([`id: '${ID_DRAFT}'`, 'type: concept', 'draft: true']),
  )
  writeFile(vault, 'wiki/dev/예제.md', frontmatterDoc([`id: '${ID_DEV}'`, 'type: concept']))
  writeFile(
    vault,
    'wiki/company/제외.md',
    frontmatterDoc([`id: '${ID_EXCLUDED}'`, 'type: concept']),
  )
  writeFile(vault, 'wiki/company/제외무id.md', frontmatterDoc(['type: concept']))
  writeFile(vault, 'wiki/company/무id.md', frontmatterDoc(['type: concept']))
  writeFile(vault, 'wiki/company/숫자id.md', frontmatterDoc(['id: 5', 'type: concept']))
  return vault
}

const EXCLUDED: readonly HeadDocExclusion[] = [
  {
    id: ID_EXCLUDED,
    message: '살아 있는 문서끼리 id 가 겹칩니다',
    path: 'wiki/company/제외.md',
    reasonCode: 'DUPLICATE_ID',
  },
  {
    id: null,
    message: 'id 가 없습니다',
    path: 'wiki/company/제외무id.md',
    reasonCode: 'MISSING_ID',
  },
]

const relPaths = (docs: readonly Pick<HeadDocument, 'relPath'>[]) =>
  docs.map((doc) => doc.relPath).toSorted((a, b) => a.localeCompare(b))

describe('collectHeadDocuments — wiki 아래 문서 수집', () => {
  it('wiki/ 아래 .md 만 파싱하고, frontmatter 가 없는 파일은 리포 상대 경로로 따로 모은다', () => {
    const vault = makeVault()
    const samsung = writeFile(vault, 'wiki/company/삼성.md', frontmatterDoc(['type: company']))
    const memo = writeFile(vault, 'wiki/메모.md', '# 메모\n')
    writeFile(vault, 'notes/바깥.md', frontmatterDoc(['type: concept']))
    writeFile(vault, 'wiki/company/첨부.txt', frontmatterDoc(['type: concept']))

    const collected = collectHeadDocuments(vault)

    expect(collected.files.toSorted((a, b) => a.localeCompare(b))).toEqual(
      [memo, samsung].toSorted((a, b) => a.localeCompare(b)),
    )
    expect(
      collected.parsedDocs.map(({ breadcrumb, filePath, relPath }) => ({
        breadcrumb,
        filePath,
        relPath,
      })),
    ).toEqual([{ breadcrumb: ['company', '삼성'], filePath: samsung, relPath: 'company/삼성' }])
    expect([...collected.strayDocPaths]).toEqual(['wiki/메모.md'])
  })

  it('wiki 폴더가 없으면 빈 결과다', () => {
    expect(collectHeadDocuments(makeVault())).toEqual({
      files: [],
      parsedDocs: [],
      strayDocPaths: new Set(),
    })
  })

  it('파싱이 던지면 리포 상대 경로와 PARSE 를 붙인 오류를 내고 원래 오류를 cause 로 남긴다', () => {
    const vault = makeVault()
    writeFile(vault, 'wiki/company/깨짐.md', '---\ntitle: HBM\n  broken-indent: 1\n---\n\n본문\n')

    let thrown: unknown
    try {
      collectHeadDocuments(vault)
    } catch (error) {
      thrown = error
    }

    assertError(thrown)
    expect(thrown.message).toMatch(/^wiki\/company\/깨짐\.md: PARSE frontmatter /u)
    assertError(thrown.cause)
    expect(thrown.message).toContain(thrown.cause.message)
  })
})

describe('docPath — 리포 상대 문서 경로', () => {
  it('relPath 를 wiki/ 아래 .md 경로로 만든다', () => {
    expect(docPath({ relPath: 'company/삼성' })).toBe('wiki/company/삼성.md')
  })

  it('다른 위키 루트를 주면 그 접두를 쓴다', () => {
    expect(docPath({ relPath: 'company/삼성' }, 'vault/')).toBe('vault/company/삼성.md')
  })
})

describe('createHeadDocState — 제외 목록과 환경의 투영', () => {
  it('제외 경로의 문서는 invalidDocs 로 가고 visibleDocs 에서 빠진다(prod 는 draft 도 뺀다)', () => {
    const state = createHeadDocState(collectHeadDocuments(seedStateVault()), 'prod', EXCLUDED)

    expect(relPaths(state.invalidDocs)).toEqual(['company/제외', 'company/제외무id'])
    expect(relPaths(state.visibleDocs)).toEqual(['company/공개', 'company/무id', 'company/숫자id'])
  })

  it('dev 는 draft(플래그·dev/ 폴더)를 visibleDocs 에 남기고 제외 문서만 뺀다', () => {
    const state = createHeadDocState(collectHeadDocuments(seedStateVault()), 'dev', EXCLUDED)

    expect(relPaths(state.visibleDocs)).toEqual([
      'company/공개',
      'company/무id',
      'company/숫자id',
      'company/초안',
      'dev/예제',
    ])
  })

  it('invalidRefs 는 문자열 id 를 가진 제외 문서만 리포 상대 경로와 id 로 담는다', () => {
    const state = createHeadDocState(collectHeadDocuments(seedStateVault()), 'prod', EXCLUDED)

    expect(state.invalidRefs).toEqual([{ filePath: 'wiki/company/제외.md', id: ID_EXCLUDED }])
  })

  it('headDocs 는 제외되지 않은 문서를 draft 포함해 담고, id 가 없으면 relPath 로 대신하며 문자열이 아닌 id 는 뺀다', () => {
    const state = createHeadDocState(collectHeadDocuments(seedStateVault()), 'prod', EXCLUDED)

    expect(state.headDocs.toSorted((a, b) => a.filePath.localeCompare(b.filePath))).toEqual(
      [
        { draft: false, filePath: 'wiki/company/공개.md', id: ID_PUBLIC },
        { draft: false, filePath: 'wiki/company/무id.md', id: 'company/무id' },
        { draft: true, filePath: 'wiki/company/초안.md', id: ID_DRAFT },
        { draft: true, filePath: 'wiki/dev/예제.md', id: ID_DEV },
      ].toSorted((a, b) => a.filePath.localeCompare(b.filePath)),
    )
  })

  it('입력 스냅샷과 제외 목록을 그대로 함께 돌려준다', () => {
    const snapshot = collectHeadDocuments(seedStateVault())

    const state = createHeadDocState(snapshot, 'prod', EXCLUDED)

    expect(state.parsedDocs).toBe(snapshot.parsedDocs)
    expect(state.strayDocPaths).toBe(snapshot.strayDocPaths)
    expect(state.excluded).toBe(EXCLUDED)
  })

  it('제외 목록을 주지 않으면 빈 목록으로 보아 제외 문서가 없다', () => {
    const state = createHeadDocState(collectHeadDocuments(seedStateVault()), 'dev')

    expect(state.excluded).toEqual([])
    expect(state.invalidDocs).toEqual([])
    expect(state.invalidRefs).toEqual([])
    expect(relPaths(state.visibleDocs)).toHaveLength(7)
  })
})
