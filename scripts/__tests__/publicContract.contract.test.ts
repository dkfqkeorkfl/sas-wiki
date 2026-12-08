// @vitest-environment node
//
// 공개 계약 파일(`scripts/contract.json`)이 실제 코드와 같은 약속을 하는지 확인한다.
//
// sas-wiki 는 git 서브모듈로 상류 저장소에 들어가고, 상류 개발 서버가 엔드포인트 CLI 를 자식 프로세스로
// 띄워 stdout 의 JSON 한 줄을 받는다. 상류는 응답 모양·진입 파일·경로를 이 계약 파일에서 읽거나 대조한다.
// 그래서 계약 값은 이 저장소의 코드·설정·스키마 파일에서 유도한 값과 같아야 한다. 계약 값을 테스트에
// 다시 적지 않고, 계약과 코드를 서로 대조하거나 계약 값으로 CLI 를 실행해 결과를 본다.
//
// 옵션별 수용·거절은 `publicContract.options.test.ts` 가 본다.
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { feedsArtifactPath } from '../lib/artifact.ts'
import { envEnumError, isEnv } from '../lib/cliEnv.ts'
import { WIKI_PREFIX } from '../lib/headState.ts'
import { loadIgnoreFeeds } from '../lib/ignore.ts'
import { SCHEMA_VERSION } from '../lib/payloads.ts'
import { loadSchema, validateItem } from '../lib/schemaValidator.ts'
import {
  ENDPOINT_NAMES,
  UNKNOWN_OPTION,
  baselineArgs,
  cleanupContractVault,
  createSampleContext,
  runEndpoint,
  seedContractVault,
} from '../test-utils/contractVault.ts'
import {
  assertObjectRecord,
  assertSchemaObject,
  assertString,
  readSchemaDefinition,
  readSchemaProperty,
} from '../test-utils/payloadBuilders.ts'
import {
  ENV_PLACEHOLDER,
  EXIT_MEANINGS,
  NAME_PLACEHOLDER,
  REPO_ROOT,
  endpointOf,
  exitCodeFor,
  loadPublicContract,
  parsePublicContract,
  requirePublicContract,
} from '../test-utils/contractFile.ts'
import { cleanup, writeDoc } from '../test-utils/tmpGitVault.ts'

import type { ContractVault, EndpointName, SampleContext } from '../test-utils/contractVault.ts'
import type { ContractEndpoint, ExitMeaning, PublicContract } from '../test-utils/contractFile.ts'

const SCHEMA_DIR_REL = 'scripts/schema'

function packageScripts(): Record<string, unknown> {
  const pkg: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'))
  assertObjectRecord(pkg)
  assertObjectRecord(pkg.scripts)
  return pkg.scripts
}

/** 엔드포인트의 응답 스키마 경로. 모든 엔드포인트가 응답 스키마를 가져야 하므로 없으면 던진다. */
function stdoutSchemaPath(name: string, endpoint: ContractEndpoint) {
  if (endpoint.stdout === null) throw new Error(`${name}: 계약에 응답 스키마가 없다(stdout: null)`)
  return endpoint.stdout
}

/** 계약이 가리키는 wiki 응답 스키마를 읽는다. */
function loadWikiResponseSchema() {
  const endpoint = endpointOf(requirePublicContract(), 'wiki')
  return loadSchema(path.join(REPO_ROOT, stdoutSchemaPath('wiki', endpoint)))
}

/** 문서 머리말 스키마가 허용하는 status 값. wiki 응답의 status 는 이 값 중 하나다. */
function documentStatuses() {
  const schema = loadSchema(path.join(REPO_ROOT, SCHEMA_DIR_REL, 'wiki-frontmatter.schema.json'))
  assertSchemaObject(schema)
  const statuses = readSchemaProperty(schema, 'status').enum
  if (!Array.isArray(statuses) || statuses.length === 0) {
    throw new TypeError('wiki-frontmatter.schema.json 의 status 허용값을 읽지 못했다')
  }
  return statuses.map(String)
}

/** `a && b` 로 이어진 package 스크립트를 명령 하나씩 낱말 배열로 나눈다. */
function commandSegments(script: string) {
  return script.split('&&').map((segment) => segment.trim().split(/\s+/u))
}

interface PackageCommand {
  /**
   * 이 명령이 속한 package 스크립트의 환경 자리. 스크립트 안에서 `--env` 를 받는 명령(summary)이 정한다.
   * feeds 는 `--env` 를 받지 않으므로 같은 스크립트의 summary 명령이 `cache/feeds.<env>.json` 의 자리를
   * 정한다. 어느 명령도 `--env` 를 주지 않으면 계약의 기본 환경이다.
   */
  env: string
  words: string[]
}

