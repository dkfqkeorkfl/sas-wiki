import { afterEach, describe, expect, it } from 'vitest'

import {
  collectGitLog,
  getFileHistory,
  isEmptyHistory,
  isGitFailure,
  makeGitRunner,
  parseCommitRecords,
} from '../git.ts'
import { cleanup, git, initVault, writeDoc } from '#scripts/test-utils/tmpGitVault'

const DOC_ID = '0192a100-0000-7000-8000-0000000000b1'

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

const HASH = 'c'.repeat(40)
const RECORD = `${HASH}\u{0}2026-01-01T00:00:00Z\u{0}제목\u{0}본문\u{0}`

describe('parseCommitRecords — 마지막 레코드 뒤에는 git 이 붙이는 개행만 온다', () => {
  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
    ['개행 없음', ''],
  ])('후행이 %s 이면 레코드 하나를 낸다', (_name, trailer) => {
    expect(parseCommitRecords(RECORD + trailer)).toEqual([
      { authorDate: '2026-01-01T00:00:00Z', body: '본문', hash: HASH, subject: '제목' },
    ])
  })

  it('마지막 NUL 뒤에 다른 글자가 남으면 레코드를 밀지 않고 멈춘다', () => {
    expect(() => parseCommitRecords(`${RECORD}garbage\n`)).toThrow(/후행 데이터/u)
  })
})

/** 이력 부재와 무관한 git 실패 — 권한 오류처럼 원인을 그대로 알려야 하는 실패다. */
function gitFailure(stderr: string) {
  return Object.assign(new Error('Command failed: git'), { status: 128, stderr })
}

/** 미리 만든 실패를 그대로 던지는 러너. */
function failingRunner(failure: Error) {
  return () => {
    throw failure
  }
}

/** 동작이 던진 값을 돌려준다. 던지지 않으면 그 사실로 실패한다. */
function thrownBy(action: () => unknown): unknown {
  try {
    action()
  } catch (error: unknown) {
    return error
  }
  throw new Error('예외가 나지 않았다')
}

describe('이력 조회 — 이력 부재만 빈 결과로 읽고 그 밖의 실패는 전파한다', () => {
  const tmps: string[] = []
  afterEach(() => {
    cleanup(...tmps.splice(0))
  })

  it('getFileHistory 는 커밋이 없는 저장소에 있는 문서에 빈 이력을 낸다', () => {
    const vault = initVault()
    tmps.push(vault)
    // 문서는 작업 트리와 인덱스에 있지만 커밋은 아직 없다. 파일 부재가 아니라 이력 부재로 빈 결과가 나와야 한다.
    writeDoc(vault, 'new', { id: DOC_ID })
    git(vault, ['add', '-A'])
    // 이력 부재 판정이 Git 의 영어 오류 문구를 읽으므로 번역되지 않은 메시지로 실행한다.
    const runGit = makeGitRunner(vault, { env: { ...process.env, LC_ALL: 'C' } })

    expect(getFileHistory(runGit, 'wiki/new.md')).toEqual([])
  })

  it('getFileHistory 는 이력 부재가 아닌 실패를 같은 오류 객체로 던진다', () => {
    const failure = gitFailure("fatal: unable to access '.git/objects': Permission denied")

    expect(thrownBy(() => getFileHistory(failingRunner(failure), 'wiki/doc.md'))).toBe(failure)
  })

  it('collectGitLog 는 이력 부재가 아닌 실패를 같은 오류 객체로 던진다', () => {
    const failure = gitFailure('fatal: not a git repository (or any of the parent directories)')

    expect(thrownBy(() => collectGitLog(failingRunner(failure)))).toBe(failure)
  })
})
