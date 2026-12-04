// 문서 검사 정책의 정상·위반 회귀. 실제 wiki 대신 격리 fixture를 사용한다.
import { describe, expect, it } from 'vitest'

import { mkdirSync, writeFileSync } from 'node:fs'

import path from 'node:path'

import { inspectVault } from '../documentIntegrity.ts'

import { cleanup, commit, git, initVault, writeDoc } from '#scripts/test-utils/tmpGitVault'

const UUIDV7_PUBLIC = '0192f0c0-8000-7000-8000-0123456789ab'

const UUIDV7_DRAFT = '0192f0c0-8000-7000-9abc-0123456789ab'

/** frontmatter 에 임의 스칼라(`draft: yes` 등)를 넣은 문서 — writeDoc 은 draft 를 지원하지 않는다. */
function writeRawDoc(root: string, rel: string, contents: string) {
  const full = path.join(root, 'wiki', `${rel}.md`)
  mkdirSync(path.dirname(full), { recursive: true })
  writeFileSync(full, contents)
  return full
}

// ───────────────────────────────────────────────────────────────────────────────
// H5 parseVault — frontmatter 없는 문서는 조용히 사라지지 않는다
// ───────────────────────────────────────────────────────────────────────────────
describe('H5 검증 게이트 — frontmatter 부재는 누락이 아니라 오류다', () => {
  // 기존 구현은 `if (!parsed) return null` + `.filter(Boolean)` 이라 `---` 를 빠뜨린 문서가
  //   **아무 신호 없이** 위키에서 빠졌다. 저자는 올렸다고 믿는데 독자에겐 없는 상태가 된다.
  //
  // 단, 차단은 **검증 게이트(inspectVault)** 에서만 한다 — parseVault 는 dev 서빙의 요청 경로라
  //   거기서 throw 하면 오타 하나가 위키 전체를 죽인다(서빙은 견디고, 검증은 막는다).
  it('inspectVault 는 stray .md 경로를 담아 throw 한다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'tech/HBM', { id: UUIDV7_PUBLIC, title: 'HBM' })
      writeRawDoc(vault, 'tech/맨몸', '# 제목만 있고 frontmatter 가 없다\n\n본문.\n')
      commit(vault, 'chore: 문서 2건 생성')

      expect(() => inspectVault({ env: 'prod', vault })).toThrow(/맨몸/u)
    } finally {
      cleanup(vault)
    }
  })

  it('정상 문서만 있으면 게이트도 통과한다 (과잉 차단 아님)', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'tech/HBM', { id: UUIDV7_PUBLIC, title: 'HBM' })
      commit(vault, 'chore: HBM 문서 생성')

      expect(() => inspectVault({ env: 'prod', vault })).not.toThrow()
    } finally {
      cleanup(vault)
    }
  })
})

// ───────────────────────────────────────────────────────────────────────────────
// H7 삭제된 문서의 UUID 재사용 — 검증 게이트가 막지 않는다(운영 원칙으로 지킨다)
// ───────────────────────────────────────────────────────────────────────────────
describe('H7 검증 게이트 — 삭제된 문서의 id 재사용은 게이트로 막지 않는다', () => {
  // 커밋 훅은 지운 경로의 옛 id 를 기억하지 못하므로 삭제 후 재생성의 id 재사용을 막을 수 없다. 피드는
  //   읽은 id 를 판정 없이 싣고, 검증 게이트도 삭제 이력으로 문서를 배제하지 않는다. 새 문서에는 새 id 를
  //   받는 것이 작성자가 지킬 운영 원칙이다(README · 문서 id). 이 행은 그 경계를 pin 한다.
  it('삭제된 문서의 id 를 다른 경로의 새 문서가 써도 throw 하지 않고 두 문서 모두 제외되지 않는다', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'company/구문서', { id: UUIDV7_PUBLIC, title: '구문서' })
      commit(vault, 'chore: 구문서 생성')
      git(vault, ['rm', '-q', 'wiki/company/구문서.md'])
      commit(vault, 'chore: 구문서 삭제')
      writeDoc(vault, 'tech/새문서', { id: UUIDV7_PUBLIC, title: '새문서' }) // 같은 id 재사용
      commit(vault, 'chore: 새문서 생성')

      expect(() => inspectVault({ env: 'prod', vault })).not.toThrow()
      const inspected = inspectVault({ env: 'prod', vault })
      // 앵커: 새 문서는 실제로 문서 목록에 남아 있다(전부 제외해서 통과한 것이 아니다).
      expect(inspected.summary.docs.map((doc) => doc.id)).toEqual([UUIDV7_PUBLIC])
      expect(inspected.stats.excluded).toEqual([])
    } finally {
      cleanup(vault)
    }
  })

  it('같은 경로로 재생성하며 옛 id 를 재사용해도 게이트가 throw 하지 않는다 (운영 원칙의 몫)', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'company/문서', { id: UUIDV7_PUBLIC, title: '문서' })
      commit(vault, 'chore: 문서 생성')
      git(vault, ['rm', '-q', 'wiki/company/문서.md'])
      commit(vault, 'chore: 문서 삭제')
      writeDoc(vault, 'company/문서', { id: UUIDV7_PUBLIC, title: '전혀 다른 신규 문서' })
      commit(vault, 'chore: 같은 경로에 신규 문서 생성')

      const inspected = inspectVault({ env: 'prod', vault })
      expect(inspected.summary.docs.map((doc) => doc.id)).toEqual([UUIDV7_PUBLIC])
      expect(inspected.stats.excluded).toEqual([])
    } finally {
      cleanup(vault)
    }
  })

  it('정당한 문서 이동은 통과한다 (로컬 git config 로 rename 감지가 꺼져도 흔들리지 않는다)', () => {
    const vault = initVault()
    try {
      git(vault, ['config', 'diff.renames', 'false'])
      writeDoc(vault, 'company/구경로', { id: UUIDV7_PUBLIC, title: '문서' })
      commit(vault, 'chore: 문서 생성')
      git(vault, ['mv', 'wiki/company/구경로.md', 'wiki/company/새경로.md'])
      commit(vault, 'chore: 문서 이동')

      const inspected = inspectVault({ env: 'prod', vault })
      expect(inspected.summary.docs.map((doc) => doc.id)).toEqual([UUIDV7_PUBLIC])
      expect(inspected.stats.excluded).toEqual([])
    } finally {
      cleanup(vault)
    }
  })

  // 대조군 — 삭제된 경로를 **새 id 로** 재생성하는 것은 계약이 정한 정상 경로다.
  it('같은 경로라도 새 UUIDv7 을 부여하면 통과한다 (계약이 정한 정상 경로)', () => {
    const vault = initVault()
    try {
      writeDoc(vault, 'company/문서', { id: UUIDV7_PUBLIC, title: '문서' })
      commit(vault, 'chore: 문서 생성')
      git(vault, ['rm', '-q', 'wiki/company/문서.md'])
      commit(vault, 'chore: 문서 삭제')
      writeDoc(vault, 'company/문서', { id: UUIDV7_DRAFT, title: '신규 문서' })
      commit(vault, 'chore: 같은 경로에 신규 문서 생성')

      expect(() => inspectVault({ env: 'prod', vault })).not.toThrow()
    } finally {
      cleanup(vault)
    }
  })
})