/** package 스크립트의 문자열 명령을 실행 순서대로 펼친다. 각 명령에 속한 스크립트의 환경 자리를 붙인다. */
function packageCommands(defaultEnv: string): PackageCommand[] {
  return Object.values(packageScripts())
    .filter((script) => typeof script === 'string')
    .flatMap((script) => {
      const segments = commandSegments(script)
      const env =
        segments.map((words) => optionValue(words, '--env')).find((value) => value !== undefined) ??
        defaultEnv
      return segments.map((words) => ({ env, words }))
    })
}

function optionValue(words: readonly string[], name: string) {
  const index = words.indexOf(name)
  return index === -1 ? undefined : words[index + 1]
}

/** 알려진 엔드포인트를 실행하며 --out 을 지정한 명령의 산출물 경로와 환경. */
function artifactCommands(contract: PublicContract) {
  return packageCommands(contract.envs.default)
    .map(({ env, words }) => ({
      endpoint: ENDPOINT_NAMES.find(
        (name) => words[0] === 'node' && words[1] === endpointOf(contract, name).entry,
      ),
      env,
      out: optionValue(words, '--out'),
    }))
    .filter((write) => write.endpoint !== undefined && write.out !== undefined)
}

/** 경로 틀의 자리 표시를 값으로 바꾼다. */
function fill(template: string, placeholder: string, value: string) {
  return template.split(placeholder).join(value)
}

/**
 * 호출 형태 한 줄이 실제로 실행하는 진입 파일과 거치는 package 스크립트. node 형태는 진입 파일을
 * 바로 적고, pnpm run 형태는 그 스크립트의 첫 명령이 node 로 실행하는 파일이다. 해석할 수 없는
 * 형태는 진입 파일이 없다.
 */
function resolveInvocation(words: readonly string[], scripts: Record<string, unknown>) {
  const [tool, sub, target] = words
  if (tool === 'node' && words.length === 2) return { entry: sub, script: null }
  if (tool !== 'pnpm' || sub !== 'run' || target === undefined || words.length !== 3) {
    return { entry: undefined, script: null }
  }
  const script = scripts[target]
  const [first = []] = typeof script === 'string' ? commandSegments(script) : []
  return { entry: first[0] === 'node' ? first[1] : undefined, script: target }
}

/** stdout 이 한 줄(개행으로 끝남)인지, 비었는지. */
function stdoutShape(stdout: string) {
  if (stdout === '') return 'empty'
  return /^[^\n]+\n$/u.test(stdout) ? 'one-line' : 'other'
}

/** 계약 형식 검사기에 줄 최소 정상 입력. 한 곳만 망가뜨려 검사기의 감도를 본다. */
function minimalContract(): Record<string, unknown> {
  return {
    contractVersion: 1,
    endpoints: {
      sample: {
        entry: 'scripts/sample.ts',
        options: [{ name: '--env', required: false, value: 'env', default: 'prod' }],
        packageScript: 'sample',
        stdout: null,
      },
    },
    envs: { default: 'prod', values: ['dev', 'prod'] },
    exitCodes: { '0': 'success' },
    invocation: { acceptsDoubleDash: false, forms: [{ command: 'node x', status: 'current' }] },
    modules: { sample: { entry: 'scripts/lib/sample.ts', exports: ['sample'] } },
    paths: { artifacts: {}, ignoreFeeds: 'ignore.json', wiki: 'wiki' },
    schemas: [],
  }
}

/** 최소 정상 입력에서 `modules.sample` 만 바꾼 계약. */
function contractWithModule(module: unknown): Record<string, unknown> {
  return { ...minimalContract(), modules: { sample: module } }
}

