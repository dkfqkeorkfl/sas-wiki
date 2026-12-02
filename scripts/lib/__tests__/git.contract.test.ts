// @vitest-environment node
//
// 경로 술어 계약 (PR1~PR6)
//
// 이 파일이 무는 것: **"경로 prefix 는 HEAD 상태 개념"** 이라는 원칙을 코드 표면에 고정한다.
//   히스토리 계층은 `anyMarkdown`(prefix 없음), 계약 계층은 `underWikiPrefix(prefix)` 다.
//
// 케이스별 검증 대상:
//   ① `anyMarkdown` · `underWikiPrefix` 가 `git.ts` 의 함수 export 이고 경로를 올바르게 판정한다(PR1~PR4).
//   ② 테스트 픽스처의 기본 문서 위치를 현행 문서 수집이 실제로 읽는다(PR5a).
//   ③ 폐기한 `isWikiDocPath` 는 `git.ts` 가 내보내지 않는다(PR5b).
//   ④ `getCommitDocStatuses` 의 3번째 인자는 문서 경로 **술어**다. 4번째 인자의 `diffMerges` 옵션은
//      지정했을 때만 git 인자에 붙는다(PR6).
//
// **namespace import 를 쓰는 이유**: PR5b 가 `Object.keys(gitModule)` 로 export 목록을 직접 확인한다.
//
// 자기참조 공허성 금지: 입력 경로는 전부 **리터럴**이다. 구현 상수에서 만들지 않는다. PR5a 만 예외로
//   픽스처 기본 위치와 현행 수집 코드의 **관계**를 실제 파일로 확인한다(`WIKI_PREFIX` 값을 다시 적지 않는다).
import { afterAll, describe, expect, it } from 'vitest'

import { cleanup, initVault, writeDoc } from '#scripts/test-utils/tmpGitVault'
import * as gitModule from '../git.ts'
import { collectHeadDocuments } from '../headState.ts'

/** `git show --name-status --format=` 의 실제 출력 형태(위키 문서 1건 + 위키 밖 .md 1건). */
const SHOW_OUT = ['M\twiki/company/삼성.md', 'A\tREADME.md'].join('\n')

/** args 를 관측하는 stub 러너 — 실 git 불요(빠르고 결정적). 헬퍼에 expect 를 넣지 않는다. */
function recordingRunner(calls: (readonly string[])[]) {
  return (args: readonly string[]) => {
    calls.push(args)
    return SHOW_OUT
  }
}

describe('anyMarkdown — 히스토리 계층 술어(prefix 금지) (PR1·PR2)', () => {
  // 옛 루트를 통과시킨다는 것이 이 술어의 존재 이유다. 이관 전 경로를 못 보면 그 시절 피드·삭제
  // 이력이 통째로 사라진다(prefix 를 히스토리에 걸었을 때의 실패 모드).
  it.each([
    'wiki/company/삼성.md',
    'vault/wiki/company/삼성.md',
    'README.md',
    'docs/release.md',
    'wiki/dev/실험.md',
  ])('PR1: `%s` 를 문서 후보로 통과시킨다', (filePath) => {
    expect(gitModule.anyMarkdown(filePath)).toBe(true)
  })

  it.each([
    'scripts/lib/git.ts',
    'wiki/company/삼성.md.txt',
    'wiki/company/삼성',
    'ignore-feeds.json',
  ])('PR2: `%s` 는 차단한다(항상 true 인 구현 배제)', (filePath) => {
    expect(gitModule.anyMarkdown(filePath)).toBe(false)
  })
})

describe('underWikiPrefix — 계약 계층 술어(현재 prefix) (PR3·PR4)', () => {
  it.each(['wiki/company/삼성.md', 'wiki/dev/실험.md', 'wiki/a/b/c/d.md'])(
    'PR3: `%s` 는 현행 계약 경로 안이다(draft·깊은 계층 포함 · D15)',
    (filePath) => {
      expect(gitModule.underWikiPrefix('wiki/')(filePath)).toBe(true)
    },
  )

  // `'vault/wiki/…'` 차단이 CN1(이관 이전 커밋 grandfathering)의 **전제**다. 이게 통과해 버리면
  // `statuses.length === 0 → skip` 이 애초에 발동하지 않아 CN1 이 공허해진다.
  it.each(['vault/wiki/company/삼성.md', 'wikix/a.md', 'wiki/a.txt', 'README.md', 'docs/x.md'])(
    'PR4: `%s` 는 현행 계약 경로 밖이다',
    (filePath) => {
      expect(gitModule.underWikiPrefix('wiki/')(filePath)).toBe(false)
    },
  )
})

