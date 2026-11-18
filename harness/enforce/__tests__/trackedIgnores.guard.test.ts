// 저장소의 .gitignore 규칙에 걸리는 파일은 추적하지 않는다. `git add -f` 로 강제 추가한 무시 대상은
// 다음 정리에서 조용히 사라지거나, 무시 규칙을 믿고 둔 생성물·비밀값이 커밋에 섞인다. 추적해야 하는
// 파일은 .gitignore 의 `!` 부정 패턴으로 열어 규칙 자체에 남긴다.
//
// 판정은 `git ls-files --cached --ignored --exclude-per-directory=.gitignore` 의 결과가 비었는지로 한다.
// 이 옵션은 루트와 하위 폴더의 .gitignore 만 읽는다. 사용자 전역 ignore(core.excludesFile, 기본값
// `$XDG_CONFIG_HOME/git/ignore`)와 클론마다 다른 .git/info/exclude 는 사람마다 달라 판정에 넣지 않는다.
// `GIT_CONFIG_GLOBAL=/dev/null` 만으로는 XDG 기본 ignore 파일을 막지 못한다
// (https://git-scm.com/docs/git-ls-files, https://git-scm.com/docs/gitignore).
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { repositoryRoot } from '#harness/test-utils/repositoryPolicy'
import { writeWorkspaceFiles } from '#harness/test-utils/workspaceFiles'
import { cleanup, commit, git, initVault } from '#scripts/test-utils/tmpGitVault'

const openingNotice =
  '추적할 파일은 git add -f 대신 .gitignore 의 ! 부정 패턴으로 연다(예: !harness/common-ts/dist/).'

/** 인덱스에 있으면서 루트·하위 .gitignore 규칙에 걸리는 경로를 돌려준다. git 이 실패하면 던진다. */
function trackedIgnoredPaths(repoRoot: string, extraEnv: NodeJS.ProcessEnv = {}): string[] {
  const output = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--ignored', '--exclude-per-directory=.gitignore'],
    { cwd: repoRoot, encoding: 'utf8', env: { ...process.env, ...extraEnv } },
  )
  return output.split('\0').filter((entry) => entry !== '')
}

const createdDirectories: string[] = []

afterEach(() => {
  cleanup(...createdDirectories.splice(0))
})

function createRepository(): string {
  const repository = initVault()
  createdDirectories.push(repository)
  return repository
}

/** 사용자 전역 ignore 파일만 담은 임시 XDG 설정 폴더를 만들고 그 환경 변수를 돌려준다. */
function globalIgnoreEnv(patterns: string): NodeJS.ProcessEnv {
  const configHome = mkdtempSync(path.join(tmpdir(), 'tracked-ignores-xdg-'))
  createdDirectories.push(configHome)
  writeWorkspaceFiles(configHome, { 'git/ignore': patterns })
  return { XDG_CONFIG_HOME: configHome }
}

describe('강제 추가된 무시 대상', () => {
  it('실제 저장소는 .gitignore 규칙에 걸리는 파일을 추적하지 않는다', () => {
    expect(git(repositoryRoot, ['ls-files']).length).toBeGreaterThan(0)

    expect(trackedIgnoredPaths(repositoryRoot), openingNotice).toEqual([])
  })

  it('루트 .gitignore 에 걸리는데 git add -f 로 넣은 파일을 잡는다', () => {
    const repository = createRepository()
    writeWorkspaceFiles(repository, {
      '.gitignore': 'cache\n*.log\n',
      'README.md': '# 안내\n',
      'cache/summary.dev.json': '{}\n',
      'build.log': '빌드 기록\n',
    })
    git(repository, ['add', '.gitignore', 'README.md'])
    git(repository, ['add', '-f', 'cache/summary.dev.json', 'build.log'])

    expect(trackedIgnoredPaths(repository)).toEqual(['build.log', 'cache/summary.dev.json'])
  })

  it('하위 폴더 .gitignore 에 걸리는데 git add -f 로 넣은 파일을 잡는다', () => {
    const repository = createRepository()
    writeWorkspaceFiles(repository, {
      'docs/.gitignore': '초안.md\n',
      'docs/공개.md': '공개 문서\n',
      'docs/초안.md': '초안 문서\n',
    })
    git(repository, ['add', 'docs/.gitignore', 'docs/공개.md'])
    git(repository, ['add', '-f', 'docs/초안.md'])

    expect(trackedIgnoredPaths(repository)).toEqual(['docs/초안.md'])
  })

  it('! 부정 패턴으로 연 파일은 잡지 않고 같은 규칙의 다른 강제 추가는 잡는다', () => {
    const repository = createRepository()
    writeWorkspaceFiles(repository, {
      '.gitignore': 'dist\n!vendor/shared/dist/\n',
      'vendor/shared/dist/index.js': 'export {}\n',
      'packages/app/dist/index.js': 'export {}\n',
    })
    git(repository, ['add', '.gitignore', 'vendor/shared/dist/index.js'])
    git(repository, ['add', '-f', 'packages/app/dist/index.js'])

    expect(trackedIgnoredPaths(repository)).toEqual(['packages/app/dist/index.js'])
  })

  it('서브모듈 안의 파일은 바깥 .gitignore 에 걸려도 잡지 않는다', () => {
    const repository = createRepository()
    writeWorkspaceFiles(repository, {
      '.gitignore': 'dist\n',
      'sas-devc/dist/index.js': 'export {}\n',
    })
    const submodule = path.join(repository, 'sas-devc')
    git(submodule, ['init', '-q'])
    const submoduleHead = commit(submodule, 'chore: 공용 패키지')
    git(repository, ['add', '.gitignore'])
    git(repository, ['update-index', '--add', '--cacheinfo', `160000,${submoduleHead},sas-devc`])

    expect(git(repository, ['ls-files', '--stage', 'sas-devc'])).toMatch(/^160000 /u)
    expect(trackedIgnoredPaths(repository)).toEqual([])
  })

  it('사용자 전역 ignore 에만 걸리는 추적 파일은 잡지 않는다', () => {
    const repository = createRepository()
    writeWorkspaceFiles(repository, { '개인 메모.txt': '메모\n' })
    git(repository, ['add', '개인 메모.txt'])
    const env = globalIgnoreEnv('개인 메모.txt\n')

    // 임시 전역 ignore 가 실제로 적용되는지 표준 규칙 전체로 먼저 확인한다.
    expect(git(repository, ['ls-files', '--cached', '--ignored', '--exclude-standard'], env)).toBe(
      '개인 메모.txt',
    )
    expect(trackedIgnoredPaths(repository, env)).toEqual([])
  })

  it('클론 로컬 .git/info/exclude 에만 걸리는 추적 파일은 잡지 않는다', () => {
    const repository = createRepository()
    writeWorkspaceFiles(repository, { '로컬 기록.txt': '기록\n' })
    git(repository, ['add', '로컬 기록.txt'])
    writeWorkspaceFiles(repository, { '.git/info/exclude': '로컬 기록.txt\n' })

    expect(git(repository, ['ls-files', '--cached', '--ignored', '--exclude-standard'])).toBe(
      '로컬 기록.txt',
    )
    expect(trackedIgnoredPaths(repository)).toEqual([])
  })
})