describe('계약 파일의 형식', () => {
  it('계약 파일이 있고 형식 검사를 통과한다', () => {
    const loaded = loadPublicContract()

    expect(loaded.error).toBeNull()
  })

  it('형식 검사기는 최소 정상 입력을 받고 키 누락·남는 키·열거 밖 값·없는 기본 환경을 거절한다', () => {
    expect(() => parsePublicContract(minimalContract())).not.toThrow()

    const missingKey = minimalContract()
    delete missingKey.schemas
    expect(() => parsePublicContract(missingKey)).toThrow('$: 빠진 키 schemas')

    const extraKey = { ...minimalContract(), description: '사람용 설명' }
    expect(() => parsePublicContract(extraKey)).toThrow('$: 계약에 없는 키 description')

    const badStatus = minimalContract()
    badStatus.invocation = { acceptsDoubleDash: false, forms: [{ command: 'x', status: 'soon' }] }
    expect(() => parsePublicContract(badStatus)).toThrow('$.invocation.forms[0].status')

    const badExit = minimalContract()
    badExit.exitCodes = { '0': 'ok' }
    expect(() => parsePublicContract(badExit)).toThrow('$.exitCodes.0')

    const badDefault = minimalContract()
    badDefault.envs = { default: 'staging', values: ['dev', 'prod'] }
    expect(() => parsePublicContract(badDefault)).toThrow('$.envs.default')
  })

  it('형식 검사기는 공개 모듈 항목의 빠진 키·남는 키·문자열 배열이 아닌 exports 를 거절한다', () => {
    const entry = 'scripts/lib/sample.ts'
    const withoutModules = minimalContract()
    delete withoutModules.modules

    expect(() => parsePublicContract(withoutModules)).toThrow('$: 빠진 키 modules')
    expect(() => parsePublicContract(contractWithModule({ entry }))).toThrow(
      '$.modules.sample: 빠진 키 exports',
    )
    expect(() =>
      parsePublicContract(contractWithModule({ entry, exports: ['sample'], note: '설명' })),
    ).toThrow('$.modules.sample: 계약에 없는 키 note')
    expect(() => parsePublicContract(contractWithModule({ entry, exports: 'sample' }))).toThrow(
      '$.modules.sample.exports',
    )
    expect(() => parsePublicContract(contractWithModule({ entry, exports: [1] }))).toThrow(
      '$.modules.sample.exports',
    )
    expect(() => parsePublicContract(contractWithModule({ entry, exports: [] }))).toThrow(
      '$.modules.sample.exports',
    )
    expect(() =>
      parsePublicContract(contractWithModule({ entry: '', exports: ['sample'] })),
    ).toThrow('$.modules.sample.entry')
  })
})

// 소비자는 계약이 적은 모듈 파일을 import 해 적힌 이름의 함수를 부른다. 그래서 계약의 진입 파일이 실제로
// 있고, 그 파일의 실제 내보내기와 계약의 이름 목록이 같아야 한다. 이름 값을 테스트에 다시 적지 않고 계약과
// 모듈을 서로 대조한다.
interface ContractModuleShape {
  entry: string
  exports: string[]
}

/**
 * 계약의 공개 모듈 항목을 이 테스트가 기대하는 모양으로 읽는다. 판독기 타입에 기대지 않고 값을 직접
 * 확인한다 — 판독기가 `modules` 를 아직 모르거나 모양을 다르게 읽어도 여기서 사유를 담아 실패한다.
 */
function contractModules(): [string, ContractModuleShape][] {
  const contract: object = requirePublicContract()
  const modules = 'modules' in contract ? contract.modules : undefined
  expect(modules, '계약에 modules 가 없다').toBeDefined()
  assertObjectRecord(modules)
  return Object.entries(modules).map(([name, module]) => {
    assertObjectRecord(module)
    const { entry, exports } = module
    assertString(entry)
    if (!isStringArray(exports)) {
      throw new TypeError(`계약의 modules.${name}.exports 가 문자열 배열이 아니다`)
    }
    return [name, { entry, exports }]
  })
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === 'string')
}

function assertWithinRepository(root: string, file: string, entry: string) {
  const relative = path.relative(root, file)
  expect(path.isAbsolute(relative), entry).toBe(false)
  expect(relative, entry).not.toBe('..')
  expect(relative.startsWith(`..${path.sep}`), entry).toBe(false)
}

function resolveModuleEntry(entry: string): string {
  expect(path.posix.parse(entry).root, entry).toBe('')
  expect(path.win32.parse(entry).root, entry).toBe('')
  const resolved = path.resolve(REPO_ROOT, entry)
  assertWithinRepository(REPO_ROOT, resolved, entry)
  expect(existsSync(resolved), `${entry} 가 없다`).toBe(true)
  const real = realpathSync(resolved)
  assertWithinRepository(realpathSync(REPO_ROOT), real, entry)
  return real
}

