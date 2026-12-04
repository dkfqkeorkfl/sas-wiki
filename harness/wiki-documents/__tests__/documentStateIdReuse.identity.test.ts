// 삭제된 문서의 id 를 다시 쓴 문서는 문서 검사가 제외하지 않는다.
//
// 피드는 커밋이 건드린 경로에서 그 시점의 id 를 읽어 싣고, 그 id 가 지금 어느 문서인지는 소비자가
//   summary 와 대조해 정한다. 그래서 지운 문서의 id 를 다른 경로나 같은 경로의 새 문서가 다시 써도
//   문서 검사가 따로 막을 근거가 없다. 커밋 훅의 불변성 판단에서도 지운 뒤 다시 만든 문서는 "처음
//   등록"이다. 살아 있는 두 문서가 같은 id 를 가지면(DUPLICATE_ID) 둘 다, 등록된 id 를 다른 값으로
//   바꾸면(ID_TAMPERED) 그 문서를 계속 제외한다.
import { describe, expect, it } from 'vitest'

import { cleanup, commit, git, initVault, writeDoc } from '#scripts/test-utils/tmpGitVault'

import { inspectVault } from '../documentIntegrity.ts'

const ID_REUSED = '0193b000-0000-7000-8000-0000000000a1'
const ID_SHARED = '0193b000-0000-7000-8000-0000000000b2'
const ID_CHANGED = '0193b000-0000-7000-8000-0000000000c3'

interface Inspection {
  error: unknown
  reasons: string[] | null
}

/** 정책 실패 전에 전달되는 리포트의 제외 사유와, 검사가 던진 오류를 함께 돌려준다. */
function inspect(vault: string): Inspection {
  const observed: Inspection = { error: null, reasons: null }
  try {
    inspectVault({
      env: 'prod',
      onReport: (report) => {
        observed.reasons = report.excluded.map((entry) => entry.reasonCode).toSorted()
      },
      vault,
    })
  } catch (error) {
    observed.error = error
  }
  return observed
}

/** `company/구문서` 를 id 와 함께 만들고 지운다. */
function seedDeletedDoc(vault: string) {
  writeDoc(vault, 'company/구문서', { id: ID_REUSED })
  commit(vault, 'chore: 구문서 생성')
  git(vault, ['rm', '-q', 'wiki/company/구문서.md'])
  commit(vault, 'chore: 구문서 삭제')
}

describe('삭제된 문서의 id 재사용', () => {
  it.each([
    { label: '다른 경로에서', rel: 'tech/새문서' },
    { label: '같은 경로에서', rel: 'company/구문서' },
  ])('삭제된 문서의 id 를 새 문서가 $label 다시 써도 제외하지 않는다', ({ rel }) => {
    const vault = initVault()
    try {
      seedDeletedDoc(vault)
      writeDoc(vault, rel, { id: ID_REUSED })
      commit(vault, 'chore: 지운 문서의 id 로 새 문서 생성')

      const { error, reasons } = inspect(vault)

      expect(reasons).toEqual([])
      expect(error).toBeNull()
    } finally {
      cleanup(vault)
    }
  })

  it('삭제된 id 를 다시 쓴 저장소에서도 살아 있는 두 문서가 같은 id 를 가지면 둘 다 제외한다', () => {
    const vault = initVault()
    try {
      seedDeletedDoc(vault)
      writeDoc(vault, 'tech/새문서', { id: ID_REUSED })
      writeDoc(vault, 'concept/원본', { id: ID_SHARED })
      writeDoc(vault, 'concept/복사본', { id: ID_SHARED })
      commit(vault, 'chore: 재사용 문서와 같은 id 의 두 문서 생성')

      const { error, reasons } = inspect(vault)

      expect(reasons).toEqual(['DUPLICATE_ID', 'DUPLICATE_ID'])
      expect(error).toBeInstanceOf(Error)
      expect(String(error)).toContain('DUPLICATE_ID')
    } finally {
      cleanup(vault)
    }
  })

  it('지운 경로에 옛 id 로 다시 만든 문서도 그 id 를 바꾸면 ID_TAMPERED 로 제외한다', () => {
    const vault = initVault()
    try {
      seedDeletedDoc(vault)
      writeDoc(vault, 'company/구문서', { id: ID_REUSED })
      commit(vault, 'chore: 같은 경로에 옛 id 로 다시 생성')
      writeDoc(vault, 'company/구문서', { id: ID_CHANGED })
      commit(vault, 'chore: 다시 만든 문서의 id 변경')

      const { error, reasons } = inspect(vault)

      expect(reasons).toEqual(['ID_TAMPERED'])
      expect(String(error)).toContain(`원래 id(${ID_REUSED})`)
    } finally {
      cleanup(vault)
    }
  })
})
