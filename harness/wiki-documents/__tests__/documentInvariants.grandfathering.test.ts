// 문서 검사 정책의 정상·위반 회귀. 실제 wiki 대신 격리 fixture를 사용한다.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

import { tmpdir } from 'node:os'

import path from 'node:path'

import { fileURLToPath, pathToFileURL } from 'node:url'

import ts from 'typescript'

import { describe, expect, it } from 'vitest'

import { checkCommitConventions } from '../documentInvariants.ts'
import { assertObjectRecord } from '../../test-utils/payloadBuilders.ts'

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url))

const INVARIANTS_PATH = path.join(REPO_ROOT, 'harness/wiki-documents/documentInvariants.ts')

const WIKI_PREFIX = 'wiki/'

const EARLY_CONTINUE = 'if (statuses.length === 0) continue'

/** sha → `git show --name-status` stdout. 기존 `invariants.feed-only.test.mjs:36` 패턴 재사용. */
function stubGitStatuses(byHash: Readonly<Record<string, string>>) {
  return (args: readonly string[]) =>
    args.includes('show') ? (byHash[args.at(-1) ?? ''] ?? '') : ''
}

/**
 * 입력 행렬 — **커버리지가 아니라 등가성**을 겨냥한다.
 *
 * 빈 statuses(그 줄이 유일하게 겨냥하는 입력)를 중심에 두고, 그 줄이 없을 때 실행되는 경로
 * (`filter` 2회 → 조건 평가)가 **모든 형태에서** 같은 결과를 내는지 본다.
 */
const STATUS_MATRIX = [
  { label: '빈 statuses(이관 이전 커밋)', raw: '' },
  { label: '수정만', raw: 'M\twiki/company/a.md' },
  { label: '추가만', raw: 'A\twiki/company/a.md' },
  { label: '삭제만', raw: 'D\twiki/company/a.md' },
  { label: '추가+삭제(문서 id 소실 시그니처)', raw: 'A\twiki/tech/x.md\nD\twiki/company/y.md' },
  { label: 'git 이 인식한 rename', raw: 'R100\twiki/company/a.md\twiki/tech/a.md' },
  { label: 'vault 밖 파일만', raw: 'A\tREADME.md\nD\tdocs/old.md' },
]

/** 관측 형태 — throw 여부와 메시지 전문(마스킹 없음: 두 변종은 같은 입력을 받는다). */
function observe(check: typeof checkCommitConventions, raw: string) {
  const commits = [{ hash: 'c0ffee00gf01', subject: 'chore: 등가성 관측' }]
  try {
    check(commits, stubGitStatuses({ c0ffee00gf01: raw }), WIKI_PREFIX)
    return { threw: false }
  } catch (error) {
    return { message: error instanceof Error ? error.message : String(error), threw: true }
  }
}

/** 실행 때 남는 상대 지정자. `import type` 은 지워지므로 세지 않는다. */
function relativeRuntimeImports(text: string) {
  const { statements } = ts.createSourceFile('copy.ts', text, ts.ScriptTarget.Latest)
  return statements
    .filter((node) => ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
    .filter((node) =>
      ts.isImportDeclaration(node)
        ? node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword
        : !node.isTypeOnly,
    )
    .map((node) =>
      node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)
        ? node.moduleSpecifier.text
        : '',
    )
    .filter((specifier) => specifier.startsWith('.'))
}

function statusesStatements(text: string) {
  const source = ts.createSourceFile('invariants.ts', text, ts.ScriptTarget.Latest)
  const statements: ts.VariableStatement[] = []
  function visit(node: ts.Node): void {
    if (ts.isVariableStatement(node)) {
      for (const declaration of node.declarationList.declarations) {
        const call = declaration.initializer
        if (
          call !== undefined &&
          ts.isCallExpression(call) &&
          ts.isIdentifier(call.expression) &&
          call.expression.text === 'getCommitDocStatuses'
        )
          statements.push(node)
      }
    }
    ts.forEachChild(node, visit)
  }
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === 'checkCommitConventions') {
      visit(statement)
    }
  }
  return statements
}

interface VariantModule {
  checkCommitConventions: typeof checkCommitConventions
  typedProbe?: unknown
}

function assertVariantModule(value: unknown): asserts value is VariantModule {
  assertObjectRecord(value)
  if (typeof value.checkCommitConventions !== 'function')
    throw new TypeError('컨벤션 검사 함수가 없다')
}

