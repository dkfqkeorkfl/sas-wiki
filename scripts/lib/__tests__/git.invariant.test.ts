import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { memoizeGitRunner } from '../git.ts'
import type { SpawnSyncReturns } from 'node:child_process'
import type { GitFailure, GitRunOptions, GitTextOptions } from '../git.ts'

type FixtureGitRunner = (args: readonly string[], options?: GitRunOptions) => string

function forwardFixtureRunner(stub: FixtureGitRunner) {
  function run(...args: Parameters<FixtureGitRunner>) {
    return stub(...args)
  }
  return run
}

function isErrnoError(error: unknown): error is GitFailure {
  return typeof error === 'object' && error !== null
}

function killTimedOutGit(result: SpawnSyncReturns<string> | undefined, pidFile: string) {
  if (!isErrnoError(result?.error) || result.error.code !== 'ETIMEDOUT' || !existsSync(pidFile))
    return
  try {
    process.kill(Number(readFileSync(pidFile, 'utf8')), 'SIGKILL')
  } catch (error: unknown) {
    if (!isErrnoError(error) || error.code !== 'ESRCH') throw error
  }
}

describe('한 실행의 Git 조회 공유', () => {
  it('같은 질의는 성공 결과를 공유하고 인자를 그대로 전달한다', () => {
    const real = vi.fn(() => 'result')
    const run = memoizeGitRunner(forwardFixtureRunner(real))
    const args = ['show', 'HEAD:wiki/문서.md']
    const options: GitTextOptions = { input: '문서 원문', encoding: 'utf8' }
    expect(run(args, options)).toBe('result')
    expect(run([...args], { ...options })).toBe('result')
    expect(real).toHaveBeenCalledExactlyOnceWith(args, options)
  })

  it('stdin·encoding·명령이 다르면 별도로 조회한다', () => {
    const real = vi.fn<FixtureGitRunner>((_args, options) => {
      const input = options?.input
      if (typeof input !== 'string') throw new TypeError('이 Git 목은 문자열 입력을 받습니다')
      const encoding = options?.encoding
      return `${input}:${String(encoding)}`
    })
    const run = memoizeGitRunner(forwardFixtureRunner(real))
    expect(run(['blame'], { input: '첫 원문', encoding: 'utf8' })).toBe('첫 원문:utf8')
    expect(run(['blame'], { input: '다른 원문', encoding: 'utf8' })).toBe('다른 원문:utf8')
    expect(run(['blame'], { input: '첫 원문', encoding: 'buffer' })).toBe('첫 원문:buffer')
    run(['show'], { input: '첫 원문', encoding: 'utf8' })
    expect(real).toHaveBeenCalledTimes(4)
  })

  it('encoding 생략과 null 은 결과 형식이 달라 별도로 조회한다', () => {
    const real = vi.fn<FixtureGitRunner>((_args, options = {}) =>
      options.encoding === null ? '바이트' : '문자열',
    )
    const run = memoizeGitRunner(forwardFixtureRunner(real))
    expect(run(['show', 'HEAD'])).toBe('문자열')
    expect(run(['show', 'HEAD'], { encoding: null })).toBe('바이트')
    expect(real).toHaveBeenCalledTimes(2)
  })

  it('실패는 캐시하지 않고 다음 시도에서 성공할 수 있다', () => {
    const failure = new Error('fixture Git I/O')
    const real = vi
      .fn<() => string>()
      .mockImplementationOnce(() => {
        throw failure
      })
      .mockReturnValue('recovered')
    const run = memoizeGitRunner(forwardFixtureRunner(real))
    expect(() => run(['show'])).toThrow(failure)
    expect(run(['show'])).toBe('recovered')
    expect(run(['show'])).toBe('recovered')
    expect(real).toHaveBeenCalledTimes(2)
  })

  it('서로 다른 실행 사이에는 결과를 공유하지 않는다', () => {
    const real = vi.fn<() => string>().mockReturnValueOnce('old').mockReturnValueOnce('new')
    expect(memoizeGitRunner(forwardFixtureRunner(real))(['rev-parse', 'HEAD'])).toBe('old')
    expect(memoizeGitRunner(forwardFixtureRunner(real))(['rev-parse', 'HEAD'])).toBe('new')
  })
})

describe('Git 자식의 유한 종료', () => {
  it('SIGTERM을 무시하는 Git도 지정한 종료 신호로 중단하고 원인을 반환한다', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'wiki-git-timeout-'))
    const pidFile = path.join(dir, 'pid')
    let result: SpawnSyncReturns<string> | undefined
    try {
      const shim = path.join(dir, 'git')
      writeFileSync(
        shim,
        `#!${process.execPath}\nimport { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid))\nprocess.on('SIGTERM', () => {})\nsetInterval(() => {}, 1000)\n`,
      )
      chmodSync(shim, 0o755)
      const source = `import { makeGitRunner } from ${JSON.stringify(new URL('../git.ts', import.meta.url).href)}
        try { makeGitRunner(${JSON.stringify(dir)}, { timeoutMs: 250, killSignal: 'SIGKILL' })(['status']) }
        catch (error) { console.log(JSON.stringify({ code: error.code, signal: error.signal, status: error.status })) }`
      // 바깥 제한은 회귀가 다시 무한 대기를 만들었을 때 테스트 러너까지 정지하지 않게 한다.
      result = spawnSync(process.execPath, ['--input-type=module', '-e', source], {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${dir}${path.delimiter}${String(process.env.PATH)}` },
        timeout: 5000,
        killSignal: 'SIGKILL',
      })
      expect(result.error).toBeUndefined()
      expect(result.status, result.stderr).toBe(0)
      expect(JSON.parse(result.stdout)).toEqual({
        code: 'ETIMEDOUT',
        signal: 'SIGKILL',
        status: null,
      })
    } finally {
      killTimedOutGit(result, pidFile)
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
