// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  anyMarkdown,
  collectDeletedDocEvents,
  collectEverDeletedDocPaths,
  getCommitDocStatuses,
  getFileHistory,
  makeGitRunner,
  readFrontmatterFieldChange,
} from '../git.ts'
import { cleanup, commit, git, initVault, writeDoc } from '../../test-utils/tmpGitVault.ts'
import type { RunGit } from '../git.ts'

interface HistoryFixture {
  added: string
  deleted: string
  newPath: string
  oldPath: string
  renamed: string
  runGit: RunGit
}

const NAMES = ['따옴표"', '역슬래시\\', '탭\t', '개행\n', '캐리지\r', '제어\u{1}\u{7}\b\f\v']

/** 추가·이동·삭제를 모두 남긴다. 본문은 같아야 git 이 이동으로 판정한다. */
function withHistory(name: string, check: (history: HistoryFixture) => void) {
  const vault = initVault()
  try {
    const oldPath = `wiki/old-${name}.md`
    const newPath = `wiki/new-${name}.md`
    writeDoc(vault, `old-${name}`, { title: '특수 경로' })
    const added = commit(vault, 'chore: 추가')
    git(vault, ['mv', '--', oldPath, newPath])
    const renamed = commit(vault, 'chore: 이동')
    git(vault, ['rm', '--', newPath])
    const deleted = commit(vault, 'chore: 삭제')
    check({ added, deleted, newPath, oldPath, renamed, runGit: makeGitRunner(vault) })
  } finally {
    cleanup(vault)
  }
}

describe.each(NAMES)('git — 특수 경로 %j 원문 보존', (name) => {
  it('커밋의 추가·이동·삭제 경로를 원형 그대로 판정한다', () => {
    withHistory(name, ({ added, deleted, newPath, oldPath, renamed, runGit }) => {
      expect(getCommitDocStatuses(runGit, added, anyMarkdown)).toEqual([
        { path: oldPath, status: 'A' },
      ])
      expect(getCommitDocStatuses(runGit, renamed, anyMarkdown)).toEqual([
        { oldPath, path: newPath, status: 'R' },
      ])
      expect(getCommitDocStatuses(runGit, deleted, anyMarkdown)).toEqual([
        { path: newPath, status: 'D' },
      ])
    })
  })

  it('과거 삭제 경로 집합에 원 경로를 남긴다', () => {
    withHistory(name, ({ newPath, runGit }) => {
      expect(collectEverDeletedDocPaths(runGit, { isDocPath: anyMarkdown })).toEqual(
        new Set([newPath]),
      )
    })
  })

  it('삭제 이벤트에 원 경로와 삭제 커밋을 남긴다', () => {
    withHistory(name, ({ deleted, newPath, runGit }) => {
      expect(collectDeletedDocEvents(runGit, { isDocPath: anyMarkdown })).toEqual([
        { path: newPath, sha: deleted },
      ])
    })
  })

  it('파일 이력의 당시 경로와 이동 전 경로를 복원한다', () => {
    withHistory(name, ({ added, deleted, newPath, oldPath, renamed, runGit }) => {
      const history = getFileHistory(runGit, newPath)
      expect(
        history.map((entry) => {
          const result = { ...entry }
          Reflect.deleteProperty(result, 'ts')
          return result
        }),
      ).toEqual([
        { pathAtCommit: newPath, sha: deleted, status: 'D' },
        { oldPath, pathAtCommit: newPath, sha: renamed, status: 'R' },
        { pathAtCommit: oldPath, sha: added, status: 'A' },
      ])
    })
  })
})

it('8진 바이트로 인용된 UTF-8 경로도 복원한다', () => {
  const quoted = '"wiki/\\355\\225\\234\\352\\270\\200.md"'
  expect(getCommitDocStatuses(() => `A\t${quoted}\n`, 'sha', anyMarkdown)).toEqual([
    { path: 'wiki/한글.md', status: 'A' },
  ])
})

describe('git — 잘못된 인용 경로를 거절한다', () => {
  it.each([
    { name: '알 수 없는 이스케이프', quoted: '"wiki/bad\\q.md"' },
    { name: '역슬래시에서 잘린 경로', quoted: '"wiki/bad\\' },
    { name: '마지막 따옴표를 이스케이프한 경로', quoted: '"wiki/bad\\"' },
    { name: '한 자리 8진 표기', quoted: '"wiki/bad\\1.md"' },
    { name: '두 자리 8진 표기', quoted: '"wiki/bad\\12.md"' },
    { name: '8진수가 아닌 마지막 자리', quoted: '"wiki/bad\\128.md"' },
    { name: '바이트 범위 밖의 8진 표기', quoted: '"wiki/bad\\400.md"' },
  ])('$name는 명령과 경로를 담은 오류다', ({ quoted }) => {
    const parse = () => getCommitDocStatuses(() => `A\t${quoted}\n`, 'sha', anyMarkdown)
    expect(parse).toThrow('git show --name-status')
    expect(parse).toThrow(quoted)
  })

  it('잘못된 경로는 삭제 목록과 파일 이력에서도 오류로 전파된다', () => {
    const deletion = 'abc\nD\t"wiki/bad\\q.md"\n'
    expect(() => collectDeletedDocEvents(() => deletion, { isDocPath: anyMarkdown })).toThrow(
      'git log --diff-filter=D --name-status',
    )
    expect(() => collectEverDeletedDocPaths(() => deletion, { isDocPath: anyMarkdown })).toThrow(
      'git log --diff-filter=D --name-status',
    )
    expect(() =>
      getFileHistory(() => 'abc\t2026-01-01T00:00:00Z\nA\t"wiki/bad\\q.md"\n', 'wiki/file.md'),
    ).toThrow('git log --follow --name-status')
  })

  it.each(['filename "wiki/bad\\q.md"', 'filename wiki/file.md\nprevious abc "wiki/bad\\q.md"'])(
    'blame의 잘못된 경로도 오류로 전파된다: %s',
    (metadata) => {
      const runGit = (args: readonly string[]) => {
        if (args.includes('rev-parse')) return 'head\n'
        if (args.includes('ls-tree')) return 'tracked\0'
        if (args.includes('blame'))
          return `0000000000000000000000000000000000000000 2 2 1\n${metadata}\n\tid: value`
        throw new Error(`예상하지 못한 호출: ${args.join(' ')}`)
      }
      expect(() =>
        readFrontmatterFieldChange(runGit, 'wiki/file.md', {
          contents: '---\nid: value\n---\n',
          pattern: /^id\s*:([\s\S]*)$/u,
        }),
      ).toThrow('git blame --porcelain')
    },
  )

  it('알려진 이스케이프와 완전한 8진 바이트는 원문으로 복원한다', () => {
    const quoted = '"wiki/\\\"\\\\\\a\\b\\f\\n\\r\\t\\v\\141.md"'
    expect(getCommitDocStatuses(() => `A\t${quoted}\n`, 'sha', anyMarkdown)).toEqual([
      { path: 'wiki/"\\\u{7}\b\f\n\r\t\va.md', status: 'A' },
    ])
  })
})