describe('공개 모듈', () => {
  it('계약은 공개 모듈을 하나 이상 싣고 진입 파일은 저장소 안의 .ts 파일이다', () => {
    const modules = contractModules()

    expect(modules.length).toBeGreaterThan(0)
    for (const [name, { entry }] of modules) {
      expect(path.posix.extname(entry), name).toBe('.ts')
      resolveModuleEntry(entry)
    }
  })

  it('계약의 exports 는 진입 파일이 실제로 내보내는 이름과 같은 집합이고 모두 함수다', async () => {
    const modules = contractModules()

    expect(modules.length).toBeGreaterThan(0)
    for (const [name, { entry, exports }] of modules) {
      const loaded: unknown = await import(pathToFileURL(resolveModuleEntry(entry)).href)
      assertObjectRecord(loaded)

      expect(Object.keys(loaded).toSorted(), name).toEqual([...exports].toSorted())
      for (const exported of exports) {
        expect(typeof loaded[exported], `${name}.${exported}`).toBe('function')
      }
    }
  })
})

describe('계약 버전과 환경', () => {
  it('계약 버전은 응답 봉투의 schemaVersion 과 같다', () => {
    expect(requirePublicContract().contractVersion).toBe(SCHEMA_VERSION)
  })

  it('계약의 환경 값은 CLI 가 받는 값과 같은 집합·순서다', () => {
    const { envs } = requirePublicContract()

    for (const value of envs.values) expect(isEnv(value), value).toBe(true)
    // 거절 문구는 CLI 가 받는 값 전체를 순서대로 나열한다. 계약 목록이 하나라도 빠지거나 남으면 다르다.
    expect(envEnumError('staging')).toContain(` ${envs.values.join('|')} 만 허용합니다`)
  })
})

describe('엔드포인트 진입 파일과 호출 형태', () => {
  it('계약의 엔드포인트 집합은 시험이 실행하는 엔드포인트 집합과 같다', () => {
    expect(Object.keys(requirePublicContract().endpoints).toSorted()).toEqual(ENDPOINT_NAMES)
  })

  it.each(ENDPOINT_NAMES)(
    '%s 진입 파일은 scripts 최상위의 .ts 이고 main 을 내보낸다',
    async (name) => {
      const { entry } = endpointOf(requirePublicContract(), name)

      expect(path.posix.dirname(entry)).toBe('scripts')
      expect(path.posix.extname(entry)).toBe('.ts')
      const loaded: unknown = await import(path.join(REPO_ROOT, entry))
      assertObjectRecord(loaded)
      expect(typeof loaded.main).toBe('function')
    },
  )

  it.each(ENDPOINT_NAMES)(
    '%s 를 실행하는 파일은 진입 파일 하나뿐이다(같은 이름의 다른 확장자 진입점이 없다)',
    (name) => {
      const { entry } = endpointOf(requirePublicContract(), name)
      const stem = path.posix.basename(entry, path.posix.extname(entry))

      const sameStem = readdirSync(path.join(REPO_ROOT, 'scripts'), { withFileTypes: true })
        .filter((dirent) => dirent.isFile())
        .map((dirent) => dirent.name)
        .filter((file) => file.slice(0, file.lastIndexOf('.')) === stem)
        .map((file) => `scripts/${file}`)
        .toSorted()

      expect(sameStem).toEqual([entry])
    },
  )

  it.each(ENDPOINT_NAMES)('%s 의 package 스크립트는 진입 파일을 node 로 실행한다', (name) => {
    const endpoint = endpointOf(requirePublicContract(), name)
    const script = packageScripts()[endpoint.packageScript]

    assertString(script)
    const [first] = commandSegments(script)
    expect(first?.slice(0, 2)).toEqual(['node', endpoint.entry])
  })

  it('호출 형태는 지금 정본 하나와 예정 형태를 갖고, 엔드포인트마다 실제 진입 파일에 닿는다', () => {
    const contract = requirePublicContract()
    const scripts = packageScripts()

    expect(contract.invocation.forms.filter((form) => form.status === 'current')).toHaveLength(1)
    expect(contract.invocation.forms.some((form) => form.status === 'planned')).toBe(true)

    for (const name of ENDPOINT_NAMES) {
      const endpoint = endpointOf(contract, name)
      for (const form of contract.invocation.forms) {
        expect(form.command, '호출 형태에 엔드포인트 이름 자리가 없다').toContain(NAME_PLACEHOLDER)
        const words = fill(form.command, NAME_PLACEHOLDER, name).split(/\s+/u)
        // pnpm run 형태는 계약의 package 스크립트를 거쳐 진입 파일에 닿아야 한다.
        const expected = {
          entry: endpoint.entry,
          script: words[0] === 'pnpm' ? endpoint.packageScript : null,
        }

        expect(resolveInvocation(words, scripts), form.command).toEqual(expected)
      }
    }
  })
})

