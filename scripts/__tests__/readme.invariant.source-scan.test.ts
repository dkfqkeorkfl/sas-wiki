// @vitest-environment node
//
// README 절간 앵커 정합
//
// README 제목을 바꾸면 그 제목을 가리키던 링크가 깨질 수 있다. 링크의 목적지는 공개 slug 함수로
// 만든 제목 id 집합에 있어야 한다. 링크가 없는 제목도 유효하다.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { slug } from '../lib/headingIds.ts'
import { assertObjectRecord } from '../test-utils/payloadBuilders.ts'

/** 이 테스트가 쓰는 README 마크다운 헬퍼 표면. 헬퍼 모듈의 타입 선언이 아니라 테스트가 요구하는 계약이다. */
interface ReadmeMarkdownHelpers {
  extractAnchorLinks: (markdown: string) => string[]
  extractHeadings: (markdown: string) => string[]
  readMarkdown: (filePath: string) => string
}

const HELPER_PATH = fileURLToPath(new URL('../test-utils/readmeMarkdown.ts', import.meta.url))
const HELPER_NAMES = ['extractAnchorLinks', 'extractHeadings', 'readMarkdown'] as const

function assertReadmeMarkdownHelpers(value: unknown): asserts value is ReadmeMarkdownHelpers {
  assertObjectRecord(value)
  const missing = HELPER_NAMES.filter((name) => typeof value[name] !== 'function')
  if (missing.length > 0) {
    throw new TypeError(`${HELPER_PATH} 가 ${missing.join(', ')} 함수를 내보내지 않는다`)
  }
}

// 수집 오류가 나면 러너 요약이 테스트 0건 통과로 오보고할 수 있다.
// 헬퍼 로드 오류를 저장하고 케이스 안에서 던진다.
async function loadMarkdownHelpers(): Promise<ReadmeMarkdownHelpers | { loadError: unknown }> {
  try {
    const loaded: unknown = await import(HELPER_PATH)
    assertReadmeMarkdownHelpers(loaded)
    return loaded
  } catch (error: unknown) {
    return { loadError: error }
  }
}

const helperModule = await loadMarkdownHelpers()

function markdownHelpers(): ReadmeMarkdownHelpers {
  if ('loadError' in helperModule) throw helperModule.loadError
  return helperModule
}

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..')
const README_PATH = path.join(REPO_ROOT, 'README.md')

const readReadme = () => markdownHelpers().readMarkdown(README_PATH)

/** 구두점·공백·한글 처리의 기대 id를 예제 제목마다 명시한다. */
const SLUG_CORPUS = [
  {
    expected: 'dev--prod',
    note: '공백마다 하이픈 하나를 남긴다',
    text: 'dev / prod',
  },
  { expected: '단계-8종', note: '한글 + 숫자', text: '단계 8종' },
  { expected: 'feeds', note: '구두점 없는 단일 토큰', text: 'feeds' },
  { expected: '게이트는-언제-도는가', note: '공백 1자 → 하이픈 1개', text: '게이트는 언제 도는가' },
  { expected: 'sas-wiki', note: '하이픈은 **보존**된다(축약 금지)', text: 'sas-wiki' },
]

function assertInternalLinks(markdown: string) {
  const { extractAnchorLinks, extractHeadings } = markdownHelpers()
  const slugs = extractHeadings(markdown).map((heading) => slug(heading))
  const links = new Set(extractAnchorLinks(markdown))
  expect(slugs.length, 'README에서 제목을 찾지 못했다').toBeGreaterThan(0)
  expect(links.size, 'README에서 절간 링크를 찾지 못했다').toBeGreaterThan(0)

  const known = new Set(slugs)
  const missing = [...links]
    .filter((link) => !known.has(link))
    .map((link) => {
      const [prefix = ''] = link.split('-', 1)
      const near = slugs.filter((candidate) => candidate.includes(prefix))
      return `](#${link}) → 없음. 근접 후보: ${near.length > 0 ? near.join(', ') : '없음'}`
    })
  expect(missing, '깨진 절간 링크').toEqual([])
}

