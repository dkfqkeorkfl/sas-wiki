// 이력을 여는 도입부(`openHistory`)의 클론 요건.
//
// 입력은 문서 파일과 **전체 git 히스토리** 둘 다다. 얕은 클론은 생성 커밋과 `feed:` 커밋을 잘라 문서
//   id·날짜·피드를 오류 없이 틀리게 만들고, 부분 클론은 과거 시점 blob 을 가린다. 그래서 둘 다 응답을
//   내기 전에 원인과 복구 방법을 담아 실패해야 한다. 커밋이 하나도 없는 저장소는 고장이 아니라 읽을
//   이력이 없다는 참인 상태라 빈 결과다.
//
// 피드 생성 경로(`loadFeedHistory`)로 시험한다. summary 도 같은 도입부를 거친다.
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { defineGitRunner, makeGitRunner } from '../git.ts'
import { collectFeedItems, loadFeedHistory } from '../gitWalk.ts'
import {
  cleanup,
  commit,
  feedCommit,
  git,
  initVault,
  makeOut,
  writeDoc,
} from '#scripts/test-utils/tmpGitVault'

const DOC_ID = '0192a100-0000-7000-8000-0000000000a1'

const tmps: string[] = []
afterEach(() => {
  cleanup(...tmps.splice(0))
})

/** 문서 하나를 만든 뒤 그 문서를 고친 `feed:` 커밋이 있는 원본 저장소. */
function seedSource() {
  const source = initVault()
  tmps.push(source)
  writeDoc(source, '개념', { id: DOC_ID })
  commit(source, 'chore: 문서 추가')
  writeDoc(source, '개념', { id: DOC_ID, body: '## 정의\n\n고친 본문이다.\n' })
  feedCommit(source, { subject: '개념 문서 갱신' })
  return source
}

function cloneOf(source: string, options: readonly string[]) {
  const parent = makeOut()
  tmps.push(parent)
  const clone = path.join(parent, 'clone')
  git(parent, ['clone', '-q', ...options, pathToFileURL(source).href, clone])
  return clone
}

describe('클론 요건 — 히스토리가 빠진 클론은 응답 전에 실패한다', () => {
  it('전체 클론은 피드를 해석한다(대조군)', () => {
    const clone = cloneOf(seedSource(), [])

    const { items, sourceCommit } = loadFeedHistory(clone)

    expect(items.map(({ title, docs }) => ({ title, docs }))).toEqual([
      { title: '개념 문서 갱신', docs: [{ id: DOC_ID }] },
    ])
    expect(sourceCommit).toBe(git(clone, ['rev-parse', 'HEAD']))
  })

  it('얕은 클론은 얕은 히스토리라는 원인과 복구 명령을 담아 실패한다', () => {
    const clone = cloneOf(seedSource(), ['--depth', '1'])

    expect(() => loadFeedHistory(clone)).toThrow(
      /얕은\(shallow\) 히스토리입니다[\s\S]*--unshallow/u,
    )
  })

  it('부분 클론은 필터 이름을 담아 실패한다', () => {
    const source = seedSource()
    git(source, ['config', 'uploadpack.allowFilter', 'true'])
    const clone = cloneOf(source, ['--filter=blob:none'])

    expect(() => loadFeedHistory(clone)).toThrow(/partial clone\(필터 "blob:none"\)/u)
  })
})

describe('커밋이 없는 저장소 — 읽을 이력이 없다는 참인 상태다', () => {
  // 이력 부재 판정이 Git 의 영어 오류 문구를 읽는다. 기본 러너가 상속하는 로캘을 번역 없는 C 로 고정한다.
  beforeEach(() => {
    vi.stubEnv('LC_ALL', 'C')
  })

  it('피드는 빈 목록이고 세대 식별자는 없다', () => {
    const vault = initVault()
    tmps.push(vault)

    expect(loadFeedHistory(vault)).toMatchObject({ items: [], sourceCommit: null })
  })

  it('피드 후보 조회의 이력 부재가 아닌 실패는 그대로 전파한다', () => {
    const vault = initVault()
    tmps.push(vault)
    const real = makeGitRunner(vault)
    const runGit = defineGitRunner((args, options) => {
      if (args[0] === 'rev-list') throw new Error('fatal: Out of memory, malloc failed')
      return real(args, options)
    })

    expect(() => collectFeedItems(vault, { runGit })).toThrow(/Out of memory/u)
  })
})
