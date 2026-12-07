// @vitest-environment node
//
// README 절간 앵커 정합
//
// ── README 제목을 바꿀 때 링크도 함께 검사해야 하는 이유 ────────────────────────────────
// README 제목 하나를 바꾸면 그 제목을 가리키던 `](#…)` 링크가 모두 동시에 깨진다. 마크다운 앵커는
// **깨져도 아무 도구가 red 를 내지 않는다** — 클릭하면 아무 데도 가지 않을 뿐이다. 그래서 링크가 가리키는
// id 가 README 제목에서 만든 id 집합에 있는지를 실행되는 단언으로 지킨다.
//
// ── 제목 id 규칙 ─────────────────────────────────────────────────────────────────────────
// 규칙의 정의는 공개 제목 id 모듈의 `slug`(github-slugger 2.0.0 동작)다. 소비자 화면·문서 링크 검사·
// README 검사가 같은 함수를 부르므로 규칙이 갈라지지 않는다. GitHub 이 README 를 실제로 렌더할 때의 id 와
// 완전히 같은지는 이 테스트가 보장하지 않는다 — 새 구두점이 든 제목이 GitHub 에서 같은 id 로 점프하는지는
// GitHub 화면에서 사람이 확인하는 영역이다.
//
// ── 결속 방향 ─────────────────────────────────────────────────────────────────────────────
// 링크 → 제목 **단방향**이다. 고아 제목(링크가 없는 절)은 정상이므로 반대 방향은 보지 않는다(억지로 만들면
// "모든 절에 링크를 달아라" 가 된다). 그 대신 **규칙의 리터럴 감도**와 **입력 위생**(제목 기본 id 유일·
// 코드펜스 제외·외부 링크 제외)이 짝이다.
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

// 규범 C10 — 헬퍼 부재를 collection error 가 아니라 케이스 실패로 만든다.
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

/**
 * 리터럴 코퍼스. 기대값은 **공개 slug 를 불러 유도하지 않는다** — 유도하면 규칙이 틀려도 기대가 함께
 * 틀린다. README 에 쓰였거나 쓰이는 모양의 제목에서 골랐다.
 */
const SLUG_CORPUS = [
  {
    expected: 'dev--prod',
    note: 'README 에 실재하는 링크 `#dev--prod` 가 이 값을 쓴다 — 공백마다 하이픈 하나, 축약하지 않는다',
    text: 'dev / prod',
  },
  { expected: '불변식-8종', note: '한글 + 숫자', text: '불변식 8종' },
  { expected: 'feeds', note: '구두점 없는 단일 토큰', text: 'feeds' },
  { expected: '게이트는-언제-도는가', note: '공백 1자 → 하이픈 1개', text: '게이트는 언제 도는가' },
  { expected: 'sas-wiki', note: '하이픈은 **보존**된다(축약 금지)', text: 'sas-wiki' },
]

describe('README 앵커 — 코퍼스 비공허 (AC0 · H3)', () => {
  it('AC0: 링크와 heading 이 실제로 파싱됐다', () => {
    // 하한은 **리터럴**이다(실측 heading 41 · distinct 링크 16). 파서가 죽으면 AC1 이
    //   "0개 링크가 전부 해석됐다" 로 **조용히 통과**한다 — 부재 가드의 전형적 공허다.
    const { extractAnchorLinks, extractHeadings } = markdownHelpers()

    const markdown = readReadme()
    expect(extractHeadings(markdown).length).toBeGreaterThanOrEqual(30)
    expect(new Set(extractAnchorLinks(markdown)).size).toBeGreaterThanOrEqual(9)
  })
})

describe('README 앵커 — 링크가 전부 절에 닿는다 (AC1 pin · CX-6I)', () => {
  it('AC1: 모든 `](#slug)` 가 heading slug 집합에 있다', () => {
    // ✅ 깨진 앵커를 검출해 README 제목 개정의 안전망으로 쓴다.
    // ★ 실패 메시지가 링크·슬러그·근접 후보를 담는다 — "어디가 깨졌나" 를 찾느라 README 를
    //   훑게 만들면 구현자는 가드를 끄는 쪽을 고른다.
    const { extractAnchorLinks, extractHeadings } = markdownHelpers()
    const markdown = readReadme()
    const slugs = extractHeadings(markdown).map((heading) => slug(heading))
    const known = new Set(slugs)

    const missing = [...new Set(extractAnchorLinks(markdown))]
      .filter((link) => !known.has(link))
      .map((link) => {
        const [prefix = ''] = link.split('-', 1)
        const near = slugs.filter((candidate) => candidate.includes(prefix))
        return `](#${link}) → 없음. 근접 후보: ${near.length > 0 ? near.join(', ') : '없음'}`
      })

    expect(
      missing,
      '깨진 절간 링크 — 제목을 바꿨으면 그 제목을 가리키는 링크도 **같은 커밋에서** 고쳐라.',
    ).toEqual([])
  })
})