describe('README 앵커', () => {
  it('모든 절간 링크가 실제 제목으로 이어진다', () => {
    const markdown = readReadme()
    expect(() => {
      assertInternalLinks(markdown)
    }).not.toThrow()
  })

  it('앵커 검사는 짧은 문서를 허용하고 깨진 링크, 링크 누락, 제목 누락을 잡는다', () => {
    const markdown = '# 연습 / 안내\n\n[안내](#연습--안내)'
    assertInternalLinks(markdown)
    expect(() => {
      assertInternalLinks(markdown.replace('#연습--안내', '#연습-안내'))
    }).toThrow(/깨진 절간 링크/)
    expect(() => {
      assertInternalLinks('# 연습 / 안내')
    }).toThrow(/절간 링크를 찾지 못했다/)
    expect(() => {
      assertInternalLinks('[안내](#연습--안내)')
    }).toThrow(/제목을 찾지 못했다/)
  })
})

describe('공개 제목 id 규칙', () => {
  it.each(SLUG_CORPUS)('$text 는 $expected 로 간다', ({ expected, note, text }) => {
    expect(slug(text), `${text} — ${note}`).toBe(expected)
  })
})

/** 앞선 제목과 같은 기본 id(`slug`)를 내는 제목. 나온 순서대로 둘째 이후만 담는다. */
function duplicateBaseIds(headings: readonly string[]) {
  const seen = new Set<string>()
  return headings.filter((heading) => {
    const id = slug(heading)
    if (seen.has(id)) return true
    seen.add(id)
    return false
  })
}

describe('앵커 입력 처리', () => {
  it('README 제목의 기본 id가 전부 유일하다', () => {
    // 같은 기본 id가 두 번 나오면 둘째 제목에 접미사가 붙어 기본 id 링크로는 첫 제목에만 닿는다.
    const { extractHeadings } = markdownHelpers()
    const headings = extractHeadings(readReadme())

    expect(
      duplicateBaseIds(headings),
      '기본 id 가 겹치는 heading — 둘째부터 `-1` 접미사가 붙어 링크가 닿지 않는다',
    ).toEqual([])
  })

  it('기본 id 중복 검사는 글자가 달라도 같은 기본 id 를 내는 제목을 잡는다', () => {
    // 리터럴 코퍼스로 감도를 보인다 — 실 README 에 중복이 없어도 검사가 공허하지 않다.
    //   가운뎃점은 id 에서 지워지므로 두 제목은 글자가 달라도 같은 기본 id 를 낸다.
    expect(duplicateBaseIds(['교차 투자·중복 관계', '개요', '교차 투자중복 관계'])).toEqual([
      '교차 투자중복 관계',
    ])
    expect(duplicateBaseIds(['개요', '배경'])).toEqual([])
  })

  it('코드펜스 내부 제목을 링크 목적지로 인정하지 않는다', () => {
    const { extractHeadings } = markdownHelpers()
    const markdown = '# 실제 절\n\n```bash\n# 예제 주석\n```\n\n[실제 절](#실제-절)'
    expect(extractHeadings(markdown)).toEqual(['실제 절'])
    assertInternalLinks(markdown)
    expect(() => {
      assertInternalLinks(markdown.replace('#실제-절', '#예제-주석'))
    }).toThrow(/깨진 절간 링크/)
  })

  it('절간 링크 검사에서 외부 링크와 다른 파일 링크를 제외한다', () => {
    // 절간 링크는 제목과 대조할 수 있다. 외부 링크 확인에는 느리고 비결정적인 네트워크 요청이 필요하다.
    const { extractAnchorLinks } = markdownHelpers()

    expect(extractAnchorLinks('[안](#내부-절) 과 [밖](https://example.com/#조각)')).toEqual([
      '내부-절',
    ])
    expect(extractAnchorLinks('[문서](./OTHER.md)')).toEqual([])
  })
})
