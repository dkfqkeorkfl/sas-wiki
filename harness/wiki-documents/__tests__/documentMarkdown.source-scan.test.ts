// 마크다운 검사기 두 모듈(documentMarkdown·documentLinks)의 import 경계를 소스 구문으로 확인한다.
//
// - 두 모듈은 순수 함수 모듈이다. 파일·프로세스·네트워크 계열을 import 하지 않고, Node 내장은 링크
//   검사기의 `node:path` 하나만 쓴다(경로 문자열 계산용이며 파일 시스템을 읽지 않는다).
// - 마크다운 파서(mdast·micromark 계열)는 문서 검사 하네스 전용 devDependency 라 제품 소스
//   (`scripts/**`)가 import 하지 않는다. 지금 ESLint 설정에는 제품 소스의 devDependency import 를 막는
//   규칙이 꺼져 있어 이 테스트가 막는다.
//
// 지정자는 정규식이 아니라 TypeScript 구문 트리에서 읽는다. 텍스트로 읽으면 주석·문자열 안의 지정자를
// 세거나, 타입 자리의 `import('x')` 를 놓친다. 정적으로 풀 수 없는 지정자(`import(name)`)는 건너뛰지
// 않고 던진다 — 건너뛰면 아래 부재 단언이 「못 봤다」와 「없다」를 가르지 못한다.
import { readdirSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const MARKDOWN_MODULE = 'harness/wiki-documents/documentMarkdown.ts'
const LINKS_MODULE = 'harness/wiki-documents/documentLinks.ts'
const PRODUCT_ROOT = 'scripts'

/** 순수 모듈이 import 하면 안 되는 파일·프로세스·네트워크 계열. `node:` 접두사와 하위 경로를 함께 본다. */
const IO_MODULES = [
  'fs',
  'child_process',
  'worker_threads',
  'cluster',
  'process',
  'net',
  'http',
  'https',
  'http2',
  'tls',
  'dgram',
  'dns',
  'simple-git',
  'execa',
  'cross-spawn',
  'fs-extra',
  'graceful-fs',
  'glob',
  'fast-glob',
  'globby',
  'tinyglobby',
  'chokidar',
  'undici',
  'node-fetch',
]

/** 순수 모듈이 쓸 수 있는 Node 내장(링크 검사기의 경로 문자열 계산). */
const PURE_BUILTIN = 'path'

/** 제품 소스가 import 하면 안 되는 마크다운 파서 계열 패키지 이름의 접두사. */
const PARSER_PREFIXES = ['mdast-util-', 'micromark', 'unist-util-', 'remark']

/** 제품 소스를 열거할 때 들어가지 않는 폴더(설치 의존성·발행 아티팩트·생성 리포트). */
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'cache', 'logs'])
const CODE_FILE = /\.(?:[cm]?ts|[cm]?js)$/u
const TEST_FILE = /\.test\.(?:[cm]?ts|[cm]?js)$/u
const TEST_DIRECTORY = '__tests__'
const TEST_SUPPORT_ROOT = `${PRODUCT_ROOT}/test-utils/`

/** 모듈 지정자를 담는 노드. 해당하지 않으면 `undefined` 다. */
function specifierNode(node: ts.Node): ts.Node | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier
  if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
    return node.moduleReference.expression
  }
  if (ts.isImportTypeNode(node)) {
    return ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument
  }
  return isImportOrRequireCall(node) ? (node.arguments[0] ?? node) : undefined
}

/** 동적 `import()` 또는 `require()` 호출인가. */
function isImportOrRequireCall(node: ts.Node): node is ts.CallExpression {
  if (!ts.isCallExpression(node)) return false
  const callee = node.expression
  return (
    callee.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(callee) && callee.text === 'require')
  )
}

/**
 * 소스가 적은 모듈 지정자를 소스 순서대로 모은다. 정적 import(타입 전용 포함)·재내보내기·
 * `import x = require()`·동적 `import()`·`require()`·타입 자리의 `import('x')` 를 센다.
 */
