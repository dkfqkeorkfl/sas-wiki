// @vitest-environment node
//
// scripts/summary.ts CLI 엔트리 import-safety 회귀
// 대상: scripts/summary.ts 엔트리가드 + lib/* 개별 import 가능성
//
// 계약: scripts/summary.ts 는 `if (import.meta.url === pathToFileURL(process.argv[1]).href) main()`
//   엔트리가드로 import 시 main() 을 실행하지 않는다(부작용/process.exit 없이 로드 가능).
//   가드가 없으면 import 즉시 main() 이 돌아 git/vault 부재로 process.exit(1) → 테스트 런 붕괴.
import { describe, expect, it } from 'vitest'

describe('summary.ts 엔트리 import-safety', () => {
  it('summary.ts 를 import 해도 main() 이 실행되지 않는다(부작용/exit 없이 로드)', async () => {
    // import 가 resolve 되고 그 다음 줄에 도달한다는 것 자체가 "main 미실행" 의 증거
    // (가드 부재 시 process.exit 로 여기 도달 못 함).
    const summaryModule = await import('../summary.ts')

    expect(summaryModule).toBeDefined()
  })

  it('파생 순수 함수를 lib/* 에서 개별 import 할 수 있다', async () => {
    const parse = await import('../lib/parse.ts')
    const feed = await import('../lib/feed.ts')

    expect(typeof parse.parseFrontmatterYaml).toBe('function')
    expect(typeof feed.parseCommitForFeed).toBe('function')
  })
})
