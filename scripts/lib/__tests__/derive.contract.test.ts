import { describe, expect, it } from 'vitest'

import { derive } from '../derive.ts'

import type { Frontmatter } from '../parse.ts'

const ID = '0192a000-0000-7000-8000-0000000000aa'

function document(relPath: string, extra: Frontmatter = {}) {
  return {
    body: '## 개요\n\n기준 시점의 분석이다.\n',
    breadcrumb: relPath.split('/'),
    frontmatter: { id: ID, status: 'active', type: 'concept', ...extra },
    relPath,
  }
}

function generate(docs: Parameters<typeof derive>[0]) {
  return derive(
    docs,
    (args) =>
      [`${'a'.repeat(40)}\t2026-08-28T00:00:00Z`, '', `A\t${String(args.at(-1))}`].join('\n'),
    { wikiPrefix: 'wiki/' },
  )
}

describe('파일명이 표시 제목의 유일한 출처다', () => {
  it('filePath 없는 문서의 중복 블록 오류에 문서 상대 경로와 블록 id가 담긴다', () => {
    const doc = {
      ...document('concept/x'),
      body: '첫 문단 ^dup\n\n둘째 문단 ^dup\n',
    }

    expect(() => generate([doc])).toThrow('concept/x#dup')
  })

  it('경로 폴백이 pathToDoc의 문서에 filePath를 추가하지 않는다', () => {
    const doc = document('concept/x')
    const stored = generate([doc]).pathToDoc.get('concept/x')

    expect(stored).toMatchObject(doc)
    expect(stored).not.toHaveProperty('filePath')
  })

  it.each(['active', 'disable'])('%s 문서는 기존 title 대신 파일명 전체를 표시한다', (status) => {
    const { docs } = generate([
      document('TREND/2026-08/28. 원화 강세', {
        status,
        title: '옛 제목',
      }),
    ])
    const [doc] = docs
    if (doc === undefined) throw new Error('파생 문서가 없습니다')
    expect(doc.title).toBe('28. 원화 강세')
  })

  it.each(['삼성전자', 'AI사업과-우주개발', 'v2.0 분석'])(
    '파일명 %s의 공백·하이픈·마침표를 보존한다',
    (name) => {
      const [doc] = generate([document(`concept/${name}`)]).docs
      if (doc === undefined) throw new Error('파생 문서가 없습니다')
      expect(doc.title).toBe(name)
    },
  )

  it('날짜가 붙은 파일명으로 월별 트리를 정렬한다', () => {
    const later = document('REPORT/2026-08/28. 가 분석')
    const earlier = document('REPORT/2026-08/04. 나 분석', {
      id: '0192a000-0000-7000-8000-0000000000bb',
    })
    const { tree } = generate([later, earlier])
    const [report] = tree
    if (report === undefined) throw new Error('최상위 폴더가 없습니다')
    const [month] = report.children
    if (month === undefined) throw new Error('월별 폴더가 없습니다')
    expect(month.docs).toEqual([earlier.frontmatter.id, later.frontmatter.id])
  })
})
