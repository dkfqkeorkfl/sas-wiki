// @vitest-environment node
//
// 공개 제목 id 모듈이 실제 위키의 모든 제목에서 `github-slugger` 2.0.0 과 같은 id 를 내는지 확인한다.
//
// 비교 상대는 패키지를 이 테스트가 직접 불러 얻는다. 모듈이 입력을 다듬거나 결과를 바꾸는 단계를 끼워
// 넣으면 어느 제목에서든 값이 갈린다. 리터럴 기대값은 `headingIds.test.ts` 가 따로 고정한다.
//
// 위키 본문을 파싱해 제목 노드의 평문을 두 구현에 전달한다.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import PackageSlugger, { slug as packageSlug } from 'github-slugger'
import { beforeAll, describe, expect, it } from 'vitest'

import { collectHeadingTexts, loadHeadingIds } from '#scripts/test-utils/headingIdsModule'
import { collectMarkdownFilesRecursive, parseMarkdownFile } from '../parse.ts'

const WIKI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../wiki')

// 비공허 하한. 위키 제목이 이보다 적으면 대조가 규칙의 차이를 드러낼 만큼 넓지 않다.
const MIN_HEADINGS = 800

// 모듈이 없을 때 수집 오류로 파일 전체가 사라지지 않고 케이스마다 실패한다.
const headingIds = await loadHeadingIds()

interface WikiHeading {
  file: string
  text: string
}

function wikiHeadings(): WikiHeading[] {
  return collectMarkdownFilesRecursive(WIKI_DIR).flatMap((file) => {
    const parsed = parseMarkdownFile(file)
    if (parsed === null) throw new Error(`머리말을 읽지 못한 위키 문서다: ${file}`)
    return collectHeadingTexts(parsed.body).map((text) => ({
      file: path.relative(WIKI_DIR, file),
      text,
    }))
  })
}

it('Setext·인용·목록 안의 제목을 평문으로 읽고 펜스 속 예시는 건너뛴다', () => {
  const source = [
    '첫 *제목*',
    '---',
    '',
    '> ## 인용 [표시문](a.md)',
    '',
    '- ### 목록 `코드` &amp; 글',
    '',
    '```markdown',
    '## 예시',
    '```',
  ].join('\n')

  expect(collectHeadingTexts(source)).toEqual(['첫 제목', '인용 표시문', '목록 코드 & 글'])
})

it('위키 제목 수집은 HTML 태그 사이의 글과 이미지 대체 글을 보존한다', () => {
  const source = '## 첫<br><span>둘</span> ![그림](a.png)\n\n## <br>\n'

  expect(collectHeadingTexts(source)).toEqual(['첫둘 그림', ''])
})

describe('실제 위키 제목 전수 대조', () => {
  let headings: WikiHeading[] = []

  beforeAll(() => {
    headings = wikiHeadings()
  })

  it('대조할 위키 제목이 하한 이상 있다', () => {
    expect(headings.length).toBeGreaterThanOrEqual(MIN_HEADINGS)
  })

  it('모든 위키 제목에서 공개 slug 가 github-slugger 의 slug 와 같은 id 를 낸다', () => {
    const { slug } = headingIds()

    const mismatched = headings
      .map(({ file, text }) => ({ actual: slug(text), expected: packageSlug(text), file, text }))
      .filter(({ actual, expected }) => actual !== expected)

    expect(headings.length).toBeGreaterThanOrEqual(MIN_HEADINGS)
    expect(mismatched).toEqual([])
  })

  it('문서마다 새 slugger 로 제목을 차례로 넣으면 github-slugger 의 slugger 와 같은 id 를 낸다', () => {
    const { createSlugger } = headingIds()
    const byFile = Map.groupBy(headings, ({ file }) => file)

    const mismatched = [...byFile].flatMap(([file, entries]) => {
      const ours = createSlugger()
      const theirs = new PackageSlugger()
      return entries
        .map(({ text }) => ({ actual: ours.slug(text), expected: theirs.slug(text), file, text }))
        .filter(({ actual, expected }) => actual !== expected)
    })

    expect(byFile.size).toBeGreaterThan(0)
    expect(mismatched).toEqual([])
  })
})