describe('스키마 파일 목록', () => {
  it('계약의 스키마 목록은 scripts/schema 의 JSON 파일과 정확히 같다', () => {
    const onDisk = readdirSync(path.join(REPO_ROOT, SCHEMA_DIR_REL))
      .filter((file) => file.endsWith('.json'))
      .map((file) => `${SCHEMA_DIR_REL}/${file}`)
      .toSorted()

    expect(onDisk.length).toBeGreaterThan(0)
    expect(requirePublicContract().schemas.toSorted()).toEqual(onDisk)
  })

  it('계약이 나열한 스키마 파일마다 $id 가 `sas-wiki/schema/<파일 이름>` 이다', () => {
    const schemas = requirePublicContract().schemas
    // 파일 이름을 바꾸고 $id 를 그대로 두면 두 이름이 같은 스키마를 가리키게 된다.
    const mismatched = schemas
      .map((rel) => {
        const raw: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, rel), 'utf8'))
        assertObjectRecord(raw)
        return { actual: raw.$id, expected: `sas-wiki/schema/${path.posix.basename(rel)}`, rel }
      })
      .filter(({ actual, expected }) => actual !== expected)

    expect(schemas.length).toBeGreaterThan(0)
    expect(mismatched).toEqual([])
  })

  it.each(ENDPOINT_NAMES)(
    '%s 의 stdout 스키마는 계약의 스키마 목록에 있는 `<엔드포인트>.schema.json` 이다',
    (name) => {
      const contract = requirePublicContract()
      const { stdout } = endpointOf(contract, name)

      // 응답 스키마가 없는 엔드포인트는 두지 않는다. 상류는 세 응답 모두를 스키마로 대조한다.
      expect(stdout, `${name} 의 응답 스키마가 없다`).not.toBeNull()
      expect(contract.schemas).toContain(stdout)
      expect(path.posix.basename(String(stdout))).toBe(`${name}.schema.json`)
    },
  )
})

describe('경로', () => {
  it('문서 폴더는 문서를 읽는 코드의 접두사와 같다', () => {
    expect(`${requirePublicContract().paths.wiki}/`).toBe(WIKI_PREFIX)
  })

  it('vault 루트의 억제 목록은 계약의 파일 이름일 때만 읽힌다', () => {
    const { ignoreFeeds } = requirePublicContract().paths
    const entry = { id: 'abcdef012345', when: '2026-01-01T00:00:00Z' }
    const named = mkdtempSync(path.join(tmpdir(), 'wiki-contract-ignore-'))
    const renamed = mkdtempSync(path.join(tmpdir(), 'wiki-contract-ignore-'))
    try {
      writeFileSync(path.join(named, ignoreFeeds), JSON.stringify([entry]))
      writeFileSync(path.join(renamed, `other-${ignoreFeeds}`), JSON.stringify([entry]))

      expect(loadIgnoreFeeds(named).map((loaded) => loaded.id)).toEqual([entry.id])
      expect(loadIgnoreFeeds(renamed)).toEqual([])
    } finally {
      cleanup(named, renamed)
    }
  })

  it('환경마다 feeds 산출물을 만드는 빌드 명령이 있고, 모두 계약의 억제 목록 파일을 넘긴다', () => {
    const contract = requirePublicContract()
    const feedsEntry = endpointOf(contract, 'feeds').entry
    const feedsCommands = packageCommands(contract.envs.default).filter(
      ({ words }) => words[0] === 'node' && words[1] === feedsEntry,
    )
    const builds = feedsCommands.filter(({ words }) => optionValue(words, '--out') !== undefined)

    // 산출물 명령은 환경마다 따로 본다. 한 환경의 명령이 `--ignore` 를 빠뜨리면 다른 환경의 값으로
    // 가려지지 않고 그 환경의 어긋남으로 드러난다(빠진 값은 null 로 남는다).
    const observed = contract.envs.values.map((env) => {
      const ignores = builds
        .filter((build) => build.env === env)
        .map(({ words }) => optionValue(words, '--ignore') ?? null)
      return {
        env,
        hasBuild: ignores.length > 0,
        mismatched: ignores.filter((value) => value !== contract.paths.ignoreFeeds),
      }
    })

    expect(observed).toEqual(
      contract.envs.values.map((env) => ({ env, hasBuild: true, mismatched: [] })),
    )
    // 산출물을 쓰지 않는 feeds 명령이 억제 목록을 넘긴다면 그 값도 계약의 파일이어야 한다.
    const otherIgnores = feedsCommands
      .map(({ words }) => optionValue(words, '--ignore'))
      .filter((value) => value !== undefined && value !== contract.paths.ignoreFeeds)
    expect(otherIgnores).toEqual([])
  })

  it('빌드 스크립트의 산출물 경로는 환경마다 계약의 산출물 경로 틀과 같다', () => {
    const contract = requirePublicContract()
    const writes = artifactCommands(contract)

    expect(new Set(Object.keys(contract.paths.artifacts))).toEqual(
      new Set(writes.map((write) => write.endpoint)),
    )
    for (const [endpoint, template] of Object.entries(contract.paths.artifacts)) {
      expect(template, '산출물 경로 틀에 환경 자리가 없다').toContain(ENV_PLACEHOLDER)
      const envsWritten = writes.filter((write) => write.endpoint === endpoint)
      // 모든 환경의 산출물을 만드는 스크립트가 있어야 한다(한 환경만 보고 통과하는 것을 막는다).
      expect(new Set(envsWritten.map((write) => write.env))).toEqual(new Set(contract.envs.values))
      for (const write of envsWritten) {
        expect(write.out).toBe(fill(template, ENV_PLACEHOLDER, write.env))
      }
    }
  })

  it('feeds 산출물 경로 틀은 feeds 산출물 경로 함수와 같은 경로를 만든다', () => {
    const contract = requirePublicContract()
    const template = contract.paths.artifacts.feeds
    assertString(template)
    const root = path.resolve('/vault-root')

    for (const env of contract.envs.values) {
      expect(path.relative(root, feedsArtifactPath(root, env)).split(path.sep).join('/')).toBe(
        fill(template, ENV_PLACEHOLDER, env),
      )
    }
  })
})

