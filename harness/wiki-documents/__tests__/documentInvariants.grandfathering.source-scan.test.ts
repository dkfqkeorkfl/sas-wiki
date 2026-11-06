import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const INVARIANTS_PATH = path.join(REPO_ROOT, 'harness/wiki-documents/documentInvariants.ts')

describe('커밋 컨벤션의 grandfathering 근거', () => {
  it('GF3: grandfathering 근거가 `checkCommitConventions` 함수 도크에 있고 CN1·FO7 을 지목한다', () => {
    const source = readFileSync(INVARIANTS_PATH, 'utf8')
    const lines = source.split('\n')
    const signature = lines.findIndex((line) =>
      line.includes('export function checkCommitConventions'),
    )

    // 함수가 실재하는지 확인해 도크 탐색 실패와 근거 누락을 구분한다.
    expect(signature).toBeGreaterThan(0)

    const doc = []
    for (let index = signature - 1; index >= 0; index -= 1) {
      const line = (lines[index] ?? '').trim()
      if (line === '') break
      if (!line.startsWith('*') && !line.startsWith('/*') && !line.startsWith('//')) break
      doc.unshift(line)
    }

    const text = doc.join('\n')
    expect(doc.length, '함수 도크가 없다').toBeGreaterThan(0)
    expect(text, 'grandfathering 근거가 지목해야 할 케이스 id').toContain('CN1')
    expect(text, 'grandfathering 근거가 지목해야 할 케이스 id').toContain('FO7')
  })
})
