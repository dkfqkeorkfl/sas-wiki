// @vitest-environment node
//
// `git.ts` 계약 중 소스 본문을 직접 읽는 검사 — `makeGitRunner` 가 셸 없이 git 을 부른다.
// stub 러너로 파싱과 인자를 고정하는 나머지 계약은 `git.test.ts` 에 있다.
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const GIT_SOURCE = new URL('../git.ts', import.meta.url)

describe('makeGitRunner', () => {
  it('execFileSync 를 shell 없이 호출한다(인자 배열이 셸 문자열로 합쳐지지 않는다 — 인젝션 방지)', () => {
    // `shell: true` 는 Node 문서(child_process)가 명시하는 대로 command+args 를 한 셸 문자열로
    //   합쳐 실행한다 — git 인자에 셸 메타문자가 섞이면 그 순간 명령 인젝션 표면이 열린다.
    //   `typeof === 'function'` 단언만으로는 이 회귀를 잡지 못한다(함수라는 사실은 그대로다).
    const source = readFileSync(GIT_SOURCE, 'utf8')
    const start = source.indexOf('export function makeGitRunner')
    const end = source.indexOf('\nexport function', start + 1)
    const body = source.slice(start, end === -1 ? source.length : end)

    // 앵커: 함수 본문을 실제로 찾았고 여전히 execFileSync 로 git 을 부른다(부재 단언이 공허해지지 않게).
    expect(start).toBeGreaterThan(-1)
    expect(body).toContain("execFileSync('git', args,")
    expect(body).not.toMatch(/shell\s*:\s*true/u)
  })
})
