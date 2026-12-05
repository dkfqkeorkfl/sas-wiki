// 빠진 피드 보고(findDroppedFeeds)의 회귀. 보고용이며 판정이 아니다 — 피드가 왜 빠졌는지는 구분하지 않는다.
import { describe, expect, it } from 'vitest'

import { findDroppedFeeds } from '../droppedFeeds.ts'

/** 12자리 피드 id 로 40자리 커밋 해시를 만든다. */
const commit = (id: string, subject: string) => ({ hash: id.padEnd(40, '0'), subject })

describe('findDroppedFeeds — 산출물에 없는 피드 커밋을 보고한다', () => {
  it('피드가 전부 산출물에 실렸으면 빈 목록을 낸다', () => {
    const commits = [
      commit('aaaaaaaaaaaa', 'feed: 하나'),
      commit('bbbbbbbbbbbb', 'feed: 둘'),
      commit('cccccccccccc', 'feed: 셋'),
    ]

    const dropped = findDroppedFeeds(
      commits,
      new Set(['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc']),
    )

    expect(dropped).toEqual([])
  })

  it('산출물에 없는 피드는 12자리 sha 와 제목으로 보고한다', () => {
    const commits = [
      commit('aaaaaaaaaaaa', 'feed: 하나'),
      commit('bbbbbbbbbbbb', 'feed: 둘'),
      commit('cccccccccccc', 'feed: 셋'),
    ]

    const dropped = findDroppedFeeds(commits, new Set(['aaaaaaaaaaaa', 'cccccccccccc']))

    expect(dropped).toEqual([{ sha: 'bbbbbbbbbbbb', subject: 'feed: 둘' }])
  })

  it('보고 순서는 입력 순서를 따른다', () => {
    const commits = [
      commit('111111111111', 'feed: 일'),
      commit('222222222222', 'feed: 이'),
      commit('333333333333', 'feed: 삼'),
      commit('444444444444', 'feed: 사'),
    ]

    const dropped = findDroppedFeeds(commits, new Set(['222222222222', '444444444444']))

    expect(dropped.map((entry) => entry.sha)).toEqual(['111111111111', '333333333333'])
  })

  it('피드 커밋이 없으면 빈 목록을 낸다', () => {
    expect(findDroppedFeeds([], new Set())).toEqual([])
  })

  it('12자리 id 가 같은 커밋은 한 건씩 따로 보고한다', () => {
    const commits = [
      { hash: `dddddddddddd1${'0'.repeat(27)}`, subject: 'feed: 앞' },
      { hash: `dddddddddddd2${'0'.repeat(27)}`, subject: 'feed: 뒤' },
    ]

    const dropped = findDroppedFeeds(commits, new Set())

    expect(dropped).toEqual([
      { sha: 'dddddddddddd', subject: 'feed: 앞' },
      { sha: 'dddddddddddd', subject: 'feed: 뒤' },
    ])
  })
})