/**
 * 두 변종을 tmp 에 써서 로드한다 — **실 소스는 읽기 전용**(규범 F).
 *
 * 상대 import(`../../scripts/lib/git.ts`)는 tmp 에서 깨지므로 **절대 file URL 로 치환**한다. 그 치환이
 * 유일한 인위적 변형이고, 양쪽 변종에 **동일하게** 걸리므로 비교를 오염시키지 않는다(A/B 교란 일치와
 * 같은 원리). 치환되지 않은 상대 의존이 남으면 로드 실패의 사유가 흐려지므로 먼저 던진다.
 *
 * 사본 이름은 `.ts` 다. 원문이 타입 표기를 담으므로 `.mjs` 로 저장하면 `:` 하나로 SyntaxError 가 난다.
 * 두 변종은 같은 `load` 를 지나므로 로딩 경계가 같다.
 *
 * @param decorate 양쪽 변종에 똑같이 거는 추가 변형
 */
async function loadVariants(decorate: (text: string) => string = (text) => text) {
  const source = readFileSync(INVARIANTS_PATH, 'utf8')

  // VACUOUS 가드: 앵커가 없으면 하네스가 아무것도 변이하지 못한 채 "차이 없음" 을 낸다.
  const anchorCount = statusesStatements(source).length
  if (anchorCount !== 1)
    throw new Error(`VACUOUS: statuses 앵커가 ${String(anchorCount)}개다(1개여야 한다)`)

  const gitUrl = pathToFileURL(path.join(REPO_ROOT, 'scripts/lib/git.ts')).href
  const rebase = (text: string) => {
    const rebased = text.replace("from '../../scripts/lib/git.ts'", () => `from '${gitUrl}'`)
    const unresolved = relativeRuntimeImports(rebased)
    if (unresolved.length > 0 || !rebased.includes(gitUrl)) {
      throw new Error(`VACUOUS: 상대 의존 재작성 실패(남은 지정자: ${unresolved.join(', ')})`)
    }
    return rebased
  }

  // 라인 유무와 **무관하게** 두 변종을 결정적으로 만든다 — Task 6 착륙 전후 모두 동작한다.
  const withoutLine = source
    .split('\n')
    .filter((line) => !line.includes(EARLY_CONTINUE))
    .join('\n')
  const [statement] = statusesStatements(withoutLine)
  if (statement === undefined) throw new Error('VACUOUS: statuses 호출문이 없다')
  const withLine =
    withoutLine.slice(0, statement.end) +
    `\n    ${EARLY_CONTINUE}` +
    withoutLine.slice(statement.end)

  if (withLine === withoutLine) throw new Error('VACUOUS: 두 변종이 동일하다(주입 실패)')

  const dir = mkdtempSync(path.join(tmpdir(), 'p6-gf-'))
  const load = async (text: string, name: string) => {
    const file = path.join(dir, name)
    writeFileSync(file, decorate(rebase(text)), 'utf8')
    const loaded: unknown = await import(pathToFileURL(file).href)
    assertVariantModule(loaded)
    return loaded
  }
  return {
    cleanup: () => {
      rmSync(dir, { force: true, recursive: true })
    },
    withLine: await load(withLine, 'with-line.ts'),
    withoutLine: await load(withoutLine, 'without-line.ts'),
  }
}

describe('합성 사본의 로딩 경계 (GF0)', () => {
  it('GF0: 타입 표기가 있는 사본도 두 변종 모두 같은 경계로 로드된다', async () => {
    const typed = (text: string) => `${text}\nexport const typedProbe: string = 'loaded'\n`

    const variants = await loadVariants(typed)
    try {
      expect(variants.withLine.typedProbe).toBe('loaded')
      expect(variants.withoutLine.typedProbe).toBe('loaded')
      // 앵커: 재작성한 의존이 실제로 연결돼 함수가 살아 있다.
      expect(typeof variants.withLine.checkCommitConventions).toBe('function')
      expect(typeof variants.withoutLine.checkCommitConventions).toBe('function')
    } finally {
      variants.cleanup()
    }
  })
})

