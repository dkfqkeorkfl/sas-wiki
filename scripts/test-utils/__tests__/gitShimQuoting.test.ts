// @vitest-environment node
//
// git 래퍼 셸 스크립트의 경로 인용 — `$()`·백틱·작은따옴표가 든 임시 경로가 **문자 그대로** 쓰이는가.
//
// 래퍼는 경로를 셸 스크립트 본문에 박는다. 큰따옴표 인용이면 경로 속 `$(…)`·백틱이 래퍼가 실행될 때
// 명령으로 해석돼 경로가 변형되거나 명령이 실행된다. 임시 디렉토리의 부모 이름에 그런 문자를 넣어 두고
// 래퍼를 실제로 실행해 확인한다(경로는 `TMPDIR` 로 정한다).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { makeSlowGitShim } from '../cursorVault.ts'
import { makeGitCountShim } from '../gitCountShim.ts'
import { shellSingleQuote } from '../shellQuote.ts'
import { makeOut } from '../tmpGitVault.ts'

// 인용이 깨진 래퍼는 자기 자신을 다시 실행하며 끝나지 않으므로 호출에 상한을 둔다.
const SPAWN_TIMEOUT_MS = 10_000
const MARKER_NAME = 'injected'
// 경로에 `/` 가 들어가면 디렉토리가 갈라지므로 표지는 상대 이름으로 두고 자식의 cwd 를 샌드박스로 한다.
const HOSTILE_DIR_NAME = `a$(touch ${MARKER_NAME})b\`touch ${MARKER_NAME}\`c'd"e$HOME`

describe('git 래퍼 — 위험한 문자가 든 경로의 인용', () => {
  let sandbox = ''

  beforeEach((context) => {
    sandbox = makeOut()
    const created = sandbox
    context.onTestFinished(() => {
      // `cleanup` 은 `os.tmpdir()` 기준으로 경로를 검증하는데 이 테스트는 `TMPDIR` 를 바꿨으므로 직접 지운다.
      rmSync(created, { force: true, recursive: true })
    })
    const hostile = path.join(sandbox, HOSTILE_DIR_NAME)
    mkdirSync(hostile)
    vi.stubEnv('TMPDIR', hostile)
  })

  it('계수 래퍼는 경로 속 명령 치환을 실행하지 않고 실제 git 으로 위임하며 호출을 기록한다', () => {
    const shim = makeGitCountShim()

    const result = spawnSync('git', ['--version'], {
      cwd: sandbox,
      encoding: 'utf8',
      env: shim.env(),
      timeout: SPAWN_TIMEOUT_MS,
    })

    expect(result.status).toBe(0)
    expect(result.stdout).toMatch(/^git version /u)
    expect(existsSync(path.join(sandbox, MARKER_NAME))).toBe(false)
    expect(shim.read()).toEqual([['--version']])
  })

  it('느린 래퍼는 경로 속 명령 치환을 실행하지 않고 실제 git 으로 위임한다', () => {
    const shim = makeSlowGitShim(0)

    const result = spawnSync('git', ['--version'], {
      cwd: sandbox,
      encoding: 'utf8',
      env: shim.env(process.env),
      timeout: SPAWN_TIMEOUT_MS,
    })

    expect(result.status).toBe(0)
    expect(result.stdout).toMatch(/^git version /u)
    expect(existsSync(path.join(sandbox, MARKER_NAME))).toBe(false)
  })
})

describe('shellSingleQuote', () => {
  it.each([
    ['평범한 경로', 'dir/a b/c'],
    ['명령 치환과 백틱', 'dir/$(echo x)`echo y`'],
    ['작은따옴표', "dir/it's"],
    ['연속 작은따옴표', "''"],
    ['큰따옴표·변수·역슬래시', 'dir/"$HOME"\\n'],
    ['빈 문자열', ''],
  ])('%s 를 셸이 한 단어로 읽어 원문 그대로 돌려준다', (_name, value) => {
    const result = spawnSync('sh', ['-c', 'printf %s ' + shellSingleQuote(value)], {
      encoding: 'utf8',
    })

    expect(result.stdout).toBe(value)
  })
})
