// @vitest-environment node
//
// sandbox — 느린 마운트 위 저장소의 검사를 Linux 임시 폴더에서 돌릴 때 쓰는 공용 도우미.
//
// 계약:
//   isSlowMount(dir, statfs?) — `dir` 의 파일시스템 종류가 Linux V9FS_MAGIC(0x01021997, WSL 9p 로
//     연결된 Windows 드라이브)이면 true. 판단이 안 되면(경로 없음 등 statfs 오류) 던지지 않고 false.
//     statfs 는 시험용 주입점이고 기본은 `fs.statfsSync` 다.
//   sandboxPath(prefix, repo, tmpRoot) — `<tmpRoot>/<prefix>-<repo 문자열의 sha256 16진수 앞 12자>`.
//     같은 저장소는 같은 위치를 재사용한다. push 검사와 test 실행은 접두어로 위치를 나눈다.
//   linkNodeModules(repo, dir) — `<dir>/node_modules` 를 `<repo>/node_modules` 를 가리키는 심볼릭 링크로
//     맞춘다. 없거나 다른 곳을 가리키거나 링크가 아니면 바꾸고, 이미 맞으면 그대로 둔다.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { cleanup } from '#scripts/test-utils/tmpGitVault'

import { isSlowMount, linkNodeModules, sandboxPath } from '../sandbox.ts'

const V9FS_MAGIC = 0x01_02_19_97
const OVERLAYFS_MAGIC = 0x79_4c_76_30
const TMPFS_MAGIC = 0x01_02_19_94

/** 판정할 수 없는 경로를 흉내 내는 statfs. */
const failingStatfs = () => {
  throw new Error('ENOENT')
}

describe('isSlowMount — 느린 마운트 판정', () => {
  it('파일시스템 종류가 V9FS_MAGIC 이면 true 다', () => {
    expect(isSlowMount('/repo', () => ({ type: V9FS_MAGIC }))).toBe(true)
  })

  it.each([
    ['overlayfs', OVERLAYFS_MAGIC],
    ['tmpfs', TMPFS_MAGIC],
  ])('%s 면 false 다', (_label, type) => {
    expect(isSlowMount('/repo', () => ({ type }))).toBe(false)
  })

  it('판정 대상 경로를 statfs 에 그대로 넘긴다', () => {
    const asked: string[] = []

    isSlowMount('/some/repo', (dir) => {
      asked.push(dir)
      return { type: V9FS_MAGIC }
    })

    expect(asked).toEqual(['/some/repo'])
  })

  it('statfs 가 실패하면 던지지 않고 false 다', () => {
    expect(isSlowMount('/repo', failingStatfs)).toBe(false)
  })

  it('실제 os.tmpdir() 는 느린 마운트가 아니다', () => {
    expect(isSlowMount(tmpdir())).toBe(false)
  })

  it('실제로 없는 경로는 던지지 않고 false 다', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'wiki-sandbox-missing-'))
    try {
      expect(isSlowMount(path.join(dir, 'missing', 'repo'))).toBe(false)
    } finally {
      cleanup(dir)
    }
  })
})

describe('sandboxPath — 임시 위치 이름', () => {
  it('<tmpRoot>/<prefix>-<저장소 경로 sha256 앞 12자> 다', () => {
    // printf '/workspace' | sha256sum → c52ddf65534b…
    expect(sandboxPath('sas-wiki-push', '/workspace', '/sandbox-root')).toBe(
      '/sandbox-root/sas-wiki-push-c52ddf65534b',
    )
    expect(sandboxPath('sas-wiki-test', '/workspace', '/sandbox-root')).toBe(
      '/sandbox-root/sas-wiki-test-c52ddf65534b',
    )
  })

  it('같은 저장소는 같은 위치, 다른 저장소는 다른 위치다', () => {
    expect(sandboxPath('p', '/repo/one', '/t')).toBe(sandboxPath('p', '/repo/one', '/t'))
    expect(sandboxPath('p', '/repo/one', '/t')).not.toBe(sandboxPath('p', '/repo/two', '/t'))
  })
})

/** 원본(`repo/node_modules/marker`)과 비어 있는 사본 폴더를 만든다. */
function makePair() {
  const root = mkdtempSync(path.join(tmpdir(), 'wiki-sandbox-link-'))
  const repo = path.join(root, 'repo')
  const dir = path.join(root, 'sandbox')
  mkdirSync(path.join(repo, 'node_modules'), { recursive: true })
  writeFileSync(path.join(repo, 'node_modules', 'marker'), 'original\n')
  mkdirSync(dir)
  return { root, repo, dir, link: path.join(dir, 'node_modules') }
}

const pointsToRepo = (link: string, repo: string) =>
  lstatSync(link).isSymbolicLink() &&
  realpathSync(link) === realpathSync(path.join(repo, 'node_modules'))

describe('linkNodeModules — 원본 node_modules 공유', () => {
  it('없으면 원본 node_modules 를 가리키는 링크를 만든다', () => {
    const { root, repo, dir, link } = makePair()
    try {
      linkNodeModules(repo, dir)

      expect(pointsToRepo(link, repo)).toBe(true)
      expect(readFileSync(path.join(link, 'marker'), 'utf8')).toBe('original\n')
    } finally {
      cleanup(root)
    }
  })

  it('이미 맞는 링크면 그대로 둔다(두 번 불러도 오류가 없다)', () => {
    const { root, repo, dir, link } = makePair()
    try {
      linkNodeModules(repo, dir)
      const before = readlinkSync(link)

      linkNodeModules(repo, dir)

      expect(readlinkSync(link)).toBe(before)
      expect(pointsToRepo(link, repo)).toBe(true)
    } finally {
      cleanup(root)
    }
  })

  it('다른 곳을 가리키는 링크는 원본으로 바꾼다', () => {
    const { root, repo, dir, link } = makePair()
    try {
      const other = path.join(root, 'other-node_modules')
      mkdirSync(other)
      symlinkSync(other, link, 'dir')

      linkNodeModules(repo, dir)

      expect(pointsToRepo(link, repo)).toBe(true)
      expect(existsSync(other)).toBe(true)
    } finally {
      cleanup(root)
    }
  })

  it('링크가 아닌 실제 폴더면 원본을 가리키는 링크로 바꾼다', () => {
    const { root, repo, dir, link } = makePair()
    try {
      mkdirSync(link)
      writeFileSync(path.join(link, 'stale'), 'stale\n')

      linkNodeModules(repo, dir)

      expect(pointsToRepo(link, repo)).toBe(true)
      expect(existsSync(path.join(repo, 'node_modules', 'stale'))).toBe(false)
    } finally {
      cleanup(root)
    }
  })
})
