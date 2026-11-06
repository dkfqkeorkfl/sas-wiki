// 문서 검사 정책의 정상·위반 회귀. 실제 wiki 대신 격리 fixture를 사용한다.
import { describe, expect, it } from 'vitest'

import { checkCommitConventions } from '../documentInvariants.ts'

const WIKI_PREFIX = 'wiki/'

/** sha → `git show --name-status` stdout. 기존 `invariants.feed-only.test.mjs:36` 패턴 재사용. */
function stubGitStatuses(byHash: Readonly<Record<string, string>>) {
  return (args: readonly string[]) =>
    args.includes('show') ? (byHash[args.at(-1) ?? ''] ?? '') : ''
}

/** 문서 변경 상태별 컨벤션 검사 기대값. */
const STATUS_MATRIX = [
  { label: '빈 statuses(이관 이전 커밋)', raw: '', throws: false },
  { label: '수정만', raw: 'M\twiki/company/a.md', throws: false },
  { label: '추가만', raw: 'A\twiki/company/a.md', throws: false },
  { label: '삭제만', raw: 'D\twiki/company/a.md', throws: false },
  {
    label: '추가+삭제(문서 id 소실 시그니처)',
    raw: 'A\twiki/tech/x.md\nD\twiki/company/y.md',
    throws: true,
  },
  { label: 'git 이 인식한 rename', raw: 'R100\twiki/company/a.md\twiki/tech/a.md', throws: false },
  { label: 'vault 밖 파일만', raw: 'A\tREADME.md\nD\tdocs/old.md', throws: false },
]

describe('문서 변경 상태별 컨벤션 검사', () => {
  it.each(STATUS_MATRIX.filter((entry) => entry.throws))('$label', ({ raw }) => {
    const commits = [{ hash: 'c0ffee00gf01', subject: 'chore: 문서 변경 상태 검사' }]
    const check = () => {
      checkCommitConventions(commits, stubGitStatuses({ c0ffee00gf01: raw }), WIKI_PREFIX)
    }

    expect(check).toThrow(/컨벤션 위반/)
  })

  it.each(STATUS_MATRIX.filter((entry) => !entry.throws))('$label', ({ raw }) => {
    const commits = [{ hash: 'c0ffee00gf01', subject: 'chore: 문서 변경 상태 검사' }]
    const check = () => {
      checkCommitConventions(commits, stubGitStatuses({ c0ffee00gf01: raw }), WIKI_PREFIX)
    }

    expect(check).not.toThrow()
  })
})

describe('F-8 — 삭제가 보호를 줄이지 않는다 (GF2 pair)', () => {
  it('GF2: 이관 이전 커밋은 여전히 면제되고 A+D 는 여전히 throw 한다', () => {
    // ★ 두 방향을 **한 케이스 안에** 둔다. 한쪽만 두면 "전부 통과"·"전부 실패" 구현이 통과한다.
    //   ①(면제)은 FO7 과 같은 축이지만, 여기서는 *삭제 이후에도 살아 있는가* 를 묻는다 —
    //   그 줄이 사라지면 면제는 `filter` 결과가 비어 조건이 false 인 경로로 **자연히** 유지된다.
    const exempt = [{ hash: 'c0ffee00gf02', subject: 'chore: 옛 규칙 커밋' }]
    expect(() => {
      checkCommitConventions(exempt, stubGitStatuses({ c0ffee00gf02: '' }), WIKI_PREFIX)
    }).not.toThrow()

    const violating = [{ hash: 'c0ffee00gf03', subject: 'chore: 이동하며 재작성' }]
    expect(() => {
      checkCommitConventions(
        violating,
        stubGitStatuses({
          c0ffee00gf03: ['A\twiki/tech/x.md', 'D\twiki/company/y.md'].join('\n'),
        }),
        WIKI_PREFIX,
      )
    }).toThrow(/컨벤션 위반/)
  })
})
