import { describe, expect, it } from 'vitest'

import { isEmptyHistory, isGitFailure } from '../git.ts'

const failures = [
  { name: '문자열', value: 'fatal: bad revision HEAD', isFailure: false },
  { name: '함수', value: Math.abs, isFailure: true },
  { name: '메시지 없는 객체', value: { status: 1 }, isFailure: true },
]

describe('isGitFailure — 실패 값의 형태를 판별한다', () => {
  it.each(failures)('$name의 판별 결과를 보존한다', ({ value, isFailure }) => {
    expect(isGitFailure(value)).toBe(isFailure)
  })
})

describe('isEmptyHistory — 이력 부재를 뜻하는 오류 문구만 인정한다', () => {
  it.each(failures)('$name는 빈 이력으로 보지 않는다', ({ value }) => {
    expect(isEmptyHistory(value)).toBe(false)
  })
})
