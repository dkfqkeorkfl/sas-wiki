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
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { feedsArtifactPath } from '../lib/artifact.ts'
import { envEnumError, isEnv } from '../lib/cliEnv.ts'
import { WIKI_PREFIX } from '../lib/headState.ts'
import { loadIgnoreFeeds } from '../lib/ignore.ts'
import { SCHEMA_VERSION } from '../lib/payloads.ts'
import { loadSchema, validateItem } from '../lib/schemaValidator.ts'
import {
  ENDPOINT_NAMES,
  baselineArgs,
  firstPageCursor,
  runEndpoint,
  seedContractVault,
} from '../test-utils/contractVault.ts'
import { assertObjectRecord, assertString } from '../test-utils/payloadBuilders.ts'
import {
  ENV_PLACEHOLDER,
  EXIT_MEANINGS,
  NAME_PLACEHOLDER,
  REPO_ROOT,
  loadPublicContract,
  parsePublicContract,
  requirePublicContract,
} from '../test-utils/publicContract.ts'
import { cleanup } from '../test-utils/tmpGitVault.ts'

import type { ContractVault, EndpointName, SampleContext } from '../test-utils/contractVault.ts'
import type { ExitMeaning, PublicContract } from '../test-utils/publicContract.ts'

const SCHEMA_DIR_REL = 'scripts/schema'

function packageScripts(): Record<string, unknown> {
  const pkg: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'))
  assertObjectRecord(pkg)
  assertObjectRecord(pkg.scripts)
  return pkg.scripts
}

/** `a && b` 로 이어진 package 스크립트를 명령 하나씩 낱말 배열로 나눈다. */
function commandSegments(script: string) {
  return script.split('&&').map((segment) => segment.trim().split(/\s+/u))
}

function optionValue(words: readonly string[], name: string) {
  const index = words.indexOf(name)
  return index === -1 ? undefined : words[index + 1]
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

function endpointOf(contract: PublicContract, name: string) {
  const endpoint = contract.endpoints[name]
  if (endpoint === undefined) throw new Error(`계약에 엔드포인트 ${name} 가 없다`)
  return endpoint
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
    paths: { artifacts: {}, ignoreFeeds: 'ignore.json', wiki: 'wiki' },
    schemas: [],
  }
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

  it.each(ENDPOINT_NAMES)('%s 의 stdout 스키마는 계약의 스키마 목록에 있다', (name) => {
    const contract = requirePublicContract()
    const { stdout } = endpointOf(contract, name)

    expect([null, ...contract.schemas]).toContain(stdout)
  })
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

  it('빌드 스크립트는 계약의 억제 목록 파일을 feeds 에 넘긴다', () => {
    const contract = requirePublicContract()
    const feedsEntry = endpointOf(contract, 'feeds').entry
    const ignored = Object.values(packageScripts())
      .filter((script) => typeof script === 'string')
      .flatMap((script) => commandSegments(script))
      .filter((words) => words[0] === 'node' && words[1] === feedsEntry)
      .map((words) => optionValue(words, '--ignore'))
      .filter((value) => value !== undefined)

    expect(ignored.length).toBeGreaterThan(0)
    expect(new Set(ignored)).toEqual(new Set([contract.paths.ignoreFeeds]))
  })

  it('빌드 스크립트의 산출물 경로는 환경마다 계약의 산출물 경로 틀과 같다', () => {
    const contract = requirePublicContract()
    const writes = Object.values(packageScripts())
      .filter((script) => typeof script === 'string')
      .flatMap((script) => commandSegments(script))
      .map((words) => ({
        endpoint: ENDPOINT_NAMES.find(
          (name) => words[0] === 'node' && words[1] === endpointOf(contract, name).entry,
        ),
        env: optionValue(words, '--env') ?? contract.envs.default,
        out: optionValue(words, '--out'),
      }))
      .filter((write) => write.endpoint !== undefined && write.out !== undefined)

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
  let fixture: ContractVault
  let context: SampleContext

  beforeAll(async () => {
    fixture = seedContractVault()
    const loaded = loadPublicContract()
    context = {
      ...fixture,
      cursor: await firstPageCursor(fixture.vault),
      envs: loaded.contract?.envs.values ?? [],
    }
  })

  afterAll(() => {
    cleanup(fixture.vault, fixture.outDir)
  })

  /** 계약의 종료 코드 뜻마다 그 뜻이 나오는 호출. 성공은 기본 인자, 실패는 없는 입력, 호출 오류는 모르는 옵션. */
  function scenarioArgs(name: EndpointName, meaning: ExitMeaning, contract: PublicContract) {
    const baseline = baselineArgs(name, endpointOf(contract, name), context)
    const absent = path.join(fixture.outDir, 'absent')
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
        return [...baseline, '--undeclared-option']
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

    const schema =
      endpoint.stdout === null ? null : loadSchema(path.join(REPO_ROOT, endpoint.stdout))

    // 같은 프로세스 실행은 전역 출력을 가로채므로 하나씩 차례로 실행한다. 응답 스키마가 없는
    // 엔드포인트도 stdout 이 JSON 으로 읽혀야 한다.
    for (const extra of envArgs) {
      const run = await runEndpoint(name, [...baselineArgs(name, endpoint, context), ...extra])

      expect(run.exitCode, run.stderr).toBe(0)
      const payload: unknown = JSON.parse(run.stdout)
      expect(schema === null ? [] : validateItem(payload, schema, `$${name}`)).toEqual([])
    }
  })

  it.each(ENDPOINT_NAMES)(
    '%s 가 --out 을 받으면 stdout 을 비우고 같은 응답 스키마의 산출물을 쓴다',
    async (name) => {
      const endpoint = endpointOf(requirePublicContract(), name)
      if (endpoint.options.every((option) => option.name !== '--out')) return
      if (endpoint.stdout === null) throw new Error(`${name}: --out 을 받는데 응답 스키마가 없다`)

      const artifact = path.join(fixture.outDir, `${name}.artifact.json`)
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