describe('종료 코드와 stdout 응답', () => {
  let fixture: ContractVault | undefined
  let context: SampleContext

  beforeAll(async () => {
    fixture = seedContractVault()
    const loaded = loadPublicContract()
    context = await createSampleContext(fixture, loaded.contract?.envs.values ?? [])
  })

  afterAll(() => {
    cleanupContractVault(fixture)
  })

  /** 계약의 종료 코드 뜻마다 그 뜻이 나오는 호출. 성공은 기본 인자, 실패는 없는 입력, 호출 오류는 모르는 옵션. */
  function scenarioArgs(name: EndpointName, meaning: ExitMeaning, contract: PublicContract) {
    const baseline = baselineArgs(name, endpointOf(contract, name), context)
    const absent = path.join(context.outDir, 'absent')
    switch (meaning) {
      case 'success': {
        return baseline
      }
      case 'failure': {
        // vault 가 없으면 git 을 띄울 수 없고, 파일이 없으면 읽을 수 없다. 둘 다 실행 중 실패다.
        return name === 'wiki'
          ? ['--file', path.join(absent, '없는문서.md')]
          : [...baseline, '--vault', absent]
      }
      case 'usage': {
        return [...baseline, UNKNOWN_OPTION]
      }
    }
  }

  it('계약의 종료 코드는 뜻마다 정확히 하나다', () => {
    const meanings = Object.values(requirePublicContract().exitCodes)

    expect(meanings.toSorted()).toEqual([...EXIT_MEANINGS].toSorted())
  })

  it.each(ENDPOINT_NAMES)('%s 는 성공·실패·호출 오류에 계약의 종료 코드를 낸다', async (name) => {
    const contract = requirePublicContract()

    for (const [code, meaning] of Object.entries(contract.exitCodes)) {
      const run = await runEndpoint(name, scenarioArgs(name, meaning, contract))
      const observed = {
        exitCode: run.exitCode,
        hasReason: run.stderr !== '',
        stdout: stdoutShape(run.stdout),
      }

      // 성공만 stdout 에 JSON 한 줄을 낸다. 실패와 호출 오류는 stdout 을 비우고 사유를 stderr 에 쓴다.
      expect(observed, `${meaning}: ${run.stderr}`).toMatchObject(
        meaning === 'success'
          ? { exitCode: Number(code), stdout: 'one-line' }
          : { exitCode: Number(code), hasReason: true, stdout: 'empty' },
      )
    }
  })

  it.each(ENDPOINT_NAMES)('%s 의 stdout 은 계약의 응답 스키마를 통과한다', async (name) => {
    const contract = requirePublicContract()
    const endpoint = endpointOf(contract, name)
    const declaresEnv = endpoint.options.some((option) => option.name === '--env')
    const envArgs = declaresEnv ? contract.envs.values.map((env) => ['--env', env]) : [[]]

    const schema = loadSchema(path.join(REPO_ROOT, stdoutSchemaPath(name, endpoint)))

    // 같은 프로세스 실행은 전역 출력을 가로채므로 하나씩 차례로 실행한다.
    for (const extra of envArgs) {
      const run = await runEndpoint(name, [...baselineArgs(name, endpoint, context), ...extra])

      expect(run.exitCode, run.stderr).toBe(0)
      const payload: unknown = JSON.parse(run.stdout)
      expect(validateItem(payload, schema, `$${name}`)).toEqual([])
    }
  })

  it.each(ENDPOINT_NAMES)(
    '%s 가 --out 을 받으면 stdout 을 비우고 같은 응답 스키마의 산출물을 쓴다',
    async (name) => {
      const endpoint = endpointOf(requirePublicContract(), name)
      if (endpoint.options.every((option) => option.name !== '--out')) return
      if (endpoint.stdout === null) throw new Error(`${name}: --out 을 받는데 응답 스키마가 없다`)

      const artifact = path.join(context.outDir, `${name}.artifact.json`)
      const run = await runEndpoint(name, [
        ...baselineArgs(name, endpoint, context),
        '--out',
        artifact,
      ])

      expect(run.exitCode, run.stderr).toBe(0)
      expect(run.stdout).toBe('')
      const payload: unknown = JSON.parse(readFileSync(artifact, 'utf8'))
      const schema = loadSchema(path.join(REPO_ROOT, endpoint.stdout))
      expect(validateItem(payload, schema, `$${name}`)).toEqual([])
    },
  )
})

