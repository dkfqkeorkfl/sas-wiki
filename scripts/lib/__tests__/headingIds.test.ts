// @vitest-environment node
//
// 공개 제목 id 모듈의 동작을 확인한다.
//
// 제목 id 규칙은 `github-slugger` 2.0.0 의 `slug()` 동작이다. 소비자 화면의 렌더 id, 문서 링크 검사,
// README 앵커 검사가 모두 이 모듈 하나를 부르므로 규칙이 갈라지지 않는다.
//
// 기대값은 패키지를 불러 유도하지 않고 리터럴로 적는다. 유도하면 모듈이 규칙을 바꿔도 기대가 함께
// 바뀐다. 리터럴은 위키·README 의 실제 제목과 규칙의 경계(기호 삭제·연속 공백·대소문자·빈 문자열)에서
// 골랐다. 실제 위키 제목 전수가 패키지와 같은 값인지는 `headingIds.contract.test.ts` 가 본다.
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/** 이 테스트가 기대하는 공개 모듈 표면. 모듈의 타입 선언이 아니라 테스트가 요구하는 계약이다. */
interface HeadingSlugger {
  slug: (text: string) => string
}

interface HeadingIdsModule {
  createSlugger: () => HeadingSlugger
  slug: (text: string) => string
}

const MODULE_PATH = fileURLToPath(new URL('../headingIds.ts', import.meta.url))

function assertHeadingIdsModule(value: unknown): asserts value is HeadingIdsModule {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('slug' in value) ||
    typeof value.slug !== 'function' ||
    !('createSlugger' in value) ||
    typeof value.createSlugger !== 'function'
  ) {
    throw new TypeError(`${MODULE_PATH} 가 slug·createSlugger 함수를 내보내지 않는다`)
  }
}

// 모듈이 없을 때 수집 오류로 파일 전체가 사라지지 않고 케이스마다 실패하게 한다.
async function loadHeadingIds(): Promise<HeadingIdsModule | { loadError: unknown }> {
  try {
    const loaded: unknown = await import(MODULE_PATH)
    assertHeadingIdsModule(loaded)
    return loaded
  } catch (error: unknown) {
    return { loadError: error }
  }
}

const loaded = await loadHeadingIds()

function headingIds(): HeadingIdsModule {
  if ('loadError' in loaded) throw loaded.loadError
  return loaded
}

describe('slug — 제목 평문을 id 로 바꾼다', () => {
  it.each([
    // 공백은 하나씩 하이픈이 되고 축약하지 않는다. 슬래시는 지운다.
    { text: 'dev / prod', id: 'dev--prod' },
    // 괄호를 지우고 영문은 소문자로 바꾼다. 한글은 그대로 둔다.
    { text: '달러인덱스(DXY) 메커니즘', id: '달러인덱스dxy-메커니즘' },
    // 가운뎃점(·)은 지운다. 앞뒤 낱말이 하이픈 없이 붙는다.
    { text: '교차 투자·중복 관계', id: '교차-투자중복-관계' },
    {
      text: 'xAI·X Corp 합병이 선례가 되지 못하는 이유',
      id: 'xaix-corp-합병이-선례가-되지-못하는-이유',
    },
    // 이미 id 모양인 제목은 그대로다.
    { text: 'sas-wiki', id: 'sas-wiki' },
    // 밑줄·하이픈·숫자는 남기고 대문자는 소문자로 바꾼다.
    { text: 'Node_24 Ready-2', id: 'node_24-ready-2' },
    // 연속 공백은 하이픈 여러 개가 된다.
    { text: 'a  b', id: 'a--b' },
    // 앞뒤 공백을 다듬지 않는다. 다듬는 일은 제목 평문을 만드는 쪽의 몫이다.
    { text: ' a ', id: '-a-' },
    // 빈 제목은 빈 id 다. 빈 id 를 거절하는 일은 문서 검사기의 몫이며 이 모듈은 값을 바꾸지 않는다.
    { text: '', id: '' },
  ])('$text → $id', ({ text, id }) => {
    expect(headingIds().slug(text)).toBe(id)
  })

  it('같은 입력을 여러 번 불러도 접미사 없이 같은 id 를 낸다', () => {
    const { slug } = headingIds()

    expect([slug('개요'), slug('개요'), slug('개요')]).toEqual(['개요', '개요', '개요'])
  })
})

describe('createSlugger — 한 문서 안의 중복 제목에 접미사를 붙인다', () => {
  it('같은 제목이 반복되면 둘째부터 -1, -2 를 붙인다', () => {
    const slugger = headingIds().createSlugger()

    expect(['a', 'a', 'a'].map((text) => slugger.slug(text))).toEqual(['a', 'a-1', 'a-2'])
  })

  it('접미사를 붙인 id 가 이미 쓰였으면 그 id 에 다시 접미사를 붙인다', () => {
    const slugger = headingIds().createSlugger()

    expect(['a', 'a', 'a-1'].map((text) => slugger.slug(text))).toEqual(['a', 'a-1', 'a-1-1'])
  })

  it('접미사를 붙이기 전 id 는 slug 와 같은 규칙으로 만든다', () => {
    const slugger = headingIds().createSlugger()

    expect(['dev / prod', '교차 투자·중복 관계'].map((text) => slugger.slug(text))).toEqual([
      'dev--prod',
      '교차-투자중복-관계',
    ])
  })

  it('새로 만든 slugger 는 다른 slugger 가 쓴 id 를 모르고 처음부터 센다', () => {
    const { createSlugger } = headingIds()
    const first = createSlugger()
    first.slug('a')
    first.slug('a')

    const second = createSlugger()

    expect(second.slug('a')).toBe('a')
    expect(first.slug('a')).toBe('a-2')
  })

  it('slugger 가 쓴 id 는 상태 없는 slug 의 결과를 바꾸지 않는다', () => {
    const { createSlugger, slug } = headingIds()
    const slugger = createSlugger()
    slugger.slug('a')
    slugger.slug('a')

    expect(slug('a')).toBe('a')
  })

  it('slugger 는 slug 하나만 드러내고 내부 기록·초기화 수단을 드러내지 않는다', () => {
    const slugger = headingIds().createSlugger()

    expect(publicMembers(slugger)).toEqual(['slug'])
    expect(typeof slugger.slug).toBe('function')
  })
})

/** 객체와 그 프로토타입 사슬(Object.prototype 제외)에서 접근할 수 있는 멤버 이름. 비공개 필드는 보이지 않는다. */
function publicMembers(value: object) {
  const names = new Set<string>()
  let current: unknown = value
  while (typeof current === 'object' && current !== null && current !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(current)) {
      if (name !== 'constructor') names.add(name)
    }
    current = Object.getPrototypeOf(current)
  }
  return [...names].toSorted()
}
