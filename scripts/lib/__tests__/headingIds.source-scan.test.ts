// @vitest-environment node
//
// 공개 제목 id 모듈의 의존과 조회 경로에서의 도달 여부를 소스 구문으로 확인한다.
//
// 이 모듈은 소비자가 그대로 import 하는 공개 표면이라 Node 내장·파일 입출력·프로세스 상태에 기대지 않고
// 제목 id 패키지 하나만 쓴다. 또 요청마다 뜨는 조회 CLI(summary·feeds·wiki)가 이 모듈과 그 패키지를
// 불러오면 기동 비용이 늘어나므로 조회 경로에서 닿을 수 없어야 한다.
//
// 격리는 세 겹이다. ESLint 금지 zone(`headingIdsZone.guard.source-scan.test.ts`)이 직접 import 를 막고,
// 실행 로드 관측(`servingCostProfile.invariant.test.ts`)이 실제 실행을 본다. 이 파일의 정적 폐쇄는 실행
// 관측이 보지 못하는 분기(오류 경로의 동적 import 등)까지 덮는다. 타입 전용 import 도 간선으로 센다 —
// 지워지는 간선이라도 금지 zone 과 같은 기준으로 본다.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const HEADING_IDS = path.join(SCRIPTS_DIR, 'lib', 'headingIds.ts')
const PARSE = path.join(SCRIPTS_DIR, 'lib', 'parse.ts')
const SERVING_ENTRIES = ['summary.ts', 'feeds.ts', 'wiki.ts'].map((name) =>
  path.join(SCRIPTS_DIR, name),
)
const SCRIPTS_ALIAS = '#scripts/'

/** 소스가 적은 모듈 지정자. 정적 import·`export … from`·동적 `import()`·`require()` 를 모두 담는다. */
function moduleSpecifiers(source: string) {
  return ts.preProcessFile(source, true, true).importedFiles.map(({ fileName }) => fileName)
}

/** 상대 경로·`#scripts/` 별칭 지정자가 가리키는 파일 경로. 패키지·Node 내장 지정자는 `null` 이다. */
function localPath(fromFile: string, specifier: string): string | null {
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    return path.resolve(path.dirname(fromFile), specifier)
  }
  if (specifier.startsWith(SCRIPTS_ALIAS)) {
    return path.join(SCRIPTS_DIR, `${specifier.slice(SCRIPTS_ALIAS.length)}.ts`)
  }
  return null
}

/**
 * 저장소 안 모듈을 가리키는 지정자를 파일 경로로 푼다. 패키지·Node 내장은 `null` 이다.
 * 확장자를 생략했거나 가리키는 파일이 없으면 던진다 — 못 푼 간선을 버리면 폐쇄가 조용히 줄어든다.
 */
function resolveLocal(fromFile: string, specifier: string) {
  const resolved = localPath(fromFile, specifier)
  if (resolved !== null && !existsSync(resolved)) {
    throw new Error(`${path.relative(SCRIPTS_DIR, fromFile)}: 풀지 못한 import ${specifier}`)
  }
  return resolved
}

/** 시작 파일들에서 저장소 안 import 간선을 따라 닿는 파일 전부(시작 파일 포함). */
function importClosure(starts: readonly string[]) {
  const seen = new Set<string>()
  const pending = [...starts]
  while (pending.length > 0) {
    const file = pending.pop()
    if (file === undefined || seen.has(file)) continue
    seen.add(file)
    const specifiers = moduleSpecifiers(readFileSync(file, 'utf8'))
    for (const specifier of specifiers) {
      const next = resolveLocal(file, specifier)
      if (next !== null) pending.push(next)
    }
  }
  return seen
}

/** 식별자가 속성·메서드 이름 자리에 있는가. 그 자리의 이름은 전역 접근이 아니다. */
function isMemberName(node: ts.Identifier) {
  const { parent } = node
  return (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodSignature(parent)) &&
    parent.name === node
  )
}

/** 속성 이름 자리가 아닌 곳에서 쓰인 식별자 이름. `process.env`·`require(…)` 같은 전역 접근을 찾는다. */
function freeIdentifierNames(source: string) {
  const names = new Set<string>()
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && !isMemberName(node)) names.add(node.text)
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true))
  return names
}

describe('공개 제목 id 모듈의 의존', () => {
  it('모듈은 제목 id 패키지 하나만 import 한다(Node 내장·상대 경로 없음)', () => {
    expect(existsSync(HEADING_IDS), '공개 제목 id 모듈이 없다').toBe(true)

    const specifiers = moduleSpecifiers(readFileSync(HEADING_IDS, 'utf8'))

    expect([...new Set(specifiers)]).toEqual(['github-slugger'])
  })

  it('모듈은 프로세스 상태와 CommonJS 로더에 손대지 않는다', () => {
    expect(existsSync(HEADING_IDS), '공개 제목 id 모듈이 없다').toBe(true)

    const names = freeIdentifierNames(readFileSync(HEADING_IDS, 'utf8'))

    // 앵커: 식별자 수집이 살아 있다 — 모듈이 내보내는 함수 이름을 본다.
    expect(names.has('slug')).toBe(true)
    expect(['process', 'require', 'globalThis'].filter((name) => names.has(name))).toEqual([])
  })
})

describe('조회 CLI 의 import 폐쇄', () => {
  it('summary·feeds·wiki 에서 닿는 파일에 공개 제목 id 모듈이 없다', () => {
    // 전제: 검사 대상 모듈이 실제로 있다. 없으면 아래 부재 단언은 공허하다.
    expect(existsSync(HEADING_IDS), '공개 제목 id 모듈이 없다').toBe(true)

    const closure = importClosure(SERVING_ENTRIES)

    // 앵커: 폐쇄가 진입 파일 밖으로 뻗는다 — 세 CLI 가 공유하는 파서가 들어 있다.
    expect(closure.has(PARSE)).toBe(true)
    expect(closure.has(HEADING_IDS)).toBe(false)
  })

  it('폐쇄 수집은 정적 import·재export·동적 import 를 모두 간선으로 센다', () => {
    const specifiers = moduleSpecifiers(
      [
        "import { a } from './a.ts'",
        "import type { B } from './b.ts'",
        "export { c } from './c.ts'",
        "export * from './d.ts'",
        "const e = await import('./e.ts')",
      ].join('\n'),
    )

    expect(specifiers).toEqual(['./a.ts', './b.ts', './c.ts', './d.ts', './e.ts'])
  })
})