// wiki 는 호출자가 고른 마크다운 파일 하나를 파싱해 `{ md, meta, status }` 3키를 낸다. 머리말을 찾지
// 못한 파일(머리말이 없거나 닫는 `---` 줄이 없는 파일)이면 `null` 을 내고 exit 0 이다. 머리말이 닫혀
// 있지만 `키: 값` 문법이 틀린 파일은 다르다 — stdout 없이 stderr 에 사유를 쓰고 실행 실패로 끝난다.
// 응답 스키마는 앞의 두 갈래(3키·null)를 모두 받고 다른 모양은 거절해야 한다. 스키마 설명이 세 번째
// 갈래(실행 실패)도 말하므로 그 CLI 동작도 여기서 함께 지킨다.
describe('wiki 응답 스키마', () => {
  const ACTIVE_ID = '0192c000-0000-7000-8000-0000000000cc'
  const DISABLE_ID = '0192d000-0000-7000-8000-0000000000dd'
  const PLAIN_ID = '0192e000-0000-7000-8000-0000000000ee'
  let root: string | undefined

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'wiki-contract-response-'))
  })

  afterAll(() => {
    if (root !== undefined) cleanup(root)
  })

  function fixtureRoot() {
    if (root === undefined) throw new Error('시험 폴더가 없다')
    return root
  }

  it('실제 wiki 응답(공개·비활성·meta 없음·머리말 없음·닫는 줄 없는 머리말)이 모두 응답 스키마를 통과한다', async () => {
    const dir = fixtureRoot()
    const files = {
      active: writeDoc(dir, 'company/활성', { id: ACTIVE_ID, type: 'company' }),
      unclosed: path.join(dir, '닫히지않은머리말.md'),
      disable: writeDoc(dir, 'concept/비활성', { id: DISABLE_ID, status: 'disable' }),
      plain: path.join(dir, '메모.md'),
      withoutMeta: writeDoc(dir, 'concept/메타없음', { id: PLAIN_ID }),
    }
    writeFileSync(files.plain, '# 메모\n\n머리말이 없는 파일이다.\n')
    // 닫는 `---` 줄이 없으면 머리말을 찾지 못한 파일로 보고 null 을 낸다.
    writeFileSync(files.unclosed, '---\nstatus: active\n\n본문\n')
    const schema = loadWikiResponseSchema()

    const observed: Record<string, unknown> = {}
    for (const [label, file] of Object.entries(files)) {
      const run = await runEndpoint('wiki', ['--file', file])
      const payload: unknown = run.exitCode === 0 ? JSON.parse(run.stdout) : run.stderr
      observed[label] = {
        errors: validateItem(payload, schema, '$wiki'),
        exitCode: run.exitCode,
        shape: payload === null ? null : summarizeWikiPayload(payload),
      }
    }

    // 앵커: 각 표본이 뜻한 갈래로 나왔는지(비활성·빈 meta·null)를 함께 본다. 모두 null 이거나 모두
    // 같은 모양이면 스키마 통과가 공허하다.
    expect(observed).toEqual({
      active: {
        errors: [],
        exitCode: 0,
        shape: { metaKeys: ['exchange', 'sector', 'ticker'], status: 'active' },
      },
      disable: { errors: [], exitCode: 0, shape: { metaKeys: [], status: 'disable' } },
      plain: { errors: [], exitCode: 0, shape: null },
      unclosed: { errors: [], exitCode: 0, shape: null },
      withoutMeta: { errors: [], exitCode: 0, shape: { metaKeys: [], status: 'active' } },
    })
  })

  it('닫혀 있지만 문법이 틀린 머리말은 stdout 을 비우고 계약의 실행 실패 종료 코드로 끝낸다', async () => {
    const file = path.join(fixtureRoot(), '문법오류머리말.md')
    // 닫는 `---` 는 있지만 콜론이 없는 줄이 있어 `키: 값` 으로 읽을 수 없다.
    writeFileSync(file, '---\nstatus: active\n콜론 없는 줄\n---\n\n본문\n')

    const run = await runEndpoint('wiki', ['--file', file])

    expect(run.exitCode, run.stderr).toBe(exitCodeFor(requirePublicContract(), 'failure'))
    expect(run.stdout).toBe('')
    expect(run.stderr).toContain(file)
  })

  it('응답 스키마의 status 허용값은 문서 머리말 스키마의 status 허용값과 정확히 같다', () => {
    const schema = loadWikiResponseSchema()
    assertSchemaObject(schema)
    const responseStatuses = readSchemaProperty(
      readSchemaDefinition(schema, 'wikiDocument'),
      'status',
    ).enum

    // 한쪽에만 값이 더해지거나 빠져도 실패하도록 양쪽 목록을 정렬해 그대로 비교한다.
    expect(Array.isArray(responseStatuses)).toBe(true)
    expect([...(responseStatuses ?? [])].map(String).toSorted()).toEqual(
      documentStatuses().toSorted(),
    )
  })

  it('응답 스키마는 null 과 문서 머리말이 허용하는 모든 status 의 3키 응답을 받는다', () => {
    const schema = loadWikiResponseSchema()
    const statuses = documentStatuses()

    expect(validateItem(null, schema, '$wiki')).toEqual([])
    for (const status of statuses) {
      expect(validateItem(wikiResponse({ status }), schema, '$wiki'), status).toEqual([])
    }
    expect(validateItem(wikiResponse({ meta: {} }), schema, '$wiki')).toEqual([])
  })

  it('응답 스키마는 키 누락·남는 키·틀린 타입·허용 밖 status 를 거절한다', () => {
    const schema = loadWikiResponseSchema()
    const { md, meta, status } = wikiResponse({})
    const rejected = {
      extraKey: { ...wikiResponse({}), path: 'company/삼성전자' },
      mdNotString: wikiResponse({ md: 42 }),
      metaArray: wikiResponse({ meta: [] }),
      metaNull: wikiResponse({ meta: null }),
      metaString: wikiResponse({ meta: '005930' }),
      missingMd: { meta, status },
      missingMeta: { md, status },
      missingStatus: { md, meta },
      notObject: '## 개요',
      statusOutside: wikiResponse({ status: 'draft' }),
    }

    const accepted = Object.entries(rejected)
      .filter(([, value]) => validateItem(value, schema, '$wiki').length === 0)
      .map(([label]) => label)

    expect(accepted).toEqual([])
    // 허용 밖 status 표본이 문서 머리말의 허용값과 겹치지 않는지 확인한다(겹치면 거절 시험이 아니다).
    expect(documentStatuses()).not.toContain(rejected.statusOutside.status)
  })
})

/** wiki 응답 표본. 바꿀 키만 넘긴다. */
function wikiResponse(overrides: Record<string, unknown>) {
  return {
    md: '## 개요\n\n본문 문단이다.\n',
    meta: { ticker: '005930' },
    status: 'active',
    ...overrides,
  }
}

/** 실제 wiki 응답에서 갈래를 가르는 값만 뽑는다. */
function summarizeWikiPayload(payload: unknown) {
  assertObjectRecord(payload)
  const { meta, status } = payload
  return {
    metaKeys: typeof meta === 'object' && meta !== null ? Object.keys(meta).toSorted() : meta,
    status,
  }
}
