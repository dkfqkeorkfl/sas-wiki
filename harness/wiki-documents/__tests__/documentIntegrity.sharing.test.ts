import { describe, expect, it } from 'vitest'
import { makeGitRunner, memoizeGitRunner } from '../../../scripts/lib/git.ts'
import { collectHeadDocuments } from '../../../scripts/lib/headState.ts'
import { cleanup, commit, initVault, writeDoc } from '../../../scripts/test-utils/tmpGitVault.ts'
import { inspectVault } from '../documentIntegrity.ts'
import { readFirst } from '../../../scripts/test-utils/payloadBuilders.ts'
import type { GitBufferOptions, GitRunOptions, GitTextOptions } from '../../../scripts/lib/git.ts'

describe('환경별 문서 검사에서 같은 입력의 공유', () => {
  it('snapshot과 성공 Git 조회를 공유해도 두 환경의 가시성을 각각 계산한다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'company/공개', { id: '0192e000-0000-7000-8000-0000000000e1' })
      writeDoc(vault, 'dev/초안', { id: '0192e000-0000-7000-8000-0000000000e2' })
      commit(vault, 'chore: 문서 생성')
      const snapshot = collectHeadDocuments(vault)
      const calls: string[] = []
      const real = makeGitRunner(vault)
      function recordingRun(args: readonly string[], options?: GitTextOptions): string
      function recordingRun(args: readonly string[], options: GitBufferOptions): Buffer
      function recordingRun(args: readonly string[], options: GitRunOptions): string | Buffer
      function recordingRun(args: readonly string[], options: GitRunOptions = {}): string | Buffer {
        const value = real(args, options)
        calls.push(JSON.stringify([args, options.input ?? null, options.encoding ?? null]))
        return value
      }
      const runGit = memoizeGitRunner(recordingRun)
      const dev = inspectVault({ vault, env: 'dev', snapshot, runGit })
      const afterDev = calls.length
      const prod = inspectVault({ vault, env: 'prod', snapshot, runGit })
      expect(snapshot.files).toHaveLength(2)
      expect(dev.summary.docs).toHaveLength(2)
      expect(prod.summary.docs).toHaveLength(1)
      expect(readFirst(prod.summary.docs).title).toBe('공개')
      expect(calls.some((call) => call.includes('blame'))).toBe(true)
      expect(afterDev).toBeGreaterThan(0)
      expect(calls).toHaveLength(afterDev)
      expect(new Set(calls).size).toBe(calls.length)
    } finally {
      cleanup(vault)
    }
  })
})