describe('제목 id 규칙 감도 — 리터럴 코퍼스 (AC2 · H8)', () => {
  it.each(SLUG_CORPUS)('AC2: $text 는 $expected 로 간다', ({ expected, note, text }) => {
    expect(slug(text), `${text} — ${note}`).toBe(expected)
  })
})

describe('README 의 `#dev--prod` 링크는 공개 slug 로 만든 제목 id 에 닿는다', () => {
  it('공개 slug 는 `dev / prod` 를 `dev--prod` 로 만들고 README 의 `](#dev--prod)` 링크가 제목 id 집합에 있다', () => {
    // 공백마다 하이픈 하나를 남기고 연속 하이픈을 줄이지 않는 규칙이라야 README 에 실재하는 이 링크가 닿는다.
    //   연속 하이픈을 축약하는 규칙(`dev-prod`)으로 바꾸면 문서는 멀쩡한데 이 단언이 red 가 된다.
    const { extractAnchorLinks, extractHeadings } = markdownHelpers()
    const markdown = readReadme()
    const ids = new Set(extractHeadings(markdown).map((heading) => slug(heading)))

    expect(slug('dev / prod')).toBe('dev--prod')
    expect(extractAnchorLinks(markdown)).toContain('dev--prod')
    expect(ids.has('dev--prod')).toBe(true)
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

describe('앵커 입력 위생 (AC4·AC5·AC7)', () => {
  it('AC4: heading 의 기본 id 가 전부 유일하다 (pin)', () => {
    // 같은 기본 id 를 내는 제목이 둘 있으면 GitHub 과 공개 slugger 는 둘째부터 `-1` 접미사를 붙인다.
    //   링크는 접미사 없는 기본 id 를 가리키므로 둘째 절로는 링크가 닿지 않는다 — 접미사로 통과시키지 않고
    //   기본 id 중복을 실패로 본다. 제목 글자가 달라도 구두점만 다르면 기본 id 가 같을 수 있어 제목 글자가
    //   아니라 기본 id 를 비교한다.
    const { extractHeadings } = markdownHelpers()
    const headings = extractHeadings(readReadme())

    expect(headings.length).toBeGreaterThanOrEqual(30)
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

  it('AC5: 코드펜스 안의 `#` 줄을 heading 으로 세지 않는다', () => {
    // ★ 앵커가 실재한다: `README.md` 의 bash 코드펜스에 `#` 주석 줄이 **실제로 있다**.
    //   펜스를 안 보면 heading 수가 부풀고 slug 집합이 오염되어 AC1 이 조용히 넓어진다.
    const { extractHeadings } = markdownHelpers()
    const markdown = readReadme()

    const fenceBlind = markdown.split('\n').filter((line) => /^#{1,6}\s+/.test(line)).length
    const parsed = extractHeadings(markdown).length

    expect(parsed).toBeLessThan(fenceBlind)
    // 리터럴 코퍼스로 감도를 직접 보인다(실 README 수치에 의존하지 않는 true positive/negative).
    expect(extractHeadings('# 진짜\n\n```bash\n# 가짜 주석\n```\n\n## 진짜2\n')).toEqual([
      '진짜',
      '진짜2',
    ])
  })

  it('AC7: 외부 링크(`](http…`)는 검사 대상이 아니다 (pin · 범위 못)', () => {
    // ★ 다음 사람이 "왜 외부 링크는 안 보나" 로 범위를 넓히는 것을 막는다 — 네트워크 의존은
    //   비결정적이고 느리며, 이 가드의 주제(문서 내부 정합)와 축이 다르다. 결정을 **주석이 아니라
    //   실행되는 단언**으로 남긴다.
    const { extractAnchorLinks } = markdownHelpers()

    expect(extractAnchorLinks('[안](#내부-절) 과 [밖](https://example.com/#조각)')).toEqual([
      '내부-절',
    ])
    expect(extractAnchorLinks('[문서](./OTHER.md)')).toEqual([])
  })
})
