import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { loadSchema, validateItem } from '../schemaValidator.ts'

const schema = loadSchema(
  fileURLToPath(new URL('../../schema/wiki-frontmatter.schema.json', import.meta.url)),
)

describe('파일명 제목을 사용하는 문서 스키마', () => {
  it('frontmatter title 없이 문서 스키마를 통과한다', () => {
    const frontmatter = {
      id: '0192a000-0000-7000-8000-0000000000aa',
      status: 'active',
      type: 'concept',
    }

    expect(validateItem(frontmatter, schema)).toEqual([])
  })
})