function moduleSpecifiers(source: string, fileName = 'source.ts'): string[] {
  const found: string[] = []
  const visit = (node: ts.Node): void => {
    const specifier = specifierNode(node)
    if (specifier !== undefined) {
      if (!ts.isStringLiteralLike(specifier)) {
        throw new Error(`정적으로 읽을 수 없는 모듈 지정자다: ${node.getText()}`)
      }
      found.push(specifier.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true))
  return found
}

const bareName = (specifier: string) =>
  specifier.startsWith('node:') ? specifier.slice('node:'.length) : specifier

const isModuleOrSubpath = (specifier: string, name: string) => {
  const bare = bareName(specifier)
  return bare === name || bare.startsWith(`${name}/`)
}

/** 파일·프로세스·네트워크 계열 지정자. */
const ioImports = (specifiers: readonly string[]) =>
  specifiers.filter((specifier) => IO_MODULES.some((name) => isModuleOrSubpath(specifier, name)))

/** Node 내장 지정자(`node:` 접두사가 없어도 센다). */
const builtinImports = (specifiers: readonly string[]) => specifiers.filter((s) => isBuiltin(s))

/** 순수 모듈이 쓸 수 있는 `path` 계열을 뺀 Node 내장 지정자. */
const impureBuiltinImports = (specifiers: readonly string[]) =>
  builtinImports(specifiers).filter((specifier) => !isModuleOrSubpath(specifier, PURE_BUILTIN))

/** 마크다운 파서 계열 지정자. */
const parserImports = (specifiers: readonly string[]) =>
  specifiers.filter((specifier) => PARSER_PREFIXES.some((prefix) => specifier.startsWith(prefix)))

/** 저장소 기준 경로가 제품 소스인가. 테스트·`__tests__` 폴더·테스트 도우미와 코드가 아닌 파일은 뺀다. */
function isProductSource(relativePath: string) {
  const segments = relativePath.split('/')
  return (
    segments[0] === PRODUCT_ROOT &&
    CODE_FILE.test(relativePath) &&
    !TEST_FILE.test(relativePath) &&
    !relativePath.startsWith(TEST_SUPPORT_ROOT) &&
    !segments.includes(TEST_DIRECTORY)
  )
}

interface ParserImport {
  file: string
  specifier: string
}

/** 경로 목록 중 제품 소스가 import 한 파서 계열 지정자를 파일과 함께 낸다. */
function productParserImports(
  relativePaths: readonly string[],
  read: (relativePath: string) => string,
): ParserImport[] {
  return relativePaths
    .filter((file) => isProductSource(file))
    .flatMap((file) =>
      parserImports(moduleSpecifiers(read(file), file)).map((specifier) => ({ file, specifier })),
    )
}

/** 저장소 기준 폴더 아래 파일을 파일 시스템에서 열거한다(건너뛰는 폴더 제외, 정렬된 posix 경로). */
function listFiles(relativeDirectory: string): string[] {
  const entries = readdirSync(path.join(REPO_ROOT, relativeDirectory), { withFileTypes: true })
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => `${relativeDirectory}/${entry.name}`)
  const nested = entries
    .filter((entry) => entry.isDirectory() && !SKIPPED_DIRECTORIES.has(entry.name))
    .flatMap((entry) => listFiles(`${relativeDirectory}/${entry.name}`))
  return [...files, ...nested].toSorted()
}

const readRepoFile = (relativePath: string) =>
  readFileSync(path.join(REPO_ROOT, relativePath), 'utf8')

const specifiersOf = (relativePath: string) =>
  moduleSpecifiers(readRepoFile(relativePath), relativePath)

describe('모듈 지정자 추출', () => {
  it('정적·타입 전용·재내보내기·동적 import·require 를 세고 주석·문자열 안의 지정자는 세지 않는다', () => {
    const source = [
      "// import { a } from 'line-comment'",
      "/* export * from 'block-comment' */",
      "import 'side-effect'",
      "import { a } from 'static'",
      "import type { B } from 'type-only'",
      "import c = require('import-equals')",
      "export { d } from 'reexport'",
      "export * from 'star'",
      "export type { E } from 'type-reexport'",
      "const f = await import('dynamic')",
      "const g = require('commonjs')",
      "type H = import('type-position').H",
      'const text = "import x from \'string-literal\'"',
      "const template = `require('template-literal')`",
      'const local = { a, c, f, g, text, template }',
    ].join('\n')

    expect(moduleSpecifiers(source)).toEqual([
      'side-effect',
      'static',
      'type-only',
      'import-equals',
      'reexport',
      'star',
      'type-reexport',
      'dynamic',
      'commonjs',
      'type-position',
    ])
  })

  it.each([
    ['변수로 고른 동적 import', 'const m = await import(name)'],
    ['변수로 고른 require', 'const m = require(name)'],
    ['치환이 있는 템플릿 require', 'const m = require(`./${name}.ts`)'],
    ['인자 없는 require', 'const m = require()'],
  ])('%s 는 정적으로 읽을 수 없다고 던진다', (_label, source) => {
    expect(() => moduleSpecifiers(source)).toThrow('정적으로 읽을 수 없는 모듈 지정자다')
  })
})

