// @vitest-environment node
//
// 실제 ESLint 설정이 조회 경로에서 공개 제목 id 모듈로의 import 를 막는지 확인한다.
//
// 공개 제목 id 모듈은 소비자와 문서 검사기가 쓰는 표면이다. 요청마다 뜨는 조회 CLI(summary·feeds·wiki)와
// 그들이 쓰는 파서·파생 모듈(parse·derive·parseVault)이 이 모듈을 import 하면 제목 id 패키지가 조회
// 경로에 들어와 기동 비용이 늘어난다. 금지는 import-x 의 경로 제한 규칙이 맡고, 이 테스트는 실제 설정으로
// 가상 소스를 검사해 그 규칙이 정적 import·재export·동적 import 모두에서 오류를 내는지 본다. 테스트
// 경로에서는 같은 import 가 허용되어야 한다(금지가 테스트·검사기까지 막지 않는다).
//
// 가상 소스는 실재하는 파일 경로로 검사한다. 타입 정보를 쓰는 규칙이 프로젝트에 없는 경로를 거부하기
// 때문이다. 판정은 규칙 id 로만 하고 오류 문구는 보지 않는다(문구는 설정이 정한다).
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { ESLint } from 'eslint'
import { beforeAll, describe, expect, it } from 'vitest'

import eslintConfig from '#eslint-config'

import type { Linter } from 'eslint'

const RULE_ID = 'import-x/no-restricted-paths'
const GLOBAL_RULE_ID = 'no-restricted-globals'
// 타입 정보를 쓰는 실제 설정으로 처음 검사하면 프로그램 생성에 수십 초가 걸린다(느린 마운트 기준).
const LINT_TIMEOUT_MS = 180_000

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '../../..')
const eslint = new ESLint({
  cwd: REPO_ROOT,
  overrideConfigFile: true,
  overrideConfig: eslintConfig,
})

/** 조회 경로 파일과 그 파일에서 공개 제목 id 모듈을 가리키는 상대 지정자. */
const SERVING_PATHS = [
  { file: 'scripts/lib/parse.ts', specifier: './headingIds.ts' },
  { file: 'scripts/lib/derive.ts', specifier: './headingIds.ts' },
  { file: 'scripts/lib/parseVault.ts', specifier: './headingIds.ts' },
  { file: 'scripts/summary.ts', specifier: './lib/headingIds.ts' },
]

const IMPORT_FORMS = {
  static: (specifier: string) =>
    `import { slug } from '${specifier}'\n\nexport const headingId = slug('개요')\n`,
  reexport: (specifier: string) => `export { slug } from '${specifier}'\n`,
  dynamic: (specifier: string) =>
    `export async function headingId() {\n  const { slug } = await import('${specifier}')\n  return slug('개요')\n}\n`,
} as const

type ImportForm = keyof typeof IMPORT_FORMS

const IMPORT_FORM_NAMES: readonly ImportForm[] = ['static', 'reexport', 'dynamic']

const TEST_FILE = 'scripts/lib/__tests__/parse.test.ts'

interface LintFacts {
  fatal: Linter.LintMessage[]
  restricted: Linter.LintMessage[]
}

async function lintVirtual(file: string, source: string, ruleId = RULE_ID): Promise<LintFacts> {
  const [result] = await eslint.lintText(source, { filePath: path.join(REPO_ROOT, file) })
  if (result === undefined) throw new Error(`${file}: 검사 결과가 없다`)
  return {
    fatal: result.messages.filter((message) => message.fatal === true),
    restricted: result.messages.filter((message) => message.ruleId === ruleId),
  }
}

const caseKey = (file: string, form: ImportForm) => `${file} ${form}`

describe('공개 제목 id 모듈 import 금지 zone', () => {
  const facts = new Map<string, LintFacts>()
  let testPathFacts: LintFacts | undefined
  let testPathAnchorFacts: LintFacts | undefined

  beforeAll(async () => {
    for (const { file, specifier } of SERVING_PATHS) {
      for (const form of IMPORT_FORM_NAMES) {
        facts.set(caseKey(file, form), await lintVirtual(file, IMPORT_FORMS[form](specifier)))
      }
    }
    testPathFacts = await lintVirtual(TEST_FILE, IMPORT_FORMS.static('../headingIds.ts'))
    // 앵커: 같은 테스트 경로에서 기존 zone(기능 코드 → 하네스 금지)은 실제로 오류를 낸다. 이 줄이 없으면
    // 아래 「오류 없음」이 규칙이 그 경로에서 꺼진 것인지 허용된 것인지 가를 수 없다.
    testPathAnchorFacts = await lintVirtual(
      TEST_FILE,
      "import { repositoryRoot } from '../../../harness/test-utils/repositoryPolicy.ts'\n\nexport const root = repositoryRoot\n",
    )
  }, LINT_TIMEOUT_MS)

  describe.each(SERVING_PATHS)('$file', ({ file }) => {
    it.each(IMPORT_FORM_NAMES)(
      '%s 형태로 공개 제목 id 모듈을 가리키면 경로 제한 오류다',
      (form) => {
        const observed = facts.get(caseKey(file, form))

        expect(observed?.fatal).toEqual([])
        expect(
          observed?.restricted.length,
          `${file} 의 ${form} import 가 막히지 않았다`,
        ).toBeGreaterThan(0)
      },
    )
  })

  it('테스트 경로에서는 같은 import 가 경로 제한 오류가 아니다', () => {
    // 전제: 가리키는 모듈이 실제로 있다. 없으면 규칙이 경로를 풀지 못해 「오류 없음」이 공허하다.
    expect(existsSync(path.join(REPO_ROOT, 'scripts/lib/headingIds.ts'))).toBe(true)
    expect(testPathAnchorFacts?.fatal).toEqual([])
    expect(testPathAnchorFacts?.restricted.length).toBeGreaterThan(0)

    expect(testPathFacts?.fatal).toEqual([])
    expect(testPathFacts?.restricted).toEqual([])
  })
})

describe('공개 제목 id 모듈의 전역 참조 제한', () => {
  const file = 'scripts/lib/headingIds.ts'

  it.each(['process', 'require', 'globalThis'])(
    '%s 전역 참조를 거부한다',
    async (name) => {
      const observed = await lintVirtual(file, `export const value = ${name}\n`, GLOBAL_RULE_ID)

      expect(observed.fatal).toEqual([])
      expect(observed.restricted).toHaveLength(1)
    },
    LINT_TIMEOUT_MS,
  )

  it(
    '같은 이름의 지역 인자는 허용한다',
    async () => {
      const observed = await lintVirtual(
        file,
        'export const local = (process: string, require: string, globalThis: string) => [process, require, globalThis]\n',
        GLOBAL_RULE_ID,
      )

      expect(observed).toEqual({ fatal: [], restricted: [] })
    },
    LINT_TIMEOUT_MS,
  )
})
