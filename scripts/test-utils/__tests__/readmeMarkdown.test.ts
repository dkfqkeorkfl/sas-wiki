import { expect, it } from 'vitest'

import { extractAnchorLinks, extractHeadings } from '../readmeMarkdown.ts'

it('LF와 CRLF에서 같은 제목과 본문 앵커를 찾는다', () => {
  const lines = ['# 개요', '[자료](#자료)', '~~~sh', '# 예제 주석', '~~~', '## 자료 ##']

  for (const newline of ['\n', '\r\n']) {
    const markdown = lines.join(newline)

    expect(extractHeadings(markdown)).toEqual(['개요', '자료'])
    expect(extractAnchorLinks(markdown)).toEqual(['자료'])
  }
})
