import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, commit, feedCommit, initVault, writeDoc } from '#scripts/test-utils/tmpGitVault'
import type * as Payloads from '#scripts/lib/payloads'
import type * as Parsing from '#scripts/lib/parseVault'
import { readFirst } from '#scripts/test-utils/payloadBuilders'

const payloads = await vi.importActual<typeof Payloads>('#scripts/lib/payloads')
const parsing = await vi.importActual<typeof Parsing>('#scripts/lib/parseVault')
const roots: string[] = []
afterEach(() => {
  cleanup(...roots.splice(0))
  vi.doUnmock('#scripts/lib/payloads')
  vi.doUnmock('#scripts/lib/parseVault')
  vi.resetModules()
})

function seed() {
  const vault = initVault()
  roots.push(vault)
  writeDoc(vault, 'concept/문서', { id: '0192a000-0000-7000-8000-0000000000aa' })
  commit(vault, 'chore: 문서 생성')
  writeDoc(vault, 'concept/문서', {
    id: '0192a000-0000-7000-8000-0000000000aa',
    body: '갱신된 문서입니다.\n',
  })
  feedCommit(vault, { subject: '문서 갱신' })
  return vault
}

describe('공유 기능 결과에 대한 전체 집행 연결', () => {
  it('정상 wire는 통과하지만 스키마 위반을 만드는 빌더는 실패한다', async () => {
    const vault = seed()
    const normal = await import('../documentIntegrity.ts')
    expect(normal.inspectVault({ vault, env: 'dev' }).feeds.items).toHaveLength(1)
    vi.resetModules()
    vi.doMock('#scripts/lib/payloads', () => ({
      ...payloads,
      buildFeedsPage(input: Parameters<typeof Payloads.buildFeedsPage>[0]) {
        return { ...payloads.buildFeedsPage(input), unexpected: true }
      },
    }))
    const broken = await import('../documentIntegrity.ts')
    expect(() => broken.inspectVault({ vault, env: 'dev' })).toThrow(
      /산출물 스키마 위반[\s\S]*unexpected/,
    )
  })

  it('스키마를 통과하는 tree 누락도 불변식 집행에서 실패한다', async () => {
    const vault = seed()
    vi.resetModules()
    vi.doMock('#scripts/lib/payloads', () => ({
      ...payloads,
      buildSummary(input: Parameters<typeof Payloads.buildSummary>[0]) {
        return { ...payloads.buildSummary(input), tree: [] }
      },
    }))
    const broken = await import('../documentIntegrity.ts')
    expect(() => broken.inspectVault({ vault, env: 'dev' })).toThrow(/불변식 3[\s\S]*tree/)
  })

  it('빌드의 200건 윈도우 바깥 피드도 전량 집행에서 검출한다', async () => {
    const vault = seed()
    // 바깥 항목이 계약 밖 필드를 달면 산출물 스키마(strict)가 잡는다. 불변식 1 은 폐기했으므로
    // 검출기는 윈도우 안팎을 가리지 않는 스키마 검사다.
    const missingId = '0192b000-0000-7000-8000-0000000000bb'
    vi.resetModules()
    vi.doMock('#scripts/lib/parseVault', () => ({
      ...parsing,
      parseVault(...args: Parameters<typeof Parsing.parseVault>) {
        const result = parsing.parseVault(...args)
        const item = readFirst(result.wire.items)
        result.wire.items = Array.from({ length: 201 }, (_, index) => ({
          ...item,
          id: index.toString(16).padStart(12, '0'),
          docs: index === 200 ? [{ id: missingId, unexpected: true }] : item.docs,
        }))
        return result
      },
    }))
    const broken = await import('../documentIntegrity.ts')
    expect(() => broken.inspectVault({ vault, env: 'dev' })).toThrow(
      /산출물 스키마 위반[\s\S]*unexpected/,
    )
  })
})