describe('F-8 — 등가 변이 관측 (GF1 측정 · CX-6O)', () => {
  it('GF1: 그 줄의 유무가 `checkCommitConventions` 의 관측 가능한 행동을 바꾸지 않는다', async () => {
    // ★ 이것이 "무는 테스트가 없다" 를 *주장*에서 *관측*으로 바꾼다. 차이가 나오면 §12-⑥ 이 뒤집히고
    //   Task 6(삭제)은 **중단**된다 — 그 경우 여기서 나온 차이가 곧 F-8 이 찾던 케이스다.
    const variants = await loadVariants()
    try {
      const differences = []
      for (const { label, raw } of STATUS_MATRIX) {
        const a = observe(variants.withLine.checkCommitConventions, raw)
        const b = observe(variants.withoutLine.checkCommitConventions, raw)
        if (JSON.stringify(a) !== JSON.stringify(b)) {
          differences.push(`${label}: 있음=${JSON.stringify(a)} 없음=${JSON.stringify(b)}`)
        }
      }

      // 앵커(규범 B): 행렬이 **실제로 양극성**을 갖는다 — 전부 통과하는 입력만 넣으면 "차이 없음" 이
      //   자동으로 참이 된다. 하나는 throw 하고 하나는 통과해야 비교가 의미를 갖는다.
      const throwing = STATUS_MATRIX.filter(
        ({ raw }) => observe(variants.withLine.checkCommitConventions, raw).threw,
      )
      expect(throwing.length).toBeGreaterThanOrEqual(1)
      expect(throwing.length).toBeLessThan(STATUS_MATRIX.length)

      expect(
        differences,
        '등가성이 깨졌다 — **삭제를 중단**하고 이 차이를 F-8 의 답(무는 케이스)으로 승격하라(§8-7).',
      ).toEqual([])
    } finally {
      variants.cleanup()
    }
  })
})

describe('F-8 — 삭제가 보호를 줄이지 않는다 (GF2 pair)', () => {
  it('GF2: 이관 이전 커밋은 여전히 면제되고 A+D 는 여전히 throw 한다', () => {
    // ★ 두 방향을 **한 케이스 안에** 둔다. 한쪽만 두면 "전부 통과"·"전부 실패" 구현이 통과한다.
    //   ①(면제)은 FO7 과 같은 축이지만, 여기서는 *삭제 이후에도 살아 있는가* 를 묻는다 —
    //   그 줄이 사라지면 면제는 `filter` 결과가 비어 조건이 false 인 경로로 **자연히** 유지된다.
    const exempt = [{ hash: 'c0ffee00gf02', subject: 'chore: 옛 규칙 커밋' }]
    expect(() => {
      checkCommitConventions(exempt, stubGitStatuses({ c0ffee00gf02: '' }), WIKI_PREFIX)
    }).not.toThrow()

    const violating = [{ hash: 'c0ffee00gf03', subject: 'chore: 이동하며 재작성' }]
    expect(() => {
      checkCommitConventions(
        violating,
        stubGitStatuses({
          c0ffee00gf03: ['A\twiki/tech/x.md', 'D\twiki/company/y.md'].join('\n'),
        }),
        WIKI_PREFIX,
      )
    }).toThrow(/컨벤션 위반/)
  })
})

describe('F-8 — 사유 재홈', () => {
  it('GF3: grandfathering 근거가 `checkCommitConventions` 함수 도크에 있고 CN1·FO7 을 지목한다', () => {
    // 🔴 왜 지금 red 인가: 근거 주석이 **삭제 예정인 그 줄 위에** 붙어 있고(`invariants.mjs:19-21`),
    //   함수 도크(`:11`)는 _"커밋 subject 규약이 …"_ 한 줄뿐이라 CN1·FO7 을 지목하지 않는다.
    //   줄과 함께 사유가 사라지면 다음 사람이 "왜 빈 statuses 를 위반으로 안 보나" 를 재발명한다
    //   — 이 리포에서 그 재발명은 **옛 커밋 13건이 영구히 빌드를 죽이는** 결과로 끝난다.
    // GREEN: 삭제하면서 사유를 함수 도크로 옮기고, 그 사유를 지키는 케이스 id(CN1·FO7)를 적는다.
    const source = readFileSync(INVARIANTS_PATH, 'utf8')
    const lines = source.split('\n')
    const signature = lines.findIndex((line) => line.includes('export function checkCommitConventions')) // prettier-ignore

    // 앵커: 함수가 실재한다(파일 구조가 바뀌어 도크를 못 찾은 것과 "도크가 비었다" 를 가른다).
    expect(signature).toBeGreaterThan(0)

    const doc = []
    for (let index = signature - 1; index >= 0; index -= 1) {
      const line = (lines[index] ?? '').trim()
      if (line === '') break
      if (!line.startsWith('*') && !line.startsWith('/*') && !line.startsWith('//')) break
      doc.unshift(line)
    }

    const text = doc.join('\n')
    expect(doc.length, '함수 도크가 없다').toBeGreaterThan(0)
    expect(text, 'grandfathering 근거가 지목해야 할 케이스 id').toContain('CN1')
    expect(text, 'grandfathering 근거가 지목해야 할 케이스 id').toContain('FO7')
  })
})
