// @vitest-environment node
//
// `parseVault(...).wire` 의 구조·가시성과 summary 생성기의 문서 출력 일치를 검증한다.
import { describe, expect, it } from 'vitest'

import { cleanup, commit, feedCommit, initVault, writeDoc } from '#scripts/test-utils/tmpGitVault'

import { makeGitRunner } from '../git.ts'

import type { Env } from '../cliEnv.ts'
import type { GitBufferOptions, GitRunOptions, GitTextOptions, RunGit } from '../git.ts'
import type { SummaryDoc } from '../payloads.ts'

const { parseVault } = await import('../parseVault.ts')
const { runSummaryGenerator } = await import('../generator.ts')

const wireOf = (vault: string, env: Env) => parseVault(vault, env).wire

function sourceCommitFailureRunner(vault: string, failure: unknown): RunGit {
  const real = makeGitRunner(vault)
  function run(args: readonly string[], options?: GitTextOptions): string
  function run(args: readonly string[], options: GitBufferOptions): Buffer
  function run(args: readonly string[], options: GitRunOptions): string | Buffer
  function run(args: readonly string[], options: GitRunOptions = {}): string | Buffer {
    if (args.join(' ') === 'rev-parse --verify -q HEAD') throw failure
    return real(args, options)
  }
  return run
}

const ID_A = '0192a000-0000-7000-8000-0000000000aa'
const ID_DRAFT = '0192b000-0000-7000-8000-0000000000bb'

const SHAPE_KEYS = ['docs', 'generatedAt', 'items', 'sourceCommit', 'tags', 'tree']

/** active 1(prod 가시) + draft 1(dev/ 폴더) + feed 1(active 문서 대상). */
function seedVault(vault: string) {
  writeDoc(vault, 'company/삼성전자', { id: ID_A, title: '삼성전자', type: 'concept' })
  commit(vault, 'chore: 삼성전자 생성')
  writeDoc(vault, 'dev/실험문서', { id: ID_DRAFT, title: '실험 문서', type: 'concept' })
  commit(vault, 'chore: dev 실험문서 생성')
  writeDoc(vault, 'company/삼성전자', {
    body: '## 정의\n\n갱신.\n',
    id: ID_A,
    title: '삼성전자',
    type: 'concept',
  })
  feedCommit(vault, { date: '2026-01-05T00:00:00Z', subject: '삼성 HBM 소식' })
}

describe('parseVault(...).wire — 구조', () => {
  it('WP2: 파싱 결과에는 summary·feeds 조립에 쓰는 6키만 있다', () => {
    const vault = initVault()
    try {
      seedVault(vault)

      const keys = Object.keys(wireOf(vault, 'dev')).toSorted()

      // ★ `arrayContaining` 은 부분집합 검사라 계약에 없는 **여분 키**가 섞여도 통과한다(SILENT_PASS —
      //   예: 실수로 내부 필드를 wire 에 흘려도 잡지 못한다). SHAPE_KEYS 는 이미 정렬된 6키 전체이므로
      //   `toSorted()` 결과와 **정확히** 같아야 한다 — 부족도 초과도 여기서 잡는다.
      expect(keys).toEqual(SHAPE_KEYS)
    } finally {
      cleanup(vault)
    }
  })
})

describe('parseVault(...).wire — sourceCommit 조회 실패', () => {
  it('HEAD 조회가 null을 던지면 TypeError로 거절한다', () => {
    const vault = initVault()
    try {
      const parse = () =>
        parseVault(vault, 'dev', { runGit: sourceCommitFailureRunner(vault, null) })

      expect(parse).toThrow(TypeError)
      expect(parse).toThrow('Git 실패의 상태를 읽을 수 없습니다: null')
    } finally {
      cleanup(vault)
    }
  })

  it('HEAD 조회의 종료 상태가 1이면 sourceCommit은 null이다', () => {
    const vault = initVault()
    try {
      seedVault(vault)

      const { wire } = parseVault(vault, 'dev', {
        runGit: sourceCommitFailureRunner(vault, { status: 1 }),
      })

      expect(wire.sourceCommit).toBeNull()
    } finally {
      cleanup(vault)
    }
  })

  it('그 밖의 HEAD 조회 실패는 원래 오류를 다시 던진다', () => {
    const vault = initVault()
    try {
      const failure = Object.assign(new Error('HEAD를 읽을 수 없습니다'), { status: 2 })

      let thrown: unknown
      try {
        parseVault(vault, 'dev', {
          runGit: sourceCommitFailureRunner(vault, failure),
        })
      } catch (error: unknown) {
        thrown = error
      }

      expect(thrown).toBe(failure)
    } finally {
      cleanup(vault)
    }
  })
})

describe('parseVault(...).wire — draft 가시성', () => {
  it('WP4: env="prod" 는 draft 문서를 제외하고 env="dev" 는 포함한다', () => {
    const vault = initVault()
    try {
      seedVault(vault)

      const prodIds = wireOf(vault, 'prod').docs.map((doc) => doc.id)
      const devIds = wireOf(vault, 'dev').docs.map((doc) => doc.id)

      expect(prodIds).toContain(ID_A)
      expect(prodIds).not.toContain(ID_DRAFT) // draft 제외
      expect(devIds).toContain(ID_DRAFT) // dev 는 전량
    } finally {
      cleanup(vault)
    }
  })
})

describe('parseVault(...).wire — summary 산출물', () => {
  it('WP3: 파싱과 실제 summary 생성의 문서 필드가 동일하다', async () => {
    const vault = initVault()
    try {
      seedVault(vault)

      // 문서 전체를 비교하면 한 경로에서만 excerpt 나 tags 가 누락돼도 잡을 수 있다.
      const byId = (a: Pick<Partial<SummaryDoc>, 'id'>, b: Pick<Partial<SummaryDoc>, 'id'>) => {
        if (a.id === undefined || b.id === undefined) throw new Error('비교할 문서 id가 없습니다')
        return a.id.localeCompare(b.id)
      }
      const wireDocs = wireOf(vault, 'dev').docs.toSorted(byId)
      const built = await runSummaryGenerator({ env: 'dev', vault })
      const summaryDocs = built.payload.docs.toSorted(byId)

      expect(summaryDocs).toEqual(wireDocs)
    } finally {
      cleanup(vault)
    }
  })
})
