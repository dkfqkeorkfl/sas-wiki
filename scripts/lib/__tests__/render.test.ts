// @vitest-environment node
//
// scripts/lib/render.mjs (md→HTML 렌더러) — 계약 불변(포팅 회귀 고정)
//
// `escapeForEmbed` 는 테스트 대상이 아니다.
//   `prototype.html` 을 생성하는 writeBundle 이 없어 임베드 이스케이프의
//   **소비처가 0이 된다** → 함수 자체가 죽는다. 죽은 코드 + 죽은 테스트를 남기지 않는다.
//   함수와 테스트는 소비처가 있는 기능을 검증한다.
//   `render.ts` 의 검증 대상은 `renderMarkdownToHtml` 이다.
import { describe, expect, it } from 'vitest'

import { renderMarkdownToHtml } from '../render.ts'

const noWikilink = () => ({ exists: false, path: '' })

describe('renderMarkdownToHtml', () => {
  it('heading 은 slug anchor id 로, 문단은 <p> 로 렌더한다', () => {
    const html = renderMarkdownToHtml('# Hello World\n\nsome text', noWikilink)

    expect(html).toContain('<h1 id="hello-world">Hello World</h1>')
    expect(html).toContain('<p>some text</p>')
  })

  it('본문 특수문자는 HTML 엔티티로 이스케이프한다', () => {
    // 2번째 케이스: 본문 렌더는 escapeHtml(&lt;/&amp;) 경로다 — excerpt(평문)와 구분된다.
    const html = renderMarkdownToHtml('a < b & c', noWikilink)

    expect(html).toContain('&lt;')
    expect(html).toContain('&amp;')
  })
})
