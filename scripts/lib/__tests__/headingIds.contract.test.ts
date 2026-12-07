// @vitest-environment node
//
// 공개 제목 id 모듈이 실제 위키의 모든 제목에서 `github-slugger` 2.0.0 과 같은 id 를 내는지 확인한다.
//
// 비교 상대는 패키지를 이 테스트가 직접 불러 얻는다. 모듈이 입력을 다듬거나 결과를 바꾸는 단계를 끼워
// 넣으면 어느 제목에서든 값이 갈린다. 리터럴 기대값은 `headingIds.test.ts` 가 따로 고정한다.
//
// 전제: 지금 위키 제목에는 인라인 마크다운 기호가 없어 제목 줄의 원문이 곧 평문이다. 그래서 이 테스트는
// 줄 단위 제목 추출(`extractHeadingsWithLines`)의 텍스트를 그대로 입력으로 쓴다. 기호가 든 제목의 평문
// 변환은 문서 검사기가 마크다운 구문 트리에서 맡는다.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import PackageSlugger, { slug as packageSlug } from 'github-slugger'
import { beforeAll, describe, expect, it } from 'vitest'

import {
  collectMarkdownFilesRecursive,
  extractHeadingsWithLines,
  parseMarkdownFile,
  slugifyHeading,
} from '../parse.ts'

const WIKI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../wiki')

// 비공허 하한. 위키 제목이 이보다 적으면 대조가 규칙의 차이를 드러낼 만큼 넓지 않다.
const MIN_HEADINGS = 800
// 기존 위키링크용 슬러거와 결과가 다른 제목의 하한. 두 규칙이 갈리는 제목이 대조에 충분히 들어 있어야
// 「모듈이 옛 규칙을 그대로 쓴다」를 이 테스트가 잡는다.
const MIN_DIVERGENT_FROM_LEGACY = 100

/** 이 테스트가 기대하는 공개 모듈 표면. 모듈의 타입 선언이 아니라 테스트가 요구하는 계약이다. */
interface HeadingSlugger {
  slug: (text: string) => string
}

interface HeadingIdsModule {
  createSlugger: () => HeadingSlugger
  slug: (text: string) => string
}

const MODULE_PATH = fileURLToPath(new URL('../headingIds.ts', import.meta.url))

function assertHeadingIdsModule(value: unknown): asserts value is HeadingIdsModule {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('slug' in value) ||
    typeof value.slug !== 'function' ||
    !('createSlugger' in value) ||
    typeof value.createSlugger !== 'function'
  ) {
    throw new TypeError(`${MODULE_PATH} 가 slug·createSlugger 함수를 내보내지 않는다`)
  }
}

// 모듈이 없을 때 수집 오류로 파일 전체가 사라지지 않고 케이스마다 실패하게 한다.
async function loadHeadingIds(): Promise<HeadingIdsModule | { loadError: unknown }> {
  try {
    const loaded: unknown = await import(MODULE_PATH)
    assertHeadingIdsModule(loaded)
    return loaded
  } catch (error: unknown) {
    return { loadError: error }
  }
}

const loaded = await loadHeadingIds()

function headingIds(): HeadingIdsModule {
  if ('loadError' in loaded) throw loaded.loadError
  return loaded
}

interface WikiHeading {
  file: string
  text: string
}

function wikiHeadings(): WikiHeading[] {
  return collectMarkdownFilesRecursive(WIKI_DIR).flatMap((file) => {
    const parsed = parseMarkdownFile(file)
    if (parsed === null) throw new Error(`머리말을 읽지 못한 위키 문서다: ${file}`)
    return extractHeadingsWithLines(parsed.body).map(({ text }) => ({
      file: path.relative(WIKI_DIR, file),
      text,
    }))
  })
}

describe('실제 위키 제목 전수 대조', () => {
  let headings: WikiHeading[] = []

  beforeAll(() => {
    headings = wikiHeadings()
  })

  it('대조할 위키 제목이 하한 이상 있다', () => {
    expect(headings.length).toBeGreaterThanOrEqual(MIN_HEADINGS)
  })

  // temporary(condition): 위키링크용 `slugifyHeading` 이 `parse.ts` 에서 삭제되면 이 케이스를 지운다.
  it('공개 slug 는 기존 위키링크 슬러거와 다른 id 를 내는 제목이 하한 이상 있다', () => {
    const { slug } = headingIds()

    const divergent = headings.filter(({ text }) => slugifyHeading(text) !== slug(text))

    expect(divergent.length).toBeGreaterThanOrEqual(MIN_DIVERGENT_FROM_LEGACY)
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