const tmps: string[] = []
afterAll(() => {
  cleanup(...tmps)
})

describe('픽스처 위치·레거시 (PR5)', () => {
  it('PR5a: 테스트 픽스처가 기본 위치에 만든 문서를 현행 문서 수집이 읽는다', () => {
    // 리터럴 픽스처가 만든 문서의 위치와 수집 코드가 읽는 위치가 어긋나면 문서가 0건으로 보인다.
    const vault = initVault()
    tmps.push(vault)
    writeDoc(vault, 'company/삼성', { id: '0192a000-0000-7000-8000-0000000000aa' })

    const { parsedDocs } = collectHeadDocuments(vault)

    expect(parsedDocs.map((doc) => doc.relPath)).toEqual(['company/삼성'])
  })

  it('PR5b: isWikiDocPath 는 git.ts 가 export 하지 않는다 (레거시 소거 pin · D16)', () => {
    const exported = Object.keys(gitModule)

    // 부재 단언 앞에 **존재** 단언. 모듈이 통째로 비면 부재는 공허하게 참이 된다.
    expect(exported).toContain('getCommitDocStatuses')
    expect(exported).toContain('collectEverDeletedDocPaths')
    expect(exported).not.toContain('isWikiDocPath')
  })
})

describe('getCommitDocStatuses — 술어 주입 · diffMerges 옵션 (PR6)', () => {
  it('PR6a: 3번째 인자로 받은 **술어**가 문서 판정 주체다', () => {
    const calls: (readonly string[])[] = []

    const statuses = gitModule.getCommitDocStatuses(
      recordingRunner(calls),
      'abc123',
      (filePath) => filePath.startsWith('wiki/') && filePath.endsWith('.md'),
    )

    // 술어가 통과시킨 1건만 남는다 — 술어를 무시하면 위키 밖 .md 까지 남거나 전부 사라진다.
    expect(statuses).toEqual([{ path: 'wiki/company/삼성.md', status: 'M' }])
  })

  it('PR6b: `{ diffMerges: "first-parent" }` 를 주면 그 플래그를 붙인다', () => {
    const calls: (readonly string[])[] = []

    gitModule.getCommitDocStatuses(recordingRunner(calls), 'abc123', () => true, {
      diffMerges: 'first-parent',
    })

    // 존재 단언(실제 호출이 있었다) 뒤에 내용 단언.
    expect(calls).toHaveLength(1)
    const [argv] = calls
    if (argv === undefined) throw new Error('git 호출 인자가 없다')
    expect(argv).toContain('show')
    expect(argv).toContain('--diff-merges=first-parent')
  })

  it('PR6c: 옵션 미지정이면 `--diff-merges` 를 **붙이지 않는다**(공유 함수 기본값 금지)', () => {
    // plan GOTCHA 를 구조로 고정한다: 공유 함수에 diffMerges 기본값을 박으면 병합이 브랜치 전체를
    // 한 커밋의 저작으로 이중계상해 컨벤션 오탐이 난다(WCV4 가 그 상황을 문다).
    const calls: (readonly string[])[] = []

    gitModule.getCommitDocStatuses(recordingRunner(calls), 'abc123', () => true)

    // 부재 단언 앞에 존재 단언 — 호출 자체가 없으면 "플래그 0개"는 공허하게 참이다.
    expect(calls).toHaveLength(1)
    const [argv] = calls
    if (argv === undefined) throw new Error('git 호출 인자가 없다')
    expect(argv).toContain('show')
    expect(argv.at(-1)).toBe('abc123')
    expect(argv.filter((arg) => arg.startsWith('--diff-merges'))).toEqual([])
  })

  it('PR6d: rename 탐지를 **항상 명시**한다(config 에 맡기지 않는다)', () => {
    // MIRROR: `git.ts` 의 RENAME_DETECTION_EXPLICIT — `diff.renames=false` 를 로컬에 설정한
    // 사람의 환경에서 정당한 이동이 삭제로 보이면 게이트의 의미가 그 사람 환경에 따라 달라진다.
    const calls: (readonly string[])[] = []

    gitModule.getCommitDocStatuses(recordingRunner(calls), 'abc123', () => true)

    expect(calls).toHaveLength(1)
    const [argv] = calls
    if (argv === undefined) throw new Error('git 호출 인자가 없다')
    expect(argv).toContain('--find-renames')
    expect(argv).toContain('--name-status')
  })
})