describe('검사기 모듈의 순수 경계', () => {
  it('파일·프로세스·네트워크 계열은 node: 접두사·하위 경로와 무관하게 위반이다', () => {
    const specifiers = [
      'node:fs',
      'fs/promises',
      'child_process',
      'node:worker_threads',
      'node:https',
      'simple-git',
      'node:path',
      'fsevents',
      'mdast-util-from-markdown',
      '#scripts/lib/headingIds',
    ]

    expect(ioImports(specifiers)).toEqual([
      'node:fs',
      'fs/promises',
      'child_process',
      'node:worker_threads',
      'node:https',
      'simple-git',
    ])
  })

  it('Node 내장은 접두사가 없어도 세고, path 계열만 순수 내장으로 허용한다', () => {
    const specifiers = ['fs', 'node:path', 'path/posix', 'node:url', 'typescript', './a.ts']

    expect(builtinImports(specifiers)).toEqual(['fs', 'node:path', 'path/posix', 'node:url'])
    expect(impureBuiltinImports(specifiers)).toEqual(['fs', 'node:url'])
  })

  // temporary(condition): ESLint 가 두 검사기 모듈의 파일·프로세스·네트워크 계열 import 를
  //   제한 규칙(no-restricted-imports 류)으로 막게 되면 지운다.
  it.each([
    { file: MARKDOWN_MODULE, anchor: 'mdast-util-from-markdown' },
    { file: LINKS_MODULE, anchor: 'node:path' },
  ])('$file 은 파일·프로세스·네트워크 계열을 import 하지 않는다', ({ file, anchor }) => {
    const specifiers = specifiersOf(file)

    // 앵커: 추출기가 실제 파일의 지정자를 읽는다. 비어 있으면 아래 부재 단언은 공허하다.
    expect(specifiers).toContain(anchor)
    expect(ioImports(specifiers)).toEqual([])
  })

  // temporary(condition): ESLint 가 마크다운 검사기 모듈의 Node 내장 import 를 제한 규칙으로
  //   막게 되면 지운다.
  it('마크다운 검사기 모듈은 Node 내장을 import 하지 않는다', () => {
    const specifiers = specifiersOf(MARKDOWN_MODULE)

    // 앵커: 패키지가 아닌 저장소 별칭 지정자도 읽는다.
    expect(specifiers).toContain('#scripts/lib/headingIds')
    expect(builtinImports(specifiers)).toEqual([])
  })

  // temporary(condition): ESLint 가 링크 검사기 모듈의 path 외 Node 내장 import 를 제한 규칙으로
  //   막게 되면 지운다.
  it('링크 검사기 모듈은 path 외 Node 내장을 import 하지 않는다', () => {
    const specifiers = specifiersOf(LINKS_MODULE)

    expect(impureBuiltinImports(specifiers)).toEqual([])
  })
})

describe('제품 소스의 마크다운 파서 import', () => {
  it('mdast-util·micromark·unist-util·remark 접두사의 지정자가 위반이다', () => {
    const specifiers = [
      'mdast-util-from-markdown',
      'micromark-extension-gfm',
      'micromark',
      'unist-util-visit',
      'remark-parse',
      'mdast',
      'github-slugger',
      'node:path',
    ]

    expect(parserImports(specifiers)).toEqual([
      'mdast-util-from-markdown',
      'micromark-extension-gfm',
      'micromark',
      'unist-util-visit',
      'remark-parse',
    ])
  })

  it.each([
    ['scripts/summary.ts', true],
    ['scripts/lib/parse.ts', true],
    ['scripts/lib/render.mts', true],
    ['scripts/lib/__tests__/parse.test.ts', false],
    ['scripts/__tests__/helper.ts', false],
    ['scripts/feeds.contract.test.ts', false],
    ['scripts/test-utils/sourceSyntax.ts', false],
    ['scripts/schema/summary.schema.json', false],
    ['harness/wiki-documents/documentMarkdown.ts', false],
  ])('%s 의 제품 소스 여부는 %s 다', (relativePath, expected) => {
    expect(isProductSource(relativePath)).toBe(expected)
  })

  it('파서를 import 한 제품 소스만 파일과 지정자로 보고한다', () => {
    const sources = new Map([
      ['scripts/lib/render.ts', "import { fromMarkdown } from 'mdast-util-from-markdown'"],
      ['scripts/lib/lazy.ts', "export const load = () => import('micromark-extension-gfm')"],
      ['scripts/lib/clean.ts', "import path from 'node:path'"],
      ['scripts/lib/__tests__/render.test.ts', "import { gfm } from 'micromark-extension-gfm'"],
      ['scripts/test-utils/markdown.ts', "import { toString } from 'mdast-util-to-string'"],
    ])

    const report = productParserImports(sources.keys().toArray(), (file) => sources.get(file) ?? '')

    expect(report).toEqual([
      { file: 'scripts/lib/render.ts', specifier: 'mdast-util-from-markdown' },
      { file: 'scripts/lib/lazy.ts', specifier: 'micromark-extension-gfm' },
    ])
  })

  // temporary(condition): ESLint 가 scripts 제품 소스의 devDependency import 를 규칙
  //   (import-x/no-extraneous-dependencies 류)으로 막게 되면 지운다.
  it('scripts 제품 소스는 마크다운 파서를 import 하지 않는다', () => {
    const files = listFiles(PRODUCT_ROOT)

    // 앵커: 열거가 제품 소스에 닿는다. 비어 있으면 아래 부재 단언은 공허하다.
    expect(files.filter((file) => isProductSource(file))).toContain('scripts/lib/parse.ts')
    expect(productParserImports(files, readRepoFile)).toEqual([])
  })
})
