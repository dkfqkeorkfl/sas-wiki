import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

import { defineGitRunner, makeGitRunner } from '#scripts/lib/git'
import { cleanup, commit, git, initVault, writeDoc } from '#scripts/test-utils/tmpGitVault'
import { inspectVault } from '../documentIntegrity.ts'

import type { RunGit } from '#scripts/lib/git'

const id = '0192a000-0000-7000-8000-0000000000aa'
describe('문서 검사에 필요한 전체 Git 이력', () => {
  it('정상 전체 이력은 허용하고 shallow clone은 원인과 복구 안내로 실패한다', () => {
    const vault = initVault(),
      shallow = mkdtempSync(path.join(tmpdir(), 'wiki-shallow-'))
    try {
      writeDoc(vault, 'concept/문서', { id })
      commit(vault, 'chore: 문서 생성')
      writeDoc(vault, 'concept/문서', { id, body: '갱신된 문서입니다.\n' })
      commit(vault, 'chore: 문서 수정')
      expect(inspectVault({ vault, env: 'dev' }).summary.docs).toHaveLength(1)
      git(vault, ['clone', '-q', '--depth=1', pathToFileURL(vault).href, shallow])
      expect(() => inspectVault({ vault: shallow, env: 'dev' })).toThrow(
        /shallow[\s\S]*fetch --unshallow/,
      )
    } finally {
      cleanup(vault, shallow)
    }
  })

  it('partial clone은 필터와 복구 안내를 포함해 실패한다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'concept/문서', { id })
      commit(vault, 'chore: 문서 생성')
      git(vault, ['config', 'remote.origin.partialclonefilter', 'blob:none'])
      expect(() => inspectVault({ vault, env: 'dev' })).toThrow(
        /partial clone[\s\S]*blob:none[\s\S]*필터 없이/,
      )
    } finally {
      cleanup(vault)
    }
  })

  it('Git 실행 실패를 빈 문서나 빈 피드로 바꾸지 않는다', () => {
    const vault = initVault()
    try {
      expect(() =>
        inspectVault({
          vault,
          env: 'dev',
          runGit() {
            throw new Error('fixture Git I/O failure')
          },
        }),
      ).toThrow(/Git|git|fixture/)
    } finally {
      cleanup(vault)
    }
  })
})

function inspectFailureMessage(vault: string, runGit?: RunGit) {
  try {
    inspectVault({ vault, env: 'dev', reportDir: path.join(vault, 'reports'), runGit })
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return error.message
  }
  throw new Error('문서 검사가 성공해서 실패 메시지를 확인할 수 없습니다')
}

function withFailingCommitShow(vault: string) {
  const gitRunner = makeGitRunner(vault)
  return defineGitRunner((args, options) => {
    if (args.includes('show') && args.includes('--name-status') && args.includes('--format=')) {
      throw new Error('fixture: 커밋 규칙 검사 중 Git 조회 실패')
    }
    return gitRunner(args, options)
  })
}

describe('Git 이력 오류와 본문·링크 진단', () => {
  it('새 문서의 생성 커밋을 찾지 못해도 커밋된 문서의 링크 진단을 남긴다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'concept/source', { id, body: '[대상](missing.md)\n' })
      commit(vault, 'chore: 출처 문서 생성')
      writeDoc(vault, 'concept/new', { id: '0192a000-0000-7000-8000-0000000000bb' })

      const message = inspectFailureMessage(vault)

      expect(message).toContain('생성 커밋을 찾을 수 없습니다: wiki/concept/new.md')
      expect(message).toContain('LINK_TARGET_MISSING wiki/concept/source.md:8 → missing.md')
    } finally {
      cleanup(vault)
    }
  })

  it('산출물 파생 뒤 커밋 이력을 읽지 못해도 링크 진단을 남긴다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'concept/source', { id, body: '[대상](missing.md)\n' })
      commit(vault, 'chore: 출처 문서 생성')
      const gitRunner = makeGitRunner(vault)
      const runGit = defineGitRunner((args, options) => {
        // 파일 이력(--follow)과 피드 이력(rev-list)은 실제 Git으로 읽는다.
        if (args[0] === 'log' && args.includes('--date=iso-strict')) {
          throw new Error('fixture: 커밋 이력 조회 실패')
        }
        return gitRunner(args, options)
      })

      const message = inspectFailureMessage(vault, runGit)

      expect(message).toContain('fixture: 커밋 이력 조회 실패')
      expect(message).toContain('LINK_TARGET_MISSING wiki/concept/source.md:8 → missing.md')
    } finally {
      cleanup(vault)
    }
  })

  it('진단이 없으면 새 문서의 생성 커밋 오류를 그대로 던진다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'concept/source', { id })
      commit(vault, 'chore: 출처 문서 생성')
      writeDoc(vault, 'concept/new', { id: '0192a000-0000-7000-8000-0000000000bb' })

      expect(() => inspectVault({ vault, env: 'dev' })).toThrow(
        new Error('생성 커밋을 찾을 수 없습니다: wiki/concept/new.md'),
      )
    } finally {
      cleanup(vault)
    }
  })

  it('커밋 규칙 검사의 Git 조회가 실패해도 오류 메시지에 본문·링크 진단을 남긴다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'concept/source', { id, body: '# 본문 제목\n\n[대상](missing.md)\n' })
      commit(vault, 'chore: 출처 문서 생성')

      const message = inspectFailureMessage(vault, withFailingCommitShow(vault))

      expect(message).toContain('fixture: 커밋 규칙 검사 중 Git 조회 실패')
      expect(message).toContain('HEADING_H1 wiki/concept/source.md:8')
      expect(message).toContain('LINK_TARGET_MISSING wiki/concept/source.md:10 → missing.md')
    } finally {
      cleanup(vault)
    }
  })

  it('진단이 없으면 커밋 규칙 검사의 Git 조회 오류를 그대로 전한다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'concept/source', { id })
      commit(vault, 'chore: 출처 문서 생성')

      const message = inspectFailureMessage(vault, withFailingCommitShow(vault))

      expect(message).toBe('fixture: 커밋 규칙 검사 중 Git 조회 실패')
    } finally {
      cleanup(vault)
    }
  })
})
