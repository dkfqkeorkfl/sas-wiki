// pnpm 의 최소 공개 기간(minimumReleaseAge) 예외는 검토한 한 버전에만 둔다. 예외 항목은
// `이름@정확버전` 이어야 하고 그 버전이 잠금 파일에 실제로 있어야 한다. 이름·글롭·범위로 적거나
// 잠금 파일에서 사라진 버전을 남겨 두면 검토하지 않은 버전까지 예외가 넓어진다. 예외가 없으면 통과한다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import semver from 'semver'
import { describe, expect, it } from 'vitest'
import { parse, parseAllDocuments } from 'yaml'

import { repositoryRoot } from '#harness/test-utils/repositoryPolicy'
import { isPlainObject } from '#scripts/lib/schemaValidator'

function readText(file: string): string {
  return readFileSync(path.join(repositoryRoot, file), 'utf8')
}

/** 잠금 파일의 모든 문서에서 `packages` 의 키(`이름@버전`)를 모은다. */
function lockedPackages(lockText: string): Set<string> {
  return new Set(
    parseAllDocuments(lockText).flatMap((document) => {
      const value: unknown = document.toJS()
      return isPlainObject(value) && isPlainObject(value.packages)
        ? Object.keys(value.packages)
        : []
    }),
  )
}

function entryProblem(entry: unknown, locked: ReadonlySet<string>): string | undefined {
  if (typeof entry !== 'string') return `${JSON.stringify(entry)}: 문자열이 아니다.`
  const separator = entry.lastIndexOf('@')
  const version = separator > 0 ? entry.slice(separator + 1) : ''
  if (semver.valid(version) !== version) return `${entry}: 이름@정확버전 형식이 아니다.`
  if (!locked.has(entry)) return `${entry}: pnpm-lock.yaml 의 packages 에 없다.`
  return undefined
}

/** 예외 항목마다 문제를 돌려준다. 비어 있으면 모든 항목이 잠금 파일의 정확한 버전이다. */
function releaseAgeExcludeProblems(entries: unknown, locked: ReadonlySet<string>): string[] {
  if (entries === undefined) return []
  if (!Array.isArray(entries)) return ['minimumReleaseAgeExclude 는 목록이어야 한다.']
  return entries
    .map((entry: unknown) => entryProblem(entry, locked))
    .filter((problem) => problem !== undefined)
}

describe('최소 공개 기간 예외', () => {
  it('예외 항목이 모두 잠금 파일에 있는 정확한 버전이다', () => {
    const workspace: unknown = parse(readText('pnpm-workspace.yaml'))
    const locked = lockedPackages(readText('pnpm-lock.yaml'))
    expect(isPlainObject(workspace)).toBe(true)
    expect(locked.size).toBeGreaterThan(0)

    const entries = isPlainObject(workspace) ? workspace.minimumReleaseAgeExclude : undefined
    expect(releaseAgeExcludeProblems(entries, locked)).toEqual([])
  })

  const locked = new Set(['minimatch@11.0.3', '@isaacs/nonrecursive-glob-match@1.0.3'])

  it('잠금 파일에 있는 이름@정확버전 항목은 통과한다', () => {
    expect(
      releaseAgeExcludeProblems(
        ['minimatch@11.0.3', '@isaacs/nonrecursive-glob-match@1.0.3'],
        locked,
      ),
    ).toEqual([])
  })

  it.each([
    ['이름만', 'minimatch'],
    ['범위', 'minimatch@^11.0.0'],
    ['여러 버전', 'minimatch@11.0.3 || 11.0.4'],
    ['버전 없는 스코프 패키지', '@isaacs/nonrecursive-glob-match'],
    ['잠금 파일에 없는 버전', 'minimatch@11.0.4'],
  ])('%s 항목은 위반이다', (_label, entry) => {
    expect(releaseAgeExcludeProblems([entry], locked)).toHaveLength(1)
  })

  it('목록이 아닌 값은 위반이다', () => {
    expect(releaseAgeExcludeProblems('minimatch@11.0.3', locked)).toHaveLength(1)
  })
})
